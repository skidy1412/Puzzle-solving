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
import { BridgeFlow, BridgeTouchKeypad } from "./Chapter3Bridge";
import { CatCrossOverlay } from "./Chapter3CatCross";
import { EndingFlow, RepoView, resolveStartMenuFocusMove, shouldResetStartMenu } from "./Chapter3EndingFlow";
import { Chapter3Finale } from "./Chapter3Finale";
import { resolveBridgeTouchKeys } from "../lib/chapter3Ending";
import { buildCommitEntries, resolveEndingPageDisplay, searchEndingPages } from "../lib/endingSearch";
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
    resultCountTemplate: "找到 {n} 条相关结果",
    hotKeywords: ["主线甲", "Main B"],
    pages: [
      {
        id: "dyn",
        kind: "main",
        dynamic: true,
        title: "占位标题",
        source: "来源甲",
        date: "2004-03-16",
        url: "http://news.test/dyn",
        tags: ["主线甲"],
        snippet: "摘要",
        body: ["占位正文"],
      },
      {
        id: "b1",
        kind: "page",
        title: "B页",
        source: "来源乙",
        date: "2019-06-11",
        url: "http://news.test/b1",
        tags: ["主线乙"],
        snippet: "B摘要",
        body: ["B正文"],
      },
      { id: "wk01-x", kind: "notice", title: "通报页", source: "内部", date: "2004", url: "http://news.test/wk", tags: ["WK-01"], snippet: "通报摘要", body: ["通报正文"] },
      { id: "chenhao-x", kind: "forum", title: "旧帖", source: "论坛", date: "2019", url: "http://news.test/post", tags: ["陈浩"], snippet: "旧帖摘要", body: ["旧帖正文"] },
    ],
    milestones: { hongyuan: "dyn", wk01: "wk01-x", chenhao: "chenhao-x", zhougong: "ZERO_RESULT" },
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
    date: "03-01",
    time: "04:05",
    entries: [
      { year: 2010, message: "tick", author: "alice" },
      { year: 2011, message: "chore: tune", author: "alice", detail: "tools/a.sh" },
      { year: 2012, message: "still here", author: "（自动）", detail: "auto" },
    ],
  },
  desktop: { wallpaper: "modern-2026", taskbarLabel: "2026", icons: ["此电脑", "浏览器", "我的文档", "回收站", "猫.exe"] },
  seasonTwoHook: {
    triggerFlag: "closingSeen",
    flag: "seasonTwoHookSeen",
    windowTitle: "未知来源的邮件附件",
    documentTitle: "入职确认书",
    company: "测试公司",
    documentLines: ["新员工：____", "备注行"],
    documentFooter: "没有发件人。",
    stampText: "已阅",
    catLines: ["猫句甲", "猫句乙"],
    replayHint: "点击黑猫再听一次",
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

describe("T-438 §19 回到 2026 结局层：现代桌面 / 搜索 / 仓库 / 邮件 / 黑猫引子 / 结局末屏", () => {
  it("Claude 三句未看完：现代桌面（壁纸/图标/任务栏）+ Claude 小窗第一句，不显示第二句与额外补句", () => {
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags: { testArchiveFlag: "named" } }));
    expect(html).toContain("xp-desktop-2026");
    expect(html).toContain("data-wallpaper=\"modern-2026\"");
    expect(html).toContain("xp-wallpaper-modern-2026");
    // 桌面图标（现代桌面内置图标集合）
    expect(html).toContain("此电脑");
    expect(html).toContain("浏览器");
    expect(html).toContain("我的文档");
    expect(html).toContain("回收站");
    expect(html).toContain("猫.exe");
    expect(html).toContain("双击打开");
    // 任务栏
    expect(html).toContain("开始");
    expect(html).toContain("xp-2026-taskbar");
    expect(html).toMatch(/\d{2}:\d{2}/);
    // Claude 小窗：只显示第一句
    expect(html).toContain("Claude");
    expect(html).toContain("xp-2026-claude-window");
    expect(html).toContain("第一句");
    expect(html).not.toContain("第二句");
    expect(html).not.toContain("第四句");
    expect(html).not.toContain("还有一处。");
    expect(html).not.toContain("xp-2026-claude-collapsed");
    // 未收束：不自动弹出邮件/引子窗口，不显示邮件/引子图标
    expect(html).not.toContain("xp-modern-win--mail");
    expect(html).not.toContain("xp-modern-win--hook");
    expect(html).not.toContain("xp-modern-win--browser");
  });

  it("四类发现齐：Claude 缩成光标并补第四句与“还有一处。”，桌面出现仓库图标", () => {
    const flags: Flags = {
      testArchiveFlag: "named",
      claudeSeen: true,
      newsSearched: ["hongyuan", "wk01", "zhougong", "chenhao"],
    };
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain("第四句");
    expect(html).toContain("还有一处。");
    expect(html).toContain("xp-2026-claude-collapsed");
    expect(html).not.toContain("xp-2026-claude-window");
    expect(html).toContain("repo-test");
    expect(html).toContain("仓库");
    expect(html).toContain("猫.exe");
    expect(html).toContain("xp-ch3-catart");
    expect(html).not.toContain("没有结果");
  });

  it("仅发现部分里程碑：不补“还有一处。”、不出现仓库图标", () => {
    const flags: Flags = {
      testArchiveFlag: "named",
      claudeSeen: true,
      newsSearched: ["hongyuan", "zhougong"],
    };
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain("第四句");
    expect(html).not.toContain("还有一处。");
    expect(html).not.toContain("repo-test");
  });

  it("真搜索逻辑与阅读页（纯函数）：计数 / 排序 / 动态主报道 / 静态段落 / 零结果", () => {
    const ctx = { choice: "A+B", tier: "insight", endingChosen: "laok" as never, archiveNamed: "zhougong" };
    const hits = searchEndingPages(ending.search, "主线甲", ctx);
    expect(hits.hits.map((h) => h.id)).toEqual(["dyn"]);
    expect(hits.hits[0]!.title).toBe("标题AB");
    const dyn = ending.search!.pages!.find((p) => p.id === "dyn")!;
    const reading = resolveEndingPageDisplay(ending.search, dyn, ctx);
    expect(reading.title).toBe("标题AB");
    expect(reading.paragraphs).toEqual(["洞察-源甲-署甲"]);
    const b1 = ending.search!.pages!.find((p) => p.id === "b1")!;
    expect(resolveEndingPageDisplay(ending.search, b1, ctx).paragraphs).toEqual(["B正文"]);

    const zero = searchEndingPages(ending.search, "周工", ctx);
    expect(zero.hits).toEqual([]);
    expect(zero.zeroForced).toBe(true);
    const combo = searchEndingPages(ending.search, "周工 主线", ctx);
    expect(combo.hits).toEqual([]);
  });

  it("仓库年度提交：RepoView 渲染 entries（各年不同 / detail / 当前年 / 到底了 / 继续）", () => {
    const commits = buildCommitEntries(ending.commits);
    const html = render(
      createElement(RepoView, {
        repoId: "repo-test",
        commits,
        seen: false,
        onSeen: () => undefined,
        onContinue: () => undefined,
      }),
    );
    expect(html).toContain("repo-test");
    expect(html).toContain("2010-03-01 04:05");
    expect(html).toContain("tick");
    expect(html).toContain("chore: tune");
    expect(html).toContain("tools/a.sh");
    expect(html).toContain("still here");
    expect(html).toContain("（自动）");
    expect(html).toContain("is-current");
    expect(html).toContain("到底了");
    expect(html).not.toContain(">继续<");

    const seenHtml = render(
      createElement(RepoView, {
        repoId: "repo-test",
        commits,
        seen: true,
        onSeen: () => undefined,
        onContinue: () => undefined,
      }),
    );
    expect(seenHtml).toContain("继续");
  });

  it("结局末屏（洞察档）：空椅子两行 + 档位标签与台词 + 成就 + 猫.exe；不含红线词", () => {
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
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain("档甲");
    setGame(flags, { wrongAttempts: 0, hintsUsed: 0 }, {
      "chapter-01": chapterState({}, { wrongAttempts: 5, hintsUsed: 0 }),
      "chapter-02": chapterState({}, { wrongAttempts: 5, hintsUsed: 0 }),
    });
    const restoreHtml = render(createElement(EndingFlow, { content, ending, bridge, flags }));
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

  it("收束完成回到桌面（刷新恢复）：自动打开邮件窗口（顶部系统说明 + 主题 + 三行信 + 表单）", () => {
    const flags: Flags = {
      testArchiveFlag: "named",
      claudeSeen: true,
      commitSeen: true,
      closingSeen: true,
      seasonTwoHookSeen: true,
    };
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain("xp-desktop-2026");
    expect(html).toContain("xp-modern-win--mail");
    expect(html).toContain("系统说明：写于过去，投递到现在。");
    expect(html).toContain("主题句");
    expect(html).toContain("信第一行");
    expect(html).toContain("信第三行");
    expect(html).toContain("你的真实邮箱地址");
    expect(html).toContain("确认发送");
    expect(html).toContain("xp-clueemail-header");
    expect(html).not.toContain("xp-modern-win--hook");
    expect(html).not.toContain("档甲");
  });

  it("黑猫引子：closingSeen 且未看过 → 自动弹出未知来源附件窗口（文件 + 印章 + 猫台词逐句/重听提示）", () => {
    const flags: Flags = {
      testArchiveFlag: "named",
      claudeSeen: true,
      commitSeen: true,
      closingSeen: true,
      clueEmailSent: true,
    };
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain("xp-modern-win--hook");
    expect(html).toContain("未知来源的邮件附件");
    expect(html).toContain("入职确认书");
    expect(html).toContain("测试公司");
    expect(html).toContain("新员工：____");
    expect(html).toContain("备注行");
    expect(html).toContain("已阅");
    expect(html).toContain("没有发件人。");
    expect(html).toContain("猫句甲");
    // 逐句显示：初始只出第一句
    expect(html).not.toContain("猫句乙");
    expect(html).toContain("点击黑猫再听一次");
    expect(html).toContain("继续");
    // 已寄出 → 不自动打开邮件窗口
    expect(html).not.toContain("xp-modern-win--mail");
    expect(html).not.toMatch(RED_LINE_RE);
  });

  it("黑猫引子已看过：不自动重复弹出，但桌面保留未知来源文件图标", () => {
    const flags: Flags = {
      testArchiveFlag: "named",
      claudeSeen: true,
      commitSeen: true,
      closingSeen: true,
      clueEmailSent: true,
      seasonTwoHookSeen: true,
    };
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain("xp-desktop-2026");
    expect(html).not.toContain("xp-modern-win--hook");
    expect(html).not.toContain("入职确认书");
    expect(html).toContain("未知来源的邮件附件（双击打开）");
  });

  it("已寄出后：桌面显示寄出标记、邮件图标、回到 2003 桌面、可双击的 猫.exe；不自动弹窗", () => {
    const flags: Flags = {
      testArchiveFlag: "named",
      claudeSeen: true,
      commitSeen: true,
      closingSeen: true,
      clueEmailSent: true,
      seasonTwoHookSeen: true,
    };
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain("信已寄出");
    expect(html).toContain("邮件（双击打开）");
    expect(html).toContain("回到 2003 桌面");
    expect(html).toContain("猫.exe");
    expect(html).toContain("双击打开");
    expect(html).toContain("xp-2026-cat-exe");
    expect(html).not.toContain("确认发送");
    expect(html).not.toContain("xp-modern-win--mail");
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
    expect(endingHtml).toContain("浏览器");
    expect(endingHtml).toContain("xp-wallpaper-modern-2026");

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

  it("改选后按新的 bridgeChoice 渲染新闻（resolveEndingPageDisplay 实时读取 flags 值）", () => {
    const dynamicPage = content.ending!.search!.pages!.find((page) => page.dynamic === true)!;
    const before = resolveEndingPageDisplay(content.ending!.search, dynamicPage, {
      choice: "A+B",
      tier: "restore",
      endingChosen: "c1",
      archiveNamed: "named",
    });
    const after = resolveEndingPageDisplay(content.ending!.search, dynamicPage, {
      choice: "B+C",
      tier: "restore",
      endingChosen: "c1",
      archiveNamed: "named",
    });
    expect(before.title).toBe("标题AB");
    expect(after.title).toBe("标题D");
    expect(after.paragraphs).not.toEqual(before.paragraphs);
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

describe("T-456 触屏适配 SSR（§22：触屏单击打开 / 外发通道辅助键 / 档案屏浮字结构）", () => {
  function stubTouchEnvironment(): void {
    vi.stubGlobal("window", {
      innerWidth: 844,
      innerHeight: 390,
      visualViewport: { width: 844, height: 390 },
      matchMedia: (query: string) => ({ matches: query === "(pointer: coarse)" }),
    });
    vi.stubGlobal("navigator", { maxTouchPoints: 5 });
  }

  it("EndingFlow 触屏：图标文案改为点击打开（桌面端仍双击）", () => {
    try {
      stubTouchEnvironment();
      const flags: Flags = {
        testArchiveFlag: "named",
        claudeSeen: true,
        commitSeen: true,
        closingSeen: true,
        clueEmailSent: true,
      };
      const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
      expect(html).toContain("点击打开");
      expect(html).not.toContain("双击打开");
      expect(html).toContain("猫.exe（点击打开）");
      expect(html).toContain("邮件（点击打开）");
      expect(html).toContain("xp-2026-cat-exe");
    } finally {
      vi.unstubAllGlobals();
    }
    // 恢复桌面端渲染：仍为双击打开
    const desktopHtml = render(createElement(EndingFlow, { content, ending, bridge, flags: { testArchiveFlag: "named", claudeSeen: true } }));
    expect(desktopHtml).toContain("双击打开");
  });

  it("BridgeTouchKeypad：渲染 A/B/C/D/+/退格/清空 七个可点按钮（type=button，不自动提交）", () => {
    const keys = resolveBridgeTouchKeys(["A", "B", "C", "D"]);
    const html = render(createElement(BridgeTouchKeypad, { keys, onKey: () => undefined }));
    expect(html).toContain("xp-bridge-touchkeys");
    for (const key of ["A", "B", "C", "D", "+", "退格", "清空"]) {
      expect(html).toContain(`>${key}</button>`);
    }
    expect((html.match(/type="button"/g) ?? []).length).toBe(7);
    // 禁用态（提交中）仍只渲染按钮，不含提交动作
    const disabledHtml = render(createElement(BridgeTouchKeypad, { keys, disabled: true, onKey: () => undefined }));
    expect((disabledHtml.match(/disabled=""/g) ?? []).length).toBe(7);
  });

  it("ArchiveScreen 触屏：涂黑处带 aria-expanded 初始为 false，不具备 is-revealed", () => {
    try {
      stubTouchEnvironment();
      const html = render(createElement(ArchiveScreen, { archive: ending.archive }));
      expect(html).toContain("xp-archive-redact");
      expect(html).toContain('aria-expanded="false"');
      expect(html).not.toContain("is-revealed");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("T-465 BUG-463-01 2026 结局层开始菜单键盘焦点", () => {
  it("SSR：开始按钮声明 aria-haspopup/aria-expanded，未展开时不渲染开始菜单与 aria-controls", () => {
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags: { testArchiveFlag: "named" } }));
    expect(html).toContain("xp-2026-start");
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("xp-2026-ending-startmenu");
    expect(html).not.toContain('role="menu"');
  });

  it("焦点迁移纯逻辑：打开→焦点在开始按钮/丢失时进入菜单；关闭→焦点在菜单/丢失时归还开始按钮", () => {
    // 打开（wasOpen=false → isOpen=true）
    expect(resolveStartMenuFocusMove({ wasOpen: false, isOpen: true, where: "start" })).toBe("menu");
    expect(resolveStartMenuFocusMove({ wasOpen: false, isOpen: true, where: "lost" })).toBe("menu");
    expect(resolveStartMenuFocusMove({ wasOpen: false, isOpen: true, where: "elsewhere" })).toBeNull();
    expect(resolveStartMenuFocusMove({ wasOpen: false, isOpen: true, where: "menu" })).toBeNull();
    // 关闭（wasOpen=true → isOpen=false）
    expect(resolveStartMenuFocusMove({ wasOpen: true, isOpen: false, where: "menu" })).toBe("start");
    expect(resolveStartMenuFocusMove({ wasOpen: true, isOpen: false, where: "lost" })).toBe("start");
    expect(resolveStartMenuFocusMove({ wasOpen: true, isOpen: false, where: "start" })).toBeNull();
    expect(resolveStartMenuFocusMove({ wasOpen: true, isOpen: false, where: "elsewhere" })).toBeNull();
    // 状态未变化不迁移焦点
    expect(resolveStartMenuFocusMove({ wasOpen: true, isOpen: true, where: "start" })).toBeNull();
    expect(resolveStartMenuFocusMove({ wasOpen: false, isOpen: false, where: "lost" })).toBeNull();
  });
});

describe("T-467 BUG-466-01 离开 desktop 舞台时收起开始菜单", () => {
  it("仅当阶段不是 desktop 且菜单展开时要求收起", () => {
    expect(shouldResetStartMenu("ending", true)).toBe(true);
    expect(shouldResetStartMenu("closing", true)).toBe(true);
    expect(shouldResetStartMenu("desktop", true)).toBe(false);
    expect(shouldResetStartMenu("ending", false)).toBe(false);
    expect(shouldResetStartMenu("closing", false)).toBe(false);
    expect(shouldResetStartMenu("desktop", false)).toBe(false);
  });

  it("SSR：返回桌面初始渲染时开始菜单保持收起", () => {
    const flags: Flags = {
      testArchiveFlag: "named",
      claudeSeen: true,
      commitSeen: true,
      closingSeen: true,
      clueEmailSent: true,
    };
    const html = render(createElement(EndingFlow, { content, ending, bridge, flags }));
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain("xp-2026-ending-startmenu");
  });
});
