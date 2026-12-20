import { describe, expect, it } from "vitest";
import type {
  ChapterState,
  ChapterSummary,
  PlayerState,
  SettlementResponse,
} from "../api/types";
import {
  ACHIEVEMENT_IDS,
  CLUE_EMAIL_SENT_FLAG,
  FINAL_SETTLEMENT_SEEN_FLAG,
  SETTLEMENT_RULES,
  SETTLEMENT_TITLES,
  areAllChaptersCleared,
  buildChapterSettlementView,
  buildFinalViewFromResponse,
  buildLocalFullSettlement,
  chapterSettlementSeenFlag,
  computeAchievements,
  computeScore,
  computeTitle,
  isChapterCleared,
  isChapterSettlementSeen,
  isFinalSettlementSeen,
  lastChapterId,
  pendingChapterSettlements,
  summarizeScope,
} from "./settlement";

function makeChapterState(partial: Partial<ChapterState> = {}): ChapterState {
  return {
    unlockedAccounts: [],
    solvedPuzzles: [],
    currentAccountId: null,
    readEmails: [],
    flags: {},
    notes: "",
    stats: { wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 },
    ...partial,
  };
}

const chapters: ChapterSummary[] = [
  { id: "chapter-02", title: "第二章：我在楼下", description: "", order: 2 },
  { id: "chapter-01", title: "第一章：尘封的旧电脑", description: "", order: 1 },
];

function makeState(chapterStates: Record<string, ChapterState>): PlayerState {
  return {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: chapterStates,
  };
}

describe("规则常量集中定义（与契约 9.3.1 一致）", () => {
  it("扣分、称号阈值与速通阈值", () => {
    expect(SETTLEMENT_RULES.scoreBase).toBe(100);
    expect(SETTLEMENT_RULES.wrongPenalty).toBe(2);
    expect(SETTLEMENT_RULES.hintPenalty).toBe(1);
    expect(SETTLEMENT_RULES.independentWrongMax).toBe(3);
    expect(SETTLEMENT_RULES.independentHintsMax).toBe(3);
    expect(SETTLEMENT_RULES.sherlockMinScore).toBe(70);
    expect(SETTLEMENT_RULES.speedrunChapterMs).toBe(20 * 60 * 1000);
    expect(SETTLEMENT_RULES.speedrunFullMs).toBe(45 * 60 * 1000);
  });
});

describe("computeScore", () => {
  it("score = max(0, 100 - 2*wrong - 1*hints)", () => {
    expect(computeScore({ wrong: 0, hints: 0 })).toBe(100);
    expect(computeScore({ wrong: 1, hints: 0 })).toBe(98);
    expect(computeScore({ wrong: 0, hints: 1 })).toBe(99);
    expect(computeScore({ wrong: 10, hints: 15 })).toBe(65);
    expect(computeScore({ wrong: 15, hints: 0 })).toBe(70);
    expect(computeScore({ wrong: 15, hints: 1 })).toBe(69);
    expect(computeScore({ wrong: 50, hints: 0 })).toBe(0);
    expect(computeScore({ wrong: 100, hints: 100 })).toBe(0);
  });

  it("非法/负数/小数按安全规则归一（负数按 0、小数向下取整）", () => {
    expect(computeScore({ wrong: -5, hints: -2 })).toBe(100);
    expect(computeScore({ wrong: 1.9, hints: 2.9 })).toBe(96);
    expect(computeScore({ wrong: Number.NaN, hints: Number.POSITIVE_INFINITY })).toBe(100);
  });
});

describe("computeTitle", () => {
  it("按顺序取第一个命中：零失误 → 独立思考 → 福尔摩斯再世 → 真相追寻者", () => {
    expect(computeTitle({ wrong: 0, hints: 0 })).toBe(SETTLEMENT_TITLES.perfect);
    expect(computeTitle({ wrong: 3, hints: 3 })).toBe(SETTLEMENT_TITLES.independent);
    expect(computeTitle({ wrong: 1, hints: 3 })).toBe(SETTLEMENT_TITLES.independent);
    expect(computeTitle({ wrong: 3, hints: 1 })).toBe(SETTLEMENT_TITLES.independent);
    // 4 次错误 0 提示：score 92 ≥ 70 → 福尔摩斯再世
    expect(computeTitle({ wrong: 4, hints: 0 })).toBe(SETTLEMENT_TITLES.sherlock);
    expect(computeTitle({ wrong: 4, hints: 4 })).toBe(SETTLEMENT_TITLES.sherlock);
    // 边界：score 刚好 70 → 福尔摩斯再世
    expect(computeTitle({ wrong: 15, hints: 0 })).toBe(SETTLEMENT_TITLES.sherlock);
    // score 69 → 真相追寻者
    expect(computeTitle({ wrong: 15, hints: 1 })).toBe(SETTLEMENT_TITLES.seeker);
    expect(computeTitle({ wrong: 20, hints: 0 })).toBe(SETTLEMENT_TITLES.seeker);
    expect(computeTitle({ wrong: 4, hints: 30 })).toBe(SETTLEMENT_TITLES.seeker);
  });

  it("显式传入 score 时以传入值为准", () => {
    expect(computeTitle({ wrong: 4, hints: 0, score: 69 })).toBe(SETTLEMENT_TITLES.seeker);
    expect(computeTitle({ wrong: 3, hints: 3, score: 0 })).toBe(SETTLEMENT_TITLES.independent);
  });
});

describe("computeAchievements", () => {
  it("满分无错误无提示且速通：依次获得四枚徽章（单章 20 分钟边界含等号）", () => {
    const list = computeAchievements({
      wrong: 0,
      hints: 0,
      timeMs: 20 * 60 * 1000,
      scope: "chapter",
    });
    expect(list.map((item) => item.id)).toEqual([
      ACHIEVEMENT_IDS.zeroMistake,
      ACHIEVEMENT_IDS.noHint,
      ACHIEVEMENT_IDS.speedrun,
      ACHIEVEMENT_IDS.truthSeeker,
    ]);
    expect(list).toEqual([
      { id: "zero-mistake", name: "零失误", description: "全程没有提交过错误答案" },
      { id: "no-hint", name: "独立通关", description: "没有使用任何提示" },
      { id: "speedrun", name: "速战速决", description: "用时不超过 20 分钟" },
      { id: "truth-seeker", name: "真相追寻者", description: "完成了本章（全程通关）的调查" },
    ]);
  });

  it("单章速通超过 20 分钟 1 毫秒失去 speedrun；全程阈值 45 分钟（含等号）", () => {
    const chapter = computeAchievements({
      wrong: 1,
      hints: 1,
      timeMs: 20 * 60 * 1000 + 1,
      scope: "chapter",
    });
    expect(chapter.map((item) => item.id)).toEqual([ACHIEVEMENT_IDS.truthSeeker]);

    const fullEdge = computeAchievements({
      wrong: 1,
      hints: 1,
      timeMs: 45 * 60 * 1000,
      scope: "full",
    });
    expect(fullEdge.map((item) => item.id)).toEqual([
      ACHIEVEMENT_IDS.speedrun,
      ACHIEVEMENT_IDS.truthSeeker,
    ]);
    expect(fullEdge[0]?.description).toBe("用时不超过 45 分钟");

    const fullOver = computeAchievements({
      wrong: 1,
      hints: 1,
      timeMs: 45 * 60 * 1000 + 1,
      scope: "full",
    });
    expect(fullOver.map((item) => item.id)).toEqual([ACHIEVEMENT_IDS.truthSeeker]);
  });

  it("单章 20 分钟阈值不适用于全程（全程 30 分钟仍得 speedrun）；全程 45 分钟阈值不适用于单章", () => {
    const chapter30 = computeAchievements({ wrong: 0, hints: 0, timeMs: 30 * 60 * 1000, scope: "chapter" });
    expect(chapter30.map((item) => item.id)).not.toContain(ACHIEVEMENT_IDS.speedrun);

    const full30 = computeAchievements({ wrong: 0, hints: 0, timeMs: 30 * 60 * 1000, scope: "full" });
    expect(full30.map((item) => item.id)).toContain(ACHIEVEMENT_IDS.speedrun);
  });

  it("zero-mistake 仅 wrong===0；no-hint 仅 hints===0；truth-seeker 恒得", () => {
    expect(computeAchievements({ wrong: 1, hints: 0, timeMs: 0, scope: "chapter" }).map((a) => a.id)).toEqual([
      ACHIEVEMENT_IDS.noHint,
      ACHIEVEMENT_IDS.speedrun,
      ACHIEVEMENT_IDS.truthSeeker,
    ]);
    expect(computeAchievements({ wrong: 0, hints: 1, timeMs: 0, scope: "chapter" }).map((a) => a.id)).toEqual([
      ACHIEVEMENT_IDS.zeroMistake,
      ACHIEVEMENT_IDS.speedrun,
      ACHIEVEMENT_IDS.truthSeeker,
    ]);
    expect(
      computeAchievements({ wrong: 5, hints: 5, timeMs: 99 * 60 * 1000, scope: "full" }).map((a) => a.id),
    ).toEqual([ACHIEVEMENT_IDS.truthSeeker]);
  });
});

describe("summarizeScope", () => {
  it("汇总多章统计并计算 score/title/achievements", () => {
    const summary = summarizeScope(
      [
        { wrongAttempts: 1, hintsUsed: 1, activeTimeMs: 10 * 60 * 1000 },
        { wrongAttempts: 2, hintsUsed: 0, activeTimeMs: 20 * 60 * 1000 },
      ],
      "full",
    );
    expect(summary.wrongAttempts).toBe(3);
    expect(summary.hintsUsed).toBe(1);
    expect(summary.activeTimeMs).toBe(30 * 60 * 1000);
    expect(summary.achievementScore).toBe(100 - 6 - 1);
    expect(summary.title).toBe("独立思考");
    expect(summary.achievements.map((a) => a.id)).toEqual([
      "speedrun",
      "truth-seeker",
    ]);
  });

  it("缺失/脏数据按 0；单章 scope 使用 20 分钟速通阈值", () => {
    const summary = summarizeScope(
      [undefined, null, { wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 20 * 60 * 1000 }],
      "chapter",
    );
    expect(summary).toMatchObject({
      wrongAttempts: 0,
      hintsUsed: 0,
      activeTimeMs: 20 * 60 * 1000,
      achievementScore: 100,
      title: "零失误",
    });
    expect(summary.achievements.find((a) => a.id === "speedrun")?.description).toBe("用时不超过 20 分钟");

    const full = summarizeScope([{ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 20 * 60 * 1000 }], "full");
    expect(full.achievements.find((a) => a.id === "speedrun")?.description).toBe("用时不超过 45 分钟");
  });
});

describe("结算触发判定（契约 9.3.2）", () => {
  it("章节通关判定：flags.clueEmailSent === true", () => {
    expect(isChapterCleared(makeChapterState({ flags: { [CLUE_EMAIL_SENT_FLAG]: true } }))).toBe(true);
    expect(isChapterCleared(makeChapterState({ flags: { clueEmailSent: false } }))).toBe(false);
    expect(isChapterCleared(makeChapterState({ flags: { clueEmailSent: "true" } }))).toBe(false);
    expect(isChapterCleared(undefined)).toBe(false);
  });

  it("pendingChapterSettlements 按章节 order 升序，跳过未通关/已看/state 中不存在的章节", () => {
    const state = makeState({
      "chapter-01": makeChapterState({ flags: { clueEmailSent: true } }),
      "chapter-02": makeChapterState({ flags: { clueEmailSent: true } }),
      "chapter-03": makeChapterState({ flags: { clueEmailSent: true } }),
    });
    const list = [
      ...chapters,
      { id: "chapter-03", title: "第三章", description: "", order: 3 },
      { id: "chapter-04", title: "第四章", description: "", order: 4 },
    ];
    expect(pendingChapterSettlements(list, state).map((c) => c.id)).toEqual([
      "chapter-01",
      "chapter-02",
      "chapter-03",
    ]);

    state.chapters["chapter-01"]!.flags[chapterSettlementSeenFlag("chapter-01")] = true;
    expect(pendingChapterSettlements(list, state).map((c) => c.id)).toEqual(["chapter-02", "chapter-03"]);

    // chapter-04 不在 state 中：不算通关/待展示
    expect(areAllChaptersCleared(list, state)).toBe(false);
    expect(lastChapterId(list)).toBe("chapter-04");
  });

  it("areAllChaptersCleared：全部章节存在且 clueEmailSent === true；空列表不算全通", () => {
    const onlyCh1 = makeState({
      "chapter-01": makeChapterState({ flags: { clueEmailSent: true } }),
    });
    expect(areAllChaptersCleared(chapters, onlyCh1)).toBe(false);

    const both = makeState({
      "chapter-01": makeChapterState({ flags: { clueEmailSent: true } }),
      "chapter-02": makeChapterState({ flags: { clueEmailSent: true } }),
    });
    expect(areAllChaptersCleared(chapters, both)).toBe(true);
    expect(areAllChaptersCleared([], both)).toBe(false);
    expect(areAllChaptersCleared(chapters, null)).toBe(false);

    both.chapters["chapter-02"]!.flags.clueEmailSent = false;
    expect(areAllChaptersCleared(chapters, both)).toBe(false);
  });

  it("isFinalSettlementSeen：判断最终章节（或任意章节）flags.finalSettlementSeen === true", () => {
    const state = makeState({
      "chapter-01": makeChapterState({ flags: { clueEmailSent: true } }),
      "chapter-02": makeChapterState({ flags: { clueEmailSent: true } }),
    });
    expect(isFinalSettlementSeen(chapters, state)).toBe(false);
    state.chapters["chapter-02"]!.flags[FINAL_SETTLEMENT_SEEN_FLAG] = true;
    expect(isFinalSettlementSeen(chapters, state)).toBe(true);
    expect(lastChapterId(chapters)).toBe("chapter-02");
    state.chapters["chapter-02"]!.flags[FINAL_SETTLEMENT_SEEN_FLAG] = false;
    state.chapters["chapter-01"]!.flags[FINAL_SETTLEMENT_SEEN_FLAG] = true;
    expect(isFinalSettlementSeen(chapters, state)).toBe(true);
  });

  it("isChapterSettlementSeen 使用固定前缀键名 settlementSeen:<chapterId>", () => {
    expect(chapterSettlementSeenFlag("chapter-02")).toBe("settlementSeen:chapter-02");
    const chapter = makeChapterState({ flags: { "settlementSeen:chapter-02": true } });
    expect(isChapterSettlementSeen(chapter, "chapter-02")).toBe(true);
    expect(isChapterSettlementSeen(chapter, "chapter-01")).toBe(false);
  });
});

describe("本地结算视图", () => {
  it("buildChapterSettlementView 按单章 stats 重算", () => {
    const chapter = makeChapterState({
      flags: { clueEmailSent: true },
      stats: { wrongAttempts: 2, hintsUsed: 1, activeTimeMs: 5 * 60 * 1000 },
    });
    const view = buildChapterSettlementView("chapter-01", "第一章", chapter);
    expect(view).toMatchObject({
      chapterId: "chapter-01",
      chapterTitle: "第一章",
      activeTimeMs: 5 * 60 * 1000,
      wrongAttempts: 2,
      hintsUsed: 1,
      achievementScore: 95,
      title: "独立思考",
      cleared: true,
    });
    expect(view.achievements?.map((a) => a.id)).toEqual(["speedrun", "truth-seeker"]);
  });

  it("buildLocalFullSettlement 以章节列表顺序与标题为准，只统计 state 中存在的章节", () => {
    const state = makeState({
      "chapter-01": makeChapterState({
        flags: { clueEmailSent: true },
        stats: { wrongAttempts: 1, hintsUsed: 0, activeTimeMs: 25 * 60 * 1000 },
      }),
      "chapter-02": makeChapterState({
        flags: { clueEmailSent: true },
        stats: { wrongAttempts: 2, hintsUsed: 1, activeTimeMs: 20 * 60 * 1000 },
      }),
      "chapter-99": makeChapterState({
        flags: { clueEmailSent: true },
        stats: { wrongAttempts: 99, hintsUsed: 99, activeTimeMs: 99 * 60 * 1000 },
      }),
    });
    const view = buildLocalFullSettlement(chapters, state, "Alice");
    expect(view.source).toBe("local");
    expect(view.username).toBe("Alice");
    expect(view.totalTimeMs).toBe(45 * 60 * 1000);
    expect(view.wrongAttempts).toBe(3);
    expect(view.hintsUsed).toBe(1);
    expect(view.achievementScore).toBe(93);
    expect(view.title).toBe("独立思考");
    expect(view.chapters.map((c) => c.chapterId)).toEqual(["chapter-01", "chapter-02"]);
    expect(view.chapters.map((c) => c.chapterTitle)).toEqual(["第一章：尘封的旧电脑", "第二章：我在楼下"]);
    expect(view.chapters[0]?.title).toBe("独立思考");
    expect(view.achievements.map((a) => a.id)).toEqual(["speedrun", "truth-seeker"]);
    expect(view.chapters.every((c) => c.cleared)).toBe(true);
  });

  it("buildLocalFullSettlement 标出未通关章节；无 state 时安全返回空汇总", () => {
    const state = makeState({
      "chapter-01": makeChapterState({
        flags: { clueEmailSent: true },
        stats: { wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 1000 },
      }),
      "chapter-02": makeChapterState({ flags: {}, stats: { wrongAttempts: 1, hintsUsed: 0, activeTimeMs: 1000 } }),
    });
    const view = buildLocalFullSettlement(chapters, state, "匿名玩家");
    expect(view.chapters.map((c) => c.cleared)).toEqual([true, false]);
    expect(view.wrongAttempts).toBe(1);
    expect(view.totalTimeMs).toBe(2000);

    const empty = buildLocalFullSettlement(chapters, null, "匿名玩家");
    expect(empty.totalTimeMs).toBe(0);
    expect(empty.wrongAttempts).toBe(0);
    expect(empty.chapters).toEqual([]);
  });
});

describe("buildFinalViewFromResponse（后端字段：title/chapterTitle/achievementTitle）", () => {
  const fallback = buildLocalFullSettlement(
    chapters,
    makeState({
      "chapter-01": makeChapterState({
        flags: { clueEmailSent: true },
        stats: { wrongAttempts: 1, hintsUsed: 0, activeTimeMs: 25 * 60 * 1000 },
      }),
      "chapter-02": makeChapterState({
        flags: { clueEmailSent: true },
        stats: { wrongAttempts: 2, hintsUsed: 1, activeTimeMs: 20 * 60 * 1000 },
      }),
    }),
    "Alice",
  );

  it("章节名用 title/chapterTitle，称号用 achievementTitle；顶层 title 为称号；缺字段按规则兜底", () => {
    const response: SettlementResponse = {
      settlement: {
        username: "Alice",
        totalTimeMs: 45 * 60 * 1000,
        wrongAttempts: 3,
        hintsUsed: 1,
        achievementScore: 93,
        title: "独立思考",
        achievements: [{ id: "speedrun", name: "速战速决", description: "用时不超过 45 分钟" }],
        chapters: [
          {
            chapterId: "chapter-01",
            title: "第一章：尘封的旧电脑",
            chapterTitle: "第一章：尘封的旧电脑",
            achievementTitle: "福尔摩斯再世",
            activeTimeMs: 25 * 60 * 1000,
            wrongAttempts: 1,
            hintsUsed: 0,
            achievementScore: 98,
          },
          {
            chapterId: "chapter-02",
            title: "第二章：我在楼下",
            chapterTitle: "第二章：我在楼下",
            achievementTitle: "独立思考",
            activeTimeMs: 20 * 60 * 1000,
            wrongAttempts: 2,
            hintsUsed: 1,
            achievementScore: 95,
          },
        ],
        finalizedAt: "2026-12-20T10:00:00.000Z",
      },
      leaderboards: { time: [], achievement: [], mistakes: [] },
    };

    const view = buildFinalViewFromResponse(response, chapters, fallback);
    expect(view.source).toBe("server");
    expect(view.username).toBe("Alice");
    expect(view.title).toBe("独立思考");
    expect(view.chapters.map((c) => c.chapterTitle)).toEqual(["第一章：尘封的旧电脑", "第二章：我在楼下"]);
    expect(view.chapters.map((c) => c.title)).toEqual(["福尔摩斯再世", "独立思考"]);
    expect(view.achievements).toEqual(response.settlement.achievements);
    expect(view.chapters[0]?.achievements).toBeDefined();
  });

  it("章节列表缺标题时回退到响应 chapterTitle/title；缺 achievementTitle 时本地按规则计算", () => {
    const response: SettlementResponse = {
      settlement: {
        username: "",
        totalTimeMs: 60000,
        wrongAttempts: 0,
        hintsUsed: 0,
        achievementScore: 100,
        title: "",
        achievements: [],
        chapters: [
          {
            chapterId: "chapter-01",
            chapterTitle: "第一章回退标题",
            activeTimeMs: 60000,
            wrongAttempts: 0,
            hintsUsed: 0,
            achievementScore: 100,
          },
        ],
        finalizedAt: "2026-12-20T10:00:00.000Z",
      },
      leaderboards: { time: [], achievement: [], mistakes: [] },
    };
    const view = buildFinalViewFromResponse(response, [], fallback);
    expect(view.username).toBe("Alice");
    expect(view.title).toBe("零失误");
    expect(view.chapters[0]).toMatchObject({
      chapterId: "chapter-01",
      chapterTitle: "第一章回退标题",
      title: "零失误",
      cleared: true,
    });
    expect(view.achievements).toEqual(fallback.achievements);
  });
});
