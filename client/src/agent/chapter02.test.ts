import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, ChapterSummary, Hint, PlayerState } from "../api/types";
import { useGameStore } from "../state/gameStore";
import {
  CH2_AFTER_TWIST_LINE,
  CH2_CAT_EXE_LINE,
  CH2_ENTER_LINE,
  CH2_HINT_ORDER,
  CH2_MERGED_LINE,
  CH2_RETURNED_LINE,
  CH2_SOURCE_HINT_LINE,
  CH2_UNDERSTOOD_LINE,
  CH2_WELCOME_2026_LINES,
  CH2_STAGE_ORDER,
  buildCh2GreetingText,
  buildCh2StageGuidance,
  countNewsClues,
  countWorkLogsRead,
  deriveCh2Stage,
  hasReadEnoughWorkLogs,
  hasCh2ProgressActivity,
  isCh2HintPending,
  isGhostEntryFound,
  isOn2026,
  readNewsTotal,
} from "./chapter02";
import { buildGreetingText, handleFreeInput, handleQuickAction } from "./engine";
import { HINT_ORDER, chooseNextHint, getActiveHints, isHintPending } from "./hints";
import {
  DEFAULT_PASSPHRASE_NOT_NOW_TEXT,
  DEFAULT_PASSPHRASE_SUCCESS_TEXT,
  DEFAULT_PASSPHRASE_WRONG_TEXT,
  PASSPHRASE_NETWORK_LINE,
} from "./passphrase";
import { GREETING_KEY, createProactiveTracker, evaluateProactive } from "./proactive";
import { buildLlmContext, buildStageGuidance, deriveStage, progressSignature, toAgentProgress } from "./progress";
import {
  AGENT_HEARD_STORAGE_KEY,
  loadPersistedAgentKeys,
  resetAgentSession,
  setAgentSessionTracker,
} from "./session";
import type { AgentProgress } from "./types";

// 测试用“答案”占位（真实答案不得出现在 agent 代码/测试中）
const FORBIDDEN_FRAGMENTS: string[] = [
  ["我在", "楼下"].join(""),
  ["记", "忆"].join(""),
  ["19", "02"].join(""),
  ["赵", "明"].join(""),
  ["赵", "组长"].join(""),
  ["matchday", "99"].join(""),
  ["wk01", ":", "matchday", "99"].join(""),
  "claude",
  // v0.3 新增答案与禁用词（拆分写法，避免在测试源码里出现明文）
  ["10", "-13"].join(""),
  ["陈", "浩"].join(""),
  ["小", "陈"].join(""),
  ["02", "03"].join(""),
  "缺",
  ["少了", "一天"].join(""),
  // v1.2 新增答案与禁用词（拆分写法，避免在测试源码里出现明文）
  ["10", "-19"].join(""),
  ["不是", "她写的"].join(""),
  ["篡", "改"].join(""),
];

/** 第二章阶段/指引额外禁用的“泄底”词（仅用于指引与主动台词）。 */
const CH2_GUIDANCE_FORBIDDEN: string[] = [
  ...FORBIDDEN_FRAGMENTS,
  ["handover", ".part2"].join(""),
];

function assertSafeCh2(text: string, label: string): void {
  expect(text.trim().length, label).toBeGreaterThan(0);
  const lower = text.toLowerCase();
  for (const fragment of FORBIDDEN_FRAGMENTS) {
    expect(lower, `${label} 不应包含 ${fragment}`).not.toContain(fragment.toLowerCase());
  }
}

function assertSafeGuidance(text: string, label: string): void {
  assertSafeCh2(text, label);
  const lower = text.toLowerCase();
  for (const fragment of CH2_GUIDANCE_FORBIDDEN) {
    expect(lower, `${label} 不应包含 ${fragment}`).not.toContain(fragment.toLowerCase());
  }
}

function ch2Progress(
  flags: Record<string, unknown> = {},
  patch: Partial<AgentProgress> = {},
): AgentProgress {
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

function newsClues(count: number): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (let i = 1; i <= count; i += 1) result[`news-${i}`] = true;
  return result;
}

const CH2_HINTS: Hint[] = [
  { id: "hint-recycle", title: "回收站里的文件", steps: ["第一级", "第二级", "第三级"] },
  { id: "hint-zip", title: "压缩包", steps: ["第一级", "第二级", "第三级"] },
  { id: "hint-log-gap", title: "按日期打开的日志", steps: ["第一级", "第二级", "第三级"] },
  { id: "hint-ghost-entry", title: "每一页的写法", steps: ["第一级", "第二级", "第三级"] },
  { id: "hint-duty", title: "值班表", steps: ["第一级", "第二级", "第三级"] },
  { id: "hint-2026-search", title: "2026 旧闻检索", steps: ["搜旧闻", "换关键词", "再搜人物"] },
  { id: "hint-2026-source", title: "页面源代码", steps: ["正文之外", "看看源代码", "注释"] },
  { id: "hint-passphrase", title: "对黑猫说的那句话", steps: ["最后一句", "说一句地方", "哪一层"] },
  { id: "hint-shadow", title: "影子账号", steps: ["第一级", "第二级", "第三级"] },
  { id: "hint-access-card", title: "卡号归属", steps: ["第一级", "第二级", "第三级"] },
  { id: "hint-merge", title: "合并名单", steps: ["第一级", "第二级", "第三级"] },
  { id: "hint-cleanup", title: "远程清理", steps: ["第一级", "第二级", "第三级"] },
];

const CHAPTERS: ChapterSummary[] = [
  { id: "chapter-01", title: "第一章", description: "", order: 1 },
  { id: "chapter-02", title: "第二章", description: "", order: 2 },
];

const CH2_CONTENT = {
  schemaVersion: 1,
  id: "chapter-02",
  title: "第二章测试",
  boot: { lines: [] },
  accounts: [],
  files: [],
  puzzles: [],
  database: { name: "db", databases: ["db"], tables: [] },
  emails: [],
  websites: [],
  hints: CH2_HINTS,
  webSearch: { gate: { requiresCollected: ["news-1", "news-2", "news-3", "news-4"] } },
  passphrase: {
    puzzleId: "pz2-passphrase",
    scene: "2026",
    successFlag: "passphraseAccepted",
    programFlag: "returnProgramGiven",
    programFileId: "return-exe",
    successText: "成功第一行\n成功第二行",
    wrongText: "不对。再想想。",
    notNowText: "……你在说什么？",
  },
} as unknown as ChapterContent;

function setupCh2Store(flags: Record<string, unknown> = {}): void {
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: "chapter-02",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-02": {
        unlockedAccounts: ["zhouyi"],
        solvedPuzzles: [],
        currentAccountId: "zhouyi",
        readEmails: [],
        flags,
        notes: "玩家记事本：不要外传 player@example.com",
        stats: { wrongAttempts: 0, hintsUsed: 0 },
      },
    },
  };
  useGameStore.setState({
    chapters: CHAPTERS,
    content: CH2_CONTENT,
    state,
    chapterId: "chapter-02",
    player: null,
    phase: "desktop",
    saveStatus: "idle",
  });
}

function storeProgress(): AgentProgress {
  const s = useGameStore.getState();
  return toAgentProgress(s.chapterId, s.state?.chapters[s.chapterId] ?? null);
}

function storeHintLevels(): Record<string, number> {
  const raw = useGameStore.getState().state?.chapters["chapter-02"]?.flags.hintLevels;
  return (raw as Record<string, number> | undefined) ?? {};
}

function storeStats(): { wrongAttempts: number; hintsUsed: number } {
  return useGameStore.getState().state?.chapters["chapter-02"]?.stats ?? { wrongAttempts: 0, hintsUsed: 0 };
}

const storeReveal = (hintId: string, totalSteps: number): boolean =>
  useGameStore.getState().revealHint(hintId, totalSteps);

const ALL_NEWS = newsClues(4);
const AFTER_DUTY = {
  memoRestored: true,
  zipOpened: true,
  logGapSolved: true,
  dutySolved: true,
  glitchedTo2026: true,
  on2026: true,
  activeScene: "2026",
};
const RETURNED_FLAGS = {
  ...AFTER_DUTY,
  on2026: false,
  activeScene: "zhou",
  returnedToZhou: true,
  newsClues: ALL_NEWS,
  passphraseAccepted: true,
  returnProgramGiven: true,
};
/** 回到周工、影子账号已完成（下载了 handover.part1），但尚未确认门禁卡归属。 */
const PART1_FLAGS = { ...RETURNED_FLAGS, "downloaded:handover.part1": true };
const CARD_FLAGS = { ...PART1_FLAGS, cardIdentified: true };
const MERGE_READY_FLAGS = { ...CARD_FLAGS, floppyRecovered: true };
const MERGED_FLAGS = { ...MERGE_READY_FLAGS, handoverMerged: true };
const TWISTED_FLAGS = { ...MERGED_FLAGS, twistSeen: true };
const RESCUED_FLAGS = { ...TWISTED_FLAGS, filesRescued: true };
const CLUE_SENT_FLAGS = { ...RESCUED_FLAGS, clueEmailSent: true };

beforeEach(() => {
  setupCh2Store();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetAgentSession();
});

describe("第二章进度判定 deriveCh2Stage / buildStageGuidance", () => {
  it("按 flags 推导 13 个阶段（含 v0.3 的 log-gap / access-card / cleanup / end）", () => {
    expect(deriveCh2Stage(ch2Progress())).toBe("ch2-recycle");
    expect(deriveCh2Stage(ch2Progress({ memoRestored: true }))).toBe("ch2-zip");
    // v0.3：zip 解开后先引导 log-gap，再排班表
    expect(deriveCh2Stage(ch2Progress({ memoRestored: true, zipOpened: true }))).toBe("ch2-log-gap");
    expect(
      deriveCh2Stage(ch2Progress({ memoRestored: true, zipOpened: true, logGapSolved: true })),
    ).toBe("ch2-duty");
    // 直接解出排班表（跳过 log-gap）也按主线前进；尚未故障转场仍停在 ch2-duty
    expect(
      deriveCh2Stage(ch2Progress({ memoRestored: true, zipOpened: true, dutySolved: true })),
    ).toBe("ch2-duty");
    // 排班表刚解开、故障转场尚未完成：仍在 ch2-duty
    expect(
      deriveCh2Stage(
        ch2Progress({ memoRestored: true, zipOpened: true, logGapSolved: true, dutySolved: true }),
      ),
    ).toBe("ch2-duty");
    expect(deriveCh2Stage(ch2Progress({ ...AFTER_DUTY, newsClues: newsClues(2) }))).toBe("ch2-2026-search");
    expect(deriveCh2Stage(ch2Progress({ ...AFTER_DUTY, newsClues: ALL_NEWS }))).toBe("ch2-2026-source");
    expect(
      deriveCh2Stage(ch2Progress({ ...AFTER_DUTY, newsClues: ALL_NEWS, passphraseAccepted: true })),
    ).toBe("ch2-2026-return");
    expect(deriveCh2Stage(ch2Progress(RETURNED_FLAGS))).toBe("ch2-shadow");
    // 影子账号完成（下载 handover.part1）后、未确认卡号归属 → ch2-access-card
    expect(deriveCh2Stage(ch2Progress(PART1_FLAGS))).toBe("ch2-access-card");
    expect(deriveCh2Stage(ch2Progress(CARD_FLAGS))).toBe("ch2-merge");
    expect(deriveCh2Stage(ch2Progress(MERGE_READY_FLAGS))).toBe("ch2-merge");
    // 合并后、反转前：仍在 ch2-cleanup（指引听白猫）；反转后：清理倒计时指引
    expect(deriveCh2Stage(ch2Progress(MERGED_FLAGS))).toBe("ch2-cleanup");
    expect(deriveCh2Stage(ch2Progress(TWISTED_FLAGS))).toBe("ch2-cleanup");
    expect(deriveCh2Stage(ch2Progress(RESCUED_FLAGS))).toBe("ch2-end");
    expect(deriveCh2Stage(ch2Progress(CLUE_SENT_FLAGS))).toBe("ch2-complete");
  });

  it("v0.3 阶段指引：log-gap / access-card / 软盘恢复 / 合并 / 清理 / 结尾", () => {
    // log-gap：引导按日期打开，不出现禁用字样
    const logGap = buildCh2StageGuidance(ch2Progress({ memoRestored: true, zipOpened: true }));
    expect(logGap).toContain("按日期打开");
    assertSafeGuidance(logGap, "log-gap");

    // access-card：卡号不是她的，新闻和代码站有线索
    const card = buildCh2StageGuidance(ch2Progress(PART1_FLAGS));
    expect(card).toContain("门禁记录");
    expect(card).toContain("代码站");
    assertSafeGuidance(card, "access-card");

    // merge：未恢复软盘时提示 A: 软盘 / 0 字节文件 / 右键
    const mergeNoPart1NoFloppy = buildCh2StageGuidance(
      ch2Progress({ ...RETURNED_FLAGS, "downloaded:handover.part1": true, cardIdentified: true }),
    );
    expect(mergeNoPart1NoFloppy).toContain("A: 软盘");
    expect(mergeNoPart1NoFloppy).toContain("0 字节");
    expect(mergeNoPart1NoFloppy).toContain("右键");
    assertSafeGuidance(mergeNoPart1NoFloppy, "merge-floppy");
    const mergeReady = buildCh2StageGuidance(ch2Progress(MERGE_READY_FLAGS));
    expect(mergeReady).toContain("拖到另一个上面");
    assertSafeGuidance(mergeReady, "merge-ready");

    // 合并后未看反转：听白猫；看反转后：拖到 A: 软盘
    const merged = buildCh2StageGuidance(ch2Progress(MERGED_FLAGS));
    expect(merged).toContain("白猫");
    assertSafeGuidance(merged, "merged");
    const cleanup = buildCh2StageGuidance(ch2Progress(TWISTED_FLAGS));
    expect(cleanup).toContain("A: 软盘");
    expect(cleanup).toContain("删");
    assertSafeGuidance(cleanup, "cleanup");

    // 结尾：邮件客户端；完成后完成态
    const end = buildCh2StageGuidance(ch2Progress(RESCUED_FLAGS));
    expect(end).toContain("邮件客户端");
    assertSafeGuidance(end, "end");
    const complete = buildCh2StageGuidance(ch2Progress(CLUE_SENT_FLAGS));
    assertSafeGuidance(complete, "complete");
  });

  it("旧存档容错：缺少 v0.3 flags 不回退、不崩溃，已过关按完成态", () => {
    // 旧存档在 2026（无 logGapSolved）不回退到 ch2-log-gap
    const oldOn2026 = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      dutySolved: true,
      glitchedTo2026: true,
      on2026: true,
      activeScene: "2026",
      newsClues: {},
    });
    expect(deriveCh2Stage(oldOn2026)).toBe("ch2-2026-search");
    // 旧存档：已合并/已看反转但没有 filesRescued → 进入 ch2-cleanup 引导抢救
    const oldMerged = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      dutySolved: true,
      glitchedTo2026: true,
      returnedToZhou: true,
      "downloaded:handover.part1": true,
      handoverMerged: true,
      twistSeen: true,
    });
    expect(deriveCh2Stage(oldMerged)).toBe("ch2-cleanup");
    // 旧存档：已通关（clueEmailSent=true，但无 filesRescued）→ 直接完成态
    const oldComplete = ch2Progress({
      ...oldMerged.flags,
      clueEmailSent: true,
    });
    expect(deriveCh2Stage(oldComplete)).toBe("ch2-complete");
    // 字段类型异常也不崩溃
    const weird = ch2Progress({ memoRestored: "yes", zipOpened: 1, logGapSolved: "true" });
    expect(deriveCh2Stage(weird)).toBe("ch2-recycle");
    expect(buildCh2StageGuidance(weird).length).toBeGreaterThan(0);
  });

  it("solvedPuzzles 与 flags 等价（回收站/压缩包/日志/排班表/影子账号/门禁卡）", () => {
    expect(
      deriveCh2Stage(
        ch2Progress(
          {},
          { solvedPuzzles: ["pz2-recycle-name", "pz2-zip-password", "pz2-duty-table", "pz2-shadow-account"] },
        ),
      ),
    ).toBe("ch2-duty"); // 仍缺故障转场 flag
    // pz2-log-gap 计入后进入 ch2-duty（不再停在 log-gap）
    expect(
      deriveCh2Stage(
        ch2Progress(
          {},
          { solvedPuzzles: ["pz2-recycle-name", "pz2-zip-password", "pz2-log-gap"] },
        ),
      ),
    ).toBe("ch2-duty");
    // pz2-access-card 计入后跳过 access-card 阶段
    const withCardPuzzle = ch2Progress(
      { ...RETURNED_FLAGS, "downloaded:handover.part1": true },
      { solvedPuzzles: ["pz2-access-card"] },
    );
    expect(deriveCh2Stage(withCardPuzzle)).toBe("ch2-merge");
    const p = ch2Progress(
      { glitchedTo2026: true, on2026: true, passphraseAccepted: true, newsClues: ALL_NEWS },
      { solvedPuzzles: ["pz2-recycle-name", "pz2-zip-password", "pz2-duty-table"] },
    );
    expect(deriveCh2Stage(p)).toBe("ch2-2026-return");
  });

  it("on2026 以 flags.on2026 为准，activeScene === '2026' 兜底", () => {
    expect(isOn2026(ch2Progress({ on2026: true }))).toBe(true);
    expect(isOn2026(ch2Progress({ activeScene: "2026" }))).toBe(true);
    expect(isOn2026(ch2Progress({ on2026: false, activeScene: "zhou" }))).toBe(false);
    expect(
      deriveCh2Stage(
        ch2Progress({ memoRestored: true, zipOpened: true, dutySolved: true, glitchedTo2026: true, activeScene: "2026" }),
      ),
    ).toBe("ch2-2026-search");
  });

  it("newsClues 计数：对象/数组/缺失均防御式处理", () => {
    expect(countNewsClues(ch2Progress())).toBe(0);
    expect(countNewsClues(ch2Progress({ newsClues: {} }))).toBe(0);
    expect(countNewsClues(ch2Progress({ newsClues: { "news-1": true, "news-2": false, "news-3": true } }))).toBe(2);
    expect(countNewsClues(ch2Progress({ newsClues: ["news-1", "news-2"] }))).toBe(2);
    expect(countNewsClues(ch2Progress({ newsClues: "bad" }))).toBe(0);
    expect(countNewsClues(ch2Progress({ newsClues: newsClues(4) }))).toBe(4);
  });

  it("readNewsTotal 从 webSearch 推导，缺失/非法回退 4", () => {
    expect(readNewsTotal(CH2_CONTENT)).toBe(4);
    expect(
      readNewsTotal({ webSearch: { gate: { requiresCollected: ["a", "b", "c"] } } }),
    ).toBe(3);
    expect(
      readNewsTotal({ webSearch: { pages: [{ collectible: true }, { collectible: true }, { collectible: false }] } }),
    ).toBe(2);
    expect(readNewsTotal({})).toBe(4);
    expect(readNewsTotal(null)).toBe(4);
    expect(readNewsTotal({ webSearch: { gate: { requiresCollected: "bad" } } })).toBe(4);
  });

  it("每个阶段都有非空指引，且不含任何答案明文与 v0.3 禁用字样", () => {
    const samples: Record<string, AgentProgress> = {
      "ch2-recycle": ch2Progress(),
      "ch2-zip": ch2Progress({ memoRestored: true }),
      "ch2-log-gap": ch2Progress({ memoRestored: true, zipOpened: true }),
      "ch2-duty": ch2Progress({ memoRestored: true, zipOpened: true, logGapSolved: true }),
      "ch2-2026-search": ch2Progress({ ...AFTER_DUTY, newsClues: newsClues(1) }),
      "ch2-2026-source": ch2Progress({ ...AFTER_DUTY, newsClues: ALL_NEWS }),
      "ch2-2026-return": ch2Progress({ ...AFTER_DUTY, newsClues: ALL_NEWS, passphraseAccepted: true }),
      "ch2-shadow": ch2Progress(RETURNED_FLAGS),
      "ch2-access-card": ch2Progress(PART1_FLAGS),
      "ch2-merge": ch2Progress(MERGE_READY_FLAGS),
      "ch2-cleanup": ch2Progress(TWISTED_FLAGS),
      "ch2-end": ch2Progress(RESCUED_FLAGS),
      "ch2-complete": ch2Progress(CLUE_SENT_FLAGS),
    };
    expect(Object.keys(samples).sort()).toEqual([...CH2_STAGE_ORDER].sort());
    for (const stage of CH2_STAGE_ORDER) {
      const p = samples[stage];
      expect(p, stage).toBeDefined();
      const guidance = buildStageGuidance(p!);
      expect(guidance, stage).toBe(buildCh2StageGuidance(p!));
      assertSafeGuidance(guidance, stage);
    }
    // 排班表已解但故障未完成：指引提示等待，不催促后续谜题
    expect(buildCh2StageGuidance(ch2Progress({ memoRestored: true, zipOpened: true, dutySolved: true }))).toContain(
      "不对劲",
    );
  });

  it("progress.ts 的 deriveStage / buildStageGuidance / buildGreetingText 对第二章分流", () => {
    const p = ch2Progress({ ...AFTER_DUTY, newsClues: newsClues(1) });
    expect(deriveStage(p)).toBe("ch2-2026-search");
    expect(buildStageGuidance(p)).toContain("浏览器");
    expect(buildGreetingText(p)).toBe(CH2_WELCOME_2026_LINES[0]);
    expect(buildGreetingText(ch2Progress())).toBe(CH2_ENTER_LINE);
    expect(buildCh2GreetingText(ch2Progress(RETURNED_FLAGS))).toBe(CH2_RETURNED_LINE);
    expect(
      buildCh2GreetingText(ch2Progress({ ...RETURNED_FLAGS, handoverMerged: true })),
    ).toBe(CH2_MERGED_LINE);
  });

  it("章节进度签名随第二章进度变化（用于重置久未进展计时）", () => {
    const base = progressSignature(ch2Progress());
    expect(progressSignature(ch2Progress({ memoRestored: true }))).not.toBe(base);
    expect(progressSignature(ch2Progress({ ...AFTER_DUTY, newsClues: newsClues(1) }))).not.toBe(
      progressSignature(ch2Progress({ ...AFTER_DUTY, newsClues: newsClues(4) })),
    );
    // v0.3 flags 变化同样产生新签名
    const zipFlags = { memoRestored: true, zipOpened: true };
    expect(progressSignature(ch2Progress({ ...zipFlags, logGapSolved: true }))).not.toBe(
      progressSignature(ch2Progress(zipFlags)),
    );
    const chain = [PART1_FLAGS, CARD_FLAGS, { ...CARD_FLAGS, floppyRecovered: true }, MERGED_FLAGS, TWISTED_FLAGS, RESCUED_FLAGS, CLUE_SENT_FLAGS];
    for (let i = 1; i < chain.length; i += 1) {
      expect(progressSignature(ch2Progress(chain[i]!)), `chain#${i}`).not.toBe(
        progressSignature(ch2Progress(chain[i - 1]!)),
      );
    }
    // activeScene 单独为 "zhou" 时不产生多余变化
    expect(progressSignature(ch2Progress({ activeScene: "zhou" }))).toBe(base);
  });

  it("LLM 上下文仍是 6 字段白名单（不含第二章 flags / newsClues / 答案）", () => {
    const p = ch2Progress({
      ...AFTER_DUTY,
      newsClues: ALL_NEWS,
      memo: "私人记事本内容",
      secret: FORBIDDEN_FRAGMENTS[0],
    });
    const ctx = buildLlmContext(p);
    expect(Object.keys(ctx).sort()).toEqual([
      "chapterId",
      "hintLevels",
      "hintsUsed",
      "solvedPuzzles",
      "stage",
      "wrongAttempts",
    ]);
    expect(ctx).toMatchObject({ chapterId: "chapter-02", stage: "ch2-2026-source" });
    const json = JSON.stringify(ctx).toLowerCase();
    expect(json).not.toContain("news");
    expect(json).not.toContain("私人记事本");
    expect(json).not.toContain(FORBIDDEN_FRAGMENTS[0]);
  });
});

describe("第二章提示选择（hints 数据驱动）", () => {
  it("HINT_ORDER 含 v0.3/v1.2 新提示且顺序正确（hint-commit-forge 在第一章末尾，hint-ghost-entry 在 log-gap 后 duty 前）", () => {
    // 第一章 9 条 + v1.1 hint-commit-forge = 10 条，其后为第二章提示
    expect(HINT_ORDER.slice(9, 10)).toEqual(["hint-commit-forge"]);
    expect(HINT_ORDER.slice(10)).toEqual([...CH2_HINT_ORDER]);
    const expectedOrder: string[] = [
      "hint-recycle",
      "hint-zip",
      "hint-log-gap",
      "hint-ghost-entry",
      "hint-duty",
      "hint-2026-search",
      "hint-2026-source",
      "hint-passphrase",
      "hint-shadow",
      "hint-access-card",
      "hint-merge",
      "hint-cleanup",
    ];
    expect([...CH2_HINT_ORDER]).toEqual(expectedOrder);
    for (let i = 0; i < expectedOrder.length; i += 1) {
      expect(HINT_ORDER.indexOf(expectedOrder[i] as (typeof HINT_ORDER)[number])).toBe(i + 10);
    }
    expect(CH2_HINT_ORDER.indexOf("hint-ghost-entry")).toBe(CH2_HINT_ORDER.indexOf("hint-log-gap") + 1);
    expect(CH2_HINT_ORDER.indexOf("hint-ghost-entry")).toBe(CH2_HINT_ORDER.indexOf("hint-duty") - 1);
  });

  it("周工笔记本阶段按顺序给出 hint-recycle → hint-zip → hint-log-gap → hint-duty", () => {
    expect(chooseNextHint(ch2Progress(), CH2_HINTS).hint?.id).toBe("hint-recycle");
    expect(chooseNextHint(ch2Progress({ memoRestored: true }), CH2_HINTS).hint?.id).toBe("hint-zip");
    // v0.3：zip 后先给 hint-log-gap
    expect(getActiveHints(ch2Progress({ memoRestored: true, zipOpened: true }), CH2_HINTS).map((h) => h.id)).toEqual([
      "hint-log-gap",
      "hint-duty",
    ]);
    expect(
      chooseNextHint(ch2Progress({ memoRestored: true, zipOpened: true }), CH2_HINTS).hint?.id,
    ).toBe("hint-log-gap");
    // log-gap 看完仍未解出 → 顺延到 hint-duty（不阻塞）
    const logGapExhausted = ch2Progress(
      { memoRestored: true, zipOpened: true },
      { hintLevels: { "hint-log-gap": 3 } },
    );
    expect(chooseNextHint(logGapExhausted, CH2_HINTS).hint?.id).toBe("hint-duty");
    // 解出 log-gap → 只剩 hint-duty
    expect(
      chooseNextHint(ch2Progress({ memoRestored: true, zipOpened: true, logGapSolved: true }), CH2_HINTS).hint?.id,
    ).toBe("hint-duty");
    // 排班表已解、故障未完成：没有待办提示（即使旧存档缺 logGapSolved）
    expect(
      chooseNextHint(
        ch2Progress({ memoRestored: true, zipOpened: true, dutySolved: true }),
        CH2_HINTS,
      ).hint,
    ).toBeNull();
  });

  it("2026 段：未集齐 4 篇 → hint-2026-search；集齐 → source 看完后 hint-passphrase", () => {
    const search = ch2Progress({ ...AFTER_DUTY, newsClues: newsClues(3) });
    expect(getActiveHints(search, CH2_HINTS).map((h) => h.id)).toEqual(["hint-2026-search"]);

    const all = ch2Progress({ ...AFTER_DUTY, newsClues: ALL_NEWS });
    expect(getActiveHints(all, CH2_HINTS).map((h) => h.id)).toEqual([
      "hint-2026-source",
      "hint-passphrase",
    ]);
    // 先看 source 的三级
    const src = chooseNextHint(all, CH2_HINTS);
    expect(src.hint?.id).toBe("hint-2026-source");
    expect(src.level).toBe(0);

    const sourceExhausted = ch2Progress(
      { ...AFTER_DUTY, newsClues: ALL_NEWS },
      { hintLevels: { "hint-2026-source": 3 } },
    );
    const pass = chooseNextHint(sourceExhausted, CH2_HINTS);
    expect(pass.hint?.id).toBe("hint-passphrase");
    expect(pass.level).toBe(0);

    // 已接受口令：2026 段没有待办提示
    const accepted = ch2Progress({ ...AFTER_DUTY, newsClues: ALL_NEWS, passphraseAccepted: true });
    expect(getActiveHints(accepted, CH2_HINTS)).toEqual([]);
  });

  it("2026 场景下只挂 2026 提示（不挂 log-gap/access-card/cleanup）；回到周工后不显示 2026 提示", () => {
    const on2026 = ch2Progress({ memoRestored: true, on2026: true, glitchedTo2026: true });
    expect(isCh2HintPending("hint-recycle", on2026)).toBe(false);
    expect(isCh2HintPending("hint-log-gap", on2026)).toBe(false);
    expect(isCh2HintPending("hint-access-card", on2026)).toBe(false);
    expect(isCh2HintPending("hint-cleanup", on2026)).toBe(false);
    expect(isCh2HintPending("hint-2026-search", on2026)).toBe(true);
    // 即使已合并/已反转且未存活，2026 场景也只挂 2026 提示、不挂 cleanup
    const on2026Later = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      dutySolved: true,
      glitchedTo2026: true,
      on2026: true,
      activeScene: "2026",
      returnedToZhou: true,
      handoverMerged: true,
      twistSeen: true,
    });
    expect(getActiveHints(on2026Later, CH2_HINTS).map((h) => h.id)).toEqual(["hint-2026-search"]);

    const returned = ch2Progress({ ...RETURNED_FLAGS, memoRestored: false });
    expect(isCh2HintPending("hint-2026-search", returned)).toBe(false);
    expect(isCh2HintPending("hint-passphrase", returned)).toBe(false);
    expect(isCh2HintPending("hint-shadow", returned)).toBe(true);
  });

  it("回到周工后：hint-shadow → hint-access-card → hint-merge → hint-cleanup → 无提示", () => {
    expect(chooseNextHint(ch2Progress(RETURNED_FLAGS), CH2_HINTS).hint?.id).toBe("hint-shadow");
    // 影子账号完成后：先 access-card（其后仍有 merge）
    expect(getActiveHints(ch2Progress(PART1_FLAGS), CH2_HINTS).map((h) => h.id)).toEqual([
      "hint-access-card",
      "hint-merge",
    ]);
    expect(chooseNextHint(ch2Progress(PART1_FLAGS), CH2_HINTS).hint?.id).toBe("hint-access-card");
    // 卡号确认后：access-card 不再待办
    expect(getActiveHints(ch2Progress(CARD_FLAGS), CH2_HINTS).map((h) => h.id)).toEqual(["hint-merge"]);
    expect(chooseNextHint(ch2Progress(CARD_FLAGS), CH2_HINTS).hint?.id).toBe("hint-merge");
    // 合并后（未存活）：hint-cleanup
    expect(getActiveHints(ch2Progress(MERGED_FLAGS), CH2_HINTS).map((h) => h.id)).toEqual(["hint-cleanup"]);
    expect(chooseNextHint(ch2Progress(MERGED_FLAGS), CH2_HINTS).hint?.id).toBe("hint-cleanup");
    expect(chooseNextHint(ch2Progress(TWISTED_FLAGS), CH2_HINTS).hint?.id).toBe("hint-cleanup");
    // 存活后：无待办
    expect(chooseNextHint(ch2Progress(RESCUED_FLAGS), CH2_HINTS).hint).toBeNull();
  });

  it("旧存档/跳过路径：未确认卡号但已合并时不串 access-card；已通关旧存档不催 cleanup", () => {
    // 跳过 access-card 直接合并：access-card 不再待办，cleanup 优先
    const mergedNoCard = ch2Progress({ ...PART1_FLAGS, floppyRecovered: true, handoverMerged: true });
    expect(isCh2HintPending("hint-access-card", mergedNoCard)).toBe(false);
    expect(chooseNextHint(mergedNoCard, CH2_HINTS).hint?.id).toBe("hint-cleanup");
    // 已通关旧存档（clueEmailSent=true，缺 filesRescued）：不催 cleanup
    const oldComplete = ch2Progress({ ...MERGED_FLAGS, twistSeen: true, clueEmailSent: true });
    expect(isCh2HintPending("hint-cleanup", oldComplete)).toBe(false);
    expect(chooseNextHint(oldComplete, CH2_HINTS).hint).toBeNull();
    // 旧存档在 2026（无 logGapSolved）：不挂 hint-log-gap
    const oldOn2026 = ch2Progress({ ...AFTER_DUTY, logGapSolved: false, newsClues: {} });
    expect(isCh2HintPending("hint-log-gap", oldOn2026)).toBe(false);
    expect(chooseNextHint(oldOn2026, CH2_HINTS).hint?.id).toBe("hint-2026-search");
  });

  it("content.hints 缺少新提示时安全跳过、不崩溃", () => {
    const oldHints = CH2_HINTS.filter(
      (h) => !["hint-log-gap", "hint-access-card", "hint-cleanup"].includes(h.id),
    );
    // log-gap 阶段没有 hint-log-gap 内容 → 直接顺延到 hint-duty，不崩
    expect(
      chooseNextHint(ch2Progress({ memoRestored: true, zipOpened: true }), oldHints).hint?.id,
    ).toBe("hint-duty");
    // access-card 阶段 → 顺延到 merge（需要 shape：CARD_FLAGS 已卡号但缺内容仍不崩？用 PART1 无 card 内容）
    expect(chooseNextHint(ch2Progress(PART1_FLAGS), oldHints, 4).hint?.id).toBe("hint-merge");
    // cleanup 阶段 → 无内容时返回 null（进入“换个方向”指引路径）
    expect(chooseNextHint(ch2Progress(TWISTED_FLAGS), oldHints, 4).hint).toBeNull();
    expect(chooseNextHint(ch2Progress(), [], 4).hint).toBeNull();
  });

  it("第一章进度不会命中第二章提示（防止跨章串提示），第二章不命中第一章提示", () => {
    const ch1 = ch1Progress();
    for (const hint of CH2_HINTS) {
      expect(isHintPending(hint.id, ch1), hint.id).toBe(false);
    }
    expect(chooseNextHint(ch1, CH2_HINTS).hint).toBeNull();
    expect(isHintPending("hint-owner-password", ch2Progress())).toBe(false);
    expect(isHintPending("hint-recycle", ch2Progress())).toBe(true);
    // v1.1/v1.2 新提示同样不跨章串号
    expect(
      isHintPending(
        "hint-ghost-entry",
        ch1Progress({
          memoRestored: true,
          zipOpened: true,
          workLogsRead: Object.fromEntries(
            Array.from({ length: 23 }, (_, i) => [`10-${String(i + 1).padStart(2, "0")}`, true]),
          ),
        }),
      ),
    ).toBe(false);
    expect(isHintPending("hint-commit-forge", ch2Progress({ siteAdminLoggedIn: true }))).toBe(false);
  });

describe("第二章 v1.2 pz2-ghost-entry 的 agent 支持", () => {
  function logsRead(count: number): Record<string, boolean> {
    const result: Record<string, boolean> = {};
    for (let i = 1; i <= count; i += 1) result[`10-${String(i).padStart(2, "0")}`] = true;
    return result;
  }

  it("countWorkLogsRead 兼容对象与数组、去重并过滤非法值", () => {
    expect(countWorkLogsRead(ch2Progress())).toBe(0);
    expect(countWorkLogsRead(ch2Progress({ workLogsRead: logsRead(23) }))).toBe(23);
    expect(
      countWorkLogsRead(
        ch2Progress({ workLogsRead: { "10-01": true, "10-02": false, "bad": true, "10-03": true } }),
      ),
    ).toBe(2);
    // 数组形式（可含 .txt 后缀、重复项）
    expect(
      countWorkLogsRead(ch2Progress({ workLogsRead: ["10-01", "10-01.txt", "10-02", "nope", 42] })),
    ).toBe(2);
    expect(countWorkLogsRead(ch2Progress({ workLogsRead: "bad" }))).toBe(0);
    expect(hasReadEnoughWorkLogs(ch2Progress({ workLogsRead: logsRead(22) }))).toBe(false);
    expect(hasReadEnoughWorkLogs(ch2Progress({ workLogsRead: logsRead(23) }))).toBe(true);
    expect(hasReadEnoughWorkLogs(ch2Progress({ workLogsRead: logsRead(24) }))).toBe(true);
  });

  it("读 23 页前不待办；读满后待办且位于 hint-log-gap 之后、hint-duty 之前", () => {
    const twentyTwo = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      workLogsRead: logsRead(22),
    });
    expect(isCh2HintPending("hint-ghost-entry", twentyTwo)).toBe(false);
    expect(chooseNextHint(twentyTwo, CH2_HINTS).hint?.id).toBe("hint-log-gap");

    const readAll = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      workLogsRead: logsRead(23),
    });
    expect(isCh2HintPending("hint-ghost-entry", readAll)).toBe(true);
    expect(getActiveHints(readAll, CH2_HINTS).map((h) => h.id)).toEqual([
      "hint-log-gap",
      "hint-ghost-entry",
      "hint-duty",
    ]);
    // log-gap 的三级看完 → 顺延到 hint-ghost-entry（在 hint-duty 之前）
    const logGapExhausted = ch2Progress(
      { memoRestored: true, zipOpened: true, workLogsRead: logsRead(23) },
      { hintLevels: { "hint-log-gap": 3 } },
    );
    expect(chooseNextHint(logGapExhausted, CH2_HINTS).hint?.id).toBe("hint-ghost-entry");
    // 即使没解 log-gap，ghost-entry 看完也会顺延到 hint-duty，不阻塞主线
    const ghostExhausted = ch2Progress(
      { memoRestored: true, zipOpened: true, workLogsRead: logsRead(23) },
      { hintLevels: { "hint-log-gap": 3, "hint-ghost-entry": 3 } },
    );
    expect(chooseNextHint(ghostExhausted, CH2_HINTS).hint?.id).toBe("hint-duty");
  });

  it("读完 23 页后即使已解 log-gap / 已过 duty 仍待办；解出后不再待办", () => {
    const logGapSolved = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      logGapSolved: true,
      workLogsRead: logsRead(23),
    });
    expect(getActiveHints(logGapSolved, CH2_HINTS).map((h) => h.id)).toEqual([
      "hint-ghost-entry",
      "hint-duty",
    ]);
    expect(chooseNextHint(logGapSolved, CH2_HINTS).hint?.id).toBe("hint-ghost-entry");

    const dutySolved = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      logGapSolved: true,
      dutySolved: true,
      workLogsRead: logsRead(23),
    });
    expect(deriveCh2Stage(dutySolved)).toBe("ch2-duty");
    expect(isCh2HintPending("hint-ghost-entry", dutySolved)).toBe(true);

    const found = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      logGapSolved: true,
      workLogsRead: logsRead(23),
      ghostEntryFound: true,
    });
    expect(isGhostEntryFound(found)).toBe(true);
    expect(isCh2HintPending("hint-ghost-entry", found)).toBe(false);
    expect(chooseNextHint(found, CH2_HINTS).hint?.id).toBe("hint-duty");
    // 仅 solvedPuzzles 记录也视为已解出
    expect(
      isGhostEntryFound(ch2Progress({}, { solvedPuzzles: ["pz2-ghost-entry"] })),
    ).toBe(true);
    // 数组形式的已读记录同样生效
    const arrayRead = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      logGapSolved: true,
      workLogsRead: Array.from({ length: 23 }, (_, i) => `10-${String(i + 1).padStart(2, "0")}.txt`),
    });
    expect(isCh2HintPending("hint-ghost-entry", arrayRead)).toBe(true);
  });

  it("2026 / 已返回 / 已合并场景不挂 hint-ghost-entry（2026 仍只挂 2026 提示）", () => {
    const on2026 = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      logGapSolved: true,
      dutySolved: true,
      glitchedTo2026: true,
      on2026: true,
      workLogsRead: logsRead(24),
    });
    expect(getActiveHints(on2026, CH2_HINTS).map((h) => h.id)).toEqual(["hint-2026-search"]);
    expect(isCh2HintPending("hint-ghost-entry", on2026)).toBe(false);

    // 故障转场开始但尚未进入 2026：也不再挂旧提示
    const glitching = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      logGapSolved: true,
      dutySolved: true,
      glitchedTo2026: true,
      workLogsRead: logsRead(24),
    });
    expect(isCh2HintPending("hint-ghost-entry", glitching)).toBe(false);

    const returned = ch2Progress({
      ...RETURNED_FLAGS,
      workLogsRead: logsRead(24),
    });
    expect(isCh2HintPending("hint-ghost-entry", returned)).toBe(false);
    expect(getActiveHints(returned, CH2_HINTS).map((h) => h.id)).not.toContain("hint-ghost-entry");

    const merged = ch2Progress({
      ...RETURNED_FLAGS,
      "downloaded:handover.part1": true,
      handoverMerged: true,
      workLogsRead: logsRead(24),
    });
    expect(isCh2HintPending("hint-ghost-entry", merged)).toBe(false);
    expect(getActiveHints(merged, CH2_HINTS).map((h) => h.id)).toEqual(["hint-cleanup"]);
  });

  it("content.hints 缺 hint-ghost-entry 时安全跳过、不崩溃", () => {
    const withoutGhost = CH2_HINTS.filter((h) => h.id !== "hint-ghost-entry");
    const readAll = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      logGapSolved: true,
      workLogsRead: logsRead(23),
    });
    expect(chooseNextHint(readAll, withoutGhost).hint?.id).toBe("hint-duty");
    const logGapStage = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      workLogsRead: logsRead(23),
    });
    expect(chooseNextHint(logGapStage, withoutGhost).hint?.id).toBe("hint-log-gap");
  });

  it("ghostEntryFound / workLogsRead / ghostEntryFile 纳入活动与进度签名（重置识别与久未进展重置）", () => {
    expect(hasCh2ProgressActivity(ch2Progress())).toBe(false);
    expect(hasCh2ProgressActivity(ch2Progress({ workLogsRead: logsRead(1) }))).toBe(true);
    expect(hasCh2ProgressActivity(ch2Progress({ ghostEntryFound: true }))).toBe(true);
    expect(hasCh2ProgressActivity(ch2Progress({ ghostEntryFile: "log.txt" }))).toBe(true);

    const base = progressSignature(ch2Progress({ memoRestored: true, zipOpened: true }));
    expect(progressSignature(ch2Progress({ memoRestored: true, zipOpened: true, workLogsRead: logsRead(2) }))).not.toBe(base);
    expect(
      progressSignature(ch2Progress({ memoRestored: true, zipOpened: true, workLogsRead: logsRead(2), ghostEntryFound: true })),
    ).not.toBe(progressSignature(ch2Progress({ memoRestored: true, zipOpened: true, workLogsRead: logsRead(2) })));
    // 同一份已读记录（对象/数组形式）签名一致
    const asObject = logsRead(5);
    const asArray = Object.keys(asObject);
    expect(
      progressSignature(ch2Progress({ memoRestored: true, zipOpened: true, workLogsRead: asObject })),
    ).toBe(
      progressSignature(ch2Progress({ memoRestored: true, zipOpened: true, workLogsRead: asArray })),
    );

    // 进度重置识别：上一份有已读日志痕迹、现在归零 → 重新播入场台词
    let tracker = createProactiveTracker();
    const withLogs = ch2Progress({ memoRestored: true, zipOpened: true, workLogsRead: logsRead(23) });
    tracker = evaluateProactive(ch2Progress(), tracker, { now: 1_000 }).tracker;
    tracker = evaluateProactive(withLogs, tracker, { now: 2_000 }).tracker;
    const afterReset = evaluateProactive(ch2Progress(), tracker, { now: 3_000 });
    expect(afterReset.messages.map((m) => m.key)).toEqual(["ch2:enter"]);
  });

  it("v1.2 固定台词/指引/新提示占位文案安全（无答案与禁用词）", () => {
    const ghostHint = CH2_HINTS.find((h) => h.id === "hint-ghost-entry");
    expect(ghostHint).toBeDefined();
    assertSafeCh2(`${ghostHint?.title ?? ""}${(ghostHint?.steps ?? []).join("")}`, "hint-ghost-entry");
    const readAll = ch2Progress({
      memoRestored: true,
      zipOpened: true,
      workLogsRead: logsRead(23),
    });
    assertSafeGuidance(buildCh2StageGuidance(readAll), "log-gap-stage-with-logs");
    assertSafeGuidance(buildCh2StageGuidance(ch2Progress({ memoRestored: true, zipOpened: true, logGapSolved: true })), "duty-stage");
  });
});

  it("旧闻总数按 content.webSearch 推导（传出 newsTotal 时生效）", () => {
    const twoOfThree = ch2Progress({ ...AFTER_DUTY, newsClues: newsClues(2) });
    expect(chooseNextHint(twoOfThree, CH2_HINTS, 3).hint?.id).toBe("hint-2026-search");
    expect(chooseNextHint(twoOfThree, CH2_HINTS, 2).hint?.id).toBe("hint-2026-source");
  });

  it("点击提示走 gameStore.revealHint：递增 hintsUsed 并持久化 hintLevels（含 2026 段）", () => {
    setupCh2Store({ ...AFTER_DUTY, newsClues: {} });
    const first = handleQuickAction("hint", storeProgress(), CH2_HINTS, { revealHint: storeReveal }, 0, {
      newsTotal: 4,
    });
    expect(first.revealedHint).toEqual({ hintId: "hint-2026-search", level: 1, total: 3 });
    expect(first.messages[0]).toContain("搜旧闻");
    expect(storeStats().hintsUsed).toBe(1);
    expect(storeHintLevels()).toEqual({ "hint-2026-search": 1 });

    const second = handleFreeInput("我卡住了，给点提示", storeProgress(), CH2_HINTS, {
      revealHint: storeReveal,
    }, 0, { newsTotal: 4 });
    expect(second.intent).toBe("hint");
    expect(second.revealedHint).toEqual({ hintId: "hint-2026-search", level: 2, total: 3 });
    expect(storeStats().hintsUsed).toBe(2);
    expect(storeHintLevels()).toEqual({ "hint-2026-search": 2 });
  });

  it("v0.3 新提示（hint-access-card / hint-cleanup）同样走 revealHint 计数并持久化", () => {
    setupCh2Store(PART1_FLAGS);
    const cardReply = handleQuickAction("hint", storeProgress(), CH2_HINTS, { revealHint: storeReveal }, 0, {
      newsTotal: 4,
    });
    expect(cardReply.revealedHint).toEqual({ hintId: "hint-access-card", level: 1, total: 3 });
    expect(cardReply.messages[0]).toContain("第一级");
    expect(storeStats().hintsUsed).toBe(1);
    expect(storeHintLevels()).toEqual({ "hint-access-card": 1 });

    setupCh2Store(TWISTED_FLAGS);
    const cleanupReply = handleFreeInput("卡住了，给点提示", storeProgress(), CH2_HINTS, {
      revealHint: storeReveal,
    }, 0, { newsTotal: 4 });
    expect(cleanupReply.intent).toBe("hint");
    expect(cleanupReply.revealedHint).toEqual({ hintId: "hint-cleanup", level: 1, total: 3 });
    expect(storeStats().hintsUsed).toBe(1);
    expect(storeHintLevels()).toEqual({ "hint-cleanup": 1 });
  });

  it("提示全部看完后不再计数，改给当前目标指引（不直接给答案）", () => {
    setupCh2Store({ ...AFTER_DUTY, newsClues: {} });
    for (let i = 0; i < 3; i += 1) {
      handleQuickAction("hint", storeProgress(), CH2_HINTS, { revealHint: storeReveal }, 0, { newsTotal: 4 });
    }
    expect(storeStats().hintsUsed).toBe(3);
    const fourth = handleQuickAction("hint", storeProgress(), CH2_HINTS, { revealHint: storeReveal }, 0, {
      newsTotal: 4,
    });
    expect(fourth.revealedHint).toBeUndefined();
    expect(fourth.messages[0]).toContain("换个方向");
    expect(storeStats().hintsUsed).toBe(3);
    assertSafeCh2(fourth.messages[0] ?? "", "exhausted");
  });

  it("“我该做什么”快捷按钮给出第二章指引，不计数", () => {
    const reveal = vi.fn(storeReveal);
    const goal = handleQuickAction("goal", ch2Progress(), CH2_HINTS, { revealHint: reveal }, 0, {
      newsTotal: 4,
    });
    expect(goal.messages[0]).toContain("回收站");
    expect(reveal).not.toHaveBeenCalled();
  });
});

describe("第二章 / 2026 主动台词（proactive）", () => {
  it("进入第二章先说入场地台词一次，之后不重复", () => {
    let tracker = createProactiveTracker();
    const p = ch2Progress();
    const first = evaluateProactive(p, tracker, { now: 1_000 });
    expect(first.messages).toHaveLength(1);
    expect(first.messages[0]).toMatchObject({ key: "ch2:enter", kind: "greeting", text: CH2_ENTER_LINE });
    assertSafeCh2(first.messages[0].text, "enter");
    tracker = first.tracker;

    expect(evaluateProactive(p, tracker, { now: 2_000 }).messages).toEqual([]);
  });

  it("早期有进展时小猫.exe 台词一次性出现", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    const withMemo = ch2Progress({ memoRestored: true });
    const result = evaluateProactive(withMemo, tracker, { now: 2_000 });
    expect(result.messages.map((m) => m.key)).toEqual(["ch2:cat-exe"]);
    expect(result.messages[0]?.text).toBe(CH2_CAT_EXE_LINE);
    assertSafeCh2(result.messages[0]?.text ?? "", "cat-exe");
    tracker = result.tracker;

    const again = evaluateProactive(ch2Progress({ memoRestored: true, zipOpened: true }), tracker, {
      now: 3_000,
    });
    expect(again.messages).toEqual([]);
    tracker = again.tracker;

    // 进入 2026 后不再触发
    const on2026 = ch2Progress({ ...AFTER_DUTY, newsClues: {} });
    const welcome = evaluateProactive(on2026, tracker, { now: 4_000 });
    expect(welcome.messages.every((m) => m.key.startsWith("ch2:welcome-2026:"))).toBe(true);
  });

  it("进入 2026 桌面自动弹一次 §7.1 欢迎台词，返回后再进不重复", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    tracker = evaluateProactive(ch2Progress({ memoRestored: true }), tracker, { now: 2_000 }).tracker;

    const on2026 = ch2Progress({ ...AFTER_DUTY, newsClues: {} });
    const first = evaluateProactive(on2026, tracker, { now: 3_000 });
    expect(first.messages).toHaveLength(CH2_WELCOME_2026_LINES.length);
    expect(first.messages.map((m) => m.text)).toEqual(CH2_WELCOME_2026_LINES);
    expect(first.messages[0]?.text).toBe("……欢迎回来。");
    expect(first.messages[0]?.kind).toBe("greeting");
    for (const message of first.messages) {
      expect(message.key.startsWith("ch2:welcome-2026:")).toBe(true);
      assertSafeCh2(message.text, message.key);
    }
    tracker = first.tracker;

    // 同一进度再评估不重复
    expect(evaluateProactive(on2026, tracker, { now: 4_000 }).messages).toEqual([]);

    // 返回周工电脑 → “你回来了”一次
    const returned = ch2Progress({ ...RETURNED_FLAGS, newsClues: {} });
    const back = evaluateProactive(returned, tracker, { now: 5_000 });
    expect(back.messages.map((m) => m.key)).toEqual(["ch2:returned"]);
    expect(back.messages[0]?.text).toBe(CH2_RETURNED_LINE);
    assertSafeCh2(back.messages[0]?.text ?? "", "returned");
    tracker = back.tracker;

    // 再次回到 2026（回看）：欢迎台词不重复
    const reenter = ch2Progress({ ...AFTER_DUTY, newsClues: {}, returnedToZhou: true, passphraseAccepted: true });
    expect(evaluateProactive(reenter, tracker, { now: 6_000 }).messages).toEqual([]);
  });

  it("集齐 4 篇旧闻但尚未打开周工日志页：不主动弹源代码启发台词，指引/提示门控不变", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    const three = ch2Progress({ ...AFTER_DUTY, newsClues: newsClues(3) });
    tracker = evaluateProactive(three, tracker, { now: 2_000 }).tracker;

    const all = ch2Progress({ ...AFTER_DUTY, newsClues: ALL_NEWS });
    const first = evaluateProactive(all, tracker, { now: 3_000 });
    expect(first.messages).toEqual([]);
    tracker = first.tracker;

    // 同一状态再次评估仍不弹（未打开周工日志页）
    expect(evaluateProactive(all, tracker, { now: 3_500 }).messages).toEqual([]);

    // 指引与提示按钮逻辑保持原样：指向去搜周工页，源代码/口令提示仍待办
    expect(buildCh2StageGuidance(all)).toContain("旧网页");
    expect(isCh2HintPending("hint-2026-source", all)).toBe(true);
    expect(isCh2HintPending("hint-passphrase", all)).toBe(true);
  });

  it("打开周工日志页（viewedZhouyiLog=true）且未接受口令：主动弹一次源代码启发台词，不出现口令原文", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    const three = ch2Progress({ ...AFTER_DUTY, newsClues: newsClues(3) });
    tracker = evaluateProactive(three, tracker, { now: 2_000 }).tracker;

    // 集齐 4 篇 → 未打开周工页：不弹
    const all = ch2Progress({ ...AFTER_DUTY, newsClues: ALL_NEWS });
    tracker = evaluateProactive(all, tracker, { now: 2_500 }).tracker;

    // 打开周工日志页（前端写入 viewedZhouyiLog = true）→ 弹一次
    const viewed = ch2Progress({ ...AFTER_DUTY, newsClues: ALL_NEWS, viewedZhouyiLog: true });
    const first = evaluateProactive(viewed, tracker, { now: 3_000 });
    expect(first.messages.map((m) => m.key)).toEqual(["ch2:source-hint"]);
    expect(first.messages[0]?.text).toBe(CH2_SOURCE_HINT_LINE);
    assertSafeCh2(first.messages[0]?.text ?? "", "source-hint");
    tracker = first.tracker;

    const again = evaluateProactive(viewed, tracker, { now: 4_000 });
    expect(again.messages).toEqual([]);
    tracker = again.tracker;

    // 接受口令后不重复
    const accepted = ch2Progress({
      ...AFTER_DUTY,
      newsClues: ALL_NEWS,
      viewedZhouyiLog: true,
      passphraseAccepted: true,
    });
    expect(evaluateProactive(accepted, tracker, { now: 5_000 }).messages).toEqual([]);
  });

  it("已接受口令后即使已打开周工日志页也不弹源代码启发台词", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    const three = ch2Progress({ ...AFTER_DUTY, newsClues: newsClues(3) });
    tracker = evaluateProactive(three, tracker, { now: 2_000 }).tracker;

    const accepted = ch2Progress({
      ...AFTER_DUTY,
      newsClues: ALL_NEWS,
      viewedZhouyiLog: true,
      passphraseAccepted: true,
    });
    expect(evaluateProactive(accepted, tracker, { now: 3_000 }).messages).toEqual([]);
  });

  it("源代码启发台词：刷新后（seenKeys 已持久化）不重复；重置后可重新触发", () => {
    const viewed = ch2Progress({ ...AFTER_DUTY, newsClues: ALL_NEWS, viewedZhouyiLog: true });
    // 先进入第二章，再到 2026 并打开周工日志页
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    const first = evaluateProactive(viewed, tracker, { now: 2_000 });
    const keys = first.messages.map((m) => m.key);
    expect(keys).toContain("ch2:source-hint");
    expect(keys.filter((key) => key === "ch2:source-hint")).toHaveLength(1);
    tracker = first.tracker;

    // 模拟刷新：新会话带入持久化的 ch2: seenKeys → 不重复
    const refreshed = createProactiveTracker();
    refreshed.seenKeys = first.tracker.seenKeys;
    expect(evaluateProactive(viewed, refreshed, { now: 3_000 }).messages).toEqual([]);

    // 刚打开周工页就刷新（ch2:source-hint 尚未持久化）：新会话首次评估仍会补发一次
    const unseen = evaluateProactive(viewed, createProactiveTracker(), { now: 3_500 });
    expect(unseen.messages.map((m) => m.key)).toContain("ch2:source-hint");

    // 模拟重置：进度全部归零后重新到达 2026 并打开周工日志页 → 再次触发
    const resetResult = evaluateProactive(ch2Progress(), tracker, { now: 4_000 });
    expect(resetResult.messages.map((m) => m.key)).toEqual(["ch2:enter"]);
    const retriggered = evaluateProactive(viewed, resetResult.tracker, { now: 5_000 });
    expect(retriggered.messages.map((m) => m.key)).toContain("ch2:source-hint");
  });

  it("回到周工后合并：只播合并台词（跳过过时的“你回来了”），反转完成后补一句", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    tracker = evaluateProactive(ch2Progress({ ...AFTER_DUTY, newsClues: {} }), tracker, { now: 2_000 }).tracker;

    // 返回与合并同时满足：只播合并台词
    const mergedResult = evaluateProactive(
      ch2Progress({ ...RETURNED_FLAGS, handoverMerged: true }),
      tracker,
      { now: 3_000 },
    );
    expect(mergedResult.messages.map((m) => m.key)).toEqual(["ch2:merged"]);
    expect(mergedResult.messages[0]?.text).toBe(CH2_MERGED_LINE);
    assertSafeCh2(mergedResult.messages[0]?.text ?? "", "merged");
    tracker = mergedResult.tracker;

    // 同一进度不重复
    const mergedFlags = ch2Progress({ ...RETURNED_FLAGS, handoverMerged: true });
    expect(evaluateProactive(mergedFlags, tracker, { now: 3_500 }).messages).toEqual([]);

    const twist = evaluateProactive({ ...mergedFlags, flags: { ...mergedFlags.flags, twistSeen: true } }, tracker, {
      now: 4_000,
    });
    expect(twist.messages.map((m) => m.key)).toEqual(["ch2:after-twist", "ch2:understood"]);
    expect(twist.messages[0]?.text).toBe(CH2_AFTER_TWIST_LINE);
    expect(twist.messages[1]?.text).toBe(CH2_UNDERSTOOD_LINE);
    assertSafeCh2(twist.messages[0]?.text ?? "", "after-twist");
    assertSafeCh2(twist.messages[1]?.text ?? "", "understood");
  });

  it("合并发生时的台词与白猫预置台词不冲突（黑猫不提及 Claude）", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    tracker = evaluateProactive(ch2Progress({ ...RETURNED_FLAGS }), tracker, { now: 2_000 }).tracker;
    const merged = evaluateProactive(
      ch2Progress({ ...RETURNED_FLAGS, "downloaded:handover.part1": true, handoverMerged: true }),
      tracker,
      { now: 3_000 },
    );
    expect(merged.messages.map((m) => m.key)).toEqual(["ch2:merged"]);
    expect(merged.messages[0]?.text).toBe(CH2_MERGED_LINE);
    assertSafeCh2(merged.messages[0]?.text ?? "", "merged");
    // 只发黑猫自己的一句短台词，不包含白猫的预置长台词
    expect((merged.messages[0]?.text ?? "").length).toBeLessThan(40);
  });

  it("v0.3：合并后 → 反转 → 清理存活，台词不重复刷屏且与指引/提示一致", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    tracker = evaluateProactive(ch2Progress(RETURNED_FLAGS), tracker, { now: 2_000 }).tracker;
    tracker = evaluateProactive(ch2Progress(PART1_FLAGS), tracker, { now: 2_500 }).tracker;

    const merged = evaluateProactive(ch2Progress(MERGED_FLAGS), tracker, { now: 3_000 });
    expect(merged.messages.map((m) => m.key)).toEqual(["ch2:merged"]);
    tracker = merged.tracker;
    // 合并后、反转前：指引听白猫；cleanup 提示已待办
    expect(deriveCh2Stage(ch2Progress(MERGED_FLAGS))).toBe("ch2-cleanup");
    expect(buildCh2StageGuidance(ch2Progress(MERGED_FLAGS))).toContain("白猫");
    expect(isCh2HintPending("hint-cleanup", ch2Progress(MERGED_FLAGS))).toBe(true);

    const twisted = evaluateProactive(ch2Progress(TWISTED_FLAGS), tracker, { now: 4_000 });
    expect(twisted.messages.map((m) => m.key)).toEqual(["ch2:after-twist", "ch2:understood"]);
    expect(twisted.messages.map((m) => m.text)).toEqual([CH2_AFTER_TWIST_LINE, CH2_UNDERSTOOD_LINE]);
    tracker = twisted.tracker;
    // 清理倒计时阶段同一进度不重复刷屏；指引给出拖 A: 软盘方向
    expect(evaluateProactive(ch2Progress(TWISTED_FLAGS), tracker, { now: 4_500 }).messages).toEqual([]);
    expect(buildCh2StageGuidance(ch2Progress(TWISTED_FLAGS))).toContain("A: 软盘");

    // 存活后：无新增清理台词，提示不再待办，指引转为 ch2-end
    const rescued = evaluateProactive(ch2Progress(RESCUED_FLAGS), tracker, { now: 5_000 });
    expect(rescued.messages).toEqual([]);
    tracker = rescued.tracker;
    expect(deriveCh2Stage(ch2Progress(RESCUED_FLAGS))).toBe("ch2-end");
    expect(isCh2HintPending("hint-cleanup", ch2Progress(RESCUED_FLAGS))).toBe(false);
    // 已发线索邮件（完成态）仍不刷屏
    expect(evaluateProactive(ch2Progress(CLUE_SENT_FLAGS), tracker, { now: 6_000 }).messages).toEqual([]);
  });

  it("刷新后（seenKeys 带入持久化记录）不重复；重置后可重新触发", () => {
    const persisted = createProactiveTracker();
    persisted.seenKeys = ["ch2:enter", "ch2:welcome-2026:0", "ch2:welcome-2026:1", "ch2:welcome-2026:2", "ch2:welcome-2026:3", "ch2:welcome-2026:4"];
    const firstAfterRefresh = evaluateProactive(ch2Progress(), persisted, { now: 1_000 });
    expect(firstAfterRefresh.messages).toEqual([]);
    const in2026 = evaluateProactive(ch2Progress({ ...AFTER_DUTY, newsClues: {} }), firstAfterRefresh.tracker, {
      now: 2_000,
    });
    expect(in2026.messages).toEqual([]);
    let tracker = in2026.tracker;

    // 进度重置：清掉已说记录，重新从“进入第二章”说起
    const resetResult = evaluateProactive(ch2Progress(), tracker, { now: 3_000 });
    expect(resetResult.messages.map((m) => m.key)).toEqual(["ch2:enter"]);
    tracker = resetResult.tracker;
    // 重置后重新到达 2026：欢迎台词再次触发
    const again = evaluateProactive(ch2Progress({ ...AFTER_DUTY, newsClues: {} }), tracker, { now: 4_000 });
    expect(again.messages.map((m) => m.text)).toEqual(CH2_WELCOME_2026_LINES);
  });

  it("中途刷新（未重置）落在 2026：新会话首次评估仍会补欢迎台词；已持久化则不重复", () => {
    const fresh = evaluateProactive(ch2Progress({ ...AFTER_DUTY, newsClues: {} }), createProactiveTracker(), {
      now: 1_000,
    });
    expect(fresh.messages.map((m) => m.text)).toEqual(CH2_WELCOME_2026_LINES);
  });

  it("从第一章切到第二章：不把切章误判为重置，第一章问候不重复，第一章事件基线不重放", () => {
    let tracker = createProactiveTracker();
    const ch1 = ch1Progress();
    const first = evaluateProactive(ch1, tracker, { now: 1_000 });
    expect(first.messages.map((m) => m.key)).toEqual([GREETING_KEY]);
    tracker = first.tracker;

    // 第一章有进度（ownerUnlocked）后切到第二章
    const ch1Progressed = ch1Progress({ ownerUnlocked: true });
    // 先记录第一章基线（不触发重置）
    const ch2First = evaluateProactive(ch2Progress(), tracker, { now: 2_000 });
    expect(ch2First.messages.map((m) => m.key)).toEqual(["ch2:enter"]);
    tracker = ch2First.tracker;

    // 切回第一章：已问候过不再重复；旧进度作为基线不重放事件
    const back = evaluateProactive(ch1Progressed, tracker, { now: 3_000 });
    expect(back.messages).toEqual([]);
    tracker = back.tracker;

    // 第一章继续推进：新事件照常点评
    const next = evaluateProactive(ch1Progress({ ownerUnlocked: true, mysqlLoggedIn: true }), tracker, {
      now: 4_000,
    });
    expect(next.messages.map((m) => m.key)).toEqual(["event:mysqlLoggedIn"]);
  });

  it("第二章连续错误：每满 3 次询问一次要不要给提示（不消耗 hintsUsed）", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    const baseFlags = { memoRestored: true, zipOpened: true, dutySolved: true };
    // 先消化早期“小猫.exe”一次性台词
    tracker = evaluateProactive(ch2Progress(baseFlags), tracker, { now: 1_500 }).tracker;
    const at = (wrongAttempts: number) => {
      const result = evaluateProactive(ch2Progress(baseFlags, { wrongAttempts }), tracker, {
        now: 2_000 + wrongAttempts,
        wrongThreshold: 3,
      });
      tracker = result.tracker;
      return result.messages;
    };
    expect(at(1)).toEqual([]);
    expect(at(2)).toEqual([]);
    const third = at(3);
    expect(third.map((m) => m.kind)).toEqual(["wrong-offer"]);
    expect(third[0]?.text).toContain("提示");
    expect(at(3)).toEqual([]);
    expect(at(6).map((m) => m.key)).toEqual(["ch2:wrong:6"]);
  });

  it("第二章久未进展：到阈值主动询问一次", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 0, idleMs: 1_000 }).tracker;
    expect(evaluateProactive(ch2Progress(), tracker, { now: 999, idleMs: 1_000 }).messages).toEqual([]);
    const idle = evaluateProactive(ch2Progress(), tracker, { now: 1_000, idleMs: 1_000 });
    expect(idle.messages.map((m) => m.kind)).toEqual(["idle-offer"]);
    tracker = idle.tracker;
    expect(evaluateProactive(ch2Progress(), tracker, { now: 2_000, idleMs: 1_000 }).messages).toEqual([]);
  });
});

describe("第二章一次性台词持久化（sessionStorage）", () => {
  function makeFakeStorage(): { storage: Storage; dump: () => Record<string, string> } {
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
    return { storage, dump: () => Object.fromEntries(map.entries()) };
  }

  it("ch2: 前缀的已说记录写入 sessionStorage；resetAgentSession 清空", () => {
    const { storage, dump } = makeFakeStorage();
    const globalWithWindow = globalThis as unknown as { window?: unknown };
    const previousWindow = globalWithWindow.window;
    globalWithWindow.window = { sessionStorage: storage };
    try {
      resetAgentSession();
      setAgentSessionTracker(
        evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker,
      );
      const saved = JSON.parse(dump()[AGENT_HEARD_STORAGE_KEY] ?? "[]") as string[];
      expect(saved).toContain("ch2:enter");
      expect(saved.every((key) => key.startsWith("ch2:"))).toBe(true);
      expect(loadPersistedAgentKeys()).toContain("ch2:enter");

      // 模拟“刷新”：新会话从 sessionStorage 读回已说记录 → 不重复入场台词
      const refreshed = createProactiveTracker();
      refreshed.seenKeys = loadPersistedAgentKeys();
      expect(evaluateProactive(ch2Progress(), refreshed, { now: 2_000 }).messages).toEqual([]);

      // 重置：清空持久化记录，入场台词可再次触发
      resetAgentSession();
      expect(dump()[AGENT_HEARD_STORAGE_KEY]).toBeUndefined();
      expect(loadPersistedAgentKeys()).toEqual([]);
      const afterReset = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 3_000 });
      expect(afterReset.messages.map((m) => m.key)).toEqual(["ch2:enter"]);
    } finally {
      if (previousWindow === undefined) delete globalWithWindow.window;
      else globalWithWindow.window = previousWindow;
    }
  });
});

describe("第二章文案安全扫描", () => {
  it("所有固定台词 / 兜底文案 / 默认口令文案均不含答案明文与 Claude", () => {
    const lines: Array<[string, string]> = [
      ["CH2_ENTER_LINE", CH2_ENTER_LINE],
      ["CH2_CAT_EXE_LINE", CH2_CAT_EXE_LINE],
      ["CH2_SOURCE_HINT_LINE", CH2_SOURCE_HINT_LINE],
      ["CH2_RETURNED_LINE", CH2_RETURNED_LINE],
      ["CH2_MERGED_LINE", CH2_MERGED_LINE],
      ["CH2_AFTER_TWIST_LINE", CH2_AFTER_TWIST_LINE],
      ["CH2_UNDERSTOOD_LINE", CH2_UNDERSTOOD_LINE],
      ["DEFAULT_PASSPHRASE_SUCCESS_TEXT", DEFAULT_PASSPHRASE_SUCCESS_TEXT],
      ["DEFAULT_PASSPHRASE_WRONG_TEXT", DEFAULT_PASSPHRASE_WRONG_TEXT],
      ["DEFAULT_PASSPHRASE_NOT_NOW_TEXT", DEFAULT_PASSPHRASE_NOT_NOW_TEXT],
      ["PASSPHRASE_NETWORK_LINE", PASSPHRASE_NETWORK_LINE],
      ...CH2_WELCOME_2026_LINES.map((line, index): [string, string] => [`welcome#${index}`, line]),
    ];
    for (const [label, line] of lines) {
      assertSafeCh2(line, label);
    }
  });
});
