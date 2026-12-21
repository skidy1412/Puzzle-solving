import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChapterState, Hint } from "../api/types";
import {
  CH3_ANSWER_REFUSALS,
  CH3_CHAIN_KEY,
  CH3_CHAIN_LINE,
  CH3_CROSS_CHAPTER_KEY,
  CH3_CROSS_CHAPTER_LINE,
  CH3_DIFF_KEY,
  CH3_DIFF_LINE,
  CH3_ENTER_KEY,
  CH3_ENTER_LINE,
  CH3_FALLBACK_LINES,
  CH3_FORGERY_KEY,
  CH3_FORGERY_LINE,
  CH3_GREETING_LINES,
  CH3_LORE,
  CH3_LOGIN_FAIL_KEY,
  CH3_LOGIN_FAIL_LINE,
  CH3_NO_HINT_TEXT,
  CH3_PIVOT_KEY,
  CH3_PIVOT_LINE,
  CH3_SESSION_KEY,
  CH3_SESSION_LINE,
  CH3_STAGE_ORDER,
  CH3_SUBMITTED_KEY,
  CH3_SUBMITTED_LINE,
  CH3_VSS_FAIL_KEY,
  CH3_VSS_FAIL_LINE,
  buildCh3GreetingText,
  buildCh3StageGuidance,
  deriveCh3Stage,
  hasCh3EstablishedProgress,
  hasCh3ProgressActivity,
  hasCrossChapterBoth,
  isChapter03Progress,
  readCh3Thresholds,
  readLoginFailCount,
  readVssFailCount,
} from "./chapter03";
import { buildGreetingText, handleFreeInput, handleQuickAction } from "./engine";
import { chooseNextHint, getActiveHints, isHintPending } from "./hints";
import { WALKTHROUGH_HINT_LINES, pickWalkthroughHint, shouldAppendWalkthroughHint } from "./persona";
import {
  createProactiveTracker,
  evaluateProactive,
  type ProactiveOptions,
  type ProactiveTracker,
} from "./proactive";
import {
  buildLlmContext,
  buildStageGuidance,
  deriveStage,
  readCrossChapterSignals,
  toAgentProgress,
} from "./progress";
import {
  AGENT_HEARD_STORAGE_KEY,
  loadPersistedAgentKeys,
  resetAgentSession,
  setAgentSessionTracker,
} from "./session";
import type { AgentProgress } from "./types";

// 测试用“答案”占位（真实答案不得出现在 agent 代码/测试中；拆分写法避免明文）
const FORBIDDEN_ANSWERS: string[] = [
  ["980", "604"].join(""),
  ["2002", "0902"].join(""),
  ["2002", "-09-", "02"].join(""),
  ["north", "bridge"].join(""),
  ["2003", "1017"].join(""),
  ["2003", "-10-", "17"].join(""),
  ["2003", "1114"].join(""),
  ["2003", "-11-", "14"].join(""),
  ["2003", "1022"].join(""),
  ["2003", "-10-", "22"].join(""),
  ["2003", "1018"].join(""),
  ["2003", "-10-", "18"].join(""),
  ["02", "03"].join(""),
  ["filter", "_v09"].join(""),
];
const REVEAL_WORDS = /周工|周一|卧底|国安|间谍|特工/;
const RED_LINE_WORDS = /致敬|英雄|奉献|不会被忘记|国家不会忘记|旗帜|宣誓|敬礼|蜡烛|纪念碑|抓了|判了|牺牲了|记住她|不要忘记/;

function assertSafeCh3(text: string, label: string): void {
  expect(text.trim().length, label).toBeGreaterThan(0);
  expect(text, label).not.toMatch(REVEAL_WORDS);
  expect(text, label).not.toMatch(RED_LINE_WORDS);
  expect(text.toLowerCase(), label).not.toContain("claude");
  for (const fragment of FORBIDDEN_ANSWERS) {
    expect(text.toLowerCase(), `${label} 不应包含 ${fragment}`).not.toContain(fragment.toLowerCase());
  }
}

const DEFAULT_CROSS = { commitForgedFound: false, ghostEntryFound: false };

function ch3Progress(
  flags: Record<string, unknown> = {},
  patch: Partial<AgentProgress> = {},
): AgentProgress {
  return {
    chapterId: "chapter-03",
    currentAccountId: null,
    unlockedAccounts: [],
    solvedPuzzles: [],
    readEmails: [],
    flags,
    hintLevels: {},
    wrongAttempts: 0,
    hintsUsed: 0,
    crossChapter: { ...DEFAULT_CROSS },
    ...patch,
  };
}

function ch1Progress(flags: Record<string, unknown> = {}): AgentProgress {
  return {
    chapterId: "chapter-01",
    currentAccountId: "guest",
    unlockedAccounts: ["guest"],
    solvedPuzzles: [],
    readEmails: [],
    flags,
    hintLevels: {},
    wrongAttempts: 0,
    hintsUsed: 0,
  };
}

function ch2Progress(flags: Record<string, unknown> = {}): AgentProgress {
  return {
    chapterId: "chapter-02",
    currentAccountId: "zhouyi",
    unlockedAccounts: ["zhouyi"],
    solvedPuzzles: [],
    readEmails: [],
    flags,
    hintLevels: {},
    wrongAttempts: 0,
    hintsUsed: 0,
  };
}

function chapterState(flags: Record<string, unknown> = {}): ChapterState {
  return {
    unlockedAccounts: ["guest"],
    solvedPuzzles: [],
    currentAccountId: "guest",
    readEmails: [],
    flags,
    notes: "",
    stats: { wrongAttempts: 0, hintsUsed: 0 },
  };
}

const CH3_HINTS: Hint[] = [
  { id: "hint-owner-password", title: "第一章占位提示", steps: ["第一步", "第二步", "第三步"] },
  { id: "hint-recycle", title: "第二章占位提示", steps: ["第一步", "第二步", "第三步"] },
];

function triggerKeys(result: { messages: Array<{ key: string }> }): string[] {
  return result.messages.map((message) => message.key);
}

function advance(
  tracker: ProactiveTracker,
  flags: Record<string, unknown>,
  now: number,
  options: ProactiveOptions = {},
  patch: Partial<AgentProgress> = {},
): { result: ReturnType<typeof evaluateProactive>; tracker: ProactiveTracker } {
  const result = evaluateProactive(ch3Progress(flags, patch), tracker, { now, ...options });
  return { result, tracker: result.tracker };
}

afterEach(() => {
  vi.restoreAllMocks();
  resetAgentSession();
});

describe("第三章章节识别 / 阶段 / 跨章只读", () => {
  it("isChapter03Progress 只匹配 chapter-03；deriveStage 走第三章阶段", () => {
    expect(isChapter03Progress(ch3Progress())).toBe(true);
    expect(isChapter03Progress(ch1Progress())).toBe(false);
    expect(isChapter03Progress(ch2Progress())).toBe(false);

    expect(deriveStage(ch3Progress())).toBe("ch3-login");
    expect(deriveCh3Stage(ch3Progress())).toBe("ch3-login");
    expect(deriveStage(ch3Progress({ chenLoggedIn: true }))).toBe("ch3-explore");
    expect(deriveStage(ch3Progress({ chenLoggedIn: true, sessionOpened: true }))).toBe("ch3-audit");
    expect(deriveStage(ch3Progress({ chenLoggedIn: true, forgeryFound: true }))).toBe("ch3-audit");
    expect(deriveStage(ch3Progress({ chenLoggedIn: true, chainBuilt: true }))).toBe("ch3-bridge");
    expect(deriveStage(ch3Progress({ chenLoggedIn: true, submitted: true }))).toBe("ch3-ending");
    expect(
      deriveStage(ch3Progress({ chenLoggedIn: true, submitted: true, endingSeen: true })),
    ).toBe("ch3-complete");
    expect(CH3_STAGE_ORDER).toEqual([
      "ch3-login",
      "ch3-explore",
      "ch3-audit",
      "ch3-bridge",
      "ch3-ending",
      "ch3-complete",
    ]);
    expect(buildCh3GreetingText(ch3Progress())).toBe("……");
    expect(buildCh3GreetingText(ch3Progress({ chenLoggedIn: true }))).toBe(CH3_ENTER_LINE);
    expect(buildGreetingText(ch3Progress({ chenLoggedIn: true }))).toBe(CH3_ENTER_LINE);
  });

  it("每个第三章阶段都给出指引，且不误用第一章/第二章指引", () => {
    const stages: Array<[Ch3StageLike, Record<string, unknown>]> = [
      ["ch3-login", {}],
      ["ch3-explore", { chenLoggedIn: true }],
      ["ch3-audit", { chenLoggedIn: true, filterDiffed: true }],
      ["ch3-bridge", { chenLoggedIn: true, chainBuilt: true }],
      ["ch3-ending", { chenLoggedIn: true, submitted: true }],
      ["ch3-complete", { chenLoggedIn: true, submitted: true, endingSeen: true }],
    ];
    for (const [stage, flags] of stages) {
      expect(deriveStage(ch3Progress(flags)), stage).toBe(stage);
      const guidance = buildCh3StageGuidance(ch3Progress(flags));
      expect(guidance, stage).toBe(buildStageGuidance(ch3Progress(flags)));
      expect(guidance, stage).not.toContain("访客桌面");
      expect(guidance, stage).not.toContain("回收站");
      expect(guidance, stage).not.toContain("给点提示");
      assertSafeCh3(guidance, `guidance:${stage}`);
    }
  });

  it("toAgentProgress 只读补充跨章布尔信号；不修改传入的 chapters；第一/二章快照不带该字段", () => {
    const chapters: Record<string, ChapterState> = {
      "chapter-01": chapterState({ commitForgedFound: true }),
      "chapter-02": chapterState({ ghostEntryFound: true }),
      "chapter-03": chapterState({ chenLoggedIn: true }),
    };
    const before = JSON.stringify(chapters);
    const snapshot = toAgentProgress("chapter-03", chapters["chapter-03"], chapters);
    expect(snapshot.crossChapter).toEqual({ commitForgedFound: true, ghostEntryFound: true });
    expect(snapshot.flags).toEqual({ chenLoggedIn: true });
    expect(Object.keys(snapshot.flags)).not.toContain("commitForgedFound");
    expect(JSON.stringify(chapters)).toBe(before);

    const ch1Snapshot = toAgentProgress("chapter-01", chapters["chapter-01"], chapters);
    expect(ch1Snapshot).not.toHaveProperty("crossChapter");
    const ch2Snapshot = toAgentProgress("chapter-02", chapters["chapter-02"], chapters);
    expect(ch2Snapshot).not.toHaveProperty("crossChapter");

    // 缺章 / 非严格 true 均按 false（跨章只读 flags，不读 solvedPuzzles 兜底）
    expect(readCrossChapterSignals(undefined)).toEqual(DEFAULT_CROSS);
    expect(readCrossChapterSignals({})).toEqual(DEFAULT_CROSS);
    expect(
      readCrossChapterSignals({
        "chapter-01": chapterState({ commitForgedFound: "true" }),
        "chapter-02": chapterState({ ghostEntryFound: 1 }),
      }),
    ).toEqual(DEFAULT_CROSS);
    const solvedOnly: Record<string, ChapterState> = {
      "chapter-01": {
        ...chapterState({}),
        solvedPuzzles: ["pz-commit-forge"],
      },
      "chapter-02": {
        ...chapterState({}),
        solvedPuzzles: ["pz2-ghost-entry"],
      },
    };
    const solvedSnapshot = toAgentProgress("chapter-03", chapterState({}), solvedOnly);
    expect(solvedSnapshot.crossChapter).toEqual(DEFAULT_CROSS);
    expect(hasCrossChapterBoth(solvedSnapshot)).toBe(false);
    expect(hasCrossChapterBoth(snapshot)).toBe(true);
    // 未提供 chapters 时默认 false
    const noChapters = toAgentProgress("chapter-03", chapterState({ chenLoggedIn: true }));
    expect(noChapters.crossChapter).toEqual(DEFAULT_CROSS);
  });

  it("LLM 上下文白名单仍为 6 字段，不包含跨章数据/其他 flags", () => {
    const progress = ch3Progress(
      { chenLoggedIn: true, pivotFound: true, loginFailCount: 5 },
      {
        solvedPuzzles: ["pz3-boot"],
        hintLevels: {},
        wrongAttempts: 5,
        hintsUsed: 0,
        crossChapter: { commitForgedFound: true, ghostEntryFound: true },
      },
    );
    const context = buildLlmContext(progress);
    expect(Object.keys(context).sort()).toEqual([
      "chapterId",
      "hintLevels",
      "hintsUsed",
      "solvedPuzzles",
      "stage",
      "wrongAttempts",
    ]);
    expect(context.chapterId).toBe("chapter-03");
    expect(context.stage).toBe("ch3-audit");
    const json = JSON.stringify(context);
    expect(json).not.toContain("crossChapter");
    expect(json).not.toContain("commitForgedFound");
    expect(json).not.toContain("ghostEntryFound");
    expect(json).not.toContain("loginFailCount");
    expect(json).not.toContain("flags");
  });

  it("readCh3Thresholds：缺省 5/3 + 默认文案，可被 content 的阈值与 failHintText 覆盖", () => {
    const defaults = {
      loginFailThreshold: 5,
      vssFailThreshold: 3,
      loginFailText: CH3_LOGIN_FAIL_LINE,
      vssFailText: CH3_VSS_FAIL_LINE,
    };
    expect(readCh3Thresholds(undefined)).toEqual(defaults);
    expect(readCh3Thresholds({})).toEqual(defaults);
    expect(
      readCh3Thresholds({
        login: { maxFailuresHint: 4, failHintText: "登录失败文案（内容配置）" },
        vss: { failHintThreshold: 2, failHintText: "VSS 失败文案（内容配置）" },
      }),
    ).toEqual({
      loginFailThreshold: 4,
      vssFailThreshold: 2,
      loginFailText: "登录失败文案（内容配置）",
      vssFailText: "VSS 失败文案（内容配置）",
    });
    expect(
      readCh3Thresholds({
        login: { maxFailuresHint: 0, failHintText: "" },
        vss: { failHintThreshold: "3", failHintText: "   " },
      }),
    ).toEqual(defaults);
    expect(
      readCh3Thresholds({
        login: { maxFailuresHint: 7.9 },
        vss: { failHintThreshold: 1 },
      }),
    ).toEqual({
      loginFailThreshold: 7,
      vssFailThreshold: 1,
      loginFailText: CH3_LOGIN_FAIL_LINE,
      vssFailText: CH3_VSS_FAIL_LINE,
    });
    expect(readLoginFailCount(ch3Progress({ loginFailCount: "5" }))).toBe(5);
    expect(readVssFailCount(ch3Progress({ vssFailCount: -2 }))).toBe(0);
    // hasCh3ProgressActivity 识别失败计数与关键 flag
    expect(hasCh3ProgressActivity(ch3Progress())).toBe(false);
    expect(hasCh3ProgressActivity(ch3Progress({ loginFailCount: 1 }))).toBe(true);
    expect(hasCh3ProgressActivity(ch3Progress({ vssFailCount: 1 }))).toBe(true);
    expect(hasCh3ProgressActivity(ch3Progress({ chenLoggedIn: true }))).toBe(true);
  });

  it("hasCh3EstablishedProgress：仅 chenLoggedIn / 失败计数 / wrongAttempts 不算已有进度；关键 flag / pz3-* 算", () => {
    // 不算已有进度（允许首次评估正常说 enter / login-fail）
    expect(hasCh3EstablishedProgress(ch3Progress())).toBe(false);
    expect(hasCh3EstablishedProgress(ch3Progress({ chenLoggedIn: true }))).toBe(false);
    expect(hasCh3EstablishedProgress(ch3Progress({ loginFailCount: 5 }))).toBe(false);
    expect(hasCh3EstablishedProgress(ch3Progress({ vssFailCount: 3 }))).toBe(false);
    expect(
      hasCh3EstablishedProgress(
        ch3Progress({ loginFailCount: 5, chenLoggedIn: true }, { wrongAttempts: 5 }),
      ),
    ).toBe(false);
    // 非第三章 flag（混入快照）不当作第三章已有进度
    expect(hasCh3EstablishedProgress(ch3Progress({ ownerUnlocked: true, twistSeen: true }))).toBe(false);
    // 已有明显进度
    for (const flags of [
      { sessionOpened: true },
      { pivotFound: true },
      { forgeryFound: true },
      { filterDiffed: true },
      { chainBuilt: true },
      { submitted: true },
      { debugSeen: true },
      { newsSearched: true },
      { endingSeen: true },
    ]) {
      expect(hasCh3EstablishedProgress(ch3Progress(flags)), JSON.stringify(flags)).toBe(true);
    }
    expect(
      hasCh3EstablishedProgress(ch3Progress({}, { solvedPuzzles: ["pz3-boot"] })),
    ).toBe(true);
    expect(hasCh3EstablishedProgress(ch3Progress({}, { readEmails: ["mail-1"] }))).toBe(true);
    expect(hasCh3EstablishedProgress(ch3Progress({}, { hintsUsed: 1 }))).toBe(true);
  });
});

type Ch3StageLike =
  | "ch3-login"
  | "ch3-explore"
  | "ch3-audit"
  | "ch3-bridge"
  | "ch3-ending"
  | "ch3-complete";

describe("第三章固定台词（7 句 + 附加 3 句）", () => {
  it("进入桌面（chenLoggedIn === true 首次）：只说第 1 句一次；未登录前不抢话", () => {
    let tracker = createProactiveTracker();
    const beforeLogin = evaluateProactive(ch3Progress(), tracker, { now: 1_000 });
    expect(beforeLogin.messages).toEqual([]);
    tracker = beforeLogin.tracker;

    const entered = advance(tracker, { chenLoggedIn: true }, 2_000);
    expect(triggerKeys(entered.result)).toEqual([CH3_ENTER_KEY]);
    expect(entered.result.messages[0]).toMatchObject({
      key: CH3_ENTER_KEY,
      kind: "greeting",
      text: "他走的时候没关显示器。人一般会关的。",
    });
    expect(entered.result.messages[0]?.text).toBe(CH3_ENTER_LINE);
    tracker = entered.tracker;

    expect(advance(tracker, { chenLoggedIn: true }, 3_000).result.messages).toEqual([]);
    // 第 1 句不会被其他 flag 提前触发（以全新基线推进：只有 session/pivot，不会带出 enter）
    const freshTracker = evaluateProactive(ch3Progress(), createProactiveTracker(), { now: 3_500 }).tracker;
    const otherFirst = evaluateProactive(
      ch3Progress({ sessionOpened: true, pivotFound: true }),
      freshTracker,
      { now: 4_000 },
    );
    expect(triggerKeys(otherFirst)).toEqual([CH3_SESSION_KEY, CH3_PIVOT_KEY]);
  });

  it("7 句按推进顺序逐句触发、每句仅一次、文案逐字一致", () => {
    let tracker = evaluateProactive(ch3Progress(), createProactiveTracker(), { now: 0 }).tracker;
    const steps: Array<[Record<string, unknown>, string, string]> = [
      [{ chenLoggedIn: true }, CH3_ENTER_KEY, CH3_ENTER_LINE],
      [{ chenLoggedIn: true, sessionOpened: true }, CH3_SESSION_KEY, CH3_SESSION_LINE],
      [{ chenLoggedIn: true, sessionOpened: true, pivotFound: true }, CH3_PIVOT_KEY, CH3_PIVOT_LINE],
      [
        { chenLoggedIn: true, sessionOpened: true, pivotFound: true, forgeryFound: true },
        CH3_FORGERY_KEY,
        CH3_FORGERY_LINE,
      ],
      [
        {
          chenLoggedIn: true,
          sessionOpened: true,
          pivotFound: true,
          forgeryFound: true,
          filterDiffed: true,
        },
        CH3_DIFF_KEY,
        CH3_DIFF_LINE,
      ],
      [
        {
          chenLoggedIn: true,
          sessionOpened: true,
          pivotFound: true,
          forgeryFound: true,
          filterDiffed: true,
          chainBuilt: true,
        },
        CH3_CHAIN_KEY,
        CH3_CHAIN_LINE,
      ],
      [
        {
          chenLoggedIn: true,
          sessionOpened: true,
          pivotFound: true,
          forgeryFound: true,
          filterDiffed: true,
          chainBuilt: true,
          submitted: true,
        },
        CH3_SUBMITTED_KEY,
        CH3_SUBMITTED_LINE,
      ],
    ];
    const seen = new Set<string>();
    steps.forEach(([flags, key, line], index) => {
      const step = advance(tracker, flags, 1_000 + index * 1_000);
      expect(triggerKeys(step.result), key).toEqual([key]);
      expect(step.result.messages[0]?.text, key).toBe(line);
      assertSafeCh3(step.result.messages[0]?.text ?? "", key);
      tracker = step.tracker;
      // 同一进度重复评估不重复
      expect(advance(tracker, flags, 1_500 + index * 1_000).result.messages, key).toEqual([]);
      seen.add(key);
    });
    expect(seen.size).toBe(7);
  });

  it("所有 10 句同时满足时按固定顺序各说一次，不互相抢占", () => {
    const p = ch3Progress(
      {
        chenLoggedIn: true,
        loginFailCount: 5,
        sessionOpened: true,
        vssFailCount: 3,
        pivotFound: true,
        forgeryFound: true,
        filterDiffed: true,
        chainBuilt: true,
        submitted: true,
      },
      { crossChapter: { commitForgedFound: true, ghostEntryFound: true } },
    );
    // 先以全新空进度建立基线，再一次性推进到全部满足（避免被当作“已有进度”静默基线）
    const baseline = evaluateProactive(ch3Progress(), createProactiveTracker(), { now: 500 }).tracker;
    const first = evaluateProactive(p, baseline, { now: 1_000 });
    expect(triggerKeys(first)).toEqual([
      CH3_ENTER_KEY,
      CH3_LOGIN_FAIL_KEY,
      CH3_SESSION_KEY,
      CH3_VSS_FAIL_KEY,
      CH3_PIVOT_KEY,
      CH3_FORGERY_KEY,
      CH3_CROSS_CHAPTER_KEY,
      CH3_DIFF_KEY,
      CH3_CHAIN_KEY,
      CH3_SUBMITTED_KEY,
    ]);
    expect(first.messages.map((message) => message.text)).toEqual([
      CH3_ENTER_LINE,
      CH3_LOGIN_FAIL_LINE,
      CH3_SESSION_LINE,
      CH3_VSS_FAIL_LINE,
      CH3_PIVOT_LINE,
      CH3_FORGERY_LINE,
      CH3_CROSS_CHAPTER_LINE,
      CH3_DIFF_LINE,
      CH3_CHAIN_LINE,
      CH3_SUBMITTED_LINE,
    ]);
    for (const message of first.messages) assertSafeCh3(message.text, message.key);
    expect(evaluateProactive(p, first.tracker, { now: 2_000 }).messages).toEqual([]);
  });

  it("pivotFound 只说半句，forgeryFound 才补后半句（分两次；同时满足时先半句后后半句）", () => {
    let tracker = evaluateProactive(ch3Progress({ chenLoggedIn: true }), createProactiveTracker(), {
      now: 1_000,
    }).tracker;

    const pivot = advance(tracker, { chenLoggedIn: true, pivotFound: true }, 2_000);
    expect(triggerKeys(pivot.result)).toEqual([CH3_PIVOT_KEY]);
    expect(pivot.result.messages[0]?.text).toBe("那天以后，他的账号还能用。");
    tracker = pivot.tracker;

    const forgery = advance(tracker, { chenLoggedIn: true, pivotFound: true, forgeryFound: true }, 3_000);
    expect(triggerKeys(forgery.result)).toEqual([CH3_FORGERY_KEY]);
    expect(forgery.result.messages[0]?.text).toBe(
      "有人一直在用。那天上午他还在公司。他给别人倒过水。",
    );
    tracker = forgery.tracker;
    expect(
      advance(tracker, { chenLoggedIn: true, pivotFound: true, forgeryFound: true }, 4_000).result
        .messages,
    ).toEqual([]);

    // 同一快照里 pivotFound 与 forgeryFound 同时为 true：先半句、再后半句
    const fresh = evaluateProactive(ch3Progress(), createProactiveTracker(), { now: 4_500 }).tracker;
    const together = evaluateProactive(
      ch3Progress({ chenLoggedIn: true, pivotFound: true, forgeryFound: true }),
      fresh,
      { now: 5_000 },
    );
    expect(triggerKeys(together)).toEqual([CH3_ENTER_KEY, CH3_PIVOT_KEY, CH3_FORGERY_KEY]);
  });

  it("只满足 forgeryFound 而 pivotFound 未满足时不补后半句；之后 pivotFound 到位再按顺序补发", () => {
    let tracker = evaluateProactive(ch3Progress({ chenLoggedIn: true }), createProactiveTracker(), {
      now: 1_000,
    }).tracker;
    const early = advance(tracker, { chenLoggedIn: true, forgeryFound: true }, 2_000);
    expect(early.result.messages).toEqual([]);
    tracker = early.tracker;

    const both = advance(tracker, { chenLoggedIn: true, pivotFound: true, forgeryFound: true }, 3_000);
    expect(triggerKeys(both.result)).toEqual([CH3_PIVOT_KEY, CH3_FORGERY_KEY]);
  });

  it("附加 1：登录连续失败达 5 次触发一次，未达到或继续增加不重复；支持 content 阈值", () => {
    let tracker = createProactiveTracker();
    for (let count = 1; count <= 4; count += 1) {
      const step = advance(tracker, { loginFailCount: count }, 1_000 + count);
      expect(step.result.messages, `count=${count}`).toEqual([]);
      tracker = step.tracker;
    }
    const fifth = advance(tracker, { loginFailCount: 5 }, 2_000);
    expect(triggerKeys(fifth.result)).toEqual([CH3_LOGIN_FAIL_KEY]);
    expect(fifth.result.messages[0]?.text).toBe("她不是他女儿。你想想为什么照片上有三个小孩。");
    expect(fifth.result.messages[0]?.text).toBe(CH3_LOGIN_FAIL_LINE);
    tracker = fifth.tracker;
    expect(advance(tracker, { loginFailCount: 5 }, 2_500).result.messages).toEqual([]);
    expect(advance(tracker, { loginFailCount: 9 }, 3_000).result.messages).toEqual([]);

    // 自定义阈值（来自 content.login.maxFailuresHint）
    let custom = createProactiveTracker();
    const below = advance(custom, { loginFailCount: 3 }, 4_000, { loginFailThreshold: 4 });
    expect(below.result.messages).toEqual([]);
    custom = below.tracker;
    const hit = advance(custom, { loginFailCount: 4 }, 5_000, { loginFailThreshold: 4 });
    expect(triggerKeys(hit.result)).toEqual([CH3_LOGIN_FAIL_KEY]);
  });

  it("附加 2：VSS 失败达 3 次触发一次，未达到或继续增加不重复；支持 content 阈值", () => {
    let tracker = createProactiveTracker();
    for (let count = 1; count <= 2; count += 1) {
      const step = advance(tracker, { vssFailCount: count }, 1_000 + count);
      expect(step.result.messages, `count=${count}`).toEqual([]);
      tracker = step.tracker;
    }
    const third = advance(tracker, { vssFailCount: 3 }, 2_000);
    expect(triggerKeys(third.result)).toEqual([CH3_VSS_FAIL_KEY]);
    expect(third.result.messages[0]?.text).toBe("他所有密码都跟“第一次”有关。");
    expect(third.result.messages[0]?.text).toBe(CH3_VSS_FAIL_LINE);
    tracker = third.tracker;
    expect(advance(tracker, { vssFailCount: 4 }, 2_500).result.messages).toEqual([]);

    let custom = createProactiveTracker();
    const below = advance(custom, { vssFailCount: 1 }, 3_000, { vssFailThreshold: 2 });
    expect(below.result.messages).toEqual([]);
    custom = below.tracker;
    const hit = advance(custom, { vssFailCount: 2 }, 4_000, { vssFailThreshold: 2 });
    expect(triggerKeys(hit.result)).toEqual([CH3_VSS_FAIL_KEY]);
  });

  it("附加 3：forgeryFound 且两章都做过才说跨章一句，缺任一章静默，只读不写", () => {
    const flags = { chenLoggedIn: true, pivotFound: true, forgeryFound: true };
    const cases: Array<[{ commitForgedFound: boolean; ghostEntryFound: boolean }, boolean]> = [
      [{ commitForgedFound: false, ghostEntryFound: false }, false],
      [{ commitForgedFound: true, ghostEntryFound: false }, false],
      [{ commitForgedFound: false, ghostEntryFound: true }, false],
      [{ commitForgedFound: true, ghostEntryFound: true }, true],
    ];
    for (const [crossChapter, expected] of cases) {
      const progress = ch3Progress(flags, { crossChapter });
      const keys = Object.keys(progress.flags).sort();
      const baseline = evaluateProactive(ch3Progress(), createProactiveTracker(), { now: 500 }).tracker;
      const result = evaluateProactive(progress, baseline, { now: 1_000 });
      expect(triggerKeys(result)).toEqual(
        expected
          ? [CH3_ENTER_KEY, CH3_PIVOT_KEY, CH3_FORGERY_KEY, CH3_CROSS_CHAPTER_KEY]
          : [CH3_ENTER_KEY, CH3_PIVOT_KEY, CH3_FORGERY_KEY],
      );
      if (expected) {
        expect(result.messages[3]?.text).toBe("他每次动手，都在凌晨两点十一。");
        expect(result.messages[3]?.text).toBe(CH3_CROSS_CHAPTER_LINE);
      }
      // 只读：flags / crossChapter 不被修改
      expect(Object.keys(progress.flags).sort()).toEqual(keys);
      expect(progress.flags).not.toHaveProperty("commitForgedFound");
      expect(progress.flags).not.toHaveProperty("ghostEntryFound");
      expect(progress.crossChapter).toEqual(crossChapter);
    }

    // 尚未 forgeryFound 时，即使两章都做过也不提前说
    const crossBaseline = evaluateProactive(ch3Progress(), createProactiveTracker(), { now: 1_500 }).tracker;
    const beforeForgery = evaluateProactive(
      ch3Progress(
        { chenLoggedIn: true, pivotFound: true },
        { crossChapter: { commitForgedFound: true, ghostEntryFound: true } },
      ),
      crossBaseline,
      { now: 2_000 },
    );
    expect(triggerKeys(beforeForgery)).toEqual([CH3_ENTER_KEY, CH3_PIVOT_KEY]);

    // 之后补上 forgeryFound → 补发后半句与跨章句
    const afterForgery = evaluateProactive(
      ch3Progress(
        { chenLoggedIn: true, pivotFound: true, forgeryFound: true },
        { crossChapter: { commitForgedFound: true, ghostEntryFound: true } },
      ),
      beforeForgery.tracker,
      { now: 3_000 },
    );
    expect(triggerKeys(afterForgery)).toEqual([CH3_FORGERY_KEY, CH3_CROSS_CHAPTER_KEY]);
    expect(evaluateProactive(
      ch3Progress(
        { chenLoggedIn: true, pivotFound: true, forgeryFound: true },
        { crossChapter: { commitForgedFound: true, ghostEntryFound: true } },
      ),
      afterForgery.tracker,
      { now: 4_000 },
    ).messages).toEqual([]);

    // 旧快照没有 crossChapter 字段：按“两章未齐”静默处理
    const legacy = ch3Progress({ chenLoggedIn: true, pivotFound: true, forgeryFound: true });
    delete legacy.crossChapter;
    const legacyBaseline = evaluateProactive(ch3Progress(), createProactiveTracker(), { now: 4_500 }).tracker;
    const legacyResult = evaluateProactive(legacy, legacyBaseline, { now: 5_000 });
    expect(triggerKeys(legacyResult)).toEqual([CH3_ENTER_KEY, CH3_PIVOT_KEY, CH3_FORGERY_KEY]);
  });

  it("由 toAgentProgress 组装的真实快照可触发跨章台词", () => {
    const chapters: Record<string, ChapterState> = {
      "chapter-01": chapterState({ commitForgedFound: true }),
      "chapter-02": chapterState({ ghostEntryFound: true }),
      "chapter-03": chapterState({ chenLoggedIn: true, pivotFound: true, forgeryFound: true }),
    };
    const baseline = evaluateProactive(ch3Progress(), createProactiveTracker(), { now: 500 }).tracker;
    const progress = toAgentProgress("chapter-03", chapters["chapter-03"], chapters);
    const result = evaluateProactive(progress, baseline, { now: 1_000 });
    expect(triggerKeys(result)).toEqual([
      CH3_ENTER_KEY,
      CH3_PIVOT_KEY,
      CH3_FORGERY_KEY,
      CH3_CROSS_CHAPTER_KEY,
    ]);
  });

  it("第三章不触发连续错误/久未进展的“要不要给点提示”询问", () => {
    let tracker = createProactiveTracker();
    const first = advance(tracker, { chenLoggedIn: true, sessionOpened: true }, 1_000, {
      wrongThreshold: 3,
      idleMs: 1_000,
    });
    tracker = first.tracker;
    for (const wrongAttempts of [3, 6]) {
      const step = advance(
        tracker,
        { chenLoggedIn: true, sessionOpened: true },
        1_000 + wrongAttempts,
        { wrongThreshold: 3, idleMs: 1_000 },
        { wrongAttempts },
      );
      expect(step.result.messages, `wrong=${wrongAttempts}`).toEqual([]);
      tracker = step.tracker;
    }
    const idle = advance(
      tracker,
      { chenLoggedIn: true, sessionOpened: true },
      100_000,
      { wrongThreshold: 3, idleMs: 1_000 },
    );
    expect(idle.result.messages).toEqual([]);
  });

  it("刷新不重复（seenKeys 持久化），重置后重新触发", () => {
    let tracker = evaluateProactive(ch3Progress({ chenLoggedIn: true }), createProactiveTracker(), {
      now: 1_000,
    }).tracker;
    tracker = advance(tracker, { chenLoggedIn: true, sessionOpened: true }, 2_000).tracker;
    expect(tracker.seenKeys).toEqual([CH3_ENTER_KEY, CH3_SESSION_KEY]);

    // 模拟刷新：新 tracker 带入 sessionStorage 已说记录 → 不重复
    const refreshed = createProactiveTracker();
    refreshed.seenKeys = [...tracker.seenKeys];
    const afterRefresh = advance(refreshed, { chenLoggedIn: true, sessionOpened: true }, 3_000);
    expect(afterRefresh.result.messages).toEqual([]);

    // 刷新后继续推进：只发新满足的那一句
    const next = advance(afterRefresh.tracker, {
      chenLoggedIn: true,
      sessionOpened: true,
      chainBuilt: true,
    }, 4_000);
    expect(triggerKeys(next.result)).toEqual([CH3_CHAIN_KEY]);

    // 模拟重置（flags 全部归零）：清空已说记录，重新进入桌面再次触发
    const reset = advance(next.tracker, {}, 5_000);
    expect(reset.result.messages).toEqual([]);
    const again = advance(reset.tracker, { chenLoggedIn: true }, 6_000);
    expect(triggerKeys(again.result)).toEqual([CH3_ENTER_KEY]);
    // 重置后继续推进也再次触发
    const nextAgain = advance(again.tracker, { chenLoggedIn: true, sessionOpened: true }, 7_000);
    expect(triggerKeys(nextAgain.result)).toEqual([CH3_SESSION_KEY]);
  });

  it("BUG-416-08：切回第三章时已有进度只记静默基线不重放；之后新发生的 flag 变化正常说一次", () => {
    // 切章后 session 被 resetAgentSession 清空，带上第三章已有进度首次评估：全部静默记为已说
    const full = ch3Progress(
      {
        chenLoggedIn: true,
        loginFailCount: 5,
        sessionOpened: true,
        vssFailCount: 3,
        pivotFound: true,
        forgeryFound: true,
        filterDiffed: true,
        chainBuilt: true,
        submitted: true,
      },
      { crossChapter: { commitForgedFound: true, ghostEntryFound: true } },
    );
    const returning = evaluateProactive(full, createProactiveTracker(), { now: 1_000 });
    expect(returning.messages).toEqual([]);
    expect(returning.tracker.seenKeys).toEqual([
      CH3_ENTER_KEY,
      CH3_LOGIN_FAIL_KEY,
      CH3_SESSION_KEY,
      CH3_VSS_FAIL_KEY,
      CH3_PIVOT_KEY,
      CH3_FORGERY_KEY,
      CH3_CROSS_CHAPTER_KEY,
      CH3_DIFF_KEY,
      CH3_CHAIN_KEY,
      CH3_SUBMITTED_KEY,
    ]);
    // 重复评估也不重放
    expect(evaluateProactive(full, returning.tracker, { now: 2_000 }).messages).toEqual([]);

    // 已有部分进度（enter/session/pivot 已完成）：静默基线后，新变化仍能正常说
    const partial = ch3Progress({ chenLoggedIn: true, sessionOpened: true, pivotFound: true });
    const baseline = evaluateProactive(partial, createProactiveTracker(), { now: 3_000 });
    expect(baseline.messages).toEqual([]);
    expect(baseline.tracker.seenKeys).toEqual([CH3_ENTER_KEY, CH3_SESSION_KEY, CH3_PIVOT_KEY]);

    const afterForgery = advance(
      baseline.tracker,
      { chenLoggedIn: true, sessionOpened: true, pivotFound: true, forgeryFound: true },
      4_000,
    );
    expect(triggerKeys(afterForgery.result)).toEqual([CH3_FORGERY_KEY]);
    const afterDiff = advance(
      afterForgery.tracker,
      {
        chenLoggedIn: true,
        sessionOpened: true,
        pivotFound: true,
        forgeryFound: true,
        filterDiffed: true,
      },
      5_000,
    );
    expect(triggerKeys(afterDiff.result)).toEqual([CH3_DIFF_KEY]);
    expect(
      evaluateProactive(
        ch3Progress({
          chenLoggedIn: true,
          sessionOpened: true,
          pivotFound: true,
          forgeryFound: true,
          filterDiffed: true,
        }),
        afterDiff.tracker,
        { now: 6_000 },
      ).messages,
    ).toEqual([]);

    // 从第二章切回第三章（chapterChanged）：已有进度同样静默基线，不重放
    const ch2Tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 7_000 }).tracker;
    const switched = evaluateProactive(partial, ch2Tracker, { now: 8_000 });
    expect(switched.messages).toEqual([]);
    expect(switched.tracker.seenKeys.filter((key) => key.startsWith("ch3:"))).toEqual([
      CH3_ENTER_KEY,
      CH3_SESSION_KEY,
      CH3_PIVOT_KEY,
    ]);
    const afterSwitch = advance(
      switched.tracker,
      { chenLoggedIn: true, sessionOpened: true, pivotFound: true, chainBuilt: true },
      9_000,
    );
    expect(triggerKeys(afterSwitch.result)).toEqual([CH3_CHAIN_KEY]);

    // 仅 chenLoggedIn（无其它进度）：视作全新开始，切回时仍说第 1 句
    const onlyEntered = evaluateProactive(ch3Progress({ chenLoggedIn: true }), ch2Tracker, { now: 10_000 });
    expect(triggerKeys(onlyEntered)).toEqual([CH3_ENTER_KEY]);
  });

  it("登录页首次评估：loginFailCount 已达阈值（且 wrongAttempts 同步增长）仍发 login-fail，不依赖 chenLoggedIn", () => {
    const first = evaluateProactive(
      ch3Progress({ loginFailCount: 5 }, { currentAccountId: null, wrongAttempts: 5 }),
      createProactiveTracker(),
      { now: 1_000 },
    );
    expect(triggerKeys(first)).toEqual([CH3_LOGIN_FAIL_KEY]);
    expect(first.messages[0]?.text).toBe("她不是他女儿。你想想为什么照片上有三个小孩。");
    expect(first.messages[0]?.text).toBe(CH3_LOGIN_FAIL_LINE);
    expect(first.messages.every((message) => message.key !== CH3_ENTER_KEY)).toBe(true);
    expect(
      evaluateProactive(
        ch3Progress({ loginFailCount: 5 }, { currentAccountId: null, wrongAttempts: 5 }),
        first.tracker,
        { now: 2_000 },
      ).messages,
    ).toEqual([]);

    // 未达阈值不抢话；达到后只说一次
    let tracker = evaluateProactive(ch3Progress(), createProactiveTracker(), { now: 3_000 }).tracker;
    for (let count = 1; count <= 4; count += 1) {
      const step = advance(
        tracker,
        { loginFailCount: count },
        4_000 + count,
        {},
        { currentAccountId: null, wrongAttempts: count },
      );
      expect(step.result.messages, `count=${count}`).toEqual([]);
      tracker = step.tracker;
    }
    const fifth = advance(
      tracker,
      { loginFailCount: 5 },
      5_000,
      {},
      { currentAccountId: null, wrongAttempts: 5 },
    );
    expect(triggerKeys(fifth.result)).toEqual([CH3_LOGIN_FAIL_KEY]);
    expect(advance(fifth.tracker, { loginFailCount: 6 }, 6_000).result.messages).toEqual([]);

    // 刷新（seenKeys 从 sessionStorage 恢复）后不重复；重置后清空可重新触发
    const refreshed = createProactiveTracker();
    refreshed.seenKeys = [CH3_LOGIN_FAIL_KEY];
    expect(
      evaluateProactive(
        ch3Progress({ loginFailCount: 5 }, { currentAccountId: null, wrongAttempts: 5 }),
        refreshed,
        { now: 7_000 },
      ).messages,
    ).toEqual([]);
    resetAgentSession();
    const afterReset = evaluateProactive(
      ch3Progress({ loginFailCount: 5 }, { currentAccountId: null, wrongAttempts: 5 }),
      createProactiveTracker(),
      { now: 8_000 },
    );
    expect(triggerKeys(afterReset)).toEqual([CH3_LOGIN_FAIL_KEY]);
  });

  it("失败提示文案优先使用 content 提供的 failHintText（缺失回退既有常量）", () => {
    const fromContent = readCh3Thresholds({
      login: { maxFailuresHint: 4, failHintText: "内容里的登录失败提示。" },
      vss: { failHintThreshold: 2, failHintText: "内容里的 VSS 失败提示。" },
    });
    const loginHit = evaluateProactive(
      ch3Progress({ loginFailCount: 4 }),
      createProactiveTracker(),
      {
        now: 1_000,
        loginFailThreshold: fromContent.loginFailThreshold,
        loginFailText: fromContent.loginFailText,
        vssFailThreshold: fromContent.vssFailThreshold,
        vssFailText: fromContent.vssFailText,
      },
    );
    expect(triggerKeys(loginHit)).toEqual([CH3_LOGIN_FAIL_KEY]);
    expect(loginHit.messages[0]?.text).toBe("内容里的登录失败提示。");

    const vssHit = evaluateProactive(
      ch3Progress({ vssFailCount: 2 }),
      createProactiveTracker(),
      {
        now: 2_000,
        loginFailThreshold: fromContent.loginFailThreshold,
        loginFailText: fromContent.loginFailText,
        vssFailThreshold: fromContent.vssFailThreshold,
        vssFailText: fromContent.vssFailText,
      },
    );
    expect(triggerKeys(vssHit)).toEqual([CH3_VSS_FAIL_KEY]);
    expect(vssHit.messages[0]?.text).toBe("内容里的 VSS 失败提示。");

    // content 缺失文案 / 空白文案回退既有常量
    const missing = readCh3Thresholds({ login: {}, vss: { failHintText: "  " } });
    expect(missing.loginFailText).toBe(CH3_LOGIN_FAIL_LINE);
    expect(missing.vssFailText).toBe(CH3_VSS_FAIL_LINE);
    const fallbackHit = evaluateProactive(
      ch3Progress({ vssFailCount: 3 }),
      createProactiveTracker(),
      { now: 3_000, vssFailText: undefined },
    );
    expect(fallbackHit.messages[0]?.text).toBe(CH3_VSS_FAIL_LINE);
  });

  it("sessionStorage 持久化 ch3: 前缀；resetAgentSession 清空后可重新触发", () => {
    const map = new Map<string, string>();
    const storage = {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (key: string) => map.get(key) ?? null,
      key: (index: number) => [...map.keys()][index] ?? null,
      removeItem: (key: string) => {
        map.delete(key);
      },
      setItem: (key: string, value: string) => {
        map.set(key, String(value));
      },
    } as Storage;
    const globalWithWindow = globalThis as unknown as { window?: unknown };
    const previousWindow = globalWithWindow.window;
    globalWithWindow.window = { sessionStorage: storage };
    try {
      resetAgentSession();
      const first = evaluateProactive(
        ch3Progress({ chenLoggedIn: true, sessionOpened: true }),
        createProactiveTracker(),
        { now: 1_000 },
      );
      setAgentSessionTracker(first.tracker);
      const saved = JSON.parse(map.get(AGENT_HEARD_STORAGE_KEY) ?? "[]") as string[];
      expect(saved).toEqual([CH3_ENTER_KEY, CH3_SESSION_KEY]);
      expect(saved.every((key) => key.startsWith("ch3:"))).toBe(true);
      expect(loadPersistedAgentKeys()).toEqual([CH3_ENTER_KEY, CH3_SESSION_KEY]);

      // 模拟页面刷新：从 sessionStorage 读回已说记录 → 不重复
      const refreshed = createProactiveTracker();
      refreshed.seenKeys = loadPersistedAgentKeys();
      expect(
        evaluateProactive(ch3Progress({ chenLoggedIn: true, sessionOpened: true }), refreshed, {
          now: 2_000,
        }).messages,
      ).toEqual([]);

      // 重置：清空持久化记录，台词可再次触发
      resetAgentSession();
      expect(map.get(AGENT_HEARD_STORAGE_KEY)).toBeUndefined();
      expect(loadPersistedAgentKeys()).toEqual([]);
      const afterReset = evaluateProactive(
        ch3Progress({ chenLoggedIn: true }),
        createProactiveTracker(),
        { now: 3_000 },
      );
      expect(triggerKeys(afterReset)).toEqual([CH3_ENTER_KEY]);
    } finally {
      if (previousWindow === undefined) delete globalWithWindow.window;
      else globalWithWindow.window = previousWindow;
    }
  });

  it("章节隔离：第一/二章不触发第三章台词，第三章不触发前两章事件/台词", () => {
    const ch3Flags = {
      chenLoggedIn: true,
      sessionOpened: true,
      pivotFound: true,
      forgeryFound: true,
      filterDiffed: true,
      chainBuilt: true,
      submitted: true,
      loginFailCount: 5,
      vssFailCount: 3,
    };

    // 第一章：只走第一章问候，不出现任何 ch3: 消息
    const ch1First = evaluateProactive(ch1Progress(ch3Flags), createProactiveTracker(), { now: 1_000 });
    expect(ch1First.messages.every((message) => !message.key.startsWith("ch3:"))).toBe(true);
    expect(triggerKeys(ch1First)).toEqual(["greet:desktop"]);
    const ch1Second = evaluateProactive(ch1Progress(ch3Flags), ch1First.tracker, { now: 2_000 });
    expect(ch1Second.messages).toEqual([]);

    // 第二章：只出现第二章入场台词，不出现任何 ch3: 消息
    const ch2First = evaluateProactive(ch2Progress(ch3Flags), createProactiveTracker(), { now: 3_000 });
    expect(triggerKeys(ch2First)).toEqual(["ch2:enter"]);
    expect(ch2First.messages.every((message) => !message.key.startsWith("ch3:"))).toBe(true);
    const ch2Second = evaluateProactive(ch2Progress(ch3Flags), ch2First.tracker, { now: 4_000 });
    expect(ch2Second.messages.every((message) => !message.key.startsWith("ch3:"))).toBe(true);

    // 第三章：带着第一/二章 flags（含 2026 场景标志）也只走第三章台词
    const mixedFlags = {
      chenLoggedIn: true,
      ownerUnlocked: true,
      memoRestored: true,
      twistSeen: true,
      clueEmailSent: true,
      activeScene: "2026",
      on2026: true,
    };
    const ch3First = evaluateProactive(ch3Progress(mixedFlags), createProactiveTracker(), { now: 5_000 });
    expect(triggerKeys(ch3First)).toEqual([CH3_ENTER_KEY]);
    expect(ch3First.messages[0]?.text).toBe(CH3_ENTER_LINE);

    // 第三章继续推进（补第一/二章 flags）不冒出前两章事件/台词
    const mixedProgressed = {
      ...mixedFlags,
      keyInfoFound: true,
      mailFormFilled: true,
      returnedToZhou: true,
      handoverMerged: true,
    };
    const ch3Second = evaluateProactive(ch3Progress(mixedProgressed), ch3First.tracker, { now: 6_000 });
    expect(ch3Second.messages).toEqual([]);
  });

  it("切章：第一章 → 第三章 → 第一章 不把切章当重置，不重复第一章问候", () => {
    let tracker = createProactiveTracker();
    const ch1First = evaluateProactive(ch1Progress(), tracker, { now: 1_000 });
    expect(triggerKeys(ch1First)).toEqual(["greet:desktop"]);
    tracker = ch1First.tracker;

    const ch3First = evaluateProactive(ch3Progress({ chenLoggedIn: true }), tracker, { now: 2_000 });
    expect(triggerKeys(ch3First)).toEqual([CH3_ENTER_KEY]);
    tracker = ch3First.tracker;

    // 切回第一章（中途有进度）：作为基线，不重复问候，也不补发 ch3 台词
    const back = evaluateProactive(ch1Progress({ ownerUnlocked: true }), tracker, { now: 3_000 });
    expect(back.messages).toEqual([]);
    tracker = back.tracker;

    // 第一章继续推进：新事件照常点评
    const next = evaluateProactive(
      ch1Progress({ ownerUnlocked: true, mysqlLoggedIn: true }),
      tracker,
      { now: 4_000 },
    );
    expect(triggerKeys(next)).toEqual(["event:mysqlLoggedIn"]);
  });
});

describe("第三章不提供提示（hints 为空/误配均安全）", () => {
  const p = ch3Progress({ chenLoggedIn: true, sessionOpened: true });

  it("isHintPending / getActiveHints / chooseNextHint：第三章一律无待办提示", () => {
    for (const hint of CH3_HINTS) {
      expect(isHintPending(hint.id, p)).toBe(false);
    }
    expect(getActiveHints(p, CH3_HINTS)).toEqual([]);
    expect(getActiveHints(p, [])).toEqual([]);
    const selection = chooseNextHint(p, CH3_HINTS);
    expect(selection.hint).toBeNull();
    expect(selection.activeHints).toEqual([]);
    expect(selection.exhaustedActive).toEqual([]);
  });

  it("给点提示（快捷按钮/自由输入）：不调用 revealHint、不返回任何 hint、不计数", () => {
    const reveal = vi.fn(() => true);
    for (const hints of [CH3_HINTS, []]) {
      const reply = handleQuickAction("hint", p, hints, { revealHint: reveal });
      expect(reply.revealedHint).toBeUndefined();
      expect(reply.messages).toEqual([CH3_NO_HINT_TEXT]);
    }
    const free = handleFreeInput("我卡住了，给点提示", p, CH3_HINTS, { revealHint: reveal }, 0);
    expect(free.intent).toBe("hint");
    expect(free.llmEligible).toBe(false);
    expect(free.revealedHint).toBeUndefined();
    expect(free.messages).toEqual([CH3_NO_HINT_TEXT]);
    for (const input of ["提示", "帮我", "卡关了怎么办", "线索"]) {
      const reply = handleFreeInput(input, p, CH3_HINTS, { revealHint: reveal });
      expect(reply.intent, input).toBe("hint");
      expect(reply.revealedHint, input).toBeUndefined();
      expect(reply.messages, input).toEqual([CH3_NO_HINT_TEXT]);
    }
    expect(reveal).not.toHaveBeenCalled();
    expect(p.hintsUsed).toBe(0);
    expect(p.hintLevels).toEqual({});
  });

  it("我该做什么 / 聊聊这台电脑：第三章走自己的指引与短台词，不调用提示", () => {
    const reveal = vi.fn(() => true);
    const goal = handleQuickAction("goal", p, CH3_HINTS, { revealHint: reveal });
    expect(goal.messages).toEqual([buildCh3StageGuidance(p)]);
    expect(goal.messages[0]).not.toContain("访客桌面");

    const freeGoal = handleFreeInput("我该做什么", p, CH3_HINTS, { revealHint: reveal });
    expect(freeGoal.intent).toBe("goal");
    expect(freeGoal.llmEligible).toBe(false);
    expect(freeGoal.messages).toEqual([buildCh3StageGuidance(p)]);

    const seen = new Set<string>();
    for (let i = 0; i < CH3_LORE.length; i += 1) {
      const chat = handleQuickAction("chat", p, CH3_HINTS, { revealHint: reveal }, i);
      expect(chat.nextLoreIndex).toBe(i + 1);
      const text = chat.messages[0] ?? "";
      assertSafeCh3(text, `chat#${i}`);
      expect(text).not.toContain("给点提示");
      expect(text).not.toContain("今天是周一");
      seen.add(text);
    }
    expect(seen.size).toBe(CH3_LORE.length);

    // 第 4 次闲聊（loreIndex=3，递增前判断）追加暗号暗示（§21.4）
    expect(shouldAppendWalkthroughHint(3)).toBe(true);
    const hinted = handleQuickAction("chat", p, CH3_HINTS, { revealHint: reveal }, 3);
    expect(hinted.nextLoreIndex).toBe(4);
    expect(hinted.messages[0]).toBe(`${CH3_LORE[0]}\n${pickWalkthroughHint(3)}`);
    expect(hinted.messages[0]).toContain("今天是周一");
    expect(hinted.messages[0]).not.toContain("给点提示");
    expect(reveal).not.toHaveBeenCalled();
  });

  it("自由输入（问候/感谢/人设/索要答案/兜底）：不调用 LLM、不提及提示按钮、不泄露答案", () => {
    const reveal = vi.fn(() => true);
    const inputs: Array<[string, string]> = [
      ["你好", "greeting"],
      ["谢谢", "thanks"],
      ["你是谁", "lore"],
      ["聊聊这台电脑", "lore"],
      ["密码是什么", "answer"],
      ["直接告诉我密码", "answer"],
      ["今天天气怎么样", "fallback"],
    ];
    for (const [input, intent] of inputs) {
      const reply = handleFreeInput(input, p, CH3_HINTS, { revealHint: reveal }, 0);
      expect(reply.intent, input).toBe(intent);
      expect(reply.llmEligible, input).toBe(false);
      expect(reply.revealedHint, input).toBeUndefined();
      const text = reply.messages.join("\n");
      expect(text, input).not.toContain("给点提示");
      expect(text, input).not.toContain("点「");
      assertSafeCh3(text, input);
    }
    // 空白/超长输入也不外发
    for (const input of ["", "   ", "喵".repeat(201)]) {
      const reply = handleFreeInput(input, p, CH3_HINTS, { revealHint: reveal });
      expect(reply.llmEligible).toBe(false);
      expect(reply.messages).toEqual(["嗯？我好像没听清。再说一次吧，最多 200 个字喵。"]);
    }
    expect(reveal).not.toHaveBeenCalled();
  });
});

describe("第三章文案安全扫描", () => {
  it("固定台词 / 附加台词 / 规则文案 / 阶段指引均不含答案明文、揭底词与反说教红线词", () => {
    const texts: Array<[string, string]> = [
      ["CH3_ENTER_LINE", CH3_ENTER_LINE],
      ["CH3_SESSION_LINE", CH3_SESSION_LINE],
      ["CH3_PIVOT_LINE", CH3_PIVOT_LINE],
      ["CH3_FORGERY_LINE", CH3_FORGERY_LINE],
      ["CH3_DIFF_LINE", CH3_DIFF_LINE],
      ["CH3_CHAIN_LINE", CH3_CHAIN_LINE],
      ["CH3_SUBMITTED_LINE", CH3_SUBMITTED_LINE],
      ["CH3_LOGIN_FAIL_LINE", CH3_LOGIN_FAIL_LINE],
      ["CH3_VSS_FAIL_LINE", CH3_VSS_FAIL_LINE],
      ["CH3_CROSS_CHAPTER_LINE", CH3_CROSS_CHAPTER_LINE],
      ["CH3_NO_HINT_TEXT", CH3_NO_HINT_TEXT],
      ...CH3_ANSWER_REFUSALS.map((line, index): [string, string] => [`answer#${index}`, line]),
      ...CH3_LORE.map((line, index): [string, string] => [`lore#${index}`, line]),
      ...CH3_GREETING_LINES.map((line, index): [string, string] => [`greeting#${index}`, line]),
      ...CH3_FALLBACK_LINES.map((line, index): [string, string] => [`fallback#${index}`, line]),
    ];
    for (const [label, text] of texts) assertSafeCh3(text, label);

    // 第三章同样可用的暗号暗示：不含 RED_LINE_WORDS / 答案明文 / claude，仅提及暗号
    for (const [index, line] of WALKTHROUGH_HINT_LINES.entries()) {
      expect(line).toContain("今天是周一");
      expect(line).not.toMatch(RED_LINE_WORDS);
      expect(line.toLowerCase()).not.toContain("claude");
      for (const fragment of FORBIDDEN_ANSWERS) {
        expect(line.toLowerCase(), `hint#${index} 不应包含 ${fragment}`).not.toContain(fragment.toLowerCase());
      }
    }

    // 第三章各阶段指引
    const flagSets: Array<Record<string, unknown>> = [
      {},
      { chenLoggedIn: true },
      { chenLoggedIn: true, pivotFound: true },
      { chenLoggedIn: true, chainBuilt: true },
      { chenLoggedIn: true, submitted: true },
      { chenLoggedIn: true, submitted: true, endingSeen: true },
    ];
    for (const flags of flagSets) {
      assertSafeCh3(buildCh3StageGuidance(ch3Progress(flags)), JSON.stringify(flags));
    }
  });

  it("固定台词与第三章文案草案 §8 逐字一致", () => {
    expect(CH3_ENTER_LINE).toBe("他走的时候没关显示器。人一般会关的。");
    expect(CH3_SESSION_LINE).toBe("这张盘他写过两遍。第一遍他自己删了。");
    expect(CH3_PIVOT_LINE).toBe("那天以后，他的账号还能用。");
    expect(CH3_FORGERY_LINE).toBe("有人一直在用。那天上午他还在公司。他给别人倒过水。");
    expect(CH3_DIFF_LINE).toBe("你在她那儿见过这个名字。");
    expect(CH3_CHAIN_LINE).toBe("他不让我碰这些。他说要有人自己走一遍。");
    expect(CH3_SUBMITTED_LINE).toBe("她说她该走了。");
    expect(CH3_LOGIN_FAIL_LINE).toBe("她不是他女儿。你想想为什么照片上有三个小孩。");
    expect(CH3_VSS_FAIL_LINE).toBe("他所有密码都跟“第一次”有关。");
    expect(CH3_CROSS_CHAPTER_LINE).toBe("他每次动手，都在凌晨两点十一。");
  });
});
