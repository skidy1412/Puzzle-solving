import { describe, expect, it } from "vitest";
import type {
  BridgeConfig,
  ChapterState,
  EndingConfig,
  EndingNewsConfig,
  EndingSearchConfig,
  Flags,
  PlayerState,
} from "../api/types";
import {
  BRIDGE_REVISED_FLAG,
  BRIDGE_REVISED_NOTICE,
  CAT_CARRIED_FLAG,
  CHAPTER3_ACHIEVEMENTS,
  CLAUDE_SEEN_FLAG,
  CLOSING_SEEN_FLAG,
  COMMIT_SEEN_FLAG,
  DEFAULT_BRIDGE_MISMATCH_ERROR,
  ENDINGS_STORAGE_KEY,
  ENDING_SEEN_FLAG,
  NEWS_SEARCHED_FLAG,
  bridgeRevisedFlags,
  bridgeSelectionCanonical,
  applyBridgeTouchKey,
  canReviseBridge,
  classifyArchiveLine,
  classifyBridgeChannel,
  classifyBridgeChoice,
  computeChapter3Achievements,
  computeEndingScore,
  computeEndingTier,
  doesBridgeInputMatchSelection,
  normalizeBridgeInput,
  readNewsSearched,
  readSeenEndings,
  recordEndingSeen,
  resolveArchiveFlag,
  resolveArchiveName,
  resolveBridgeChoiceFlag,
  resolveBridgeChoiceFlagName,
  resolveBridgeFormatErrorText,
  resolveBridgeMaxSelect,
  resolveBridgeOptionIds,
  resolveBridgePuzzleId,
  resolveBridgeSubmittedFlag,
  resolveBridgeTouchKeys,
  resolveEndingTier,
  resolveEndingTierIds,
  resolveNewsBody,
  resolveNewsTitle,
  resolveScoreThresholds,
  splitArchiveLineValue,
  toggleArchiveReveal,
  toggleBridgeSelection,
  withNewsSearched,
  type EndingStorageLike,
} from "./chapter3Ending";

// 全部测试数据为伪造（不对应真实章节内容 / 答案）。

const fakeBridge: BridgeConfig = {
  title: "测试通道",
  headerLines: ["测试通道", "通道说明"],
  question: "问题？",
  options: [
    { id: "A", bytes: 4, text: "选项甲" },
    { id: "B", bytes: 4, text: "选项乙" },
    { id: "C", text: "选项丙" },
    { id: "D", bytes: 4, text: "选项丁" },
  ],
  maxSelect: 2,
  terminal: { title: "终端", notice: "不可粘贴", prompt: "输入：", formatErrorText: "格式：X+Y" },
  puzzleId: "pz-test-bridge",
  flag: "testSubmitted",
  choiceFlag: "testChoice",
  choiceFlagName: "testChosen",
};

const fakeNews: EndingNewsConfig = {
  titles: { AB: "标题AB", AC: "标题AC", AD: "标题AD", default: "标题DEFAULT" },
  bodies: {
    insight: {
      AB: "洞察-{来源}-{署名}-AB",
      AC: "洞察-{来源}-{署名}-AC",
      AD: "洞察-{来源}-{署名}-AD",
      default: "洞察-{来源}-{署名}-DEF",
    },
    restore: {
      AB: "还原-{来源}-{署名}-AB",
      AC: "还原-{来源}-AC",
      AD: "还原-AD",
      default: "还原-DEF",
    },
    price: {
      AB: "代价-{来源}-AB",
      AC: "代价-AC",
      AD: "代价-AD",
      default: "代价-DEF",
    },
  },
  sourcePrefix: { laok: "源甲", public: "源乙", keep: "源丙" },
  nameText: { zhougong: "署甲", anonymous: "署乙" },
};

const fakeSearch: EndingSearchConfig = {
  placeholder: "搜…",
  noResultText: "没有",
  resultCountTemplate: "找到 {n} 条相关结果",
  hotKeywords: ["热词甲", "热词乙"],
  pages: [
    { id: "dyn", kind: "main", title: "占位标题", snippet: "摘要", body: ["占位正文"], dynamic: true, source: "来源甲", date: "2024-03-16", url: "http://news.example/a", tags: ["热词甲"] },
    { id: "page-b", kind: "page", title: "B 页", snippet: "B 摘要", body: ["B 正文"], source: "来源乙", date: "2019-06-11", url: "http://bbs.example/b", tags: ["热词乙"] },
  ],
  milestones: { hongyuan: "dyn", wk01: "wk-01", chenhao: "page-b", zhougong: "ZERO_RESULT" },
  news: fakeNews,
};

const fakeEnding: EndingConfig = {
  claudeLines: ["一", "二", "三", "第四句"],
  closingLines: ["收一", "收二", "收三"],
  emptyChairLines: ["椅子一", "椅子二"],
  endings: {
    insight: { label: "档甲", catLine: "甲句" },
    restore: { label: "档乙", catLine: "乙句" },
    price: { label: "档丙", catLine: "", catSilent: true, catNote: "丙注" },
  },
  scoreThresholds: { insight: 88, restore: 60 },
  commits: {
    repoId: "repo-test",
    date: "03-01",
    time: "04:05",
    entries: [
      { year: 2010, message: "init", author: "alice" },
      { year: 2011, message: "chore: tune", author: "alice", detail: "tools/a.sh" },
      { year: 2013, message: "last", author: "（自动）" },
    ],
  },
  search: fakeSearch,
  archive: {
    caseNo: "CASE-T",
    lines: ["案件编号：CASE-T", "送 交 人：（空）", "协助调查：X", "姓　　名：（已涂黑）", "备　　注：（已涂黑）"],
    nameHover: "手写一行",
    remarkHover: "钢笔一行",
    placeholder: "（空）",
    options: [
      { id: "named", label: "甲称呼" },
      { id: "anon", label: "" },
    ],
    invalidText: "只写称呼。",
    flag: "testArchiveFlag",
  },
};

function chapterWithStats(wrongAttempts: number, hintsUsed: number): ChapterState {
  return {
    unlockedAccounts: [],
    solvedPuzzles: [],
    currentAccountId: null,
    readEmails: [],
    flags: {},
    notes: "",
    stats: { wrongAttempts, hintsUsed },
  };
}

function playerState(chapters: Record<string, ChapterState>): PlayerState {
  return {
    schemaVersion: 1,
    currentChapterId: "chapter-03",
    settings: { volume: 0.5, muted: false },
    chapters,
  };
}

function memoryStorage(initial: Record<string, string> = {}): EndingStorageLike & { dump: () => Record<string, string> } {
  const data: Record<string, string> = { ...initial };
  return {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? (data[key] as string) : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    dump: () => ({ ...data }),
  };
}

describe("外发通道：复选与手抄输入规范化", () => {
  it("复选最多 maxSelect 项；超出忽略并保持已选；再点取消", () => {
    const a = toggleBridgeSelection([], "A", 2);
    expect(a).toEqual({ selected: ["A"], outcome: "added" });
    const b = toggleBridgeSelection(a.selected, "B", 2);
    expect(b).toEqual({ selected: ["A", "B"], outcome: "added" });
    const c = toggleBridgeSelection(b.selected, "C", 2);
    expect(c).toEqual({ selected: ["A", "B"], outcome: "max" });
    const d = toggleBridgeSelection(c.selected, "A", 2);
    expect(d).toEqual({ selected: ["B"], outcome: "removed" });
    const e = toggleBridgeSelection(d.selected, "C", 2);
    expect(e).toEqual({ selected: ["B", "C"], outcome: "added" });
  });

  it("接受 A+B / A B / AB / 小写 / 多余空白，规范化为字母升序 + '+'", () => {
    expect(normalizeBridgeInput("a+b")).toEqual({ ok: true, canonical: "A+B" });
    expect(normalizeBridgeInput("  b + a  ")).toEqual({ ok: true, canonical: "A+B" });
    expect(normalizeBridgeInput("A B")).toEqual({ ok: true, canonical: "A+B" });
    expect(normalizeBridgeInput("AB")).toEqual({ ok: true, canonical: "A+B" });
    expect(normalizeBridgeInput("d+c")).toEqual({ ok: true, canonical: "C+D" });
    expect(normalizeBridgeInput("a + c")).toEqual({ ok: true, canonical: "A+C" });
  });

  it("格式错误：单字母 / 相同字母 / 三个字母 / 非选项字母 / 奇怪分隔", () => {
    for (const raw of ["", "A", "A+A", "A+B+C", "A-B", "A++B", "E+F", "1+2", "A B C"]) {
      expect(normalizeBridgeInput(raw)).toEqual({ ok: false });
    }
  });

  it("可选选项 id 来自内容（不限于 A–D）", () => {
    expect(normalizeBridgeInput("y+x", ["X", "Y", "Z", "W"])).toEqual({ ok: true, canonical: "X+Y" });
    expect(normalizeBridgeInput("a+b", ["X", "Y"])).toEqual({ ok: false });
  });

  it("配置解析（选项 id / 上限 / 格式错误文案 / flag 名）", () => {
    expect(resolveBridgeOptionIds(fakeBridge)).toEqual(["A", "B", "C", "D"]);
    expect(resolveBridgeMaxSelect(fakeBridge)).toBe(2);
    expect(resolveBridgeMaxSelect({})).toBe(2);
    expect(resolveBridgeFormatErrorText(fakeBridge)).toBe("格式：X+Y");
    expect(resolveBridgeFormatErrorText({})).toBe("格式：A+B");
    expect(resolveBridgePuzzleId(fakeBridge)).toBe("pz-test-bridge");
    expect(resolveBridgeSubmittedFlag(fakeBridge)).toBe("testSubmitted");
    expect(resolveBridgeChoiceFlag(fakeBridge)).toBe("testChoice");
    expect(resolveBridgeChoiceFlagName(fakeBridge)).toBe("testChosen");
    expect(resolveBridgeSubmittedFlag({})).toBe("submitted");
    expect(resolveBridgeChoiceFlag({})).toBe("bridgeChoice");
    expect(resolveBridgeChoiceFlagName({})).toBe("endingChosen");
  });

  it("渠道呈现形态：论坛 → forum；地址/回执 → terminal；其余 → silent", () => {
    expect(classifyBridgeChannel({ id: "x", label: "交", address: "a@b", receiptLines: ["回"] })).toBe("terminal");
    expect(classifyBridgeChannel({ id: "x", label: "发", forumLabel: "论坛", publishLabel: "发布" })).toBe("forum");
    expect(classifyBridgeChannel({ id: "x", label: "留" })).toBe("silent");
    expect(classifyBridgeChannel({ id: "x", label: "继", receiptLines: ["审核中"] })).toBe("terminal");
    expect(classifyBridgeChannel(null)).toBe("silent");
  });
});

describe("T-417：终端手抄与所选一致性、改选（再看一次通道）纯逻辑", () => {
  it("选择结论规范化为升序 pair（大小写/顺序容错）", () => {
    expect(bridgeSelectionCanonical(["B", "C"])).toBe("B+C");
    expect(bridgeSelectionCanonical(["c", "b"])).toBe("B+C");
    expect(bridgeSelectionCanonical(["A"])).toBeNull();
    expect(bridgeSelectionCanonical(["A", "A"])).toBeNull();
    expect(bridgeSelectionCanonical(["A", "B", "C"])).toBeNull();
    expect(bridgeSelectionCanonical([])).toBeNull();
  });

  it("手抄规范化 pair 必须与所选两项一致：B 选 B+C 输入 A+B → 不一致；输入 C+B → 一致", () => {
    const mismatch = normalizeBridgeInput("A+B", resolveBridgeOptionIds(fakeBridge));
    expect(mismatch.ok).toBe(true);
    if (mismatch.ok) expect(doesBridgeInputMatchSelection(["B", "C"], mismatch.canonical)).toBe(false);
    const ok = normalizeBridgeInput("C+B", resolveBridgeOptionIds(fakeBridge));
    expect(ok).toEqual({ ok: true, canonical: "B+C" });
    if (ok.ok) expect(doesBridgeInputMatchSelection(["B", "C"], ok.canonical)).toBe(true);
    expect(doesBridgeInputMatchSelection(["C", "B"], "B+C")).toBe(true);
    expect(doesBridgeInputMatchSelection(["B", "C"], "")).toBe(false);
    expect(doesBridgeInputMatchSelection([], "B+C")).toBe(false);
    expect(DEFAULT_BRIDGE_MISMATCH_ERROR).toBe("与所选结论不一致。");
  });

  it("canReviseBridge：submitted + endingChosen 已设 + 未改选过 才显示入口", () => {
    const base: Flags = { testSubmitted: true, testChosen: "c1" };
    expect(canReviseBridge(base, fakeBridge)).toBe(true);
    expect(canReviseBridge({ ...base, [BRIDGE_REVISED_FLAG]: true }, fakeBridge)).toBe(false);
    expect(canReviseBridge({ testChosen: "c1" }, fakeBridge)).toBe(false);
    expect(canReviseBridge({ testSubmitted: true }, fakeBridge)).toBe(false);
    expect(canReviseBridge({ testSubmitted: true, testChosen: "  " }, fakeBridge)).toBe(false);
    expect(canReviseBridge(null, fakeBridge)).toBe(false);
  });

  it("改选成功只写 bridgeChoice + bridgeRevised，不动 submitted/渠道/归档/寄信", () => {
    expect(bridgeRevisedFlags(fakeBridge, "B+C")).toEqual({ testChoice: "B+C", bridgeRevised: true });
    expect(bridgeRevisedFlags({}, "B+C")).toEqual({ bridgeChoice: "B+C", bridgeRevised: true });
    const before: Flags = { testSubmitted: true, testChosen: "c1", testArchiveFlag: "named", clueEmailSent: true };
    const after: Flags = { ...before, ...bridgeRevisedFlags(fakeBridge, "B+C") };
    expect(after).toEqual({
      testSubmitted: true,
      testChosen: "c1",
      testArchiveFlag: "named",
      clueEmailSent: true,
      testChoice: "B+C",
      bridgeRevised: true,
    });
    expect(canReviseBridge(after, fakeBridge)).toBe(false);
    expect(BRIDGE_REVISED_NOTICE).toBe("已改选。已经寄出的信不会重发。");
  });
});

describe("新闻标题 × 正文矩阵（bridgeChoice / tier / 渠道 / 档案署名）", () => {
  it("组合归类：AB / AC / AD 或 BD / 其余 default；大小写/反序/非法输入", () => {
    expect(classifyBridgeChoice("A+B")).toBe("AB");
    expect(classifyBridgeChoice("B+A")).toBe("AB");
    expect(classifyBridgeChoice("a c")).toBe("AC");
    expect(classifyBridgeChoice("C+A")).toBe("AC");
    expect(classifyBridgeChoice("A+D")).toBe("AD");
    expect(classifyBridgeChoice("D+B")).toBe("AD");
    expect(classifyBridgeChoice("B+D")).toBe("AD");
    expect(classifyBridgeChoice("B+C")).toBe("default");
    expect(classifyBridgeChoice("C+D")).toBe("default");
    expect(classifyBridgeChoice(null)).toBe("default");
    expect(classifyBridgeChoice("")).toBe("default");
    expect(classifyBridgeChoice("A+A")).toBe("default");
    expect(classifyBridgeChoice("A")).toBe("default");
  });

  it("标题按归类取；缺失回退 default", () => {
    expect(resolveNewsTitle(fakeNews, "B+A")).toBe("标题AB");
    expect(resolveNewsTitle(fakeNews, "C+A")).toBe("标题AC");
    expect(resolveNewsTitle(fakeNews, "D+B")).toBe("标题AD");
    expect(resolveNewsTitle(fakeNews, "B+C")).toBe("标题DEFAULT");
    expect(resolveNewsTitle(fakeNews, undefined)).toBe("标题DEFAULT");
    expect(resolveNewsTitle(undefined, "A+B")).toBe("");
  });

  it("正文：按 tier 取模板，替换 {来源}（endingChosen）与 {署名}（archiveNamed）", () => {
    expect(
      resolveNewsBody(fakeNews, { choice: "A+B", tier: "insight", endingChosen: "laok", archiveNamed: "zhougong" }),
    ).toBe("洞察-源甲-署甲-AB");
    expect(
      resolveNewsBody(fakeNews, { choice: "B+C", tier: "restore", endingChosen: "public", archiveNamed: "anonymous" }),
    ).toBe("还原-DEF");
    expect(
      resolveNewsBody(fakeNews, { choice: "A+D", tier: "price", endingChosen: "keep", archiveNamed: "zhougong" }),
    ).toBe("代价-AD");
  });

  it("未知 tier / 未知渠道 / 未知署名安全降级", () => {
    const body = resolveNewsBody(fakeNews, { choice: "A+B", tier: "unknown" as never, endingChosen: "nope", archiveNamed: "nope" });
    expect(body).toBe("还原---AB");
    const empty = resolveNewsBody(undefined, { choice: "A+B", tier: "insight" });
    expect(empty).toBe("");
  });

  it("BUG-416-04：模板“据{来源}”与来源自带“据”不重复为“据据”", () => {
    const news: EndingNewsConfig = {
      bodies: { insight: { AB: "据{来源}，正文。{署名}", default: "据{来源}。" } },
      sourcePrefix: { laok: "据一份匿名材料", public: "网络帖", empty: "" },
      nameText: { zhougong: "周工" },
    };
    expect(resolveNewsBody(news, { choice: "A+B", tier: "insight", endingChosen: "laok", archiveNamed: "zhougong" })).toBe(
      "据一份匿名材料，正文。周工",
    );
    expect(resolveNewsBody(news, { choice: "A+B", tier: "insight", endingChosen: "public" })).toBe("据网络帖，正文。");
    expect(resolveNewsBody(news, { choice: "A+B", tier: "insight", endingChosen: "empty" })).toBe("据，正文。");
    // 模板本身没有“据”时保持来源原样（含“据”）
    const plain: EndingNewsConfig = { bodies: { insight: { default: "{来源}。" } }, sourcePrefix: { laok: "据一份匿名材料" } };
    expect(resolveNewsBody(plain, { choice: "A+B", tier: "insight", endingChosen: "laok" })).toBe("据一份匿名材料。");
  });

});

describe("主线发现进度 newsSearched 读写与去重", () => {
  it("newsSearched 读写去重（忽略非法值）", () => {
    const flags: Flags = { [NEWS_SEARCHED_FLAG]: ["hongyuan", "hongyuan", 123, ""] };
    expect(readNewsSearched(flags)).toEqual(["hongyuan"]);
    expect(readNewsSearched({ [NEWS_SEARCHED_FLAG]: "hongyuan" })).toEqual([]);
    expect(readNewsSearched(null)).toEqual([]);
    expect(withNewsSearched(flags, "hongyuan")).toEqual(["hongyuan"]);
    const next = withNewsSearched(flags, "wk01");
    expect(next).toEqual(["hongyuan", "wk01"]);
    expect(withNewsSearched({ [NEWS_SEARCHED_FLAG]: next }, "wk01")).toEqual(["hongyuan", "wk01"]);
    expect(withNewsSearched({ [NEWS_SEARCHED_FLAG]: next }, "chenhao")).toEqual(["hongyuan", "wk01", "chenhao"]);
  });
});

describe("档案屏：送交人校验与行分类", () => {
  it("仅接受 options 中非空 label（如“周工”）或留空（匿名 id）", () => {
    expect(resolveArchiveName("", fakeEnding.archive)).toEqual({ ok: true, id: "anon" });
    expect(resolveArchiveName("   ", fakeEnding.archive)).toEqual({ ok: true, id: "anon" });
    expect(resolveArchiveName("  甲称呼 ", fakeEnding.archive)).toEqual({ ok: true, id: "named" });
    expect(resolveArchiveName("甲称", fakeEnding.archive)).toEqual({ ok: false, error: "只写称呼。" });
    expect(resolveArchiveName("别人的名字", fakeEnding.archive)).toEqual({ ok: false, error: "只写称呼。" });
    expect(resolveArchiveName("x", undefined)).toMatchObject({ ok: false });
  });

  it("行分类与标签/值拆分（不依赖固定行序）", () => {
    expect(classifyArchiveLine("案件编号：X")).toBe("caseNo");
    expect(classifyArchiveLine("送 交 人：（空）")).toBe("submitter");
    expect(classifyArchiveLine("协助调查：Y")).toBe("assistant");
    expect(classifyArchiveLine("姓　　名：（已涂黑）")).toBe("name");
    expect(classifyArchiveLine("备　　注：（已涂黑）")).toBe("remark");
    expect(classifyArchiveLine("其他行")).toBe("plain");
    expect(splitArchiveLineValue("送 交 人：（空）")).toEqual({ label: "送 交 人：", value: "（空）" });
    expect(splitArchiveLineValue("没有冒号")).toEqual({ label: "", value: "没有冒号" });
  });
});

describe("结局三档：跨章累计 stats 与阈值边界", () => {
  it("score = max(0, 100 - 2*Σwrong - Σhints)，缺失/非法 stats 按 0", () => {
    expect(computeEndingScore({})).toBe(100);
    expect(computeEndingScore(undefined)).toBe(100);
    expect(computeEndingScore({ a: chapterWithStats(1, 0), b: chapterWithStats(2, 2) })).toBe(92);
    expect(computeEndingScore({ a: chapterWithStats(100, 0) })).toBe(0);
    expect(
      computeEndingScore({
        a: { ...chapterWithStats(0, 0), stats: { wrongAttempts: -3, hintsUsed: NaN } },
      }),
    ).toBe(100);
  });

  it("阈值边界（假阈值 88 / 60）", () => {
    expect(computeEndingTier(100, fakeEnding.scoreThresholds)).toBe("insight");
    expect(computeEndingTier(88, fakeEnding.scoreThresholds)).toBe("insight");
    expect(computeEndingTier(87, fakeEnding.scoreThresholds)).toBe("restore");
    expect(computeEndingTier(60, fakeEnding.scoreThresholds)).toBe("restore");
    expect(computeEndingTier(59, fakeEnding.scoreThresholds)).toBe("price");
    expect(computeEndingTier(0, fakeEnding.scoreThresholds)).toBe("price");
  });

  it("阈值来自内容（缺失时不硬编码兜底数值）；跨章统计决定档位", () => {
    expect(resolveScoreThresholds(undefined)).toEqual({ insight: null, restore: null });
    expect(resolveScoreThresholds({ insight: 94 })).toEqual({ insight: 94, restore: null });
    expect(computeEndingTier(100, undefined)).toBe("restore");
    const thresholds = { insight: 96, restore: 75 };
    // 100 - 2*2 - 0 = 96 → insight
    expect(resolveEndingTier(playerState({ a: chapterWithStats(2, 0) }), thresholds)).toBe("insight");
    // 100 - 2*2 - 1 = 95 → restore
    expect(resolveEndingTier(playerState({ a: chapterWithStats(1, 0), b: chapterWithStats(1, 1) }), thresholds)).toBe("restore");
    // 100 - 2*10 - 5 = 75 → restore
    expect(resolveEndingTier(playerState({ a: chapterWithStats(5, 2), b: chapterWithStats(5, 3) }), thresholds)).toBe("restore");
    // 100 - 2*10 - 6 = 74 → price
    expect(resolveEndingTier(playerState({ a: chapterWithStats(5, 3), b: chapterWithStats(5, 3) }), thresholds)).toBe("price");
  });

  it("档位 id 来自内容 endings 键", () => {
    expect(resolveEndingTierIds(fakeEnding)).toEqual(["insight", "restore", "price"]);
    expect(resolveEndingTierIds({ endings: { x: {}, y: {} } })).toEqual(["x", "y"]);
    expect(resolveEndingTierIds({})).toEqual(["insight", "restore", "price"]);
  });
});

describe("第三章成就（本地计算；跨周目空椅子；红线词扫描）", () => {
  it("not-accident：优先 bootFirstTry；旧存档缺省时回退 loginFailCount === 0", () => {
    const ids = (flags: Flags) => computeChapter3Achievements({ flags, hintsUsed: 1, seenEndings: [], tierIds: ["a", "b", "c"] }).map((a) => a.id);
    expect(ids({})).toContain("not-accident");
    expect(ids({ loginFailCount: 0 })).toContain("not-accident");
    expect(ids({ loginFailCount: 1 })).not.toContain("not-accident");
    expect(ids({ loginFailCount: 3, bootFirstTry: true })).toContain("not-accident");
    // 快照优先：显式 false 时即使旧计数为 0 也不得（反之显式 true 保留）
    expect(ids({ loginFailCount: 0, bootFirstTry: false })).not.toContain("not-accident");
    expect(ids({ loginFailCount: 5, bootFirstTry: true })).toContain("not-accident");
    expect(ids({ bootFirstTry: true })).toContain("not-accident");
    expect(ids({ bootFirstTry: false })).not.toContain("not-accident");
  });

  it("not-fooled / own-walk / two-sentences 条件", () => {
    const baseFlags: Flags = { forgeryFound: true, chainBuilt: true, testChoice: "A+B" };
    const compute = (flags: Flags, hintsUsed: number) =>
      computeChapter3Achievements({ flags, hintsUsed, seenEndings: [], tierIds: ["a", "b", "c"], bridgeChoiceFlag: "testChoice" }).map((a) => a.id);
    expect(compute(baseFlags, 0)).toEqual(["not-accident", "not-fooled", "own-walk", "two-sentences"]);
    expect(compute(baseFlags, 1)).toEqual(["not-accident", "not-fooled", "two-sentences"]);
    expect(compute({ ...baseFlags, chainBuilt: false }, 0)).not.toContain("own-walk");
    expect(compute({ ...baseFlags, chainBuilt: false }, 0)).not.toContain("not-fooled");
    expect(compute({ ...baseFlags, forgeryFound: false }, 0)).not.toContain("not-fooled");
    expect(compute({ ...baseFlags, testChoice: "B+A" }, 0)).toContain("two-sentences");
    expect(compute({ ...baseFlags, testChoice: "B+C" }, 0)).not.toContain("two-sentences");
    expect(compute({ ...baseFlags, testChoice: "A+C" }, 0)).not.toContain("two-sentences");
  });

  it("empty-chair：localStorage 跨周目记录集齐全部三档才获得", () => {
    const storage = memoryStorage();
    expect(readSeenEndings(storage)).toEqual([]);
    recordEndingSeen("insight", storage);
    recordEndingSeen("restore", storage);
    expect(readSeenEndings(storage)).toEqual(["insight", "restore"]);
    expect(
      computeChapter3Achievements({ flags: {}, hintsUsed: 0, seenEndings: readSeenEndings(storage), tierIds: ["insight", "restore", "price"] }).map((a) => a.id),
    ).not.toContain("empty-chair");

    recordEndingSeen("price", storage);
    recordEndingSeen("price", storage);
    expect(readSeenEndings(storage)).toEqual(["insight", "restore", "price"]);
    expect(
      computeChapter3Achievements({ flags: {}, hintsUsed: 0, seenEndings: readSeenEndings(storage), tierIds: ["insight", "restore", "price"] }).map((a) => a.id),
    ).toContain("empty-chair");
    expect(Object.keys(storage.dump())).toEqual([ENDINGS_STORAGE_KEY]);
    expect(JSON.parse(storage.dump()[ENDINGS_STORAGE_KEY] as string)).toEqual(["insight", "restore", "price"]);
  });

  it("localStorage 损坏/不可用安全降级", () => {
    expect(readSeenEndings(memoryStorage({ [ENDINGS_STORAGE_KEY]: "{bad json" }))).toEqual([]);
    expect(readSeenEndings(memoryStorage({ [ENDINGS_STORAGE_KEY]: JSON.stringify(["a", 2, "", "a"]) }))).toEqual(["a"]);
    const broken: EndingStorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readSeenEndings(broken)).toEqual([]);
    expect(recordEndingSeen("insight", broken)).toEqual(["insight"]);
  });

  it("成就文案不含红线词、不含“记住她”类", () => {
    const all = CHAPTER3_ACHIEVEMENTS.map((a) => `${a.name} ${a.description}`).join("\n");
    expect(all).not.toMatch(/记住她|不要忘记|不会被忘记|永远/);
    expect(all).not.toMatch(/致敬|英雄|奉献|国旗|旗帜|宣誓|敬礼|蜡烛|纪念碑/);
    expect(CHAPTER3_ACHIEVEMENTS.map((a) => a.id)).toEqual([
      "not-accident",
      "not-fooled",
      "own-walk",
      "two-sentences",
      "empty-chair",
    ]);
  });
});

describe("flag 名解析与常量", () => {
  it("档案 flag 默认 archiveNamed；内容可覆盖", () => {
    expect(resolveArchiveFlag(fakeEnding)).toBe("testArchiveFlag");
    expect(resolveArchiveFlag({})).toBe("archiveNamed");
    expect(resolveArchiveFlag(undefined)).toBe("archiveNamed");
    expect(CAT_CARRIED_FLAG).toBe("catCarried");
    expect(CLAUDE_SEEN_FLAG).toBe("claudeSeen");
    expect(COMMIT_SEEN_FLAG).toBe("commitSeen");
    expect(ENDING_SEEN_FLAG).toBe("endingSeen");
    expect(CLOSING_SEEN_FLAG).toBe("closingSeen");
  });
});

describe("触屏辅助键与档案屏涂黑切换（T-456 / §22.2）", () => {
  it("resolveBridgeTouchKeys：依选项 id 生成字母键并追加 + / 退格 / 清空；缺省 A–D", () => {
    expect(resolveBridgeTouchKeys(["A", "B", "C", "D"])).toEqual(["A", "B", "C", "D", "+", "退格", "清空"]);
    expect(resolveBridgeTouchKeys(null)).toEqual(["A", "B", "C", "D", "+", "退格", "清空"]);
    expect(resolveBridgeTouchKeys(["b", "A", "B", "AB", ""])).toEqual(["B", "A", "+", "退格", "清空"]);
  });

  it("applyBridgeTouchKey：点击追加字母与 +、退格删除末尾、清空归零，不自动提交", () => {
    let value = "";
    value = applyBridgeTouchKey(value, "A");
    expect(value).toBe("A");
    value = applyBridgeTouchKey(value, "+");
    expect(value).toBe("A+");
    value = applyBridgeTouchKey(value, "B");
    expect(value).toBe("A+B");
    // 结果可被既有校验解析（不改校验规则）
    const parsed = normalizeBridgeInput(value);
    expect(parsed).toEqual({ ok: true, canonical: "A+B" });
    value = applyBridgeTouchKey(value, "退格");
    expect(value).toBe("A+");
    value = applyBridgeTouchKey(value, "清空");
    expect(value).toBe("");
  });

  it("applyBridgeTouchKey：非法键/不在选项内/超长保持原值", () => {
    expect(applyBridgeTouchKey("A", "Z")).toBe("A");
    expect(applyBridgeTouchKey("A", "Z", ["A", "B", "C", "D"])).toBe("A");
    expect(applyBridgeTouchKey("A", "x")).toBe("A");
    expect(applyBridgeTouchKey("A", "其他")).toBe("A");
    expect(applyBridgeTouchKey("", "退格")).toBe("");
    expect(applyBridgeTouchKey("A+B", "C", ["A", "B", "C", "D"], 3)).toBe("A+B");
    // 不自动提交：仅追加，不产生校验结果
    expect(typeof applyBridgeTouchKey("A", "+")).toBe("string");
  });

  it("toggleArchiveReveal：点击同一处收起、点击另一处切换、点别处（传 null）收起", () => {
    expect(toggleArchiveReveal(null, "name")).toBe("name");
    expect(toggleArchiveReveal("name", "name")).toBeNull();
    expect(toggleArchiveReveal("name", "remark")).toBe("remark");
    expect(toggleArchiveReveal("remark", "remark")).toBeNull();
  });
});
