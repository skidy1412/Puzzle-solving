import { create } from "zustand";
import { resetAgentSession } from "../agent/session";
import * as api from "../api/client";
import { ApiError } from "../api/client";
import type {
  Account,
  AuthCredentials,
  ChapterContent,
  ChapterState,
  ChapterSummary,
  PlayerSettings,
  PlayerState,
  StateResponse,
} from "../api/types";
import { syncBgmSettings } from "../audio/bgm";
import { clearAutoShownAd } from "../lib/adMarker";
import { authErrorMessage, validateOptionalEmail } from "../lib/auth";
import { canSwitchChapter, findAutoLoginAccount, resolveBootstrapChapterId, sortChapters } from "../lib/chapters";
import { BOOT_FIRST_TRY_FLAG, computeBootFirstTry } from "../lib/chapter3";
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
import { clearStoredPlayer, readStoredPlayer, writeStoredPlayer, type StoredPlayer } from "./playerStorage";
import { useTerminalSession } from "./terminalSession";
import { useUiStore } from "./uiStore";

export type { StoredPlayer } from "./playerStorage";

/** M3：新增 "auth"（首次进入/切换账号后的注册/登录界面）。 */
export type Phase = "loading" | "error" | "auth" | "boot" | "login" | "desktop";
export type SaveStatus = "idle" | "saving" | "saved" | "error";
export type BootReturnTo = "login" | "desktop";
export type AuthMode = "register" | "login";

export interface ValidateResult {
  ok: boolean;
  error?: "request";
}

/** BUG-306-04：按日期打开的直接校验结果（不写 solvedPuzzles/wrongAttempts/flags）。 */
export interface DateLookupValidateResult {
  ok: boolean;
  /** 在途期间切章/重置：调用方应静默丢弃结果。 */
  stale?: boolean;
  /** 网络/请求异常（未过期）：调用方显示网络提示。 */
  requestError?: boolean;
}

export interface AuthActionResult {
  ok: boolean;
  error?: string;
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
  /** BUG-306-03：章节重置代次（仅内存，不持久化）；resetCurrentChapter / resetAllProgress 递增。 */
  activeTimeResetSeq: number;

  bootstrap: () => Promise<void>;
  /** M3：注册账号（成功后写入本地凭证并继续加载存档）。 */
  registerAccount: (username: string, password: string, email?: string) => Promise<AuthActionResult>;
  /** M3：登录账号（成功后写入本地凭证并恢复云端存档）。 */
  loginAccount: (username: string, password: string) => Promise<AuthActionResult>;
  /** §23.3：邮箱验证码重置密码（成功用返回的新凭证自动登录并恢复存档）。 */
  confirmPasswordReset: (username: string, code: string, newPassword: string) => Promise<AuthActionResult>;
  /** M3：切换账号/退出登录（先尽力保存当前进度，清除本地凭证并回到 auth 界面）。 */
  switchAccount: () => Promise<void>;
  finishBoot: () => void;
  restartBoot: () => void;
  enterAccount: (account: Account) => void;
  unlockAndEnter: (account: Account) => void;
  /** 第三章（§13.2）：自定义登录成功 → 写 flags[flagKey]=true（immediate）、解锁并进入该账户桌面。 */
  completeCharacterLogin: (account: Account, flagKey?: string | null) => void;
  /** 第三章（§13.2）：数值型 flag 计数 +1（loginFailCount / vssFailCount），立即保存；返回新值。 */
  incrementFlagCount: (key: string) => number;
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
  /** BUG-306-04：「按日期打开」直接校验：自带代次保护，不写 solvedPuzzles/wrongAttempts/flags。 */
  validateDateLookup: (puzzleId: string, input: string) => Promise<DateLookupValidateResult>;
  recordWrongAttempt: () => void;
  revealHint: (hintId: string, totalSteps: number) => boolean;
  /** §21.4：暗号攻略每返回一个环节记一次提示（当前章节 stats.hintsUsed +1，不改 hintLevels），立即保存；无 state/无当前章节返回 false。 */
  recordHintUsed: () => boolean;
  setFlag: (key: string, value: unknown, opts?: { immediate?: boolean }) => void;
  setFlags: (partial: Record<string, unknown>, opts?: { immediate?: boolean }) => void;
  /** M3：向指定章节写 flags（章节结算/总结算标记等需要定位具体章节时使用）。 */
  setChapterFlags: (chapterId: string, partial: Record<string, unknown>, opts?: { immediate?: boolean }) => void;
  setChapterFlag: (chapterId: string, key: string, value: unknown, opts?: { immediate?: boolean }) => void;
  /** M3（9.2）：累加活跃用时到指定/当前章节 stats.activeTimeMs（不触发每 tick 的 PUT）。 */
  addActiveTime: (ms: number, targetChapterId?: string) => void;
  addReadEmail: (emailId: string, opts?: { immediate?: boolean }) => void;
  setNotes: (notes: string) => void;
  updateSettings: (patch: Partial<PlayerSettings>) => void;
  saveNow: () => Promise<void>;
  retrySave: () => void;
}

const SAVE_DEBOUNCE_MS = 500;
const SAVE_RETRY_MS = 3000;
const MAX_AUTO_RETRIES = 5;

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

/**
 * 章节代次（BUG-001）：切章 / 重置当前章 / 重置全部进度开始时递增（仅内存，不持久化）。
 * validate 发起时捕获当前章节与代次；响应回来时二者任一变化即视为过期响应并丢弃，
 * 避免在途校验结果写到错误章节或重置后的新存档。
 */
let stateEpoch = 0;

function toErrorMessage(error: unknown): string {
  return error instanceof ApiError
    ? error.message
    : error instanceof Error
      ? error.message
      : "加载失败，请稍后重试";
}

export const useGameStore = create<GameStore>()((set, get) => {
  /** 进入认证界面：不创建匿名玩家，清空已加载的游戏运行态（保留 chapters 列表）。 */
  const enterAuthPhase = (chapters: ChapterSummary[], clearCredentials: boolean): void => {
    switchSeq += 1;
    stateEpoch += 1;
    clearScheduledSaves();
    if (clearCredentials) clearStoredPlayer();
    set({
      chapters,
      content: null,
      state: null,
      chapterId: "",
      player: null,
      phase: "auth",
      bootReturnTo: "login",
      errorMessage: null,
      saveStatus: "idle",
    });
  };

  /**
   * 已持有玩家凭证后的加载流程（原 bootstrap 后半段）：
   * 读存档 → 取当前章节内容 → 规范化/初始化 → 设置 phase（desktop 可恢复账户 / boot）。
   * 凭证失效（401/404）返回 "invalid"，由调用方清除凭证并回到 auth。
   */
  async function resumeWithPlayer(
    player: StoredPlayer,
    chapters: ChapterSummary[],
  ): Promise<Phase | "invalid"> {
    let stateRes: StateResponse | null = null;
    try {
      stateRes = await api.getPlayerState(player.playerId, player.token);
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 404)) {
        return "invalid";
      }
      throw error;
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
      // 首次进入：把初始 state 保存到后端；旧存档规范化改变了内容（如补 stats/activeTimeMs）时立即回写
      void saveNowInternal();
    }
    return phase;
  }

  /**
   * 账号凭证获取成功后的公共流程（注册 / 登录 / 找回密码共用）：
   * 写本地凭证（仅 playerId/token/username，不含密码/邮箱/验证码）→ 加载章节（如需）→ 恢复存档。
   */
  async function completeAuthentication(
    creds: AuthCredentials,
    fallbackUsername: string,
  ): Promise<AuthActionResult> {
    const displayName =
      typeof creds.username === "string" && creds.username.trim().length > 0
        ? creds.username.trim()
        : fallbackUsername;
    const player: StoredPlayer = {
      playerId: creds.playerId,
      token: creds.token,
      username: displayName,
    };
    writeStoredPlayer(player);
    set({ phase: "loading", errorMessage: null });

    try {
      let chapters = get().chapters;
      if (chapters.length === 0) {
        const chaptersRes = await api.getChapters();
        chapters = sortChapters(chaptersRes.chapters ?? []);
        if (!chapters[0]) throw new Error("服务器未提供可用章节");
      }
      const result = await resumeWithPlayer(player, chapters);
      if (result === "invalid") {
        enterAuthPhase(chapters, true);
        return { ok: false, error: "登录状态已失效，请重新登录" };
      }
      return { ok: true };
    } catch (error) {
      const message = toErrorMessage(error);
      set({ phase: "error", errorMessage: message });
      return { ok: false, error: message };
    }
  }

  /** M3：注册/登录统一流程；密码/邮箱仅传给接口，不写入 state/localStorage/日志。 */
  async function authenticate(
    mode: AuthMode,
    rawUsername: string,
    password: string,
    rawEmail?: string,
  ): Promise<AuthActionResult> {
    const username = typeof rawUsername === "string" ? rawUsername.trim() : "";
    let normalizedEmail = "";
    if (mode === "register") {
      const emailCheck = validateOptionalEmail(rawEmail);
      if (!emailCheck.ok) {
        return { ok: false, error: emailCheck.error ?? "邮箱格式不正确" };
      }
      normalizedEmail = emailCheck.email;
    }
    let creds: AuthCredentials;
    try {
      if (mode === "register") {
        creds = normalizedEmail
          ? await api.registerAccount(username, password, normalizedEmail)
          : await api.registerAccount(username, password);
      } else {
        creds = await api.loginAccount(username, password);
      }
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null;
      const status = error instanceof ApiError ? error.status : undefined;
      return { ok: false, error: authErrorMessage(code, status) };
    }
    return completeAuthentication(creds, username);
  }

  /** §23.3：确认邮箱验证码重置密码；成功用返回新凭证自动登录（令牌已轮换），失败映射中文文案。 */
  async function completePasswordReset(
    rawUsername: string,
    code: string,
    newPassword: string,
  ): Promise<AuthActionResult> {
    const username = typeof rawUsername === "string" ? rawUsername.trim() : "";
    let creds: AuthCredentials;
    try {
      creds = await api.confirmPasswordReset(username, code, newPassword);
    } catch (error) {
      const errorCode = error instanceof ApiError ? error.code : null;
      const status = error instanceof ApiError ? error.status : undefined;
      return { ok: false, error: authErrorMessage(errorCode, status) };
    }
    return completeAuthentication(creds, username);
  }

  return {
    phase: "loading",
    bootReturnTo: "login",
    chapters: [],
    content: null,
    state: null,
    chapterId: "",
    player: null,
    errorMessage: null,
    saveStatus: "idle",
    activeTimeResetSeq: 0,

    bootstrap: async () => {
      set({ phase: "loading", errorMessage: null });
      try {
        const chaptersRes = await api.getChapters();
        const chapters = sortChapters(chaptersRes.chapters ?? []);
        const firstChapter = chapters[0];
        if (!firstChapter) throw new Error("服务器未提供可用章节");

        const storedPlayer = readStoredPlayer();
        if (!storedPlayer) {
          // M3（9.1.3）：无本地凭证 → 进入注册/登录界面，不再自动创建匿名玩家
          enterAuthPhase(chapters, false);
          return;
        }

        const result = await resumeWithPlayer(storedPlayer, chapters);
        if (result === "invalid") {
          // 本地凭证已失效（后端无此玩家/令牌）：清除本地凭证并回到认证界面
          enterAuthPhase(chapters, true);
        }
      } catch (error) {
        set({ phase: "error", errorMessage: toErrorMessage(error) });
      }
    },

    registerAccount: (username, password, email) => authenticate("register", username, password, email),

    loginAccount: (username, password) => authenticate("login", username, password),

    confirmPasswordReset: (username, code, newPassword) => completePasswordReset(username, code, newPassword),

    switchAccount: async () => {
      const { player, state } = get();
      if (player && state) {
        // 切换前尽力把当前进度（含活跃用时）保存到云端；失败不阻塞切换，服务端数据保持不变
        try {
          await saveNowInternal();
        } catch {
          // ignore
        }
      }
      resetCrossChapterSessions();
      enterAuthPhase(get().chapters, true);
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

  completeCharacterLogin: (account, flagKey) => {
    const { state, chapterId } = get();
    if (!state) return;
    const key = typeof flagKey === "string" ? flagKey.trim() : "";
    const next = updateChapterState(state, chapterId, (chapter) => {
      const alreadyUnlocked = chapter.unlockedAccounts.includes(account.id);
      // 注意：validate 成功时会先把登录谜题写入 solvedPuzzles，因此这里不能用 solvedPuzzles 判断“是否首次登录”。
      const alreadyLoggedIn = (key.length > 0 && chapter.flags[key] === true) || alreadyUnlocked;
      const unlockedAccounts = alreadyUnlocked ? chapter.unlockedAccounts : [...chapter.unlockedAccounts, account.id];
      const solvedPuzzles =
        account.loginPuzzleId && !chapter.solvedPuzzles.includes(account.loginPuzzleId)
          ? [...chapter.solvedPuzzles, account.loginPuzzleId]
          : chapter.solvedPuzzles;
      const flags = key ? { ...chapter.flags, [key]: true } : { ...chapter.flags };
      // BUG-416-07：首次成功登录时记录“是否一次答对”快照；已登录后再次进入不改（保留旧存档兼容）。
      if (!alreadyLoggedIn && (flags[BOOT_FIRST_TRY_FLAG] === undefined || flags[BOOT_FIRST_TRY_FLAG] === null)) {
        flags[BOOT_FIRST_TRY_FLAG] = computeBootFirstTry(chapter.flags);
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

  incrementFlagCount: (key) => {
    const { state, chapterId } = get();
    if (!state || typeof key !== "string" || key.trim().length === 0) return 0;
    const current = state.chapters[chapterId]?.flags?.[key];
    const base = typeof current === "number" && Number.isFinite(current) && current > 0 ? Math.floor(current) : 0;
    const nextCount = base + 1;
    const next = updateChapterState(state, chapterId, (chapter) => ({
      ...chapter,
      flags: { ...chapter.flags, [key]: nextCount },
    }));
    set({ state: next });
    void saveNowInternal();
    return nextCount;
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
    stateEpoch += 1;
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
    stateEpoch += 1;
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
      activeTimeResetSeq: get().activeTimeResetSeq + 1,
    });
    syncBgmSettings(nextState.settings);
    void saveNowInternal();
  },

  resetAllProgress: async () => {
    const { chapters, content } = get();
    if (!chapters.length || !content) return false;
    stateEpoch += 1;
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
      activeTimeResetSeq: latest.activeTimeResetSeq + 1,
    });
    syncBgmSettings(fresh.settings);
    await saveNowInternal();
    return true;
  },

  validate: async (puzzleId, input) => {
    const { chapterId, content } = get();
    const id = content?.id ?? chapterId;
    const startChapterId = chapterId;
    const startEpoch = stateEpoch;
    try {
      const res = await api.validatePuzzle(id, puzzleId, input);
      const latest = get();
      // BUG-001：在途期间切章 / 重置 → 丢弃过期响应，不写任何 state/存档；
      // 沿用 “request” 错误码，调用方按网络/请求错误处理（不判错、不显示错误答案、不写 flag）。
      if (stateEpoch !== startEpoch || latest.chapterId !== startChapterId) {
        return { ok: false, error: "request" };
      }
      const ok = res.success === true;
      if (ok) {
        // 每次校验成功都记录该 puzzleId（去重），与 unlockAndEnter 共用同一列表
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

  validateDateLookup: async (puzzleId, input) => {
    const { chapterId, content } = get();
    const id = content?.id ?? chapterId;
    const startChapterId = chapterId;
    const startEpoch = stateEpoch;
    const isStale = (): boolean => {
      const latest = get();
      return stateEpoch !== startEpoch || latest.chapterId !== startChapterId;
    };
    try {
      const res = await api.validatePuzzle(id, puzzleId, input);
      // BUG-306-04：在途期间切章/重置 → 丢弃过期响应（不写 solvedPuzzles / wrongAttempts / flags）
      if (isStale()) return { ok: false, stale: true };
      return { ok: res.success === true };
    } catch {
      if (isStale()) return { ok: false, stale: true };
      return { ok: false, requestError: true };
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

  recordHintUsed: () => {
    const { state, chapterId } = get();
    if (!state) return false;
    if (!state.chapters[chapterId]) return false;
    const next = updateChapterState(state, chapterId, (cur) => {
      const stats = chapterStats(cur);
      return { ...cur, stats: { ...stats, hintsUsed: stats.hintsUsed + 1 } };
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

  setChapterFlags: (chapterId, partial, opts) => {
    const { state } = get();
    if (!state || !chapterId) return;
    if (!state.chapters[chapterId]) return;
    const next = updateChapterState(state, chapterId, (chapter) => ({
      ...chapter,
      flags: { ...chapter.flags, ...partial },
    }));
    set({ state: next });
    if (opts?.immediate) void saveNowInternal();
    else scheduleSave();
  },

  setChapterFlag: (chapterId, key, value, opts) => {
    get().setChapterFlags(chapterId, { [key]: value }, opts);
  },

  addActiveTime: (ms, targetChapterId) => {
    const { state, chapterId } = get();
    if (!state) return;
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return;
    const delta = Math.floor(ms);
    if (delta <= 0) return;
    const cid = targetChapterId && targetChapterId.length > 0 ? targetChapterId : chapterId;
    if (!state.chapters[cid]) return;
    const next = updateChapterState(state, cid, (current) => {
      const stats = chapterStats(current);
      const prevTime =
        typeof stats.activeTimeMs === "number" && Number.isFinite(stats.activeTimeMs) && stats.activeTimeMs > 0
          ? Math.floor(stats.activeTimeMs)
          : 0;
      return { ...current, stats: { ...stats, activeTimeMs: prevTime + delta } };
    });
    // 仅内存累计；每 ≥10 秒或切后台/隐藏/卸载时由计时控制器调用 saveNow 落库
    set({ state: next });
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
  };
});

/** 读取当前章节的 flags（无 state 时返回空对象）。 */
export function currentFlags(): Record<string, unknown> {
  const { state, chapterId } = useGameStore.getState();
  return state?.chapters[chapterId]?.flags ?? {};
}

/** BUG-306-04：读取章节代次（仅内存），供组件在异步响应回来时校验是否已切章/重置。 */
export function getStateEpoch(): number {
  return stateEpoch;
}
