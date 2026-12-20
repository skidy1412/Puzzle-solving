/**
 * 结算/成就纯规则（契约：docs/ARCHITECTURE.md §9.3.1）。
 * 所有阈值/常量集中在此处，前端 lib/settlement.ts 与之一致。
 */
export const SETTLEMENT_RULES = {
  /** 基础成就值 */
  BASE_SCORE: 100,
  /** 每次错误提交扣分 */
  WRONG_PENALTY: 2,
  /** 每次提示扣分 */
  HINT_PENALTY: 1,
  /** “独立思考”称号允许的最大错误次数 */
  INDEPENDENT_MAX_WRONG: 3,
  /** “独立思考”称号允许的最大提示次数 */
  INDEPENDENT_MAX_HINTS: 3,
  /** “福尔摩斯再世”称号最低成就值 */
  SHERLOCK_MIN_SCORE: 70,
  /** 单章速通阈值：20 分钟 */
  SPEEDRUN_CHAPTER_MS: 20 * 60 * 1000,
  /** 全程速通阈值：45 分钟 */
  SPEEDRUN_OVERALL_MS: 45 * 60 * 1000,
} as const;

export type SettlementScope = "chapter" | "overall";

export interface Achievement {
  id: string;
  name: string;
  description: string;
}

export interface AchievementInput {
  wrong: number;
  hints: number;
  timeMs: number;
  scope: SettlementScope;
}

export type SettlementTitle = "零失误" | "独立思考" | "福尔摩斯再世" | "真相追寻者";

/** 统计值规范化：缺失/非法/负数按 0，向下取整 */
export function normalizeStatValue(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

/** 成就值：max(0, 100 - 2 * wrong - 1 * hints)（整数 0–100） */
export function computeScore(wrong: number, hints: number): number {
  const w = normalizeStatValue(wrong);
  const h = normalizeStatValue(hints);
  return Math.max(
    0,
    SETTLEMENT_RULES.BASE_SCORE -
      SETTLEMENT_RULES.WRONG_PENALTY * w -
      SETTLEMENT_RULES.HINT_PENALTY * h,
  );
}

/**
 * 称号（按顺序取第一个命中）：
 * 1. wrong === 0 && hints === 0 → 零失误
 * 2. wrong <= 3 && hints <= 3 → 独立思考
 * 3. score >= 70 → 福尔摩斯再世
 * 4. 其他 → 真相追寻者
 */
export function computeTitle(wrong: number, hints: number, score?: number): SettlementTitle {
  const w = normalizeStatValue(wrong);
  const h = normalizeStatValue(hints);
  const s = typeof score === "number" && Number.isFinite(score) ? score : computeScore(w, h);
  if (w === 0 && h === 0) return "零失误";
  if (w <= SETTLEMENT_RULES.INDEPENDENT_MAX_WRONG && h <= SETTLEMENT_RULES.INDEPENDENT_MAX_HINTS) {
    return "独立思考";
  }
  if (s >= SETTLEMENT_RULES.SHERLOCK_MIN_SCORE) return "福尔摩斯再世";
  return "真相追寻者";
}

/** 成就徽章（按契约顺序：zero-mistake → no-hint → speedrun → truth-seeker） */
export function computeAchievements(input: AchievementInput): Achievement[] {
  const wrong = normalizeStatValue(input.wrong);
  const hints = normalizeStatValue(input.hints);
  const timeMs = normalizeStatValue(input.timeMs);
  const scope: SettlementScope = input.scope;
  const achievements: Achievement[] = [];

  if (wrong === 0) {
    achievements.push({
      id: "zero-mistake",
      name: "零失误",
      description: "全程没有提交过错误答案",
    });
  }
  if (hints === 0) {
    achievements.push({
      id: "no-hint",
      name: "独立通关",
      description: "没有使用任何提示",
    });
  }
  const speedrunLimitMs =
    scope === "chapter" ? SETTLEMENT_RULES.SPEEDRUN_CHAPTER_MS : SETTLEMENT_RULES.SPEEDRUN_OVERALL_MS;
  if (timeMs <= speedrunLimitMs) {
    achievements.push({
      id: "speedrun",
      name: "速战速决",
      description: `用时不超过 ${scope === "chapter" ? 20 : 45} 分钟`,
    });
  }
  // 恒得：完成本章 / 全程通关
  achievements.push({
    id: "truth-seeker",
    name: "真相追寻者",
    description: "完成了本章（全程通关）的调查",
  });

  return achievements;
}
