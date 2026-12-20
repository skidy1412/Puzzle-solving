import type {
  ChapterState,
  ChapterStats,
  ChapterSummary,
  PlayerState,
  SettlementAchievement,
  SettlementResponse,
} from "../api/types";
import { sortChapters } from "./chapters";

/**
 * 结算规则与触发判定纯逻辑（M3 契约 9.3）：
 * - 评分：score = max(0, 100 - 2 * wrong - 1 * hints)
 * - 称号按顺序取第一个命中；成就徽章按固定顺序。
 * 所有阈值集中在本文件，规则与后端 settlementRules 保持一致。
 */

export type SettlementScope = "chapter" | "full";

export const SETTLEMENT_RULES = {
  /** 基础分 */
  scoreBase: 100,
  /** 每次错误提交扣分 */
  wrongPenalty: 2,
  /** 每次揭示提示扣分 */
  hintPenalty: 1,
  minScore: 0,
  maxScore: 100,
  /** “独立思考”称号阈值 */
  independentWrongMax: 3,
  independentHintsMax: 3,
  /** “福尔摩斯再世”称号最低分 */
  sherlockMinScore: 70,
  /** “速战速决”阈值：单章 20 分钟 / 全程 45 分钟 */
  speedrunChapterMs: 20 * 60 * 1000,
  speedrunFullMs: 45 * 60 * 1000,
  speedrunChapterMinutes: 20,
  speedrunFullMinutes: 45,
} as const;

export const SETTLEMENT_TITLES = {
  perfect: "零失误",
  independent: "独立思考",
  sherlock: "福尔摩斯再世",
  seeker: "真相追寻者",
} as const;

export const ACHIEVEMENT_IDS = {
  zeroMistake: "zero-mistake",
  noHint: "no-hint",
  speedrun: "speedrun",
  truthSeeker: "truth-seeker",
} as const;

/** 章节通关判定与结算已看标记（flags 键名固定）。 */
export const CLUE_EMAIL_SENT_FLAG = "clueEmailSent";
export const SETTLEMENT_SEEN_PREFIX = "settlementSeen:";
export const FINAL_SETTLEMENT_SEEN_FLAG = "finalSettlementSeen";

function safeCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

export function computeScore(input: { wrong: number; hints: number }): number {
  const wrong = safeCount(input?.wrong);
  const hints = safeCount(input?.hints);
  const raw =
    SETTLEMENT_RULES.scoreBase -
    SETTLEMENT_RULES.wrongPenalty * wrong -
    SETTLEMENT_RULES.hintPenalty * hints;
  return Math.min(SETTLEMENT_RULES.maxScore, Math.max(SETTLEMENT_RULES.minScore, raw));
}

export function computeTitle(input: { wrong: number; hints: number; score?: number }): string {
  const wrong = safeCount(input?.wrong);
  const hints = safeCount(input?.hints);
  const score = typeof input?.score === "number" ? input.score : computeScore({ wrong, hints });
  if (wrong === 0 && hints === 0) return SETTLEMENT_TITLES.perfect;
  if (wrong <= SETTLEMENT_RULES.independentWrongMax && hints <= SETTLEMENT_RULES.independentHintsMax) {
    return SETTLEMENT_TITLES.independent;
  }
  if (score >= SETTLEMENT_RULES.sherlockMinScore) return SETTLEMENT_TITLES.sherlock;
  return SETTLEMENT_TITLES.seeker;
}

export function computeAchievements(input: {
  wrong: number;
  hints: number;
  timeMs: number;
  scope: SettlementScope;
}): SettlementAchievement[] {
  const wrong = safeCount(input?.wrong);
  const hints = safeCount(input?.hints);
  const timeMs = safeCount(input?.timeMs);
  const scope: SettlementScope = input?.scope === "full" ? "full" : "chapter";
  const achievements: SettlementAchievement[] = [];

  if (wrong === 0) {
    achievements.push({
      id: ACHIEVEMENT_IDS.zeroMistake,
      name: "零失误",
      description: "全程没有提交过错误答案",
    });
  }
  if (hints === 0) {
    achievements.push({
      id: ACHIEVEMENT_IDS.noHint,
      name: "独立通关",
      description: "没有使用任何提示",
    });
  }
  const speedrunLimit =
    scope === "full" ? SETTLEMENT_RULES.speedrunFullMs : SETTLEMENT_RULES.speedrunChapterMs;
  if (timeMs <= speedrunLimit) {
    const minutes =
      scope === "full" ? SETTLEMENT_RULES.speedrunFullMinutes : SETTLEMENT_RULES.speedrunChapterMinutes;
    achievements.push({
      id: ACHIEVEMENT_IDS.speedrun,
      name: "速战速决",
      description: `用时不超过 ${minutes} 分钟`,
    });
  }
  achievements.push({
    id: ACHIEVEMENT_IDS.truthSeeker,
    name: "真相追寻者",
    description: "完成了本章（全程通关）的调查",
  });
  return achievements;
}

export interface ScopeSummary {
  wrongAttempts: number;
  hintsUsed: number;
  activeTimeMs: number;
  achievementScore: number;
  title: string;
  achievements: SettlementAchievement[];
}

/** 汇总一组章节统计（单章传 [stats]，全程传所有章节 stats）。 */
export function summarizeScope(
  statsList: Array<Partial<ChapterStats> | null | undefined>,
  scope: SettlementScope,
): ScopeSummary {
  let wrongAttempts = 0;
  let hintsUsed = 0;
  let activeTimeMs = 0;
  for (const stats of statsList ?? []) {
    if (!stats) continue;
    wrongAttempts += safeCount(stats.wrongAttempts);
    hintsUsed += safeCount(stats.hintsUsed);
    activeTimeMs += safeCount(stats.activeTimeMs);
  }
  const achievementScore = computeScore({ wrong: wrongAttempts, hints: hintsUsed });
  const title = computeTitle({ wrong: wrongAttempts, hints: hintsUsed, score: achievementScore });
  const achievements = computeAchievements({
    wrong: wrongAttempts,
    hints: hintsUsed,
    timeMs: activeTimeMs,
    scope,
  });
  return { wrongAttempts, hintsUsed, activeTimeMs, achievementScore, title, achievements };
}

// ---------- 触发判定（契约 9.3.2） ----------

export function chapterSettlementSeenFlag(chapterId: string): string {
  return `${SETTLEMENT_SEEN_PREFIX}${chapterId}`;
}

export function isChapterCleared(chapter: ChapterState | null | undefined): boolean {
  return chapter?.flags?.[CLUE_EMAIL_SENT_FLAG] === true;
}

export function isChapterSettlementSeen(
  chapter: ChapterState | null | undefined,
  chapterId: string,
): boolean {
  return chapter?.flags?.[chapterSettlementSeenFlag(chapterId)] === true;
}

/** 尚未展示过章节结算的已通关章节（按章节 order 升序）。 */
export function pendingChapterSettlements(
  chapters: ChapterSummary[] | null | undefined,
  state: PlayerState | null | undefined,
): ChapterSummary[] {
  if (!state) return [];
  return sortChapters(chapters).filter((summary) => {
    const chapter = state.chapters[summary.id];
    return isChapterCleared(chapter) && !isChapterSettlementSeen(chapter, summary.id);
  });
}

/** 章节列表中全部章节均已通关（存在 state 且 flags.clueEmailSent === true）。 */
export function areAllChaptersCleared(
  chapters: ChapterSummary[] | null | undefined,
  state: PlayerState | null | undefined,
): boolean {
  if (!state) return false;
  const sorted = sortChapters(chapters);
  if (sorted.length === 0) return false;
  return sorted.every((summary) => isChapterCleared(state.chapters[summary.id]));
}

/** 章节列表中 order 最大的章节 id（finalSettlementSeen 标记写入该章 flags）。 */
export function lastChapterId(chapters: ChapterSummary[] | null | undefined): string | null {
  const sorted = sortChapters(chapters);
  return sorted.length > 0 ? sorted[sorted.length - 1]!.id : null;
}

export function isFinalSettlementSeen(
  chapters: ChapterSummary[] | null | undefined,
  state: PlayerState | null | undefined,
): boolean {
  if (!state) return false;
  const lastId = lastChapterId(chapters);
  if (lastId && state.chapters[lastId]?.flags?.[FINAL_SETTLEMENT_SEEN_FLAG] === true) return true;
  // 兼容：若标记写在了其他章节 flags 中也视为已看
  return Object.values(state.chapters).some(
    (chapter) => chapter?.flags?.[FINAL_SETTLEMENT_SEEN_FLAG] === true,
  );
}

// ---------- 本地结算视图（用于章节结算、匿名兜底与菜单重看） ----------

export interface ChapterSettlementDetail {
  chapterId: string;
  chapterTitle: string;
  activeTimeMs: number;
  wrongAttempts: number;
  hintsUsed: number;
  achievementScore: number;
  /** 本章称号 */
  title: string;
  achievements?: SettlementAchievement[];
  cleared: boolean;
}

export interface FinalSettlementView {
  username: string;
  totalTimeMs: number;
  wrongAttempts: number;
  hintsUsed: number;
  achievementScore: number;
  title: string;
  achievements: SettlementAchievement[];
  chapters: ChapterSettlementDetail[];
  source: "local" | "server";
}

/** 单章结算视图（按当前章节 state 重算）。 */
export function buildChapterSettlementView(
  chapterId: string,
  chapterTitle: string,
  chapter: ChapterState,
): ChapterSettlementDetail {
  const summary = summarizeScope([chapter.stats], "chapter");
  return {
    chapterId,
    chapterTitle,
    activeTimeMs: summary.activeTimeMs,
    wrongAttempts: summary.wrongAttempts,
    hintsUsed: summary.hintsUsed,
    achievementScore: summary.achievementScore,
    title: summary.title,
    achievements: summary.achievements,
    cleared: isChapterCleared(chapter),
  };
}

/**
 * 本地全程汇总视图：章节顺序与标题以 /api/chapters 列表为准，
 * 只统计 state 中存在的章节；总用时 = 这些章节 activeTimeMs 之和。
 */
export function buildLocalFullSettlement(
  chapters: ChapterSummary[] | null | undefined,
  state: PlayerState | null | undefined,
  username: string,
): FinalSettlementView {
  const sorted = sortChapters(chapters);
  const present = sorted.filter((summary) => Boolean(state?.chapters?.[summary.id]));
  const statsList = present.map((summary) => state!.chapters[summary.id]!.stats);
  const summary = summarizeScope(statsList, "full");
  const details: ChapterSettlementDetail[] = present.map((item) =>
    buildChapterSettlementView(item.id, item.title, state!.chapters[item.id]!),
  );
  return {
    username,
    totalTimeMs: summary.activeTimeMs,
    wrongAttempts: summary.wrongAttempts,
    hintsUsed: summary.hintsUsed,
    achievementScore: summary.achievementScore,
    title: summary.title,
    achievements: summary.achievements,
    chapters: details,
    source: "local",
  };
}

function isAchievement(value: unknown): value is SettlementAchievement {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.name === "string" &&
    typeof record.description === "string"
  );
}

/**
 * 将后端结算响应规范化为视图：
 * - 章节名以 /api/chapters 标题为准（后端 chapters[] 的 title/chapterTitle 为章节标题）；
 * - 章节称号取 achievementTitle（兼容 settlementTitle；缺失时按同一规则本地计算）。
 */
export function buildFinalViewFromResponse(
  response: SettlementResponse,
  chapters: ChapterSummary[] | null | undefined,
  fallback: FinalSettlementView,
): FinalSettlementView {
  const settlement = response?.settlement;
  if (!settlement) return fallback;
  const titleById = new Map(sortChapters(chapters).map((item) => [item.id, item.title]));
  const localById = new Map(fallback.chapters.map((item) => [item.chapterId, item]));
  const rows = Array.isArray(settlement.chapters) ? settlement.chapters : [];
  const details: ChapterSettlementDetail[] = rows.map((row) => {
    const record = row as unknown as Record<string, unknown>;
    const chapterId = typeof row.chapterId === "string" ? row.chapterId : "";
    const local = localById.get(chapterId);
    const chapterTitle =
      titleById.get(chapterId) ??
      (typeof row.chapterTitle === "string" && row.chapterTitle
        ? row.chapterTitle
        : undefined) ??
      (typeof row.title === "string" && row.title ? row.title : undefined) ??
      local?.chapterTitle ??
      chapterId;
    const wrongAttempts = safeCount(row.wrongAttempts);
    const hintsUsed = safeCount(row.hintsUsed);
    const achievementScore =
      typeof row.achievementScore === "number" && Number.isFinite(row.achievementScore)
        ? row.achievementScore
        : computeScore({ wrong: wrongAttempts, hints: hintsUsed });
    const serverTitle =
      typeof record.achievementTitle === "string" && record.achievementTitle
        ? record.achievementTitle
        : typeof record.settlementTitle === "string" && record.settlementTitle
          ? record.settlementTitle
          : null;
    return {
      chapterId,
      chapterTitle,
      activeTimeMs: safeCount(row.activeTimeMs),
      wrongAttempts,
      hintsUsed,
      achievementScore,
      title: serverTitle ?? computeTitle({ wrong: wrongAttempts, hints: hintsUsed, score: achievementScore }),
      achievements: local?.achievements,
      cleared: true,
    };
  });
  if (details.length === 0) details.push(...fallback.chapters);

  const wrongAttempts = safeCount(settlement.wrongAttempts);
  const hintsUsed = safeCount(settlement.hintsUsed);
  const achievementScore =
    typeof settlement.achievementScore === "number" && Number.isFinite(settlement.achievementScore)
      ? settlement.achievementScore
      : computeScore({ wrong: wrongAttempts, hints: hintsUsed });
  const title =
    typeof settlement.title === "string" && settlement.title
      ? settlement.title
      : computeTitle({ wrong: wrongAttempts, hints: hintsUsed, score: achievementScore });
  const achievements = Array.isArray(settlement.achievements)
    ? settlement.achievements.filter(isAchievement)
    : [];
  return {
    username:
      typeof settlement.username === "string" && settlement.username.trim()
        ? settlement.username
        : fallback.username,
    totalTimeMs:
      typeof settlement.totalTimeMs === "number" && Number.isFinite(settlement.totalTimeMs)
        ? safeCount(settlement.totalTimeMs)
        : fallback.totalTimeMs,
    wrongAttempts,
    hintsUsed,
    achievementScore,
    title,
    achievements: achievements.length > 0 ? achievements : fallback.achievements,
    chapters: details,
    source: "server",
  };
}
