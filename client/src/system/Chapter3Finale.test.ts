import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BridgeConfig, ChapterContent, ChapterState, EndingConfig, Flags } from "../api/types";

// SSR 下 zustand 的 useSyncExternalStore 只读 initial state，这里用可变假 store 读取当前测试状态。
const storeMock = vi.hoisted(() => {
  interface MockState {
    phase: string;
    content: unknown;
    state: { chapters: Record<string, ChapterState> } | null;
    chapterId: string;
    setFlag: (key: string, value: unknown, opts?: unknown) => void;
    setFlags: (partial: Record<string, unknown>, opts?: unknown) => void;
    validate: (puzzleId: string, input: string) => Promise<{ ok: boolean }>;
  }
  const holder: { current: MockState } = {
    current: {
      phase: "desktop",
      content: null,
      state: null,
      chapterId: "chapter-03",
      setFlag: vi.fn(),
      setFlags: vi.fn(),
      validate: vi.fn().mockResolvedValue({ ok: true }),
    },
  };
  const select = (selector: (s: MockState) => unknown): unknown => selector(holder.current);
  const useGameStore = Object.assign(select, {
    getState: () => holder.current,
    setState: (next: Partial<MockState>) => {
      holder.current = { ...holder.current, ...next };
    },
  });
  return { holder, useGameStore };
});

const uiMock = vi.hoisted(() => {
  interface MockUi {
    bridgeOpen: boolean;
    bridgeRevise: boolean;
    endingHidden: boolean;
    catCrossActive: boolean;
    closeWindow: (id: string) => void;
    openBridge: () => void;
    openBridgeRevise: () => void;
    closeBridge: () => void;
    hideEndingFlow: () => void;
    showEndingFlow: () => void;
    openCatCross: () => void;
    closeCatCross: () => void;
  }
  const holder: { current: MockUi } = {
    current: {
      bridgeOpen: false,
      bridgeRevise: false,
      endingHidden: false,
      catCrossActive: false,
      closeWindow: vi.fn(),
      openBridge: vi.fn(),
      openBridgeRevise: vi.fn(),
      closeBridge: vi.fn(),
      hideEndingFlow: vi.fn(),
      showEndingFlow: vi.fn(),
      openCatCross: vi.fn(),
      closeCatCross: vi.fn(),
    },
  };
  const select = (selector: (s: MockUi) => unknown): unknown => selector(holder.current);
  const useUiStore = Object.assign(select, {
    getState: () => holder.current,
    setState: (next: Partial<MockUi>) => {
      holder.current = { ...holder.current, ...next };
    },
  });
  return { holder, useUiStore };
});

vi.mock("../state/gameStore", () => ({
  useGameStore: storeMock.useGameStore,
  getStateEpoch: () => 0,
}));

vi.mock("../state/uiStore", () => ({
  useUiStore: uiMock.useUiStore,
}));

import { ArchiveScreen } from "./Chapter3Archive";
import { BridgeFlow } from "./Chapter3Bridge";
import { CatCrossOverlay } from "./Chapter3CatCross";
import { EndingFlow } from "./Chapter3EndingFlow";
import { Chapter3Finale } from "./Chapter3Finale";
import { resolveNewsItemDisplay } from "../lib/chapter3Ending";
import { getAccountFiles } from "../lib/files";

// 全部测试数据为伪造（不对应真实章节内容/答案）。
const bridge: BridgeConfig = {
  title: "测试通道",
  headerLines: ["测试通道", "说明行"],
  question: "要送哪两句？",
  options: [
    { id: "A", bytes: 4, text: "选项甲" },
    { id: "B", bytes: 4, text: "选项乙" },
    { id: "C", text: "选项丙" },
    { id: "D", bytes: 4, text: "选项丁" },
  ],
  maxSelect: 2,
  terminal: { title: "终端标题", notice: "不可粘贴提示", prompt: "输入：", formatErrorText: "格式：X+Y" },
  puzzleId: "pz-test-bridge",
  flag: "testSubmitted",
  choiceFlag: "testChoice",
  choiceFlagName: "testChosen",
  receiptLines: ["回执一", "回执二"],
  zhaomingMail: {
    from: "发件甲",
    to: "收件乙",
    cc: "抄送丙",
    subject: "邮件主题",
    body: "正文第一行\n正文第二行",
  },
  channels: [
    { id: "c1", label: "渠道一", description: "说明一", address: "a@test.internal", receiptLines: ["终端回执"] },
    { id: "c2", label: "渠道二", description: "说明二", forumLabel: "论坛标题", postTitle: "帖子标题", postBodyNote: "正文摘要", publishLabel: "发帖", receiptLines: ["审核中"] },
    { id: "c3", label: "渠道三", description: "说明三", receiptLines: [] },
  ],
};

const ending: EndingConfig = {
  archive: {
    caseNo: "CASE-9",
    lines: ["案件编号：CASE-9", "送 交 人：（空）", "协助调查：X", "姓　　名：（已涂黑）", "备　　注：（已涂黑）"],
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
  claudeLines: ["第一句", "第二句", "第三句", "第四句"],
  search: {
    placeholder: "搜…",
    noResultText: "没有结果",
    mainKeywords: [
      { id: "k-main-a", keyword: "主线甲" },
      { id: "k-main-b", keyword: "Main B" },
      { id: "k-main-zero", keyword: "空主线" },
      { id: "k-main-c", keyword: "主线丙" },
    ],
    bonusKeywords: [{ id: "k-bonus-1", keyword: "Still Here" }],
    results: [
      {
        id: "k-main-a",
        keyword: "主线甲",
        main: true,
        items: [{ id: "dyn", kind: "main", title: "占位标题", snippet: "摘要", body: "", dynamic: true }],
      },
      { id: "k-main-b", keyword: "Main B", main: true, items: [{ id: "b1", kind: "page", title: "B页", body: "B正文" }] },
      { id: "k-main-zero", keyword: "空主线", main: true, items: [] },
      { id: "k-main-c", keyword: "主线丙", main: true, items: [] },
      { id: "k-bonus-1", keyword: "Still Here", main: false, items: [{ id: "c1", kind: "page", title: "彩蛋", body: "彩蛋正文" }] },
    ],
    news: {
      titles: { AB: "标题AB", AC: "标题AC", AD: "标题AD", default: "标题D" },
      bodies: {
        insight: { AB: "洞察-{来源}-{署名}", AC: "洞察AC", AD: "洞察AD", default: "洞察D" },
        restore: { AB: "还原-{来源}-{署名}", AC: "还原AC", AD: "还原AD", default: "还原D" },
        price: { AB: "代价-{来源}-{署名}", AC: "代价AC", AD: "代价AD", default: "代价D" },
      },
      sourcePrefix: { laok: "源甲", public: "源乙", keep: "源丙" },
      nameText: { zhougong: "署甲", anonymous: "署乙" },
    },
  },
  commits: {
    repoId: "repo-test",
    startYear: 2010,
    endYear: 2012,
    date: "03-01",
    time: "04:05",
    message: "tick",
    author: "alice",
    currentAuthor: "（自动）",
  },
  closingLines: ["收一", "收二", "收三"],
  emptyChairLines: ["椅子一", "椅子二"],
  endings: {
    insight: { label: "档甲", catLine: "甲句" },
    restore: { label: "档乙", catLine: "乙句" },
    price: { label: "档丙", catLine: "", catSilent: true, catNote: "丙注" },
  },
  scoreThresholds: { insight: 88, restore: 60 },
};

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-03",
  title: "测试第三章",
  boot: { lines: [] },
  accounts: [{ id: "u1", displayName: "用户", avatar: "owner", isGuest: false, loginPuzzleId: null }],
  files: [
    {
      id: "cat.exe",
      accountId: "u1",
      parentId: null,
      scene: "chen",
      type: "program",
      name: "猫.exe",
      programId: "cat-exe",
      meta: { description: "附件" },
    },
  ],
  puzzles: [],
  database: { name: "db", databases: ["db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  bridge,
  ending,
  clueEmail: {
    subject: "主题句",
    text: "信第一行\n信第二行\n信第三行",
    requiredFlag: "testSubmitted",
    headerText: "系统说明：写于过去，投递到现在。",
  },
};

function chapterState(flags: Flags, stats: { wrongAttempts: number; hintsUsed: number } = { wrongAttempts: 0, hintsUsed: 0 }): ChapterState {
  return {
    unlockedAccounts: ["u1"],
    solvedPuzzles: [],
    currentAccountId: "u1",
    readEmails: [],
    flags,
    notes: "",
    stats,
  };
}

function setGame(flags: Flags, stats?: { wrongAttempts: number; hintsUsed: number }, extraChapters: Record<string, ChapterState> = {}): void {
  storeMock.useGameStore.setState({
    phase: "desktop",
    content,
    chapterId: "chapter-03",
    state: { chapters: { "chapter-03": chapterState(flags, stats), ...extraChapters } },
  });
}

function setUi(
  patch: Partial<{ bridgeOpen: boolean; bridgeRevise: boolean; endingHidden: boolean; catCrossActive: boolean }>,
): void {
  uiMock.useUiStore.setState(patch);
}

function render(node: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(node);
}

const RED_LINE_RE = /记住她|不要忘记|不会被忘记|永远不会忘记|致敬|英雄|奉献|旗帜|宣誓|敬礼|蜡烛|纪念碑|抓了|判了|牺牲了|胜利/;

beforeEach(() => {
  setUi({ bridgeOpen: false, bridgeRevise: false, endingHidden: false, catCrossActive: false });
  setGame({});
});

describe("T-414 外发通道流程渲染", () => {
  it("选择步：显示标题/说明/问题/四选项与已选 0/2，未选满不出现提交", () => {
    const html = render(createElement(BridgeFlow, { bridge, flags: {} }));
    expect(html).toContain("测试通道");
    expect(html).toContain("说明行");
    expect(html).toContain("要送哪两句？");
    expect(html).toContain("选项甲");
    expect(html).toContain("选项丁");
    expect(html).toContain("已选 0/2");
    expect(html).toContain("返回桌面");
    expect(html).not.toContain(">提交<");
    expect(html).not.toContain("回执一");
  });

  it("submitted 已写（刷新恢复）：显示回执、赵明邮件与继续（跳过手抄）", () => {
    const html = render(createElement(BridgeFlow, { bridge, flags: { testSubmitted: true } }));
    expect(html).toContain("回执一");
    expect(html).toContain("回执二");
    expect(html).toContain("邮件主题");
    expect(html).toContain("发件甲");
    expect(html).toContain("收件乙");
    expect(html).toContain("抄送丙");
    expect(html).toContain("正文第一行");
    expect(html).toContain("继续");
    expect(html).not.toContain("要送哪两句？");
    expect(html).not.toContain("已选");
  });
});

describe("T-414 档案屏渲染", () => {
  it("显示案号/各行/送交人输入/涂黑悬停文案/选项与封存；初始不显示错误", () => {
    const html = render(createElement(ArchiveScreen, { archive: ending.archive }));
    expect(html).toContain("CASE-9");
    expect(html).toContain("送 交 人：");
    expect(html).toContain("<input");
    expect(html).toContain("（空）");
    expect(html).toContain("协助调查：X");
    expect(html).toContain("手写一行");
    expect(html).toContain("钢笔一行");
    expect(html).toContain("甲称呼");
    expect(html).toContain("留空");
    expect(html).toContain("封存");
    expect(html).not.toContain("只写称呼。");
    // 涂黑处文本视觉隐藏（不可修改），仍保留可访问标签
    expect(html).toContain("xp-archive-redact-value");
    expect(html).not.toContain("<audio");
  });
});

describe("T-414 回到 2026 结局层渲染", () => {
  it("Claude 三句未看完：显示 Claude 小窗第一句，搜索框禁用，不显示额外补句", () => {
    const html = render(
      createElement(EndingFlow, {
        content,
        ending,
        bridge,
        flags: { testArchiveFlag: "named" },
      }),
    );
    expect(html).toContain("Claude");
    expect(html).toContain("第一句");
    expect(html).not.toContain("第二句");
    expect(html).toContain("disabled");
    expect(html).toContain("搜…");
    expect(html).not.toContain("第四句");
    expect(html).not.toContain("还有一处。");
  });

  it("搜齐四主线词后：Claude 缩成光标并补第四句与“还有一处。”，出现仓库入口", () => {
    const flags: Flags = {
      testArchiveFlag: "named",
      claudeSeen: true,
      newsSearched: ["k-main-a", "k-main-b", "k-main-zero", "k-main-c"],
    };
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain("第四句");
    expect(html).toContain("还有一处。");
    expect(html).toContain("xp-2026-claude-collapsed");
    expect(html).not.toContain("xp-2026-claude-window");
    expect(html).toContain("repo-test");
    expect(html).toContain("仓库");
    expect(html).toContain("文件夹");
    expect(html).toContain("xp-ch3-catart");
    expect(html).not.toContain("猫.exe");
    expect(html).not.toContain("没有结果");
  });

  it("结局末屏（洞察档）：空椅子两行 + 档位标签与台词 + 成就（含 own-walk/two-sentences）+ 猫.exe；不含红线词", () => {
    const flags: Flags = {
      testArchiveFlag: "named",
      claudeSeen: true,
      commitSeen: true,
      forgeryFound: true,
      chainBuilt: true,
      testChoice: "A+B",
    };
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain("xp-ending-final is-insight");
    expect(html).toContain("椅子一");
    expect(html).toContain("椅子二");
    expect(html).toContain("档甲");
    expect(html).toContain("甲句");
    expect(html).not.toContain("乙句");
    expect(html).not.toContain("丙注");
    expect(html).toContain("本章成就");
    expect(html).toContain("不是意外");
    expect(html).toContain("你没被骗");
    expect(html).toContain("你自己走了一遍");
    expect(html).toContain("两句话");
    expect(html).toContain("猫.exe");
    expect(html).toContain("继续");
    expect(html).not.toContain("系统说明");
    expect(html).not.toContain("信第一行");
    expect(html).not.toMatch(RED_LINE_RE);
  });

  it("结局末屏（还原档）：跨章 stats 累计 80 → 档乙 / 乙句", () => {
    const flags: Flags = { testArchiveFlag: "named", claudeSeen: true, commitSeen: true };
    const html = render(
      createElement(EndingFlow, {
        content,
        ending,
        bridge,
        flags,
        // 通过 store 提供跨章统计
      }),
    );
    // 默认 stats 0 → 洞察；改用带错误的统计重新渲染
    expect(html).toContain("档甲");
    setGame(flags, { wrongAttempts: 0, hintsUsed: 0 }, {
      "chapter-01": chapterState({}, { wrongAttempts: 5, hintsUsed: 0 }),
      "chapter-02": chapterState({}, { wrongAttempts: 5, hintsUsed: 0 }),
    });
    const restoreHtml = render(
      createElement(EndingFlow, { content, ending, bridge, flags }),
    );
    // 跨章合计：wrong 10 → score 80 → 还原档
    expect(restoreHtml).toContain("xp-ending-final is-restore");
    expect(restoreHtml).toContain("档乙");
    expect(restoreHtml).toContain("乙句");
    expect(restoreHtml).not.toContain("甲句");
    expect(restoreHtml).not.toContain("丙注");
    expect(restoreHtml).not.toMatch(RED_LINE_RE);
  });

  it("结局末屏（代价档）：显示静默猫的 catNote，不显示 catLine", () => {
    const flags: Flags = { testArchiveFlag: "named", claudeSeen: true, commitSeen: true };
    setGame(flags, { wrongAttempts: 30, hintsUsed: 0 });
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain("xp-ending-final is-price");
    expect(html).toContain("档丙");
    expect(html).toContain("丙注");
    expect(html).toContain("xp-ending-cat-note");
    expect(html).not.toContain("甲句");
    expect(html).not.toContain("乙句");
    expect(html).not.toMatch(RED_LINE_RE);
  });

  it("现实邮箱页：顶部系统说明 + 主题 + 三行信 + 表单（无署名日期）", () => {
    const flags: Flags = {
      testArchiveFlag: "named",
      claudeSeen: true,
      commitSeen: true,
      closingSeen: true,
    };
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain("系统说明：写于过去，投递到现在。");
    expect(html).toContain("主题句");
    expect(html).toContain("信第一行");
    expect(html).toContain("信第三行");
    expect(html).toContain("你的真实邮箱地址");
    expect(html).toContain("确认发送");
    expect(html).toContain("xp-clueemail-header");
    expect(html).not.toContain("档甲");
  });

  it("已寄出后：2026 桌面显示寄出标记、可重看信件、可双击的 猫.exe", () => {
    const flags: Flags = {
      testArchiveFlag: "named",
      claudeSeen: true,
      commitSeen: true,
      closingSeen: true,
      clueEmailSent: true,
    };
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain("信已寄出");
    expect(html).toContain("查看那封信");
    expect(html).toContain("回到 2003 桌面");
    expect(html).toContain("猫.exe");
    expect(html).toContain("双击打开");
    expect(html).toContain("xp-2026-cat-exe");
  });
});

describe("T-414 猫.exe 跨屏动画与收尾调度", () => {
  it("CatCrossOverlay：初始显示左右两半与跳过；不含已完成按钮", () => {
    const html = render(createElement(CatCrossOverlay));
    expect(html).toContain("xp-catcross");
    expect(html).toContain("xp-catcross-left");
    expect(html).toContain("xp-catcross-right");
    expect(html).toContain("跳过");
    expect(html).not.toContain("好的");
  });

  it("Chapter3Finale 调度：archiveNamed → EndingFlow；endingChosen 未归档 → 档案屏；bridgeOpen → 通道；否则 null", () => {
    expect(render(createElement(Chapter3Finale))).toBe("");

    setUi({ bridgeOpen: true });
    setGame({ chainBuilt: true });
    const bridgeHtml = render(createElement(Chapter3Finale));
    expect(bridgeHtml).toContain("要送哪两句？");

    setUi({ bridgeOpen: false });
    setGame({ testChosen: "c1" });
    const archiveHtml = render(createElement(Chapter3Finale));
    expect(archiveHtml).toContain("CASE-9");
    expect(archiveHtml).toContain("封存");

    setGame({ testArchiveFlag: "named", claudeSeen: true });
    const endingHtml = render(createElement(Chapter3Finale));
    expect(endingHtml).toContain("xp-desktop-2026");
    expect(endingHtml).toContain("搜…");

    setUi({ endingHidden: true });
    expect(render(createElement(Chapter3Finale))).toBe("");
  });
});

describe("T-417 BUG-416-03 大结局【再看一次通道】改选入口与模式", () => {
  const archiveAndSubmitted: Flags = {
    testArchiveFlag: "named",
    claudeSeen: true,
    testSubmitted: true,
    testChosen: "c1",
  };

  it("入口显示条件：submitted + endingChosen 已设 + 未改选过才显示；改选过/缺条件隐藏", () => {
    const visible = render(createElement(EndingFlow, { content, ending, bridge, flags: archiveAndSubmitted }));
    expect(visible).toContain("再看一次通道");
    expect(visible).toContain("xp-desktop-2026");

    const revised = render(
      createElement(EndingFlow, { content, ending, bridge, flags: { ...archiveAndSubmitted, bridgeRevised: true } }),
    );
    expect(revised).not.toContain("再看一次通道");

    const notSubmitted = render(
      createElement(EndingFlow, { content, ending, bridge, flags: { ...archiveAndSubmitted, testSubmitted: false } }),
    );
    expect(notSubmitted).not.toContain("再看一次通道");

    const noChosen = render(
      createElement(EndingFlow, { content, ending, bridge, flags: { ...archiveAndSubmitted, testChosen: "" } }),
    );
    expect(noChosen).not.toContain("再看一次通道");
  });

  it("改选模式（mode=revise）：已提交也从选择开始，跳过回执/赵明邮件/渠道，退出为返回结局层", () => {
    const html = render(
      createElement(BridgeFlow, { bridge, flags: { testSubmitted: true, testChosen: "c1" }, mode: "revise" }),
    );
    expect(html).toContain("要送哪两句？");
    expect(html).toContain("已选 0/2");
    expect(html).toContain("返回结局层");
    expect(html).not.toContain("返回桌面");
    expect(html).not.toContain("回执一");
    expect(html).not.toContain("邮件主题");
    expect(html).not.toContain("渠道一");
    expect(html).not.toContain("点击跳过");
  });

  it("Chapter3Finale：结局层中改选模式优先渲染 BridgeFlow（revise）；普通 bridgeOpen 不覆盖结局层", () => {
    setGame(archiveAndSubmitted);
    setUi({ bridgeOpen: true, bridgeRevise: true });
    const reviseHtml = render(createElement(Chapter3Finale));
    expect(reviseHtml).toContain("要送哪两句？");
    expect(reviseHtml).toContain("返回结局层");
    expect(reviseHtml).not.toContain("xp-desktop-2026");

    // 改选成功写 bridgeRevised 后，在玩家点“返回结局层”前仍保持改选界面
    setGame({ ...archiveAndSubmitted, testChoice: "B+C", bridgeRevised: true });
    expect(render(createElement(Chapter3Finale))).toContain("要送哪两句？");

    setUi({ bridgeOpen: true, bridgeRevise: false });
    const normalHtml = render(createElement(Chapter3Finale));
    expect(normalHtml).toContain("xp-desktop-2026");
    expect(normalHtml).not.toContain("要送哪两句？");
  });

  it("改选后按新的 bridgeChoice 渲染新闻（resolveNewsItemDisplay 实时读取 flags 值）", () => {
    const dynamic = content.ending!.search!.results![0]!.items![0]!;
    const before = resolveNewsItemDisplay(content.ending!.search, dynamic, {
      choice: "A+B",
      tier: "smoke" as never,
      endingChosen: "c1",
      archiveNamed: "named",
    });
    const after = resolveNewsItemDisplay(content.ending!.search, dynamic, {
      choice: "B+C",
      tier: "smoke" as never,
      endingChosen: "c1",
      archiveNamed: "named",
    });
    expect(before.title).toBe("标题AB");
    expect(after.title).toBe("标题D");
    expect(after.body).not.toBe(before.body);
  });
});

describe("T-417 BUG-416-02 猫.exe showIf 内容过滤与结局层直取", () => {
  it("Desktop/FileExplorer 过滤会隐藏 showIf 未满足的 program（猫.exe）；结局层仍可从 content.files 直接取", () => {
    const gatedContent: ChapterContent = {
      ...content,
      files: content.files.map((file) =>
        file.programId === "cat-exe" ? { ...file, showIf: { flag: "endingSeen" } } : file,
      ),
    };
    const hiddenFiles = getAccountFiles(gatedContent, "u1", {});
    expect(hiddenFiles.some((file) => file.programId === "cat-exe")).toBe(false);
    const visibleFiles = getAccountFiles(gatedContent, "u1", { endingSeen: true });
    expect(visibleFiles.some((file) => file.programId === "cat-exe")).toBe(true);

    // EndingFlow 直接取 content.files（不受 showIf 影响）：结局末屏仍显示 猫.exe
    const flags: Flags = { testArchiveFlag: "named", claudeSeen: true, commitSeen: true };
    const html = render(createElement(EndingFlow, { content: gatedContent, ending, bridge, flags }));
    expect(html).toContain("猫.exe");
  });
});
