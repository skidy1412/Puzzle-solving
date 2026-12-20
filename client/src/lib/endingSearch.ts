import type {
  EndingConfig,
  EndingCommitsConfig,
  EndingDesktopConfig,
  EndingSearchConfig,
  EndingSearchPage,
  Flags,
} from "../api/types";
import {
  CLAUDE_HALF_LINE,
  ENDING_DISCOVERY_IDS,
  NEWS_SEARCHED_FLAG,
  readNewsSearched,
  withNewsSearched,
  resolveNewsBody,
  resolveNewsTitle,
  type EndingDiscoveryId,
  type NewsRenderContext,
} from "./chapter3Ending";

/**
 * 第三章结局层（2026）纯逻辑（§18 / §19）：
 * - 真搜索：归一化查询 + 分词 + 子串匹配 + 相关度评分排序；
 * - 高亮切分（React 安全渲染，不用 dangerouslySetInnerHTML）；
 * - “发现四类内容”里程碑（newsSearched 四 id）与 Claude 补句；
 * - 页面展示解析（主报道动态标题/正文；静态页面 body 数组分段）；
 * - 年度提交（ending.commits.entries）渲染数据；
 * - 现代桌面配置（内置缺省）；
 * - 黑猫第二季引子（seasonTwoHook）状态判定。
 * 所有语料 / 文案 / 年份均来自内容配置，本模块不硬编码。
 */

export { readNewsSearched, withNewsSearched };

// ---------- 归一化与分词 ----------

/** 归一化：NFKC + 转小写 + trim + 折叠空白。 */
export function normalizeSearchText(raw: unknown): string {
  if (typeof raw !== "string") return "";
  try {
    return raw.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
  } catch {
    return raw.toLowerCase().trim().replace(/\s+/g, " ");
  }
}

/** 查询拆 token（去重、保留顺序）；空查询返回 []。 */
export function tokenizeSearchQuery(raw: unknown): string[] {
  const normalized = normalizeSearchText(raw);
  if (!normalized) return [];
  const tokens: string[] = [];
  for (const part of normalized.split(" ")) {
    if (part.length > 0 && !tokens.includes(part)) tokens.push(part);
  }
  return tokens;
}

/**
 * “周工 / 周一” 强制零结果判定：语料中不存在这两个子串，
 * 任何包含它们的查询恒为 0 条（组合查询亦同，见 §18.2 验收 2）。
 */
export const ZERO_RESULT_QUERY_SUBSTRINGS = ["周工", "周一"] as const;

// 带空白的“周 工 / 周 一”仅在自身是独立词组（前后为空白或首尾）时判定，
// 避免把“每周 一次”“上周 一次”等本不相邻的词误拼成“周一”。
const SPACED_ZHOUGONG_PATTERN = /(?:^|\s)周\s*[工一](?=\s|$)/;

export function isZhougongZeroQuery(raw: unknown): boolean {
  const normalized = normalizeSearchText(raw);
  if (!normalized) return false;
  // 连续子串始终命中（如“周工”“周一”“周工不在吗”）。
  if (ZERO_RESULT_QUERY_SUBSTRINGS.some((needle) => normalized.includes(needle))) return true;
  // 带空白的“周 工”“周 一”按词边界判定。
  return SPACED_ZHOUGONG_PATTERN.test(normalized);
}

/** 零结果查询是否应记入 zhougong 里程碑（查询含 周工/周一 且结果 0 条）。 */
export function isZhougongMilestoneQuery(raw: unknown, resultCount: number): boolean {
  return resultCount === 0 && isZhougongZeroQuery(raw);
}

// ---------- 搜索匹配与评分 ----------

const WEIGHT_TITLE = 3;
const WEIGHT_TAGS = 3;
const WEIGHT_SNIPPET = 2;
const WEIGHT_BODY = 1;
const WEIGHT_SOURCE = 1;
const MAX_OCCURRENCES_PER_FIELD = 3;

export function pageBodyText(page: EndingSearchPage | null | undefined): string {
  const body = page?.body;
  if (Array.isArray(body)) return body.filter((line): line is string => typeof line === "string").join("\n");
  return typeof body === "string" ? body : "";
}

export function pageTagsText(page: EndingSearchPage | null | undefined): string {
  const tags = page?.tags;
  if (!Array.isArray(tags)) return "";
  return tags.filter((tag): tag is string => typeof tag === "string").join(" ");
}

function countOccurrences(haystack: string, needle: string): number {
  if (!haystack || !needle) return 0;
  let count = 0;
  let index = 0;
  while (index <= haystack.length - needle.length) {
    const found = haystack.indexOf(needle, index);
    if (found === -1) break;
    count += 1;
    index = found + needle.length;
  }
  return count;
}

export function scorePageMatch(
  page: EndingSearchPage,
  tokens: readonly string[],
): { score: number; matchedTokens: string[]; allMatched: boolean } {
  const fields: Array<{ text: string; weight: number }> = [
    { text: normalizeSearchText(page.title ?? ""), weight: WEIGHT_TITLE },
    { text: normalizeSearchText(pageTagsText(page)), weight: WEIGHT_TAGS },
    { text: normalizeSearchText(page.snippet ?? ""), weight: WEIGHT_SNIPPET },
    { text: normalizeSearchText(pageBodyText(page)), weight: WEIGHT_BODY },
    { text: normalizeSearchText(page.source ?? ""), weight: WEIGHT_SOURCE },
  ];
  let score = 0;
  const matchedTokens: string[] = [];
  for (const token of tokens) {
    if (!token) continue;
    let tokenScore = 0;
    for (const field of fields) {
      const count = countOccurrences(field.text, token);
      if (count > 0) {
        tokenScore += Math.min(count, MAX_OCCURRENCES_PER_FIELD) * field.weight;
      }
    }
    if (tokenScore > 0) {
      score += tokenScore;
      matchedTokens.push(token);
    }
  }
  return { score, matchedTokens, allMatched: tokens.length > 0 && matchedTokens.length === tokens.length };
}

/** 高亮切分结果段。 */
export interface HighlightSegment {
  text: string;
  match: boolean;
}

/**
 * 把命中的 query token 在文本中切分出来（大小写不敏感；多 token；重叠合并）。
 * 纯函数，UI 用 <mark> 安全包裹 match 段。
 */
export function splitHighlightSegments(text: string, tokens: readonly string[]): HighlightSegment[] {
  const source = typeof text === "string" ? text : "";
  if (!source) return [];
  const needles: string[] = [];
  for (const raw of Array.isArray(tokens) ? tokens : []) {
    const token = normalizeSearchText(raw);
    if (token && !needles.includes(token)) needles.push(token);
  }
  if (needles.length === 0) return [{ text: source, match: false }];
  const haystack = source.toLowerCase();
  const intervals: Array<[number, number]> = [];
  for (const needle of needles) {
    let from = 0;
    while (from <= haystack.length - needle.length) {
      const found = haystack.indexOf(needle, from);
      if (found === -1) break;
      intervals.push([found, found + needle.length]);
      from = found + Math.max(1, needle.length);
    }
  }
  if (intervals.length === 0) return [{ text: source, match: false }];
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Array<[number, number]> = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    if (last && interval[0] <= last[1]) {
      if (interval[1] > last[1]) last[1] = interval[1];
    } else {
      merged.push([interval[0], interval[1]]);
    }
  }
  const segments: HighlightSegment[] = [];
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) segments.push({ text: source.slice(cursor, start), match: false });
    segments.push({ text: source.slice(start, end), match: true });
    cursor = end;
  }
  if (cursor < source.length) segments.push({ text: source.slice(cursor), match: false });
  return segments;
}

// ---------- 页面展示解析（主报道动态矩阵 / 静态页面） ----------

function asParagraphList(value: string[] | string | undefined): string[] {
  if (Array.isArray(value)) {
    return value.filter((line): line is string => typeof line === "string" && line.trim().length > 0);
  }
  if (typeof value === "string" && value.trim().length > 0) {
    return value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }
  return [];
}

function stripLeadingDuplicateHeaders(
  paragraphs: string[],
  header: { title: string; source: string; date: string },
): string[] {
  const duplicates = [header.title, header.source, header.date].map((v) => v.trim()).filter((v) => v.length > 0);
  if (duplicates.length === 0 || paragraphs.length === 0) return paragraphs;
  // 只去掉开头与标题/来源/日期完全相同的重复行（保留正文中的“主题：/楼主：/时间：”等元信息行）。
  const out = [...paragraphs];
  while (out.length > 0 && duplicates.includes(out[0]!.trim())) out.shift();
  return out;
}

export function isDynamicPage(page: EndingSearchPage | null | undefined): boolean {
  return page?.dynamic === true || page?.dynamicTitleBody === true;
}

export interface EndingPageDisplay {
  title: string;
  source: string;
  date: string;
  url: string;
  kind: string;
  snippet: string;
  paragraphs: string[];
}

/**
 * 解析页面展示内容：
 * - dynamic 主报道：标题/正文由 ending.search.news 按 bridgeChoice / tier / endingChosen / archiveNamed 生成
 *   （静态 title/body 仅作回退与搜索索引）；
 * - 其余静态页面：使用自身 title / source / date / url / snippet / body（body 数组分段，首行重复标题去重）。
 */
export function resolveEndingPageDisplay(
  search: EndingSearchConfig | null | undefined,
  page: EndingSearchPage,
  ctx: NewsRenderContext,
): EndingPageDisplay {
  const source = typeof page.source === "string" ? page.source : "";
  const date = typeof page.date === "string" ? page.date : "";
  const url = typeof page.url === "string" ? page.url : "";
  const kind = typeof page.kind === "string" ? page.kind : "";
  const staticTitle = typeof page.title === "string" ? page.title : "";
  const snippet = typeof page.snippet === "string" ? page.snippet : "";
  const staticParagraphs = asParagraphList(page.body);

  if (isDynamicPage(page)) {
    const news = search?.news;
    const dynamicTitle = resolveNewsTitle(news, ctx.choice);
    const dynamicBody = resolveNewsBody(news, ctx);
    const bodyParagraphs = asParagraphList(dynamicBody);
    const paragraphs =
      bodyParagraphs.length > 0
        ? bodyParagraphs
        : stripLeadingDuplicateHeaders(staticParagraphs, { title: staticTitle, source, date });
    return {
      title: dynamicTitle || staticTitle,
      source,
      date,
      url,
      kind,
      snippet: snippet || (paragraphs[0] ?? ""),
      paragraphs,
    };
  }

  const paragraphs = stripLeadingDuplicateHeaders(staticParagraphs, { title: staticTitle, source, date });
  return {
    title: staticTitle,
    source,
    date,
    url,
    kind,
    snippet,
    paragraphs: paragraphs.length > 0 ? paragraphs : snippet ? [snippet] : [],
  };
}

// ---------- 真搜索入口 ----------

export interface EndingSearchHit {
  id: string;
  page: EndingSearchPage;
  /** 展示标题（dynamic 页面已按当前上下文解析）。 */
  title: string;
  source: string;
  date: string;
  url: string;
  kind: string;
  snippet: string;
  score: number;
  matchedTokens: string[];
  allMatched: boolean;
}

export interface EndingSearchOutcome {
  query: string;
  tokens: string[];
  /** 查询包含 周工/周一 → 强制 0 条。 */
  zeroForced: boolean;
  hits: EndingSearchHit[];
}

function compareHits(a: EndingSearchHit, b: EndingSearchHit): number {
  if (a.allMatched !== b.allMatched) return a.allMatched ? -1 : 1;
  if (b.score !== a.score) return b.score - a.score;
  const dateCmp = (b.date || "").localeCompare(a.date || "");
  if (dateCmp !== 0) return dateCmp;
  return a.id.localeCompare(b.id);
}

/**
 * 真搜索：
 * - 空查询不搜索 → 返回空结果（调用方不展示结果页/不记里程碑）；
 * - 含 周工/周一 的查询恒 0 条；
 * - 任一 token 在 title/tags/snippet/body/source 任一字段命中即进入结果；
 * - title/tags 权重 3、snippet 2、body 1、source 1（同字段出现次数最多计 3 次）；
 * - 全 token 命中优先 → 分数降序 → date 降序 → id 升序。
 */
export function searchEndingPages(
  search: EndingSearchConfig | null | undefined,
  rawQuery: unknown,
  ctx: NewsRenderContext,
): EndingSearchOutcome {
  const query = normalizeSearchText(rawQuery);
  const tokens = tokenizeSearchQuery(rawQuery);
  if (!query || tokens.length === 0) return { query: "", tokens: [], zeroForced: false, hits: [] };
  if (isZhougongZeroQuery(rawQuery)) return { query, tokens, zeroForced: true, hits: [] };
  const pages = Array.isArray(search?.pages) ? search!.pages! : [];
  const hits: EndingSearchHit[] = [];
  for (const page of pages) {
    if (!page || typeof page !== "object" || typeof page.id !== "string" || page.id.trim().length === 0) continue;
    const match = scorePageMatch(page, tokens);
    if (match.matchedTokens.length === 0) continue;
    const display = resolveEndingPageDisplay(search, page, ctx);
    hits.push({
      id: page.id,
      page,
      title: display.title,
      source: display.source,
      date: display.date,
      url: display.url,
      kind: display.kind,
      snippet: display.snippet,
      score: match.score,
      matchedTokens: match.matchedTokens,
      allMatched: match.allMatched,
    });
  }
  hits.sort(compareHits);
  return { query, tokens, zeroForced: false, hits };
}

export const DEFAULT_RESULT_COUNT_TEMPLATE = "找到 {n} 条相关结果";

export function formatResultCount(template: string | null | undefined, count: number): string {
  const tpl = typeof template === "string" && template.trim().length > 0 ? template : DEFAULT_RESULT_COUNT_TEMPLATE;
  const n = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  return tpl.replace(/\{n\}/g, String(n));
}

// ---------- “发现四类内容”里程碑与 Claude 补句 ----------

export const DEFAULT_SEARCH_MILESTONES: Required<Record<EndingDiscoveryId, string>> = {
  hongyuan: "hongyuan-main",
  wk01: "wk01-notice",
  chenhao: "chenhao-post",
  zhougong: "ZERO_RESULT",
};

export function resolveSearchMilestones(
  search: EndingSearchConfig | null | undefined,
): Required<Record<EndingDiscoveryId, string>> {
  const config = search?.milestones;
  const pick = (key: EndingDiscoveryId): string => {
    const value = config?.[key];
    return typeof value === "string" && value.trim().length > 0 ? value.trim() : DEFAULT_SEARCH_MILESTONES[key];
  };
  return {
    hongyuan: pick("hongyuan"),
    wk01: pick("wk01"),
    chenhao: pick("chenhao"),
    zhougong: pick("zhougong"),
  };
}

/** 打开某个页面时应记入的里程碑 id（hongyuan / wk01 / chenhao）；非里程碑页面返回 null。 */
export function milestoneForPage(
  pageId: string | null | undefined,
  search: EndingSearchConfig | null | undefined,
): EndingDiscoveryId | null {
  if (typeof pageId !== "string" || pageId.trim().length === 0) return null;
  const milestones = resolveSearchMilestones(search);
  const id = pageId.trim();
  if (id === milestones.hongyuan) return "hongyuan";
  if (id === milestones.wk01) return "wk01";
  if (id === milestones.chenhao) return "chenhao";
  return null;
}

export function hasDiscoveredAll(flags: Flags | undefined | null): boolean {
  const searched = readNewsSearched(flags);
  return ENDING_DISCOVERY_IDS.every((id) => searched.includes(id));
}

export function hasDiscoveredZhougong(flags: Flags | undefined | null): boolean {
  return readNewsSearched(flags).includes("zhougong");
}

/** 页面由搜索命中后打开；返回应写入的里程碑 id（由页面 id 决定，不论通过什么查询命中）。 */
export function milestoneForOpenedPage(
  pageId: string | null | undefined,
  search: EndingSearchConfig | null | undefined,
): EndingDiscoveryId | null {
  return milestoneForPage(pageId, search);
}

/**
 * Claude 在收束后需要补出的台词（由 flags.newsSearched 派生，天然“一次”，刷新后可恢复）：
 * - zhougong 已记入 → claudeLines[3]；
 * - 四类齐全 → 半句 `还有一处。`（解锁 wk-01 仓库入口）。
 */
export function deriveClaudeExtraLines(
  flags: Flags | undefined | null,
  claudeLines: string[] | undefined | null,
): string[] {
  const searched = readNewsSearched(flags);
  const lines: string[] = [];
  if (searched.includes("zhougong")) {
    const fourth = Array.isArray(claudeLines) ? claudeLines[3] : undefined;
    if (typeof fourth === "string" && fourth.trim().length > 0) lines.push(fourth);
  }
  if (ENDING_DISCOVERY_IDS.every((id) => searched.includes(id))) lines.push(CLAUDE_HALF_LINE);
  return lines;
}

// ---------- 年度提交（ending.commits.entries） ----------

export interface EndingCommitView {
  year: number;
  dateTime: string;
  author: string;
  message: string;
  detail: string;
  current: boolean;
}

/**
 * 从 ending.commits.entries 构建年度提交列表：
 * - 每条 { year, message, author?, detail? } 按内容顺序渲染（不再前端用固定 message 生成）；
 * - date/time 缺省取 commits.date / commits.time；
 * - 最大年份条目标记 current（即最新的自动化任务提交）。
 */
export function buildCommitEntries(config: EndingCommitsConfig | null | undefined): EndingCommitView[] {
  if (!config || !Array.isArray(config.entries)) return [];
  const defaultDate = typeof config.date === "string" ? config.date.trim() : "";
  const defaultTime = typeof config.time === "string" ? config.time.trim() : "";
  const defaultAuthor = typeof (config as { author?: unknown }).author === "string" ? String((config as { author?: string }).author ?? "").trim() : "";
  const valid = config.entries.filter(
    (entry): entry is NonNullable<typeof entry> =>
      Boolean(entry && typeof entry === "object" && typeof entry.year === "number" && Number.isFinite(entry.year)),
  );
  if (valid.length === 0) return [];
  let maxYear = -Infinity;
  for (const entry of valid) maxYear = Math.max(maxYear, Math.floor(entry.year));
  return valid.map((entry) => {
    const year = Math.floor(entry.year);
    const date = typeof entry.date === "string" && entry.date.trim().length > 0 ? entry.date.trim() : defaultDate;
    const time = typeof entry.time === "string" && entry.time.trim().length > 0 ? entry.time.trim() : defaultTime;
    const ymd = date ? `${year}-${date}` : String(year);
    return {
      year,
      dateTime: time ? `${ymd} ${time}` : ymd,
      author: typeof entry.author === "string" && entry.author.trim().length > 0 ? entry.author.trim() : defaultAuthor,
      message: typeof entry.message === "string" ? entry.message : "",
      detail: typeof entry.detail === "string" ? entry.detail.trim() : "",
      current: year === maxYear,
    };
  });
}

// ---------- 2026 现代桌面配置（缺省内置） ----------

export type DesktopIconId = "computer" | "browser" | "documents" | "recycle" | "cat" | "mail" | "hook" | "repo";

export interface DesktopIconView {
  id: DesktopIconId;
  label: string;
}

export interface ResolvedDesktopConfig {
  wallpaper: string;
  taskbarLabel: string;
  icons: DesktopIconView[];
}

export const DEFAULT_DESKTOP_WALLPAPER = "modern-2026";
export const DEFAULT_DESKTOP_TASKBAR_LABEL = "2026";
export const DEFAULT_DESKTOP_ICON_LABELS = ["此电脑", "浏览器", "我的文档", "回收站", "猫.exe"] as const;

function mapDesktopIconLabel(label: string): DesktopIconId | null {
  const value = label.trim();
  if (!value) return null;
  if (value.includes("猫")) return "cat";
  if (value.includes("此电脑") || value.includes("计算机")) return "computer";
  if (value.includes("浏览器")) return "browser";
  if (value.includes("文档")) return "documents";
  if (value.includes("回收站")) return "recycle";
  if (value.includes("邮件")) return "mail";
  if (value.includes("未知")) return "hook";
  if (value.includes("仓库")) return "repo";
  return null;
}

/** 解析 ending.desktop（缺省：wallpaper modern-2026 / taskbarLabel 2026 / 内置现代图标集合）。 */
export function resolveDesktopConfig(
  desktop: EndingDesktopConfig | null | undefined,
  catName?: string | null,
): ResolvedDesktopConfig {
  const wallpaper =
    typeof desktop?.wallpaper === "string" && desktop.wallpaper.trim().length > 0
      ? desktop.wallpaper.trim()
      : DEFAULT_DESKTOP_WALLPAPER;
  const taskbarLabel =
    typeof desktop?.taskbarLabel === "string" && desktop.taskbarLabel.trim().length > 0
      ? desktop.taskbarLabel.trim()
      : DEFAULT_DESKTOP_TASKBAR_LABEL;
  const rawIcons =
    Array.isArray(desktop?.icons) && desktop!.icons!.length > 0
      ? desktop!.icons!.filter((item): item is string => typeof item === "string")
      : [...DEFAULT_DESKTOP_ICON_LABELS];
  const icons: DesktopIconView[] = [];
  for (const raw of rawIcons) {
    const id = mapDesktopIconLabel(raw);
    if (!id) continue;
    if (icons.some((icon) => icon.id === id)) continue;
    const label = id === "cat" && raw.trim().length === 0 ? catName?.trim() || "猫.exe" : raw.trim();
    icons.push({ id, label });
  }
  if (!icons.some((icon) => icon.id === "cat")) {
    const catLabel = catName?.trim() || "猫.exe";
    const rawCat = rawIcons.find((raw) => mapDesktopIconLabel(raw) === "cat");
    icons.push({ id: "cat", label: rawCat?.trim() || catLabel });
  }
  return { wallpaper, taskbarLabel, icons };
}

// ---------- 黑猫第二季引子（ending.seasonTwoHook） ----------

export const DEFAULT_SEASON_TWO_HOOK_FLAG = "seasonTwoHookSeen";
export const DEFAULT_SEASON_TWO_TRIGGER_FLAG = "closingSeen";

export interface ResolvedSeasonTwoHook {
  triggerFlag: string;
  flag: string;
  windowTitle: string;
  documentTitle: string;
  company: string;
  documentLines: string[];
  documentFooter: string;
  stampText: string;
  catLines: string[];
  replayHint: string;
}

function cleanString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * 解析 ending.seasonTwoHook；缺失或没有任何可显示内容时返回 null。
 * 文案全部来自内容（不硬编码）；flag 缺省 seasonTwoHookSeen / closingSeen。
 */
export function resolveSeasonTwoHook(ending: EndingConfig | null | undefined): ResolvedSeasonTwoHook | null {
  const raw = ending?.seasonTwoHook;
  if (!raw || typeof raw !== "object") return null;
  const documentLines = Array.isArray(raw.documentLines)
    ? raw.documentLines.filter((line): line is string => typeof line === "string" && line.trim().length > 0)
    : [];
  const catLines = Array.isArray(raw.catLines)
    ? raw.catLines.filter((line): line is string => typeof line === "string" && line.trim().length > 0)
    : [];
  const windowTitle = cleanString(raw.windowTitle);
  const documentTitle = cleanString(raw.documentTitle);
  const company = cleanString(raw.company);
  if (!windowTitle && !documentTitle && documentLines.length === 0 && catLines.length === 0) return null;
  return {
    triggerFlag: cleanString(raw.triggerFlag) || DEFAULT_SEASON_TWO_TRIGGER_FLAG,
    flag: cleanString(raw.flag) || DEFAULT_SEASON_TWO_HOOK_FLAG,
    windowTitle,
    documentTitle,
    company,
    documentLines,
    documentFooter: cleanString(raw.documentFooter),
    stampText: cleanString(raw.stampText),
    catLines,
    replayHint: cleanString(raw.replayHint),
  };
}

/**
 * 是否应在回到现代桌面时自动弹出黑猫引子：
 * triggerFlag（closingSeen）已写 且 引子 flag 尚未为 true；只自动一次（flag 写入后不再弹）。
 */
export function shouldAutoOpenSeasonTwoHook(
  flags: Flags | undefined | null,
  ending: EndingConfig | null | undefined,
): boolean {
  const hook = resolveSeasonTwoHook(ending);
  if (!hook || !flags) return false;
  if (flags[hook.triggerFlag] !== true) return false;
  return flags[hook.flag] !== true;
}

export function isSeasonTwoHookSeen(flags: Flags | undefined | null, hook: ResolvedSeasonTwoHook | null): boolean {
  if (!hook || !flags) return false;
  return flags[hook.flag] === true;
}

/** 首次关闭引子窗口时写入的 flags 片段（immediate 持久化由调用方执行）。 */
export function seasonTwoHookClosedFlags(hook: ResolvedSeasonTwoHook): Record<string, unknown> {
  return { [hook.flag]: true };
}

/** 引子窗口初始显示的猫台词条数（首次逐句：先 1 句；已看过重看：全部直接显示）。 */
export function initialHookCatLineCount(hook: ResolvedSeasonTwoHook, seenBefore: boolean): number {
  if (hook.catLines.length === 0) return 0;
  return seenBefore ? hook.catLines.length : 1;
}

/** 搜索里程碑记入后的 newsSearched 辅助（供 UI 使用）。 */
export function addSearchMilestone(flags: Flags | undefined | null, id: EndingDiscoveryId): unknown[] {
  return withNewsSearched(flags, id);
}

export const NEWS_SEARCHED_KEY = NEWS_SEARCHED_FLAG;
