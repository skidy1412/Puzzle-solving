import type {
  ChapterContent,
  ChapterState,
  ChapterStats,
  ChapterSummary,
  PlayerSettings,
  PlayerState,
} from "../api/types";
import { bgmConfig } from "../config/audio";

/**
 * 玩家进度 state 的初始化与合并（纯函数，便于单元测试）。
 * schema 见 docs/ARCHITECTURE.md 第 5 节。
 */

export const DEFAULT_VOLUME = bgmConfig.defaultVolume;
export const DEFAULT_MUTED = false;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function clampVolume(value: unknown, fallback: number = DEFAULT_VOLUME): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(1, Math.max(0, value));
}

/** 章节统计默认值：旧存档缺失 stats 或字段时补 0（见 第一章解谜设计 8C.1；M3 补 activeTimeMs）。 */
export function createDefaultStats(): ChapterStats {
  return { wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 };
}

function normalizeCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

/** 合并章节统计：保留合法非负整数，缺失/非法字段按 0 处理（含 M3 activeTimeMs）。 */
export function normalizeStats(raw: unknown): ChapterStats {
  if (!isRecord(raw)) return createDefaultStats();
  return {
    wrongAttempts: normalizeCount(raw.wrongAttempts),
    hintsUsed: normalizeCount(raw.hintsUsed),
    activeTimeMs: normalizeCount(raw.activeTimeMs),
  };
}

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === "string" && !result.includes(item)) result.push(item);
  }
  return result;
}

/** 当前章节的初始进度：所有免密（isGuest）账户初始解锁。 */
export function createChapterState(content: ChapterContent): ChapterState {
  const guestIds = (content.accounts ?? []).filter((account) => account.isGuest).map((account) => account.id);
  return {
    unlockedAccounts: uniqueStrings(guestIds),
    solvedPuzzles: [],
    currentAccountId: null,
    readEmails: [],
    flags: {},
    notes: "",
    stats: createDefaultStats(),
  };
}

export function emptyChapterState(): ChapterState {
  return {
    unlockedAccounts: [],
    solvedPuzzles: [],
    currentAccountId: null,
    readEmails: [],
    flags: {},
    notes: "",
    stats: createDefaultStats(),
  };
}

/** 首次进入时的初始 state：当前章节取章节列表第一个。 */
export function createInitialState(chapters: ChapterSummary[], content: ChapterContent): PlayerState {
  const sorted = [...chapters].sort((a, b) => a.order - b.order);
  const chapterId = sorted[0]?.id ?? content.id;
  return {
    schemaVersion: 1,
    currentChapterId: chapterId,
    settings: { volume: DEFAULT_VOLUME, muted: DEFAULT_MUTED },
    chapters: {
      [chapterId]: createChapterState(content),
    },
  };
}

/** 合并章节进度：保留已有数组/flag/记事本，补齐缺失字段与免密账户。 */
export function normalizeChapterState(
  raw: unknown,
  content: ChapterContent | null,
): ChapterState {
  const base = content ? createChapterState(content) : emptyChapterState();
  if (!isRecord(raw)) return base;

  const unlockedAccounts = uniqueStrings(raw.unlockedAccounts);
  for (const guestId of base.unlockedAccounts) {
    if (!unlockedAccounts.includes(guestId)) unlockedAccounts.push(guestId);
  }

  const flags: Record<string, unknown> = isRecord(raw.flags) ? { ...raw.flags } : {};
  if (isRecord(flags.hintLevels)) {
    const cleanLevels: Record<string, number> = {};
    for (const [key, value] of Object.entries(flags.hintLevels)) {
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
        cleanLevels[key] = Math.floor(value);
      }
    }
    flags.hintLevels = cleanLevels;
  }

  return {
    unlockedAccounts,
    solvedPuzzles: uniqueStrings(raw.solvedPuzzles),
    currentAccountId: typeof raw.currentAccountId === "string" && raw.currentAccountId ? raw.currentAccountId : null,
    readEmails: uniqueStrings(raw.readEmails),
    flags,
    notes: typeof raw.notes === "string" ? raw.notes : "",
    stats: normalizeStats(raw.stats),
  };
}

/** 带默认值合并存档（兼容旧版本/缺字段/脏数据）。 */
export function normalizeState(
  raw: unknown,
  chapters: ChapterSummary[],
  content: ChapterContent,
): PlayerState {
  const base = createInitialState(chapters, content);
  if (!isRecord(raw)) return base;

  const knownChapterIds = new Set(chapters.map((chapter) => chapter.id));
  const rawChapterId = typeof raw.currentChapterId === "string" ? raw.currentChapterId : "";
  const currentChapterId =
    rawChapterId && (knownChapterIds.has(rawChapterId) || rawChapterId === content.id)
      ? rawChapterId
      : base.currentChapterId;

  const rawSettings = isRecord(raw.settings) ? raw.settings : {};
  const settings: PlayerSettings = {
    volume: clampVolume(rawSettings.volume ?? DEFAULT_VOLUME),
    muted: typeof rawSettings.muted === "boolean" ? rawSettings.muted : DEFAULT_MUTED,
  };

  const chaptersOut: Record<string, ChapterState> = {};
  const rawChapters = isRecord(raw.chapters) ? raw.chapters : {};
  for (const [chapterId, rawChapter] of Object.entries(rawChapters)) {
    chaptersOut[chapterId] = normalizeChapterState(rawChapter, chapterId === content.id ? content : null);
  }
  if (!chaptersOut[currentChapterId]) {
    chaptersOut[currentChapterId] =
      currentChapterId === content.id ? createChapterState(content) : emptyChapterState();
  }

  return {
    schemaVersion: 1,
    currentChapterId,
    settings,
    chapters: chaptersOut,
  };
}

/** 判断某账户是否可恢复到桌面。 */
export function canRestoreAccount(state: PlayerState, chapterId: string, validAccountIds: string[]): string | null {
  const chapter = state.chapters[chapterId];
  if (!chapter) return null;
  const accountId = chapter.currentAccountId;
  if (!accountId) return null;
  if (!chapter.unlockedAccounts.includes(accountId)) return null;
  if (!validAccountIds.includes(accountId)) return null;
  return accountId;
}
