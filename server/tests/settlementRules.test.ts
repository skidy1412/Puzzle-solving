import { describe, expect, it } from "vitest";
import {
  SETTLEMENT_RULES,
  computeAchievements,
  computeScore,
  computeTitle,
  normalizeStatValue,
} from "../src/services/settlementRules.js";

const MIN = 60 * 1000;

describe("normalizeStatValue", () => {
  it("非数字/NaN/Infinity/负数按 0，小数向下取整", () => {
    expect(normalizeStatValue(undefined)).toBe(0);
    expect(normalizeStatValue(null)).toBe(0);
    expect(normalizeStatValue("12")).toBe(0);
    expect(normalizeStatValue(Number.NaN)).toBe(0);
    expect(normalizeStatValue(Number.POSITIVE_INFINITY)).toBe(0);
    expect(normalizeStatValue(-5)).toBe(0);
    expect(normalizeStatValue(0)).toBe(0);
    expect(normalizeStatValue(12.9)).toBe(12);
    expect(normalizeStatValue(7)).toBe(7);
  });
});

describe("computeScore", () => {
  it("score = max(0, 100 - 2*wrong - 1*hints)", () => {
    expect(computeScore(0, 0)).toBe(100);
    expect(computeScore(1, 0)).toBe(98);
    expect(computeScore(0, 1)).toBe(99);
    expect(computeScore(3, 3)).toBe(91);
    expect(computeScore(10, 10)).toBe(70);
    expect(computeScore(11, 9)).toBe(69);
    expect(computeScore(50, 0)).toBe(0);
    expect(computeScore(60, 0)).toBe(0);
    expect(computeScore(0, 100)).toBe(0);
    expect(computeScore(200, 200)).toBe(0);
  });

  it("非法/负数/小数统计按规范化值计算", () => {
    expect(computeScore(-3, -3)).toBe(100);
    expect(computeScore(2.9, 1.9)).toBe(95);
    expect(computeScore(Number.NaN, 0)).toBe(100);
  });

  it("常量与契约一致", () => {
    expect(SETTLEMENT_RULES.BASE_SCORE).toBe(100);
    expect(SETTLEMENT_RULES.WRONG_PENALTY).toBe(2);
    expect(SETTLEMENT_RULES.HINT_PENALTY).toBe(1);
    expect(SETTLEMENT_RULES.SPEEDRUN_CHAPTER_MS).toBe(20 * MIN);
    expect(SETTLEMENT_RULES.SPEEDRUN_OVERALL_MS).toBe(45 * MIN);
  });
});

describe("computeTitle", () => {
  it("按顺序取第一个命中", () => {
    expect(computeTitle(0, 0)).toBe("零失误");
    expect(computeTitle(1, 0)).toBe("独立思考");
    expect(computeTitle(0, 1)).toBe("独立思考");
    expect(computeTitle(3, 0)).toBe("独立思考");
    expect(computeTitle(3, 3)).toBe("独立思考");
    expect(computeTitle(4, 0)).toBe("福尔摩斯再世"); // 4 > 3 → 第三档
    expect(computeTitle(0, 4)).toBe("福尔摩斯再世");
    expect(computeTitle(4, 4)).toBe("福尔摩斯再世");
  });

  it("score = 70 边界属于福尔摩斯再世，69 属于真相追寻者", () => {
    expect(computeScore(10, 10)).toBe(70);
    expect(computeTitle(10, 10)).toBe("福尔摩斯再世");
    expect(computeTitle(10, 10, 70)).toBe("福尔摩斯再世");
    expect(computeScore(11, 9)).toBe(69);
    expect(computeTitle(11, 9)).toBe("真相追寻者");
    expect(computeTitle(11, 9, 69)).toBe("真相追寻者");
    expect(computeTitle(20, 30)).toBe("真相追寻者");
  });

  it("显式传入 score 时按其判断（与 computeScore 结果口径一致）", () => {
    expect(computeTitle(5, 0, 70)).toBe("福尔摩斯再世");
    expect(computeTitle(5, 0, 69)).toBe("真相追寻者");
    // 前两档优先于 score
    expect(computeTitle(0, 0, 0)).toBe("零失误");
    expect(computeTitle(3, 3, 0)).toBe("独立思考");
  });

  it("边界 wrong: 0/1/3/4 与 hints: 0/1/3/4", () => {
    for (const wrong of [0, 1, 3, 4]) {
      for (const hints of [0, 1, 3, 4]) {
        const score = computeScore(wrong, hints);
        const expected =
          wrong === 0 && hints === 0
            ? "零失误"
            : wrong <= 3 && hints <= 3
              ? "独立思考"
              : score >= 70
                ? "福尔摩斯再世"
                : "真相追寻者";
        expect(computeTitle(wrong, hints, score)).toBe(expected);
      }
    }
  });
});

describe("computeAchievements", () => {
  it("零失误零提示且在时限内：按契约顺序返回四枚徽章（章节）", () => {
    const achievements = computeAchievements({
      wrong: 0,
      hints: 0,
      timeMs: 20 * MIN,
      scope: "chapter",
    });
    expect(achievements.map((a) => a.id)).toEqual([
      "zero-mistake",
      "no-hint",
      "speedrun",
      "truth-seeker",
    ]);
    expect(achievements[0]).toEqual({
      id: "zero-mistake",
      name: "零失误",
      description: "全程没有提交过错误答案",
    });
    expect(achievements[1]).toEqual({
      id: "no-hint",
      name: "独立通关",
      description: "没有使用任何提示",
    });
    expect(achievements[2]).toEqual({
      id: "speedrun",
      name: "速战速决",
      description: "用时不超过 20 分钟",
    });
    expect(achievements[3]).toEqual({
      id: "truth-seeker",
      name: "真相追寻者",
      description: "完成了本章（全程通关）的调查",
    });
  });

  it("章节速通 20 分钟边界：恰好 20 分钟得，多 1ms 不得", () => {
    const atLimit = computeAchievements({ wrong: 1, hints: 1, timeMs: 20 * MIN, scope: "chapter" });
    expect(atLimit.map((a) => a.id)).toEqual(["speedrun", "truth-seeker"]);
    const over = computeAchievements({
      wrong: 1,
      hints: 1,
      timeMs: 20 * MIN + 1,
      scope: "chapter",
    });
    expect(over.map((a) => a.id)).toEqual(["truth-seeker"]);
  });

  it("全程速通 45 分钟边界：恰好 45 分钟得，多 1ms 不得，描述写 45 分钟", () => {
    const atLimit = computeAchievements({ wrong: 2, hints: 3, timeMs: 45 * MIN, scope: "overall" });
    expect(atLimit.map((a) => a.id)).toEqual(["speedrun", "truth-seeker"]);
    expect(atLimit[0].description).toBe("用时不超过 45 分钟");
    const over = computeAchievements({
      wrong: 2,
      hints: 3,
      timeMs: 45 * MIN + 1,
      scope: "overall",
    });
    expect(over.map((a) => a.id)).toEqual(["truth-seeker"]);
  });

  it("truth-seeker 恒得（即使错误/提示很多且超时）", () => {
    const achievements = computeAchievements({
      wrong: 100,
      hints: 100,
      timeMs: 999 * MIN,
      scope: "overall",
    });
    expect(achievements.map((a) => a.id)).toEqual(["truth-seeker"]);
  });

  it("wrong/hints 是否为 0 分别控制 zero-mistake / no-hint", () => {
    const onlyWrong = computeAchievements({
      wrong: 1,
      hints: 0,
      timeMs: 30 * MIN,
      scope: "chapter",
    });
    expect(onlyWrong.map((a) => a.id)).toEqual(["no-hint", "truth-seeker"]);

    const onlyHints = computeAchievements({
      wrong: 0,
      hints: 1,
      timeMs: 30 * MIN,
      scope: "chapter",
    });
    expect(onlyHints.map((a) => a.id)).toEqual(["zero-mistake", "truth-seeker"]);
  });

  it("非法统计值按 0 处理", () => {
    const achievements = computeAchievements({
      wrong: Number.NaN,
      hints: -2,
      timeMs: -100,
      scope: "chapter",
    });
    expect(achievements.map((a) => a.id)).toEqual([
      "zero-mistake",
      "no-hint",
      "speedrun",
      "truth-seeker",
    ]);
  });
});
