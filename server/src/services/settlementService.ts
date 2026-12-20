/**
 * 通关总结算服务（契约：docs/ARCHITECTURE.md §9.3、§9.4.2）。
 * 纯函数 buildSettlement 负责从存档 + 章节清单构建结算；createSettlementService 负责
 * 账号校验、全通校验、排行榜 upsert 与三榜查询。
 */
import type { ContentStore } from "./contentService.js";
import type { AccountService } from "./accountService.js";
import type {
  LeaderboardService,
  LeaderboardRow,
  LeaderboardLists,
} from "./leaderboardService.js";
import type { PlayerService } from "./playerService.js";
import {
  computeAchievements,
  computeScore,
  computeTitle,
  normalizeStatValue,
  type Achievement,
} from "./settlementRules.js";
import { isPlainObject } from "./validateService.js";

export interface ChapterStats {
  activeTimeMs: number;
  wrongAttempts: number;
  hintsUsed: number;
}

export interface SettlementChapterMeta {
  id: string;
  title: string;
}

export interface SettlementChapterDetail {
  chapterId: string;
  /** 章节标题（来自章节清单，契约 9.4.2） */
  title: string;
  /** 章节标题别名（与 title 同值，便于前端读取） */
  chapterTitle: string;
  /** 本章称号（来自 §9.3.1；与 top-level `title` 语义一致） */
  achievementTitle: string;
  activeTimeMs: number;
  wrongAttempts: number;
  hintsUsed: number;
  achievementScore: number;
}

export interface Settlement {
  username: string;
  totalTimeMs: number;
  wrongAttempts: number;
  hintsUsed: number;
  achievementScore: number;
  title: string;
  achievements: Achievement[];
  chapters: SettlementChapterDetail[];
  finalizedAt: string;
}

export interface BuildSettlementInput {
  username: string;
  state: Record<string, unknown> | null;
  chapters: SettlementChapterMeta[];
  finalizedAt: string;
}

export type BuildSettlementResult =
  | { ok: true; settlement: Settlement }
  | { ok: false };

/** 读取单章存档中的 stats：缺失/非法/负数按 0，小数向下取整 */
export function extractChapterStats(chapterState: unknown): ChapterStats {
  if (!isPlainObject(chapterState)) {
    return { activeTimeMs: 0, wrongAttempts: 0, hintsUsed: 0 };
  }
  const stats = isPlainObject(chapterState.stats) ? chapterState.stats : {};
  return {
    activeTimeMs: normalizeStatValue(stats.activeTimeMs),
    wrongAttempts: normalizeStatValue(stats.wrongAttempts),
    hintsUsed: normalizeStatValue(stats.hintsUsed),
  };
}

/** 章节通关判定：state.chapters[id].flags.clueEmailSent === true */
export function isChapterCleared(chapterState: unknown): boolean {
  if (!isPlainObject(chapterState)) return false;
  const flags = chapterState.flags;
  return isPlainObject(flags) && flags.clueEmailSent === true;
}

/** 所有章节是否均已通关（章节清单为空时不算全通） */
export function isAllCleared(
  state: Record<string, unknown> | null,
  chapterIds: readonly string[],
): boolean {
  if (chapterIds.length === 0) return false;
  if (!isPlainObject(state)) return false;
  const chapters = state.chapters;
  if (!isPlainObject(chapters)) return false;
  return chapterIds.every((chapterId) => isChapterCleared(chapters[chapterId]));
}

/**
 * 纯函数：从存档与章节清单构建总结算。未全通/无存档返回 { ok: false }。
 * 章节明细中 `title` 为章节标题（来自章节清单），`achievementTitle` 为称号。
 */
export function buildSettlement(input: BuildSettlementInput): BuildSettlementResult {
  const { username, state, chapters, finalizedAt } = input;
  const chapterIds = chapters.map((chapter) => chapter.id);
  if (!isAllCleared(state, chapterIds) || !isPlainObject(state)) return { ok: false };
  const stateChapters = state.chapters as Record<string, unknown>;

  let totalTimeMs = 0;
  let totalWrong = 0;
  let totalHints = 0;
  const details: SettlementChapterDetail[] = [];

  for (const chapter of chapters) {
    const stats = extractChapterStats(stateChapters[chapter.id]);
    const score = computeScore(stats.wrongAttempts, stats.hintsUsed);
    const chapterTitle = computeTitle(stats.wrongAttempts, stats.hintsUsed, score);
    totalTimeMs += stats.activeTimeMs;
    totalWrong += stats.wrongAttempts;
    totalHints += stats.hintsUsed;
    details.push({
      chapterId: chapter.id,
      title: chapter.title,
      chapterTitle: chapter.title,
      achievementTitle: chapterTitle,
      activeTimeMs: stats.activeTimeMs,
      wrongAttempts: stats.wrongAttempts,
      hintsUsed: stats.hintsUsed,
      achievementScore: score,
    });
  }

  const achievementScore = computeScore(totalWrong, totalHints);
  const title = computeTitle(totalWrong, totalHints, achievementScore);
  const achievements = computeAchievements({
    wrong: totalWrong,
    hints: totalHints,
    timeMs: totalTimeMs,
    scope: "overall",
  });

  const settlement: Settlement = {
    username,
    totalTimeMs,
    wrongAttempts: totalWrong,
    hintsUsed: totalHints,
    achievementScore,
    title,
    achievements,
    chapters: details,
    finalizedAt,
  };
  return { ok: true, settlement };
}

export type SubmitSettlementResult =
  | {
      ok: true;
      settlement: Settlement;
      leaderboards: LeaderboardLists<LeaderboardRow>;
    }
  | { ok: false; code: "ACCOUNT_REQUIRED" | "NOT_ALL_CLEARED"; message: string };

export interface SettlementService {
  submitSettlement(playerId: string): SubmitSettlementResult;
}

export interface SettlementServiceDeps {
  playerService: PlayerService;
  contentStore: ContentStore;
  accountService: AccountService;
  leaderboardService: LeaderboardService;
}

export function createSettlementService(deps: SettlementServiceDeps): SettlementService {
  const { playerService, contentStore, accountService, leaderboardService } = deps;

  return {
    submitSettlement(playerId: string): SubmitSettlementResult {
      const account = accountService.getByPlayerId(playerId);
      if (!account) {
        return { ok: false, code: "ACCOUNT_REQUIRED", message: "请先注册账号后再提交成绩" };
      }

      const { state } = playerService.getState(playerId);
      const chapterList = contentStore.getChapterList(); // 已按 order 升序
      const finalizedAt = new Date().toISOString();
      const built = buildSettlement({
        username: account.username,
        state,
        chapters: chapterList.map((chapter) => ({ id: chapter.id, title: chapter.title })),
        finalizedAt,
      });
      if (!built.ok) {
        return { ok: false, code: "NOT_ALL_CLEARED", message: "尚未通关全部章节" };
      }

      const { settlement } = built;
      leaderboardService.upsert({
        playerId,
        username: settlement.username,
        totalTimeMs: settlement.totalTimeMs,
        wrongAttempts: settlement.wrongAttempts,
        hintsUsed: settlement.hintsUsed,
        achievementScore: settlement.achievementScore,
        title: settlement.title,
        chaptersJson: JSON.stringify(settlement.chapters),
        finalizedAt: settlement.finalizedAt,
      });

      return {
        ok: true,
        settlement,
        leaderboards: leaderboardService.getLeaderboardsFor(playerId),
      };
    },
  };
}
