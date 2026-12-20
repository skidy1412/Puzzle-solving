import { create } from "zustand";
import { resetAgentSession } from "../agent/session";
import * as api from "../api/client";
import { ApiError } from "../api/client";
import type {
  Account,
  ChapterContent,
  ChapterState,
  ChapterSummary,
  PlayerSettings,
  PlayerState,
  StateResponse,
} from "../api/types";
import { syncBgmSettings } from "../audio/bgm";
import { clearAutoShownAd } from "../lib/adMarker";
import { canSwitchChapter, findAutoLoginAccount, resolveBootstrapChapterId, sortChapters } from "../lib/chapters";
import { getHintLevel, withHintLevel } from "../lib/flags";
import { clearCodehubSessionMarker, useBrowserSession } from "./browserSession";
import {
  DEFAULT_MUTED,
  DEFAULT_VOLUME,
  canRestoreAccount,
  clampVolume,
  createChapterState,
  createDefaultStats,
  createInitialState,
  emptyChapterState,
  normalizeChapterState,
  normalizeState,
} from "./initState";
import { useMailSession } from "./mailSession";
import { useTerminalSession } from "./terminalSession";
import { useUiStore } from "./uiStore";

export type Phase = "loading" | "error" | "boot" | "login" | "desktop";
export type SaveStatus = "idle" | "saving" | "saved" | "error";
export type BootReturnTo = "login" | "desktop";

export interface StoredPlayer {
  playerId: string;
  token: string;
}

export interface ValidateResult {
  ok: boolean;
  error?: "request";
}

interface GameStore {
  phase: Phase;
  bootReturnTo: BootReturnTo;
  chapters: ChapterSummary[];
  content: ChapterContent | null;
  state: PlayerState | null;
  chapterId: string;
  player: StoredPlayer | null;
  errorMessage: string | null;
  saveStatus: SaveStatus;

  bootstrap: () => Promise<void>;
  finishBoot: () => void;
  restartBoot: () => void;
  enterAccount: (account: Account) => void;
  unlockAndEnter: (account: Account) => void;
  logout: () => void;
  /** M2（8.1）：切换章节（加载目标内容、写 currentChapterId、立即保存、播目标章节 boot）。 */
  switchChapter: (chapterId: string) => Promise<boolean>;
  /** M2（8.2）：确保某章节存在 state（缺失时创建空 chapters state 并立即保存）。 */
  ensureChapterState: (chapterId: string) => ChapterState | null;
  /** M2（8.1）：仅重置当前章节进度（保留其他章节与 settings），重新进入当前章节 boot。 */
  resetCurrentChapter: () => void;
  /** M2（8.1）：重置全部进度（回到 chapter-01，仅保留 settings），进入第一章 boot。 */
  resetAllProgress: () => Promise<boolean>;
  validate: (puzzleId: string, input: string) => Promise<ValidateResult>;
  recordWrongAttempt: () => void;
  revealHint: (hintId: string, totalSteps: number) => boolean;
  setFlag: (key: string, value: unknown, opts?: { immediate?: boolean }) => void;
  setFlags: (partial: Record<string, unknown>, opts?: { immediate?: boolean }) => void;
  addReadEmail: (emailId: string, opts?: { immediate?: boolean }) => void;
  setNotes: (notes: string) => void;
  updateSettings: (patch: Partial<PlayerSettings>) => void;
  saveNow: () => Promise<void>;
  retrySave: () => void;
}

const PLAYER_STORAGE_KEY = "puzzle-computer:player";
const SAVE_DEBOUNCE_MS = 500;
const SAVE_RETRY_MS = 3000;
const MAX_AUTO_RETRIES = 5;

function readStoredPlayer(): StoredPlayer | null {
  try {
    const raw = window.localStorage.getItem(PLAYER_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      typeof (parsed as Record<string, unknown>).playerId === "string" &&
      typeof (parsed as Record<string, unknown>).token === "string"
    ) {
      const record = parsed as Record<string, unknown>;
      return { playerId: record.playerId as string, token: record.token as string };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredPlayer(player: StoredPlayer): void {
  try {
    window.localStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify(player));
  } catch {
    // localStorage 不可用时忽略（仅影响刷新后的玩家标识复用）
  }
}

function clearStoredPlayer(): void {
  try {
    window.localStorage.removeItem(PLAYER_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/** 深比较两个 JSON 值（忽略对象键顺序），用于判断规范化是否改变了存档。 */
function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => jsonEqual(item, b[index]));
  }
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const aRecord = a as Record<string, unknown>;
  const bRecord = b as Record<string, unknown>;
  const aKeys = Object.keys(aRecord);
  if (aKeys.length !== Object.keys(bRecord).length) return false;
  return aKeys.every(
    (key) => Object.prototype.hasOwnProperty.call(bRecord, key) && jsonEqual(aRecord[key], bRecord[key]),
  );
}

function updateChapterState(
  state: PlayerState,
  chapterId: string,
  updater: (chapter: ChapterState) => ChapterState,
): PlayerState {
  const current = state.chapters[chapterId] ?? emptyChapterState();
  return {
    ...state,
    chapters: {
      ...state.chapters,
      [chapterId]: updater(current),
    },
  };
}

/** 读取章节统计（兼容缺少 stats 的脏数据，按 0 处理）。 */
function chapterStats(chapter: ChapterState) {
  return chapter.stats ?? createDefaultStats();
}

/** 章节统计 wrongAttempts +1（纯函数，返回新 state）。 */
function bumpWrongAttempts(state: PlayerState, chapterId: string): PlayerState {
  return updateChapterState(state, chapterId, (chapter) => {
    const stats = chapterStats(chapter);
    return { ...chapter, stats: { ...stats, wrongAttempts: stats.wrongAttempts + 1 } };
  });
}

// ---------- 存档同步（防抖 + 串行 + 失败重试） ----------

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let saving = false;
let dirty = false;
let retryCount = 0;

function scheduleSave(delay = SAVE_DEBOUNCE_MS): void {
  dirty = true;
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!saving) void flushSave();
  }, delay);
}

async function flushSave(): Promise<void> {
  if (saving) return;
  const { player, state } = useGameStore.getState();
  if (!player || !state || !dirty) return;

  saving = true;
  dirty = false;
  const snapshot = state;
  useGameStore.setState({ saveStatus: "saving" });

  try {
    await api.putPlayerState(player.playerId, player.token, snapshot);
    retryCount = 0;
    if (!dirty) useGameStore.setState({ saveStatus: "saved" });
  } catch {
    useGameStore.setState({ saveStatus: "error" });
    if (!dirty) {
      dirty = true;
      if (retryCount < MAX_AUTO_RETRIES) {
        retryCount += 1;
        if (retryTimer !== null) clearTimeout(retryTimer);
        retryTimer = setTimeout(() => {
          retryTimer = null;
          void flushSave();
        }, SAVE_RETRY_MS);
      }
    }
  } finally {
    saving = false;
    if (dirty && saveTimer === null && retryTimer === null) {
      void flushSave();
    }
  }
}

async function saveNowInternal(): Promise<void> {
  dirty = true;
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  retryCount = 0;
  await flushSave();
}

/** 取消尚未执行的防抖保存与重试计时器（切换/重置前调用，避免旧状态回写）。 */
function clearScheduledSaves(): void {
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (retryTimer !== null) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  retryCount = 0;
}

/**
 * 清理跨章/跨重置的会话态（契约 8.1）：
 * 终端/邮箱/浏览器会话、窗口层与弹窗、中奖弹窗标记、CodeHub 会话标记、小黑猫 agent 会话。
 * （不修改 agent 目录，只调用其现有 resetAgentSession 钩子。）
 */
function resetCrossChapterSessions(): void {
  useTerminalSession.getState().reset();
  useMailSession.getState().reset();
  useBrowserSession.getState().reset();
  resetAgentSession();
  clearAutoShownAd();
  clearCodehubSessionMarker();
  useUiStore.getState().closeAllWindows();
}

/** 切换章节并发序号：防止快速连续切换时旧请求覆盖新选择。 */
let switchSeq = 0;

export const useGameStore = create<GameStore>()((set, get) => ({
  phase: "loading",
  bootReturnTo: "login",
  chapters: [],
  content: null,
  state: null,
  chapterId: "",
  player: null,
  errorMessage: null,
  saveStatus: "idle",

  bootstrap: async () => {
    set({ phase: "loading", errorMessage: null });
    try {
      const chaptersRes = await api.getChapters();
      const chapters = sortChapters(chaptersRes.chapters ?? []);
      const firstChapter = chapters[0];
      if (!firstChapter) throw new Error("服务器未提供可用章节");

      let player = readStoredPlayer();
      let stateRes: StateResponse | null = null;

      if (player) {
        try {
          stateRes = await api.getPlayerState(player.playerId, player.token);
        } catch (error) {
          if (error instanceof ApiError && (error.status === 401 || error.status === 404)) {
            // 本地记录的玩家在后端不存在（例如后端数据被清空）：重新创建匿名玩家
            clearStoredPlayer();
            player = null;
            stateRes = null;
          } else {
            throw error;
          }
        }
      }

      if (!player) {
        const created = await api.createPlayer();
        player = { playerId: created.playerId, token: created.token };
        writeStoredPlayer(player);
      }

      if (!stateRes) {
        stateRes = await api.getPlayerState(player.playerId, player.token);
      }

      const rawState = stateRes.state;
      const isNewState = rawState === null || rawState === undefined;
      // M2（8.1）：按 state.currentChapterId 加载；缺失/非法时回退 chapter-01（否则首个章节）
      const targetChapterId = resolveBootstrapChapterId(
        chapters,
        isNewState ? null : (rawState as PlayerState).currentChapterId,
      );
      const content = await api.getChapterContent(targetChapterId);
      const chapterId = content.id || targetChapterId;
      let state: PlayerState;
      let normalizedChanged = false;

      if (isNewState) {
        const base = createInitialState(chapters, content);
        const baseChapter = base.chapters[chapterId] ?? createChapterState(content);
        state = {
          ...base,
          currentChapterId: chapterId,
          chapters: { [chapterId]: baseChapter },
        };
      } else {
        const normalized = normalizeState(rawState, chapters, content);
        const chapterState = normalized.chapters[chapterId] ?? normalizeChapterState(undefined, content);
        state = {
          ...normalized,
          currentChapterId: chapterId,
          chapters: { ...normalized.chapters, [chapterId]: chapterState },
        };
        // 旧存档缺 stats 等被规范化为新结构：立即回写服务器（无变化不产生多余 PUT）
        normalizedChanged = !jsonEqual(rawState, state);
      }

      const validAccountIds = (content.accounts ?? []).map((account) => account.id);
      const restored = canRestoreAccount(state, chapterId, validAccountIds);
      const phase: Phase = restored ? "desktop" : "boot";

      switchSeq += 1;
      set({
        chapters,
        content,
        state,
        chapterId,
        player,
        phase,
        bootReturnTo: "login",
        errorMessage: null,
        saveStatus: "idle",
      });
      syncBgmSettings(state.settings);

      if (isNewState || normalizedChanged) {
        // 首次进入：把初始 state 保存到后端；旧存档规范化改变了内容（如补 stats）时立即回写
        void saveNowInternal();
      }
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.message
          : error instanceof Error
            ? error.message
            : "加载失败，请稍后重试";
      set({ phase: "error", errorMessage: message });
    }
  },

  finishBoot: () => {
    const { state, chapterId, bootReturnTo, phase, content } = get();
    if (!state || phase !== "boot") return;
    // M2（8.1.1）：自动登录（免密单账户，第二章）；无 autoLogin 的章节行为不变（boot → login）。
    const autoAccount = bootReturnTo === "desktop" ? null : findAutoLoginAccount(content?.accounts);
    const next = updateChapterState(state, chapterId, (chapter) => {
      const flags = { ...chapter.flags, biosSeen: true };
      if (!autoAccount) return { ...chapter, flags };
      return {
        ...chapter,
        unlockedAccounts: chapter.unlockedAccounts.includes(autoAccount.id)
          ? chapter.unlockedAccounts
          : [...chapter.unlockedAccounts, autoAccount.id],
        currentAccountId: autoAccount.id,
        flags,
      };
    });
    set({ state: next, phase: autoAccount ? "desktop" : bootReturnTo, bootReturnTo: "login" });
    void saveNowInternal();
  },

  restartBoot: () => {
    const { phase } = get();
    set({ phase: "boot", bootReturnTo: phase === "desktop" ? "desktop" : "login" });
  },

  enterAccount: (account) => {
    const { state, chapterId } = get();
    if (!state) return;
    const next = updateChapterState(state, chapterId, (chapter) => {
      const flags = { ...chapter.flags };
      if (account.id === "owner" || account.loginPuzzleId === "pz-owner-password") {
        flags.ownerUnlocked = true;
      }
      return {
        ...chapter,
        unlockedAccounts: chapter.unlockedAccounts.includes(account.id)
          ? chapter.unlockedAccounts
          : [...chapter.unlockedAccounts, account.id],
        currentAccountId: account.id,
        flags,
      };
    });
    set({ state: next, phase: "desktop", bootReturnTo: "login" });
    void saveNowInternal();
  },

  unlockAndEnter: (account) => {
    const { state, chapterId } = get();
    if (!state) return;
    const next = updateChapterState(state, chapterId, (chapter) => {
      const unlockedAccounts = chapter.unlockedAccounts.includes(account.id)
        ? chapter.unlockedAccounts
        : [...chapter.unlockedAccounts, account.id];
      const solvedPuzzles =
        account.loginPuzzleId && !chapter.solvedPuzzles.includes(account.loginPuzzleId)
          ? [...chapter.solvedPuzzles, account.loginPuzzleId]
          : chapter.solvedPuzzles;
      const flags = { ...chapter.flags };
      if (account.id === "owner" || account.loginPuzzleId === "pz-owner-password") {
        flags.ownerUnlocked = true;
      }
      return {
        ...chapter,
        unlockedAccounts,
        solvedPuzzles,
        currentAccountId: account.id,
        flags,
      };
    });
    set({ state: next, phase: "desktop", bootReturnTo: "login" });
    void saveNowInternal();
  },

  logout: () => {
    const { state, chapterId } = get();
    if (!state) return;
    const next = updateChapterState(state, chapterId, (chapter) => ({
      ...chapter,
      currentAccountId: null,
    }));
    set({ state: next, phase: "login", bootReturnTo: "login" });
    void saveNowInternal();
  },

  switchChapter: async (chapterId) => {
    const initial = get();
    const { chapters, state } = initial;
    if (!state || !chapters.some((chapter) => chapter.id === chapterId)) return false;
    const currentId = initial.chapterId;
    if (chapterId === currentId && initial.content?.id === chapterId) return true;
    // 契约 8.1：chapter-01 永远可切；其他章节仅当 state.chapters[id] 已存在或为当前章节时可切
    if (!canSwitchChapter(chapters, state, chapterId, currentId)) return false;

    const seq = ++switchSeq;
    let content: ChapterContent;
    try {
      content = await api.getChapterContent(chapterId);
    } catch {
      return false;
    }
    // 等待期间发生新的切换/重置：丢弃本次结果
    const latest = get();
    if (seq !== switchSeq || !latest.state || latest.chapterId !== currentId) return false;

    clearScheduledSaves();
    const chapterState = latest.state.chapters[chapterId] ?? createChapterState(content);
    const nextState: PlayerState = {
      ...latest.state,
      currentChapterId: chapterId,
      chapters: { ...latest.state.chapters, [chapterId]: chapterState },
    };
    resetCrossChapterSessions();
    set({
      content,
      state: nextState,
      chapterId,
      phase: "boot",
      bootReturnTo: "login",
      errorMessage: null,
      saveStatus: "idle",
    });
    syncBgmSettings(nextState.settings);
    await saveNowInternal();
    return true;
  },

  ensureChapterState: (chapterId) => {
    const { state, chapters } = get();
    if (!state || !chapterId) return null;
    if (!chapters.some((chapter) => chapter.id === chapterId)) return null;
    const existing = state.chapters[chapterId];
    if (existing) return existing;
    const created = emptyChapterState();
    const next: PlayerState = {
      ...state,
      chapters: { ...state.chapters, [chapterId]: created },
    };
    set({ state: next });
    void saveNowInternal();
    return created;
  },

  resetCurrentChapter: () => {
    const { state, content, chapterId } = get();
    if (!state || !content) return;
    switchSeq += 1;
    clearScheduledSaves();
    const freshChapter = createChapterState(content);
    const nextState: PlayerState = {
      ...state,
      currentChapterId: chapterId,
      chapters: { ...state.chapters, [chapterId]: freshChapter },
    };
    resetCrossChapterSessions();
    set({
      state: nextState,
      phase: "boot",
      bootReturnTo: "login",
      errorMessage: null,
      saveStatus: "idle",
    });
    syncBgmSettings(nextState.settings);
    void saveNowInternal();
  },

  resetAllProgress: async () => {
    const { chapters, content } = get();
    if (!chapters.length || !content) return false;
    const targetChapterId = chapters.some((chapter) => chapter.id === "chapter-01")
      ? "chapter-01"
      : (chapters[0] as ChapterSummary).id;
    let targetContent = content;
    if (content.id !== targetChapterId) {
      // 当前不在第一章（例如第二章中重置全部）：需要加载第一章内容以播放其 boot
      try {
        targetContent = await api.getChapterContent(targetChapterId);
      } catch {
        return false;
      }
    }
    const latest = get();
    clearScheduledSaves();
    switchSeq += 1;
    const settings: PlayerSettings = latest.state?.settings ?? {
      volume: DEFAULT_VOLUME,
      muted: DEFAULT_MUTED,
    };
    const fresh: PlayerState = {
      schemaVersion: 1,
      currentChapterId: targetChapterId,
      settings,
      chapters: { [targetChapterId]: createChapterState(targetContent) },
    };
    resetCrossChapterSessions();
    set({
      content: targetContent,
      state: fresh,
      chapterId: targetChapterId,
      phase: "boot",
      bootReturnTo: "login",
      errorMessage: null,
      saveStatus: "idle",
    });
    syncBgmSettings(fresh.settings);
    await saveNowInternal();
    return true;
  },

  validate: async (puzzleId, input) => {
    const { chapterId, content } = get();
    const id = content?.id ?? chapterId;
    try {
      const res = await api.validatePuzzle(id, puzzleId, input);
      const ok = res.success === true;
      if (ok) {
        // 每次校验成功都记录该 puzzleId（去重），与 unlockAndEnter 共用同一列表
        const latest = get();
        const chapter = latest.state?.chapters[latest.chapterId];
        if (latest.state && chapter && !chapter.solvedPuzzles.includes(puzzleId)) {
          const next = updateChapterState(latest.state, latest.chapterId, (current) => ({
            ...current,
            solvedPuzzles: [...current.solvedPuzzles, puzzleId],
          }));
          set({ state: next });
          void saveNowInternal();
        }
      } else if (input.trim().length > 0) {
        // 有效但错误的提交：wrongAttempts +1（空/纯空白提交不计数，见 8C.1）
        const latest = get();
        if (latest.state) {
          set({ state: bumpWrongAttempts(latest.state, latest.chapterId) });
          // 即时保存，避免输错后立刻刷新丢失计数
          void saveNowInternal();
        }
      }
      return { ok };
    } catch {
      // 网络错误/服务器不可达不计数
      return { ok: false, error: "request" };
    }
  },

  recordWrongAttempt: () => {
    const { state, chapterId } = get();
    if (!state) return;
    set({ state: bumpWrongAttempts(state, chapterId) });
    void saveNowInternal();
  },

  revealHint: (hintId, totalSteps) => {
    const { state, chapterId } = get();
    if (!state) return false;
    const chapter = state.chapters[chapterId];
    if (!chapter) return false;
    const limit = Number.isFinite(totalSteps) ? Math.max(0, Math.floor(totalSteps)) : 0;
    const current = getHintLevel(chapter.flags, hintId);
    const nextLevel = Math.min(limit, current + 1);
    if (nextLevel <= current) return false;
    const next = updateChapterState(state, chapterId, (cur) => {
      const stats = chapterStats(cur);
      return {
        ...cur,
        flags: { ...cur.flags, hintLevels: withHintLevel(cur.flags, hintId, nextLevel) },
        stats: { ...stats, hintsUsed: stats.hintsUsed + 1 },
      };
    });
    set({ state: next });
    void saveNowInternal();
    return true;
  },

  setFlag: (key, value, opts) => {
    const { state, chapterId } = get();
    if (!state) return;
    const next = updateChapterState(state, chapterId, (chapter) => ({
      ...chapter,
      flags: { ...chapter.flags, [key]: value },
    }));
    set({ state: next });
    if (opts?.immediate) void saveNowInternal();
    else scheduleSave();
  },

  setFlags: (partial, opts) => {
    const { state, chapterId } = get();
    if (!state) return;
    const next = updateChapterState(state, chapterId, (chapter) => ({
      ...chapter,
      flags: { ...chapter.flags, ...partial },
    }));
    set({ state: next });
    if (opts?.immediate) void saveNowInternal();
    else scheduleSave();
  },

  addReadEmail: (emailId, opts) => {
    const { state, chapterId } = get();
    if (!state) return;
    const chapter = state.chapters[chapterId];
    if (!chapter || chapter.readEmails.includes(emailId)) return;
    const next = updateChapterState(state, chapterId, (current) => ({
      ...current,
      readEmails: [...current.readEmails, emailId],
    }));
    set({ state: next });
    if (opts?.immediate) void saveNowInternal();
    else scheduleSave();
  },

  setNotes: (notes) => {
    const { state, chapterId } = get();
    if (!state) return;
    const next = updateChapterState(state, chapterId, (chapter) => ({ ...chapter, notes }));
    set({ state: next });
    scheduleSave(SAVE_DEBOUNCE_MS);
  },

  updateSettings: (patch) => {
    const { state } = get();
    if (!state) return;
    const nextSettings: PlayerSettings = {
      volume: patch.volume !== undefined ? clampVolume(patch.volume, state.settings.volume) : state.settings.volume,
      muted: patch.muted !== undefined ? patch.muted : state.settings.muted,
    };
    set({ state: { ...state, settings: nextSettings } });
    syncBgmSettings(nextSettings);
    scheduleSave(SAVE_DEBOUNCE_MS);
  },

  saveNow: () => saveNowInternal(),

  retrySave: () => {
    retryCount = 0;
    dirty = true;
    if (retryTimer !== null) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    void flushSave();
  },
}));

/** 读取当前章节的 flags（无 state 时返回空对象）。 */
export function currentFlags(): Record<string, unknown> {
  const { state, chapterId } = useGameStore.getState();
  return state?.chapters[chapterId]?.flags ?? {};
}
