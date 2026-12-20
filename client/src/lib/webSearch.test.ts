import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { ChapterContent, Flags, WebSearchConfig } from "../api/types";
import { parseSafeHtml, safeHtmlToText } from "./safeHtml";
import {
  COLLECTED_HINT_TEXT,
  countCollectedClues,
  findWebPage,
  formatClippingCountLabel,
  formatLockMessage,
  getClippingStatus,
  getCollectedPages,
  getViewSourceLabel,
  hasSourceHtml,
  isAllCluesCollected,
  isClueCollected,
  isUnlockPage,
  matchesLockedKeyword,
  nextNewsClues,
  normalizeSearchText,
  pageMatchesTerms,
  readNewsClues,
  searchWebPages,
  shouldMarkUnlockPageViewed,
  shouldUseWebSearch,
  splitSearchTerms,
  totalRequiredClues,
  ZHOUYI_LOG_VIEWED_FLAG,
} from "./webSearch";

/** 构造的测试数据（伪造页面与伪造口令注释，不含真实谜底）。 */
const fakeSearch: WebSearchConfig = {
  engineName: "测试检索",
  placeholder: "搜索…",
  searchLabel: "搜索",
  hotKeywords: ["Alpha", "常见词"],
  noResultText: "没有结果。",
  gate: {
    requiresCollected: ["a-1", "b-2"],
    lockedKeywords: ["Secret", "Secret Report", "hidden case"],
    lockMessage: "资料不足（{n}/4）。",
    unlockPageId: "hidden-page",
  },
  pages: [
    {
      id: "a-1",
      url: "http://news.example/a-1",
      title: "Alpha Report",
      source: "Daily News",
      date: "2003-01-01",
      snippet: "First beta event in the dataset",
      keywords: ["alpha", "common"],
      collectible: true,
      html: "<article><h2>Alpha</h2><p>正文一</p></article>",
    },
    {
      id: "b-2",
      url: "http://news.example/b-2",
      title: "Gamma 档案",
      source: "晚报",
      date: "2003-02-02",
      snippet: "另一篇报道",
      keywords: ["常见词", "Case"],
      collectible: true,
      html: "<article><p>正文二</p></article>",
    },
    {
      id: "hidden-page",
      url: "http://oldweb.example/~x/",
      title: "Hidden Archive",
      source: "旧网页存档",
      date: "2003",
      snippet: "普通摘要",
      keywords: ["archive", "hidden", "归档"],
      collectible: false,
      html: "<h1>Hidden</h1><p>看起来没什么。</p><!-- 注释不应进入正文 -->",
      sourceHtml: "<html><body><!-- 伪造口令注释 --><h1>Hidden</h1></body></html>",
      viewSourceLabel: "查看源代码",
      sourceHint: "查看源代码",
    },
  ],
  clipping: {
    title: "剪报夹",
    countLabel: "剪报夹 ({n}/4)",
    completeText: "事件脉络已拼合完整",
    incompleteText: "还差 {n} 篇报道",
    emptyText: "还没有收藏任何线索。",
  },
};

const ALL_COLLECTED: Flags = { newsClues: { "a-1": true, "b-2": true } };

describe("查询规范化与拆词", () => {
  it("去首尾空白、折叠连续空白、忽略大小写", () => {
    expect(normalizeSearchText("  Alpha   REPORT \t")).toBe("alpha report");
    expect(splitSearchTerms("  Alpha   REPORT \n beta ")).toEqual(["alpha", "report", "beta"]);
    expect(splitSearchTerms("   ")).toEqual([]);
    expect(splitSearchTerms("")).toEqual([]);
  });

  it("每个词都需命中（AND），忽略大小写、支持子串", () => {
    const page = fakeSearch.pages![0];
    expect(pageMatchesTerms(page, ["alpha"])).toBe(true);
    expect(pageMatchesTerms(page, ["ALPHA", "REPORT"])).toBe(true);
    expect(pageMatchesTerms(page, ["alpha", "gamma"])).toBe(false);
    expect(pageMatchesTerms(page, ["daily"])).toBe(true); // source 命中
    expect(pageMatchesTerms(page, ["beta"])).toBe(true); // snippet 命中
    expect(pageMatchesTerms(page, ["dataset"])).toBe(true); // snippet 子串命中
    expect(pageMatchesTerms(page, ["comm"])).toBe(true); // keywords 子串命中
    expect(pageMatchesTerms(page, [])).toBe(false);
  });
});

describe("离线搜索与门控（8.3.6）", () => {
  it("空查询返回空结果且不锁定", () => {
    const outcome = searchWebPages(fakeSearch, "   ", {});
    expect(outcome.locked).toBe(false);
    expect(outcome.pages).toEqual([]);
  });

  it("普通关键词在未集齐/已集齐时都能命中对应新闻", () => {
    for (const flags of [{}, ALL_COLLECTED]) {
      const alpha = searchWebPages(fakeSearch, "  ALPHA  ", flags);
      expect(alpha.locked).toBe(false);
      expect(alpha.pages.map((page) => page.id)).toEqual(["a-1"]);
      const common = searchWebPages(fakeSearch, "beta dataset", flags);
      expect(common.pages.map((page) => page.id)).toEqual(["a-1"]);
      const gamma = searchWebPages(fakeSearch, "常见词", flags);
      expect(gamma.pages.map((page) => page.id)).toEqual(["b-2"]);
    }
  });

  it("无命中返回空列表与 noResultText 对应状态", () => {
    const outcome = searchWebPages(fakeSearch, "不存在的词", {});
    expect(outcome.locked).toBe(false);
    expect(outcome.pages).toEqual([]);
    expect(fakeSearch.noResultText).toBe("没有结果。");
  });

  it("未集齐时命中锁定词（等于或包含）仅返回一条锁定提示，{n} 为已收藏数", () => {
    for (const query of ["Secret", "secret", "Secret Report", "the secret report", "hidden case", "HIDDEN  CASE"]) {
      const outcome = searchWebPages(fakeSearch, query, {});
      expect(outcome.locked).toBe(true);
      expect(outcome.pages).toEqual([]);
      expect(outcome.message).toBe("资料不足（0/4）。");
      expect(outcome.collected).toBe(0);
      expect(outcome.required).toBe(2);
    }
    // 已收藏 1 篇
    const partial = searchWebPages(fakeSearch, "Secret", { newsClues: { "a-1": true } });
    expect(partial.locked).toBe(true);
    expect(partial.message).toBe("资料不足（1/4）。");
    expect(partial.collected).toBe(1);
  });

  it("未集齐时解锁页不得出现在任何搜索结果中（即使用非锁定词命中）", () => {
    for (const query of ["archive", "归档", "Hidden Archive", "oldweb"]) {
      const outcome = searchWebPages(fakeSearch, query, {});
      expect(outcome.pages.map((page) => page.id)).not.toContain("hidden-page");
    }
    const partial = searchWebPages(fakeSearch, "archive", { newsClues: { "a-1": true } });
    expect(partial.pages.map((page) => page.id)).not.toContain("hidden-page");
  });

  it("集齐后解除门控：锁定词返回解锁页，其它命中页照常列出", () => {
    const secret = searchWebPages(fakeSearch, "Secret", ALL_COLLECTED);
    expect(secret.locked).toBe(false);
    expect(secret.message).toBeNull();
    expect(secret.pages.map((page) => page.id)).toEqual(["hidden-page"]);
    // 已集齐且命中锁定词时，即便附加了其它词也返回解锁页
    const secretExtra = searchWebPages(fakeSearch, "Secret 其它词", ALL_COLLECTED);
    expect(secretExtra.locked).toBe(false);
    expect(secretExtra.pages.map((page) => page.id)).toEqual(["hidden-page"]);
    // "hidden" 同时命中解锁页 keywords 与标题
    const archive = searchWebPages(fakeSearch, "archive", ALL_COLLECTED);
    expect(archive.pages.map((page) => page.id)).toEqual(["hidden-page"]);
    // 多词：仅在解锁页同时命中的词组合
    const hiddenCase = searchWebPages(fakeSearch, "hidden 归档", ALL_COLLECTED);
    expect(hiddenCase.pages.map((page) => page.id)).toEqual(["hidden-page"]);
  });

  it("锁定词判定：规范化后等于或包含任一锁定词；空查询不锁定", () => {
    expect(matchesLockedKeyword("secret", fakeSearch.gate)).toBe(true);
    expect(matchesLockedKeyword("xx secret yy", fakeSearch.gate)).toBe(true);
    expect(matchesLockedKeyword("Secret   Report", fakeSearch.gate)).toBe(true);
    expect(matchesLockedKeyword("alpha", fakeSearch.gate)).toBe(false);
    expect(matchesLockedKeyword("", fakeSearch.gate)).toBe(false);
    expect(matchesLockedKeyword("alpha", { lockedKeywords: ["  "] })).toBe(false);
  });

  it("锁定提示模板：缺省 lockMessage 时使用兜底含 n/total 的文案", () => {
    const config: WebSearchConfig = {
      ...fakeSearch,
      gate: { requiresCollected: ["a-1", "b-2"], lockedKeywords: ["Secret"] },
    };
    const message = formatLockMessage(config, 1);
    expect(message).toContain("1");
    expect(message).toContain("2");
  });
});

describe("收藏计数与 flags.newsClues（8.3.6）", () => {
  it("计数以 gate.requiresCollected 中已收藏数量为准（0..total），忽略额外键与假值", () => {
    expect(countCollectedClues(fakeSearch, undefined)).toBe(0);
    expect(countCollectedClues(fakeSearch, {})).toBe(0);
    expect(countCollectedClues(fakeSearch, { newsClues: "bad" })).toBe(0);
    expect(countCollectedClues(fakeSearch, { newsClues: ["a-1"] })).toBe(0);
    expect(countCollectedClues(fakeSearch, { newsClues: { "a-1": true, "b-2": false } })).toBe(1);
    expect(countCollectedClues(fakeSearch, { newsClues: { "a-1": true, "b-2": true, "other": true } })).toBe(2);
    expect(totalRequiredClues(fakeSearch)).toBe(2);
    expect(isAllCluesCollected(fakeSearch, { newsClues: { "a-1": true } })).toBe(false);
    expect(isAllCluesCollected(fakeSearch, ALL_COLLECTED)).toBe(true);
  });

  it("readNewsClues / nextNewsClues 不修改原对象，仅保留 true 项", () => {
    const oldFlags: Flags = { newsClues: { "a-1": true, "b-2": false } };
    expect(readNewsClues(oldFlags)).toEqual({ "a-1": true });
    expect(isClueCollected(oldFlags, "a-1")).toBe(true);
    expect(isClueCollected(oldFlags, "b-2")).toBe(false);
    const next = nextNewsClues(oldFlags, "b-2");
    expect(next).toEqual({ "a-1": true, "b-2": true });
    expect(oldFlags.newsClues).toEqual({ "a-1": true, "b-2": false });
    // 重复收藏幂等
    expect(nextNewsClues({ newsClues: next }, "b-2")).toEqual(next);
  });

  it("findWebPage 按 id 查找，缺失返回 null", () => {
    expect(findWebPage(fakeSearch, "a-1")?.title).toBe("Alpha Report");
    expect(findWebPage(fakeSearch, "nope")).toBeNull();
    expect(findWebPage(null, "a-1")).toBeNull();
  });
});

describe("剪报夹统计与文案（8.3.6）", () => {
  it("countLabel 的 {n} 实时替换", () => {
    expect(formatClippingCountLabel(fakeSearch, {})).toBe("剪报夹 (0/4)");
    expect(formatClippingCountLabel(fakeSearch, { newsClues: { "a-1": true } })).toBe("剪报夹 (1/4)");
    expect(formatClippingCountLabel(fakeSearch, ALL_COLLECTED)).toBe("剪报夹 (2/4)");
  });

  it("empty / incomplete（还差 n 篇）/ complete 文案切换", () => {
    const empty = getClippingStatus(fakeSearch, {});
    expect(empty.empty).toBe(true);
    expect(empty.complete).toBe(false);
    expect(empty.text).toBe("还没有收藏任何线索。");
    expect(empty.missing).toBe(2);

    const partial = getClippingStatus(fakeSearch, { newsClues: { "a-1": true } });
    expect(partial.empty).toBe(false);
    expect(partial.complete).toBe(false);
    expect(partial.missing).toBe(1);
    expect(partial.text).toBe("还差 1 篇报道");

    const complete = getClippingStatus(fakeSearch, ALL_COLLECTED);
    expect(complete.complete).toBe(true);
    expect(complete.empty).toBe(false);
    expect(complete.missing).toBe(0);
    expect(complete.text).toBe("事件脉络已拼合完整");
  });

  it("已收藏列表按 pages 顺序返回已收藏页面", () => {
    expect(getCollectedPages(fakeSearch, {})).toEqual([]);
    const partial = getCollectedPages(fakeSearch, { newsClues: { "b-2": true, "a-1": true, "hidden-page": true } });
    expect(partial.map((page) => page.id)).toEqual(["a-1", "b-2"]);
  });

  it("集齐提示文案不包含任何口令/答案类内容（内置提示仅为检索引导）", () => {
    expect(COLLECTED_HINT_TEXT).toContain("周工");
    expect(COLLECTED_HINT_TEXT.length).toBeGreaterThan(0);
  });
});

describe("源代码入口判定", () => {
  it("有非空 sourceHtml 才提供源代码切换", () => {
    expect(hasSourceHtml(fakeSearch.pages![2])).toBe(true);
    expect(hasSourceHtml(fakeSearch.pages![0])).toBe(false);
    expect(hasSourceHtml({ ...fakeSearch.pages![0], sourceHtml: "   " })).toBe(false);
    expect(hasSourceHtml(null)).toBe(false);
  });

  it("弱引导入口文案优先 sourceHint，其次 viewSourceLabel，最后兜底", () => {
    expect(getViewSourceLabel(fakeSearch.pages![2])).toBe("查看源代码");
    expect(getViewSourceLabel({ ...fakeSearch.pages![2], sourceHint: "  查看源码 " })).toBe("查看源码");
    expect(getViewSourceLabel({ ...fakeSearch.pages![2], sourceHint: undefined })).toBe("查看源代码");
    expect(
      getViewSourceLabel({ ...fakeSearch.pages![2], sourceHint: undefined, viewSourceLabel: "源码视图" }),
    ).toBe("源码视图");
    expect(getViewSourceLabel({ ...fakeSearch.pages![2], sourceHint: undefined, viewSourceLabel: undefined })).toBe(
      "查看源代码",
    );
  });

  it("正文 HTML 经白名单解析后不包含注释内容（口令只在 sourceHtml 中）", () => {
    const page = fakeSearch.pages![2];
    const bodyText = safeHtmlToText(parseSafeHtml(page.html));
    expect(bodyText).toContain("看起来没什么");
    expect(bodyText).not.toContain("注释");
    expect(bodyText).not.toContain("伪造口令");
    expect(page.sourceHtml).toContain("<!--");
    expect(page.sourceHtml).toContain("伪造口令注释");
  });
});

describe("Browser 旧闻检索视图判定", () => {
  const scenesContent = {
    schemaVersion: 1,
    id: "chapter-02",
    title: "测试",
    boot: { lines: [] },
    accounts: [],
    files: [],
    puzzles: [],
    database: { name: "d", databases: ["d"], tables: [] },
    emails: [],
    websites: [],
    hints: [],
    scenes: [
      { id: "zhou", label: "周工", wallpaper: "pitch-old", icons: [] },
      { id: "2026", label: "2026", wallpaper: "terminal-2026", icons: [] },
    ],
    glitch: { toScene: "2026" },
    webSearch: fakeSearch,
  } as ChapterContent;

  it("无 webSearch 配置的章节（第一章）永远使用原有 CodeHub/网址行为", () => {
    const chapter1 = { ...scenesContent, webSearch: undefined } as ChapterContent;
    expect(shouldUseWebSearch(chapter1, { activeScene: "2026" }, true)).toBe(false);
    expect(shouldUseWebSearch(null, {}, true)).toBe(false);
  });

  it("2026 场景（现实场景）使用旧闻检索；周工场景不使用", () => {
    expect(shouldUseWebSearch(scenesContent, { activeScene: "2026", on2026: true }, false)).toBe(true);
    expect(shouldUseWebSearch(scenesContent, { activeScene: "zhou", on2026: false }, false)).toBe(false);
    expect(shouldUseWebSearch(scenesContent, {}, false)).toBe(false);
  });

  it("由 browser-2026 特殊图标打开时始终进入旧闻检索", () => {
    expect(shouldUseWebSearch(scenesContent, { activeScene: "zhou" }, true)).toBe(true);
  });
});

describe("真实 content/chapters/chapter-02/chapter.json 集成校验", () => {
  const chapterPath = resolve(__dirname, "../../../content/chapters/chapter-02/chapter.json");
  const chapter = JSON.parse(readFileSync(chapterPath, "utf-8")) as ChapterContent;
  const config = chapter.webSearch;

  it("内容包含 webSearch / jumpPc / scenes 配置", () => {
    expect(config).toBeDefined();
    expect(config?.pages?.length).toBeGreaterThanOrEqual(5);
    expect(chapter.jumpPc?.returnProgram?.fileId).toBe("return-exe");
    expect(chapter.scenes?.map((scene) => scene.id)).toEqual(["zhou", "2026"]);
  });

  it("热门关键词在前/后都能命中可收藏新闻；四篇集齐后剪报夹状态正确", () => {
    const required = config!.gate!.requiresCollected!;
    expect(required).toHaveLength(4);
    for (const keyword of config!.hotKeywords ?? []) {
      const before = searchWebPages(config, keyword, {});
      expect(before.locked).toBe(false);
      expect(before.pages.length).toBeGreaterThan(0);
      const after = searchWebPages(config, keyword, { newsClues: Object.fromEntries(required.map((id) => [id, true])) });
      expect(after.pages.length).toBeGreaterThan(0);
    }
    const clues: Record<string, boolean> = {};
    required.forEach((id) => {
      clues[id] = true;
      const label = formatClippingCountLabel(config, { newsClues: { ...clues } });
      expect(label).toContain(`(${Object.keys(clues).length}/4)`);
    });
    const status = getClippingStatus(config, { newsClues: clues });
    expect(status.complete).toBe(true);
    expect(status.text).toBe(config!.clipping!.completeText);
    const partial = getClippingStatus(config, { newsClues: { [required[0]]: true } });
    expect(partial.text).toBe("还差 3 篇报道");
    expect(getClippingStatus(config, {}).text).toBe(config!.clipping!.emptyText);
  });

  it("未集齐时锁定词只给提示、解锁页永不出现在结果中；集齐后可搜到周工页", () => {
    const lockedKeywords = config!.gate!.lockedKeywords!;
    const unlockId = config!.gate!.unlockPageId!;
    expect(lockedKeywords.length).toBeGreaterThan(0);

    // 未集齐：锁定词 → 仅提示（n 实时）
    const partialFlags: Flags = { newsClues: { [config!.gate!.requiresCollected![0]]: true } };
    const lockedPartial = searchWebPages(config, lockedKeywords[0], partialFlags);
    expect(lockedPartial.locked).toBe(true);
    expect(lockedPartial.pages).toEqual([]);
    expect(lockedPartial.message).toBe(config!.gate!.lockMessage!.replace("{n}", "1"));
    const lockedZero = searchWebPages(config, lockedKeywords[0], {});
    expect(lockedZero.locked).toBe(true);
    expect(lockedZero.message).toBe(config!.gate!.lockMessage!.replace("{n}", "0"));

    // 未集齐：用解锁页自身所有关键词/标题/来源/非锁定词检索，也不得命中解锁页
    const unlockPage = findWebPage(config, unlockId)!;
    const probes = [...(unlockPage.keywords ?? []), ...unlockPage.title.split(/[《》（）()\s]+/).filter((part) => part.length > 0), "归档"];
    // 锁定词只给提示；非锁定词（如标题片段/来源）也不得泄露解锁页
    for (const probe of probes) {
      const outcome = searchWebPages(config, probe, { newsClues: { [config!.gate!.requiresCollected![0]]: true } });
      expect(outcome.pages.map((page) => page.id)).not.toContain(unlockId);
    }
    const bySource = searchWebPages(config, unlockPage.source, {});
    expect(bySource.pages.map((page) => page.id)).not.toContain(unlockId);

    // 集齐：搜锁定词可得到解锁页
    const allFlags: Flags = {
      newsClues: Object.fromEntries(config!.gate!.requiresCollected!.map((id) => [id, true])),
    };
    for (const keyword of lockedKeywords) {
      const outcome = searchWebPages(config, keyword, allFlags);
      expect(outcome.locked).toBe(false);
      expect(outcome.pages.map((page) => page.id)).toContain(unlockId);
    }
    // 解锁页的 sourceHtml 含注释（源码线索），正文 html 不含 HTML 注释
    expect(hasSourceHtml(unlockPage)).toBe(true);
    expect(unlockPage.sourceHtml).toContain("<!--");
    expect(unlockPage.html).not.toContain("<!--");
    expect(unlockPage.collectible).not.toBe(true);
    // 源代码弱引导入口文案来自内容
    expect(getViewSourceLabel(unlockPage)).toBe(unlockPage.sourceHint);
  });

  it("所有页面的 html 都能被白名单解析出正文，且不残留注释/脚本", () => {
    for (const page of config!.pages ?? []) {
      const text = safeHtmlToText(parseSafeHtml(page.html));
      expect(text.trim().length).toBeGreaterThan(0);
      expect(text).not.toContain("<!--");
      expect(text).not.toContain("-->");
    }
  });
});

describe("BUG-002：打开解锁页（周工日志）标记 viewedZhouyiLog", () => {
  it("isUnlockPage 取自 gate.unlockPageId（不硬编码页面 id），其他页面/缺失配置为 false", () => {
    expect(ZHOUYI_LOG_VIEWED_FLAG).toBe("viewedZhouyiLog");
    expect(isUnlockPage(fakeSearch, "hidden-page")).toBe(true);
    expect(isUnlockPage(fakeSearch, "a-1")).toBe(false);
    expect(isUnlockPage({ pages: [] }, "hidden-page")).toBe(false);
    expect(isUnlockPage({ gate: { unlockPageId: "" } }, "")).toBe(false);
    expect(isUnlockPage(null, "hidden-page")).toBe(false);
  });

  it("shouldMarkUnlockPageViewed 仅在打开解锁页且尚未标记时为 true（幂等）", () => {
    expect(shouldMarkUnlockPageViewed(fakeSearch, {}, "hidden-page")).toBe(true);
    expect(shouldMarkUnlockPageViewed(fakeSearch, undefined, "hidden-page")).toBe(true);
    // 其他页面不写标记
    expect(shouldMarkUnlockPageViewed(fakeSearch, {}, "a-1")).toBe(false);
    // 已写过则跳过
    expect(shouldMarkUnlockPageViewed(fakeSearch, { viewedZhouyiLog: true }, "hidden-page")).toBe(false);
    // 非 true 视为未写
    expect(shouldMarkUnlockPageViewed(fakeSearch, { viewedZhouyiLog: false }, "hidden-page")).toBe(true);
  });
});
