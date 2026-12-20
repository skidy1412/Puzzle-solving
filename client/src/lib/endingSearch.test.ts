import { describe, expect, it } from "vitest";
import type {
  EndingCommitsConfig,
  EndingConfig,
  EndingNewsConfig,
  EndingSearchConfig,
  EndingSearchPage,
  Flags,
} from "../api/types";
import { CLAUDE_HALF_LINE, NEWS_SEARCHED_FLAG } from "./chapter3Ending";
import {
  DEFAULT_DESKTOP_ICON_LABELS,
  DEFAULT_SEASON_TWO_HOOK_FLAG,
  DEFAULT_SEASON_TWO_TRIGGER_FLAG,
  buildCommitEntries,
  deriveClaudeExtraLines,
  formatResultCount,
  hasDiscoveredAll,
  hasDiscoveredZhougong,
  initialHookCatLineCount,
  isSeasonTwoHookSeen,
  isZhougongMilestoneQuery,
  isZhougongZeroQuery,
  milestoneForOpenedPage,
  milestoneForPage,
  normalizeSearchText,
  pageBodyText,
  resolveDesktopConfig,
  resolveEndingPageDisplay,
  resolveSearchMilestones,
  resolveSeasonTwoHook,
  searchEndingPages,
  seasonTwoHookClosedFlags,
  shouldAutoOpenSeasonTwoHook,
  splitHighlightSegments,
  tokenizeSearchQuery,
} from "./endingSearch";

// 全部测试数据为伪造（不对应真实章节内容 / 答案 / 文案）。

const fakeNews: EndingNewsConfig = {
  titles: { AB: "标题AB", AC: "标题AC", AD: "标题AD", default: "标题DEFAULT" },
  bodies: {
    insight: { AB: "洞察-{来源}-{署名}-AB", AC: "洞察-AC", AD: "洞察-AD", default: "洞察-DEF" },
    restore: { AB: "还原-{来源}-{署名}-AB", AC: "还原-AC", AD: "还原-AD", default: "还原-DEF" },
    price: { AB: "代价-AB", AC: "代价-AC", AD: "代价-AD", default: "代价-DEF" },
  },
  sourcePrefix: { laok: "源甲", public: "源乙", keep: "源丙" },
  nameText: { zhougong: "署甲", anonymous: "署乙" },
};

const pages: EndingSearchPage[] = [
  {
    id: "main",
    kind: "main",
    dynamic: true,
    title: "宏远科技案一审开庭（静态占位）",
    source: "测试晚报",
    date: "2004-03-16",
    url: "http://news.example/2004/03/16/main",
    tags: ["宏远科技", "审计", "开庭"],
    snippet: "宏远科技 案 报道摘要",
    body: ["静态正文一", "静态正文二"],
  },
  {
    id: "notice",
    kind: "notice",
    title: "内部通报（编号 WK-01-C）",
    source: "内部通报",
    date: "2004",
    url: "http://archive.example/notice",
    tags: ["WK-01", "通报"],
    snippet: "关于协助调查的内部通报",
    body: ["内部通报", "编号：WK-01-C", "经办人：（空）"],
  },
  {
    id: "post",
    kind: "forum",
    title: "有没有待过的？",
    source: "旧论坛存档",
    date: "2019-06-11",
    url: "http://bbs.example/1",
    tags: ["陈浩", "论坛"],
    snippet: "那家公司啊，我待过。",
    body: ["主题：有没有待过的？", "楼主：老陈", "那家公司啊，我待过。"],
  },
  {
    id: "noise-ball",
    kind: "news",
    title: "周末球赛综述",
    source: "体育副刊",
    date: "2005-05-01",
    url: "http://sports.example/ball",
    tags: ["足球", "球赛"],
    snippet: "一场普通的周末比赛。",
    body: ["上半场主队领先。"],
  },
  {
    id: "noise-cat",
    kind: "ad",
    title: "猫粮广告",
    source: "生活周刊",
    date: "2011-08-02",
    url: "http://life.example/cat",
    tags: ["猫粮"],
    snippet: "我家猫只吃这一款。",
    body: ["广告正文。"],
  },
  {
    id: "brief-a",
    kind: "brief",
    title: "宏远科技 简讯甲",
    source: "快讯",
    date: "2004-04-01",
    url: "http://news.example/brief-a",
    tags: ["宏远"],
    snippet: "简讯摘要甲",
    body: [],
  },
  {
    id: "brief-b",
    kind: "brief",
    title: "宏远科技 简讯乙",
    source: "快讯",
    date: "2004-04-01",
    url: "http://news.example/brief-b",
    tags: ["宏远"],
    snippet: "简讯摘要乙",
    body: [],
  },
];

const fakeSearch: EndingSearchConfig = {
  placeholder: "搜…",
  noResultText: "没有找到相关结果",
  resultCountTemplate: "找到 {n} 条相关结果",
  hotKeywords: ["宏远科技", "陈浩"],
  pages,
  news: fakeNews,
  milestones: { hongyuan: "main", wk01: "notice", chenhao: "post", zhougong: "ZERO_RESULT" },
};

const ctx = { choice: "A+B", tier: "insight", endingChosen: "laok", archiveNamed: "zhougong" };

describe("查询归一化与分词", () => {
  it("trim / NFKC / 小写 / 折叠空白", () => {
    expect(normalizeSearchText("  ＡＢＣ　 宏远  ")).toBe("abc 宏远");
    expect(normalizeSearchText("Main   B")).toBe("main b");
    expect(normalizeSearchText(123)).toBe("");
    expect(normalizeSearchText(undefined)).toBe("");
  });

  it("按空白拆 token 并去重；空查询返回空数组", () => {
    expect(tokenizeSearchQuery("  宏远   科技 宏远 ")).toEqual(["宏远", "科技"]);
    expect(tokenizeSearchQuery("   ")).toEqual([]);
    expect(tokenizeSearchQuery("")).toEqual([]);
    expect(tokenizeSearchQuery("WK01")).toEqual(["wk01"]);
  });
});

describe("真搜索：子串匹配、相关度排序、多词优先级", () => {
  it("空查询不返回结果", () => {
    const out = searchEndingPages(fakeSearch, "   ", ctx);
    expect(out.query).toBe("");
    expect(out.tokens).toEqual([]);
    expect(out.hits).toEqual([]);
    expect(out.zeroForced).toBe(false);
  });

  it("任一 token 命中即进入结果；未知词返回 0 条", () => {
    const out = searchEndingPages(fakeSearch, "球赛", ctx);
    expect(out.hits.map((h) => h.id)).toEqual(["noise-ball"]);
    const none = searchEndingPages(fakeSearch, "完全不存在的词", ctx);
    expect(none.hits).toEqual([]);
  });

  it("大小写/全角不敏感子串匹配（WK01 命中 tags 里的 WK-01？不，需连续子串；测试 wk-01）", () => {
    const out = searchEndingPages(fakeSearch, "wk-01", ctx);
    expect(out.hits.map((h) => h.id)).toEqual(["notice"]);
    const upper = searchEndingPages(fakeSearch, "ＷＫ-０１", ctx);
    expect(upper.hits.map((h) => h.id)).toEqual(["notice"]);
  });

  it("权重：title/tags(3) > snippet(2) > body(1) = source(1)；同分 date 降序再 id 升序", () => {
    // “宏远科技” 命中 main(title+tags+snippet) / brief-a(title+tags) / brief-b(title+tags)
    // brief-a 与 brief-b 同分同日 → 按 id 升序 a < b
    const briefs = searchEndingPages(
      { ...fakeSearch, pages: [pages[5]!, pages[6]!] },
      "宏远科技",
      ctx,
    );
    expect(briefs.hits.map((h) => h.id)).toEqual(["brief-a", "brief-b"]);
    const allFields: EndingSearchPage = {
      id: "all-fields",
      title: "宏远科技",
      source: "无关",
      date: "2004",
      tags: ["宏远科技"],
      snippet: "宏远科技摘要",
      body: ["宏远科技正文"],
    };
    const scored = searchEndingPages({ ...fakeSearch, pages: [allFields] }, "宏远科技", ctx);
    expect(scored.hits[0]!.score).toBe(3 + 3 + 2 + 1); // title + tags + snippet + body
    // 只命中 body 的页面分数 1；同时命中 title 的页面分数 3
    const custom: EndingSearchPage[] = [
      { id: "body-only", title: "无关", source: "无关", date: "2020", tags: [], snippet: "", body: ["关键词在正文"] },
      { id: "title-only", title: "关键词标题", source: "无关", date: "2001", tags: [], snippet: "", body: [] },
      { id: "tag-only", title: "无关", source: "无关", date: "2002", tags: ["关键词"], snippet: "", body: [] },
      { id: "snippet-only", title: "无关", source: "无关", date: "2003", tags: [], snippet: "关键词摘要", body: [] },
    ];
    const out = searchEndingPages({ ...fakeSearch, pages: custom }, "关键词", ctx);
    expect(out.hits.map((h) => h.id)).toEqual(["tag-only", "title-only", "snippet-only", "body-only"]);
    expect(out.hits.map((h) => h.score)).toEqual([3, 3, 2, 1]);
  });

  it("同字段多次出现按出现次数累计但封顶 3 次", () => {
    const custom: EndingSearchPage[] = [
      { id: "many-body", title: "无关", source: "无关", date: "2021", tags: [], snippet: "", body: ["词 词 词 词 词"] },
      { id: "one-title", title: "词", source: "无关", date: "2001", tags: [], snippet: "", body: [] },
    ];
    const out = searchEndingPages({ ...fakeSearch, pages: custom }, "词", ctx);
    expect(out.hits.find((h) => h.id === "many-body")!.score).toBe(3);
    expect(out.hits.find((h) => h.id === "one-title")!.score).toBe(3);
    // 同分 → date 降序 many-body(2021) 在 one-title(2001) 前
    expect(out.hits.map((h) => h.id)).toEqual(["many-body", "one-title"]);
  });

  it("多 token：全 token 命中优先于只命中部分（即使后者分数更高）", () => {
    const custom: EndingSearchPage[] = [
      {
        id: "only-one-high",
        title: "甲 甲 甲",
        source: "无关",
        date: "2024",
        tags: ["甲", "甲"],
        snippet: "甲甲甲",
        body: ["甲甲甲"],
      },
      {
        id: "both-low",
        title: "甲",
        source: "无关",
        date: "2001",
        tags: [],
        snippet: "",
        body: ["乙"],
      },
    ];
    const out = searchEndingPages({ ...fakeSearch, pages: custom }, "甲 乙", ctx);
    expect(out.hits.map((h) => h.id)).toEqual(["both-low", "only-one-high"]);
    expect(out.hits[0]!.allMatched).toBe(true);
    expect(out.hits[1]!.allMatched).toBe(false);
    expect(out.hits[0]!.matchedTokens).toEqual(["甲", "乙"]);
  });

  it("source 字段也可命中（权重 1）", () => {
    const custom: EndingSearchPage[] = [
      { id: "src", title: "无关", source: "测试晚报", date: "2001", tags: [], snippet: "", body: [] },
    ];
    const out = searchEndingPages({ ...fakeSearch, pages: custom }, "晚报", ctx);
    expect(out.hits).toHaveLength(1);
    expect(out.hits[0]!.score).toBe(1);
  });

  it("主报道 dynamic：结果标题/摘要按动态矩阵解析；静态页面用自身字段", () => {
    const dyn = searchEndingPages(fakeSearch, "开庭", ctx).hits.find((h) => h.id === "main")!;
    expect(dyn.title).toBe("标题AB");
    expect(dyn.source).toBe("测试晚报");
    expect(dyn.date).toBe("2004-03-16");
    expect(dyn.url).toBe("http://news.example/2004/03/16/main");
    expect(dyn.snippet).toBe("宏远科技 案 报道摘要");
    const post = searchEndingPages(fakeSearch, "陈浩", ctx).hits.find((h) => h.id === "post")!;
    expect(post.title).toBe("有没有待过的？");
    expect(post.source).toBe("旧论坛存档");
  });

  it("跳过非法页面与非法搜索配置", () => {
    expect(searchEndingPages(undefined, "宏远", ctx).hits).toEqual([]);
    const out = searchEndingPages({ pages: [{ id: "", title: "宏远" }, null as never, pages[1]!] }, "wk-01", ctx);
    expect(out.hits.map((h) => h.id)).toEqual(["notice"]);
  });
});

describe("“周工 / 周一”恒 0 条与 zhougong 里程碑", () => {
  it("isZhougongZeroQuery：含 周工 或 周一（含组合/大小写/空白/全角/带空格）", () => {
    expect(isZhougongZeroQuery("周工")).toBe(true);
    expect(isZhougongZeroQuery("  周一  ")).toBe(true);
    expect(isZhougongZeroQuery("周工 宏远")).toBe(true);
    expect(isZhougongZeroQuery("审计 周一")).toBe(true);
    expect(isZhougongZeroQuery("陈浩")).toBe(false);
    expect(isZhougongZeroQuery("")).toBe(false);
    expect(isZhougongZeroQuery("周一 是谁")).toBe(true);
    // INFO-439-03：带空格的“周 工”“周 一”同样命中
    expect(isZhougongZeroQuery("周 工")).toBe(true);
    expect(isZhougongZeroQuery("周 一")).toBe(true);
    expect(isZhougongZeroQuery("  周  工  ")).toBe(true);
    expect(isZhougongZeroQuery("周 工 宏远")).toBe(true);
    expect(isZhougongZeroQuery("宏远　周　一")).toBe(true);
    // 不误伤：单独“周”“工”或“周末”
    expect(isZhougongZeroQuery("周")).toBe(false);
    expect(isZhougongZeroQuery("工")).toBe(false);
    expect(isZhougongZeroQuery("周末")).toBe(false);
    // BUG-441-01：不相邻的“周”“一/工”不得被误拼成“周一/周工”
    expect(isZhougongZeroQuery("每周 一次")).toBe(false);
    expect(isZhougongZeroQuery("上周 一次")).toBe(false);
    expect(isZhougongZeroQuery("这周 一下")).toBe(false);
    expect(isZhougongZeroQuery("周 末")).toBe(false);
    expect(isZhougongZeroQuery("周 工")).toBe(true);
    // 连续“周工”即使后面接续文字仍命中
    expect(isZhougongZeroQuery("周工不在吗")).toBe(true);
    expect(isZhougongZeroQuery("宏远　周　一")).toBe(true);
  });

  it("BUG-441-01：带空格的非词组查询正常命中，不强制 0 条、不触发 zhougong", () => {
    const spacedPages: EndingSearchPage[] = [
      { id: "weekly", title: "每周 一次例行检查", source: "测试", date: "2004", tags: [], snippet: "", body: [] },
      { id: "lastweek", title: "上周 一次会议记录", source: "测试", date: "2004", tags: [], snippet: "", body: [] },
      { id: "thisweek", title: "这周 一下雨", source: "测试", date: "2004", tags: [], snippet: "", body: [] },
    ];
    const custom = { ...fakeSearch, pages: spacedPages };
    const cases: Array<[string, string]> = [
      ["每周 一次", "weekly"],
      ["上周 一次", "lastweek"],
      ["这周 一下", "thisweek"],
    ];
    for (const [query, expectedId] of cases) {
      const out = searchEndingPages(custom, query, ctx);
      expect(out.zeroForced).toBe(false);
      expect(out.hits.length).toBeGreaterThan(0);
      expect(out.hits.map((h) => h.id)).toContain(expectedId);
      expect(isZhougongMilestoneQuery(query, out.hits.length)).toBe(false);
    }
    const noneForced = searchEndingPages(custom, "周 末", ctx);
    expect(noneForced.zeroForced).toBe(false);
    // 带空格 / 全角空格的独立“周 工 / 周 一”仍强制 0 条并触发里程碑
    for (const query of ["周 工", "周 一", "  周  工  ", "周 工 宏远", "宏远 周 一", "宏远　周　一"]) {
      const out = searchEndingPages(custom, query, ctx);
      expect(out.zeroForced).toBe(true);
      expect(out.hits).toEqual([]);
      expect(isZhougongMilestoneQuery(query, out.hits.length)).toBe(true);
    }
  });

  it("任何包含 周工/周一（含带空格）的查询强制 0 条（即使其他 token 能命中语料）", () => {
    for (const query of ["周工", "周一", "周工 宏远", "宏远 周一", "陈浩 周工", "周 工", "周 一", "周 工 宏远", "宏远 周 一"]) {
      const out = searchEndingPages(fakeSearch, query, ctx);
      expect(out.zeroForced).toBe(true);
      expect(out.hits).toEqual([]);
    }
  });

  it("普通 0 条查询不触发 zhougong；只有含 周工/周一 且 0 条才触发", () => {
    const none = searchEndingPages(fakeSearch, "不存在", ctx);
    expect(isZhougongMilestoneQuery("不存在", none.hits.length)).toBe(false);
    expect(isZhougongMilestoneQuery("周工", 0)).toBe(true);
    expect(isZhougongMilestoneQuery("周一 宏远", 0)).toBe(true);
    expect(isZhougongMilestoneQuery("周 工", 0)).toBe(true);
    expect(isZhougongMilestoneQuery("周 一", 0)).toBe(true);
    expect(isZhougongMilestoneQuery("周工", 2)).toBe(false);
    expect(isZhougongMilestoneQuery("宏远", 0)).toBe(false);
    // 带空格查询 0 结果时照旧触发 zhougong 里程碑
    const spaced = searchEndingPages(fakeSearch, "周 一 宏远", ctx);
    expect(spaced.hits).toEqual([]);
    expect(spaced.zeroForced).toBe(true);
    expect(isZhougongMilestoneQuery("周 一 宏远", spaced.hits.length)).toBe(true);
  });
});

describe("高亮切分（React 安全渲染）", () => {
  it("大小写不敏感、多 token 全部高亮", () => {
    expect(splitHighlightSegments("Main B 与 main b", ["MAIN", "b"])).toEqual([
      { text: "Main", match: true },
      { text: " ", match: false },
      { text: "B", match: true },
      { text: " 与 ", match: false },
      { text: "main", match: true },
      { text: " ", match: false },
      { text: "b", match: true },
    ]);
  });

  it("重叠命中合并为一段", () => {
    const segs = splitHighlightSegments("宏远科技案", ["宏远科", "科技"]);
    expect(segs).toEqual([
      { text: "宏远科技", match: true },
      { text: "案", match: false },
    ]);
  });

  it("无命中 / 空 token / 空文本安全处理", () => {
    expect(splitHighlightSegments("宏远科技", ["陈浩"])).toEqual([{ text: "宏远科技", match: false }]);
    expect(splitHighlightSegments("宏远科技", [])).toEqual([{ text: "宏远科技", match: false }]);
    expect(splitHighlightSegments("", ["宏远"])).toEqual([]);
    expect(splitHighlightSegments("abc", ["", "  "])).toEqual([{ text: "abc", match: false }]);
  });

  it("重复 token 不重复计入", () => {
    expect(splitHighlightSegments("aXa", ["x", "X"])).toEqual([
      { text: "a", match: false },
      { text: "X", match: true },
      { text: "a", match: false },
    ]);
  });
});

describe("结果计数模板", () => {
  it("替换 {n}；缺省模板", () => {
    expect(formatResultCount("找到 {n} 条相关结果", 5)).toBe("找到 5 条相关结果");
    expect(formatResultCount("共{n}篇（{n}）", 0)).toBe("共0篇（0）");
    expect(formatResultCount(undefined, 3)).toBe("找到 3 条相关结果");
    expect(formatResultCount("  ", 1)).toBe("找到 1 条相关结果");
  });
});

describe("页面展示解析（主报道动态矩阵 / 静态页面分段）", () => {
  it("dynamic 主报道：标题/正文按 bridgeChoice × tier × endingChosen × archiveNamed 动态生成", () => {
    const main = pages[0]!;
    const ab = resolveEndingPageDisplay(fakeSearch, main, { choice: "B+A", tier: "insight", endingChosen: "laok", archiveNamed: "zhougong" });
    expect(ab.title).toBe("标题AB");
    expect(ab.paragraphs).toEqual(["洞察-源甲-署甲-AB"]);
    expect(ab.source).toBe("测试晚报");
    expect(ab.date).toBe("2004-03-16");
    expect(ab.url).toBe("http://news.example/2004/03/16/main");

    const ac = resolveEndingPageDisplay(fakeSearch, main, { choice: "C+A", tier: "restore", endingChosen: "public", archiveNamed: "anonymous" });
    expect(ac.title).toBe("标题AC");
    expect(ac.paragraphs).toEqual(["还原-AC"]);

    const ad = resolveEndingPageDisplay(fakeSearch, main, { choice: "D+B", tier: "price", endingChosen: "keep" });
    expect(ad.title).toBe("标题AD");
    expect(ad.paragraphs).toEqual(["代价-AD"]);

    const def = resolveEndingPageDisplay(fakeSearch, main, { choice: "B+C", tier: "restore" });
    expect(def.title).toBe("标题DEFAULT");
    expect(def.paragraphs).toEqual(["还原-DEF"]);
  });

  it("动态正文无“据据”、无未替换占位符（含来源自带“据”的防御）", () => {
    const news: EndingNewsConfig = {
      titles: { AB: "标题", default: "默认" },
      bodies: { insight: { AB: "据{来源}，正文。{署名}", default: "据{来源}。" } },
      sourcePrefix: { laok: "据一份匿名材料", public: "网络帖" },
      nameText: { zhougong: "某工作人员" },
    };
    const disp = resolveEndingPageDisplay(
      { ...fakeSearch, news },
      { ...pages[0]!, dynamic: true },
      { choice: "A+B", tier: "insight", endingChosen: "laok", archiveNamed: "zhougong" },
    );
    expect(disp.paragraphs).toEqual(["据一份匿名材料，正文。某工作人员"]);
    expect(disp.paragraphs.join("")).not.toContain("据据");
    expect(disp.paragraphs.join("")).not.toMatch(/\{(来源|署名)\}/);
  });

  it("dynamic 缺少 news 模板时回退静态 title/body", () => {
    const disp = resolveEndingPageDisplay({ ...fakeSearch, news: undefined }, pages[0]!, ctx);
    expect(disp.title).toBe("宏远科技案一审开庭（静态占位）");
    expect(disp.paragraphs).toEqual(["静态正文一", "静态正文二"]);
  });

  it("静态页面：body 数组分段；首行与标题/来源/日期完全重复时去重", () => {
    const post = resolveEndingPageDisplay(fakeSearch, pages[2]!, ctx);
    expect(post.title).toBe("有没有待过的？");
    expect(post.paragraphs).toEqual(["主题：有没有待过的？", "楼主：老陈", "那家公司啊，我待过。"]);
    expect(post.kind).toBe("forum");

    const dup: EndingSearchPage = {
      id: "dup",
      title: "同一标题",
      source: "来源报",
      date: "2004",
      body: ["同一标题", "来源报", "2004", "真正的正文"],
    };
    expect(resolveEndingPageDisplay(fakeSearch, dup, ctx).paragraphs).toEqual(["真正的正文"]);
  });

  it("静态页面 body 为字符串或缺失时安全处理（回退摘要）", () => {
    const strPage: EndingSearchPage = { id: "s", title: "标题", snippet: "摘要", body: "第一行\n第二行" };
    expect(resolveEndingPageDisplay(fakeSearch, strPage, ctx).paragraphs).toEqual(["第一行", "第二行"]);
    const noBody: EndingSearchPage = { id: "n", title: "标题", snippet: "只有摘要" };
    expect(resolveEndingPageDisplay(fakeSearch, noBody, ctx).paragraphs).toEqual(["只有摘要"]);
    expect(pageBodyText(undefined)).toBe("");
  });
});

describe("四类内容里程碑（newsSearched）", () => {
  it("milestones 配置解析（缺省内置映射）", () => {
    expect(resolveSearchMilestones(fakeSearch)).toEqual({
      hongyuan: "main",
      wk01: "notice",
      chenhao: "post",
      zhougong: "ZERO_RESULT",
    });
    expect(resolveSearchMilestones(undefined)).toEqual({
      hongyuan: "hongyuan-main",
      wk01: "wk01-notice",
      chenhao: "chenhao-post",
      zhougong: "ZERO_RESULT",
    });
    expect(resolveSearchMilestones({ milestones: { wk01: " w " } }).wk01).toBe("w");
  });

  it("打开页面映射：主报道→hongyuan，通报→wk01，陈浩帖→chenhao，其余 null", () => {
    expect(milestoneForPage("main", fakeSearch)).toBe("hongyuan");
    expect(milestoneForPage("notice", fakeSearch)).toBe("wk01");
    expect(milestoneForPage("post", fakeSearch)).toBe("chenhao");
    expect(milestoneForPage("noise-ball", fakeSearch)).toBeNull();
    expect(milestoneForPage("", fakeSearch)).toBeNull();
    expect(milestoneForPage(null, fakeSearch)).toBeNull();
    expect(milestoneForOpenedPage("main", fakeSearch)).toBe("hongyuan");
    expect(milestoneForOpenedPage("wk01-notice", undefined)).toBe("wk01");
    expect(milestoneForOpenedPage("notice", undefined)).toBeNull();
  });

  it("四类累计与去重；deriveClaudeExtraLines：zhougong→第四句，四类齐→半句", () => {
    const lines = ["一", "二", "三", "第四句"];
    expect(deriveClaudeExtraLines({}, lines)).toEqual([]);
    expect(deriveClaudeExtraLines({ [NEWS_SEARCHED_FLAG]: ["hongyuan", "wk01"] }, lines)).toEqual([]);
    expect(hasDiscoveredZhougong({ [NEWS_SEARCHED_FLAG]: ["hongyuan", "wk01"] })).toBe(false);
    // 重复 id 只算一次
    expect(hasDiscoveredAll({ [NEWS_SEARCHED_FLAG]: ["hongyuan", "wk01", "chenhao", "hongyuan"] })).toBe(false);
    expect(hasDiscoveredAll({ [NEWS_SEARCHED_FLAG]: "hongyuan" })).toBe(false);

    const zhouOnly: Flags = { [NEWS_SEARCHED_FLAG]: ["zhougong"] };
    expect(hasDiscoveredZhougong(zhouOnly)).toBe(true);
    expect(hasDiscoveredAll(zhouOnly)).toBe(false);
    expect(deriveClaudeExtraLines(zhouOnly, lines)).toEqual(["第四句"]);

    const three: Flags = { [NEWS_SEARCHED_FLAG]: ["hongyuan", "wk01", "zhougong"] };
    expect(deriveClaudeExtraLines(three, lines)).toEqual(["第四句"]);

    const all: Flags = { [NEWS_SEARCHED_FLAG]: ["hongyuan", "wk01", "chenhao", "zhougong"] };
    expect(hasDiscoveredAll(all)).toBe(true);
    expect(deriveClaudeExtraLines(all, lines)).toEqual(["第四句", CLAUDE_HALF_LINE]);
    expect(CLAUDE_HALF_LINE).toBe("还有一处。");

    // claudeLines 缺第四句时安全降级
    expect(deriveClaudeExtraLines(all, ["一", "二", "三"])).toEqual([CLAUDE_HALF_LINE]);
    expect(deriveClaudeExtraLines(all, undefined)).toEqual([CLAUDE_HALF_LINE]);
  });
});

describe("年度提交 entries（不再前端固定生成 still here）", () => {
  const config: EndingCommitsConfig = {
    repoId: "repo-test",
    date: "02-15",
    time: "03:12",
    entries: [
      { year: 2004, message: "first", author: "zhouyi", detail: "README" },
      { year: 2005, message: "chore: tune backup", author: "zhouyi" },
      { year: 2009, message: "still here" },
      { year: 2026, message: "last", author: "（自动化任务）", detail: "auto" },
    ],
  };

  it("按 entries 渲染：年份/日期时间/作者/消息/说明；最大年份标记 current", () => {
    const entries = buildCommitEntries(config);
    expect(entries).toEqual([
      { year: 2004, dateTime: "2004-02-15 03:12", author: "zhouyi", message: "first", detail: "README", current: false },
      { year: 2005, dateTime: "2005-02-15 03:12", author: "zhouyi", message: "chore: tune backup", detail: "", current: false },
      { year: 2009, dateTime: "2009-02-15 03:12", author: "", message: "still here", detail: "", current: false },
      { year: 2026, dateTime: "2026-02-15 03:12", author: "（自动化任务）", message: "last", detail: "auto", current: true },
    ]);
    expect(entries.filter((e) => e.current)).toHaveLength(1);
  });

  it("条目可自带 date/time；缺 date/time 时仅年份；顺序按内容顺序保留", () => {
    const entries = buildCommitEntries({
      entries: [
        { year: 2010, message: "b", date: "01-01", time: "00:00" },
        { year: 2005, message: "a" },
      ],
    });
    expect(entries.map((e) => e.dateTime)).toEqual(["2010-01-01 00:00", "2005"]);
    expect(entries.map((e) => e.current)).toEqual([true, false]);
  });

  it("缺失/非法 entries 返回空（不硬编码生成）", () => {
    expect(buildCommitEntries(undefined)).toEqual([]);
    expect(buildCommitEntries({ repoId: "x" })).toEqual([]);
    expect(buildCommitEntries({ entries: [{ year: Number.NaN, message: "x" }] })).toEqual([]);
  });

  it("23 条 entries 均来自内容、消息各异、still here 不重复满屏", () => {
    const entries = Array.from({ length: 23 }, (_, i) => ({
      year: 2004 + i,
      message: i === 0 || i === 9 || i === 22 ? "still here" : `chore: note ${i}`,
      author: i === 22 ? "（自动化任务）" : "zhouyi",
    }));
    const views = buildCommitEntries({ date: "02-15", time: "03:12", entries });
    expect(views).toHaveLength(23);
    expect(views[0]!.year).toBe(2004);
    expect(views[22]!.year).toBe(2026);
    expect(views[22]!.author).toBe("（自动化任务）");
    expect(views.filter((e) => e.message === "still here")).toHaveLength(3);
    expect(new Set(views.map((e) => `${e.year}-${e.message}`)).size).toBe(23);
  });
});

describe("2026 现代桌面配置", () => {
  it("缺省：modern-2026 壁纸 / 2026 标签 / 内置五个图标", () => {
    const cfg = resolveDesktopConfig(undefined, "猫.exe");
    expect(cfg.wallpaper).toBe("modern-2026");
    expect(cfg.taskbarLabel).toBe("2026");
    expect(cfg.icons.map((i) => i.id)).toEqual(["computer", "browser", "documents", "recycle", "cat"]);
    expect(cfg.icons.map((i) => i.label)).toEqual([...DEFAULT_DESKTOP_ICON_LABELS]);
  });

  it("读取内容 ending.desktop；未知图标忽略；缺猫时自动补猫", () => {
    const cfg = resolveDesktopConfig({ wallpaper: "custom-wp", taskbarLabel: "二零二六", icons: ["此电脑", "浏览器", "随便一个图标"] }, "小黑");
    expect(cfg.wallpaper).toBe("custom-wp");
    expect(cfg.taskbarLabel).toBe("二零二六");
    expect(cfg.icons.map((i) => i.id)).toEqual(["computer", "browser", "cat"]);
    expect(cfg.icons[2]!.label).toBe("小黑");
  });

  it("自定义图标标签与去重", () => {
    const cfg = resolveDesktopConfig({ icons: ["我的文档", "回收站", "猫.exe", "猫.exe", "邮件"] });
    expect(cfg.icons.map((i) => i.id)).toEqual(["documents", "recycle", "cat", "mail"]);
    expect(cfg.icons[2]!.label).toBe("猫.exe");
  });
});

describe("黑猫第二季引子（seasonTwoHook）状态机", () => {
  const hookConfig = {
    triggerFlag: "closingSeen",
    flag: "seasonTwoHookSeen",
    windowTitle: "未知来源的邮件附件",
    documentTitle: "入职确认书",
    company: "测试公司",
    documentLines: ["第一行", "第二行"],
    documentFooter: "页脚",
    stampText: "已阅",
    catLines: ["猫句一", "猫句二"],
    replayHint: "点击黑猫再听一次",
  };
  const endingWithHook: EndingConfig = { seasonTwoHook: hookConfig };

  it("resolveSeasonTwoHook：文案全部来自内容；缺省 flag 名；缺失/空配置返回 null", () => {
    expect(resolveSeasonTwoHook(undefined)).toBeNull();
    expect(resolveSeasonTwoHook({})).toBeNull();
    expect(resolveSeasonTwoHook({ seasonTwoHook: {} })).toBeNull();
    const resolved = resolveSeasonTwoHook(endingWithHook)!;
    expect(resolved).toEqual({
      triggerFlag: DEFAULT_SEASON_TWO_TRIGGER_FLAG,
      flag: DEFAULT_SEASON_TWO_HOOK_FLAG,
      windowTitle: "未知来源的邮件附件",
      documentTitle: "入职确认书",
      company: "测试公司",
      documentLines: ["第一行", "第二行"],
      documentFooter: "页脚",
      stampText: "已阅",
      catLines: ["猫句一", "猫句二"],
      replayHint: "点击黑猫再听一次",
    });
    const custom = resolveSeasonTwoHook({ seasonTwoHook: { triggerFlag: " t ", flag: " f ", catLines: ["a", 1 as never, " "], documentLines: [] } })!;
    expect(custom.triggerFlag).toBe("t");
    expect(custom.flag).toBe("f");
    expect(custom.catLines).toEqual(["a"]);
  });

  it("shouldAutoOpenSeasonTwoHook：仅在 triggerFlag 已写 且 flag 未 true 时为 true（只自动一次）", () => {
    expect(shouldAutoOpenSeasonTwoHook({}, endingWithHook)).toBe(false);
    expect(shouldAutoOpenSeasonTwoHook({ closingSeen: true }, endingWithHook)).toBe(true);
    expect(shouldAutoOpenSeasonTwoHook({ closingSeen: true, seasonTwoHookSeen: true }, endingWithHook)).toBe(false);
    expect(shouldAutoOpenSeasonTwoHook({ closingSeen: true, seasonTwoHookSeen: false }, endingWithHook)).toBe(true);
    expect(shouldAutoOpenSeasonTwoHook({ closingSeen: true }, {})).toBe(false);
    expect(shouldAutoOpenSeasonTwoHook(null, endingWithHook)).toBe(false);
    // 自定义 trigger/flag 名
    const customEnding: EndingConfig = { seasonTwoHook: { ...hookConfig, triggerFlag: "done", flag: "hooked" } };
    expect(shouldAutoOpenSeasonTwoHook({ closingSeen: true }, customEnding)).toBe(false);
    expect(shouldAutoOpenSeasonTwoHook({ done: true }, customEnding)).toBe(true);
    expect(shouldAutoOpenSeasonTwoHook({ done: true, hooked: true }, customEnding)).toBe(false);
  });

  it("关闭写 flag；isSeasonTwoHookSeen；首次逐句 1 条 / 重看全部", () => {
    const resolved = resolveSeasonTwoHook(endingWithHook)!;
    expect(seasonTwoHookClosedFlags(resolved)).toEqual({ seasonTwoHookSeen: true });
    expect(isSeasonTwoHookSeen({}, resolved)).toBe(false);
    expect(isSeasonTwoHookSeen({ seasonTwoHookSeen: true }, resolved)).toBe(true);
    expect(isSeasonTwoHookSeen(null, resolved)).toBe(false);
    expect(isSeasonTwoHookSeen({}, null)).toBe(false);
    expect(initialHookCatLineCount(resolved, false)).toBe(1);
    expect(initialHookCatLineCount(resolved, true)).toBe(2);
    expect(initialHookCatLineCount({ ...resolved, catLines: [] }, false)).toBe(0);
  });
});
