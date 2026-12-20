import type { ChapterContent, Flags, WebSearchClipping, WebSearchConfig, WebSearchGate, WebSearchPage } from "../api/types";
import { getRealSceneId, resolveActiveScene } from "./scenes";

/**
 * M2（8.3.6）：2026 旧闻检索纯逻辑（离线、无真实网络请求）。
 * 全部新闻/关键词/提示文案均来自 content.webSearch，不在前端硬编码。
 */

/** 集齐全部报道后的非侵入提示（不泄露口令/答案）。 */
export const COLLECTED_HINT_TEXT = "四篇报道都收齐了。现在，去搜搜“周工”。";
/** 搜索结果/文章视图“返回正文”按钮文案。 */
export const BACK_TO_BODY_LABEL = "返回正文";

/** 玩家打开解锁页（gate.unlockPageId，如周工日志）后写入的一次性标记 flag（供黑猫感知）。 */
export const ZHOUYI_LOG_VIEWED_FLAG = "viewedZhouyiLog";

/** pageId 是否为 gate.unlockPageId（从配置读取，不硬编码页面 id）。 */
export function isUnlockPage(config: WebSearchConfig | null | undefined, pageId: string): boolean {
  const unlockPageId = typeof config?.gate?.unlockPageId === "string" ? config.gate.unlockPageId : "";
  return unlockPageId.length > 0 && pageId === unlockPageId;
}

/** 打开某页时是否需要补写“已看过解锁页”标记（仅 unlockPageId 且尚未写过；幂等）。 */
export function shouldMarkUnlockPageViewed(
  config: WebSearchConfig | null | undefined,
  flags: Flags | undefined | null,
  pageId: string,
): boolean {
  return isUnlockPage(config, pageId) && flags?.[ZHOUYI_LOG_VIEWED_FLAG] !== true;
}

/** 规范化检索文本：去首尾空白、折叠连续空白、转小写。 */
export function normalizeSearchText(input: string): string {
  if (typeof input !== "string") return "";
  return input.replace(/\s+/g, " ").trim().toLowerCase();
}

/** 按空白拆词（已规范化、小写、去空项）。 */
export function splitSearchTerms(query: string): string[] {
  const normalized = normalizeSearchText(query);
  if (!normalized) return [];
  return normalized.split(" ").filter((term) => term.length > 0);
}

/** 单页可检索文本（keywords / title / snippet / source，小写拼接）。 */
function pageHaystack(page: WebSearchPage): string {
  const parts: string[] = [];
  if (typeof page.title === "string") parts.push(page.title);
  if (typeof page.snippet === "string") parts.push(page.snippet);
  if (typeof page.source === "string") parts.push(page.source);
  if (Array.isArray(page.keywords)) {
    for (const keyword of page.keywords) {
      if (typeof keyword === "string") parts.push(keyword);
    }
  }
  return parts.join("\n").toLowerCase();
}

/** 所有检索词都必须在页面 keywords/title/snippet/source 中命中（子串匹配、忽略大小写）。 */
export function pageMatchesTerms(page: WebSearchPage, terms: readonly string[]): boolean {
  if (!page || terms.length === 0) return false;
  const normalizedTerms = terms.map((term) => normalizeSearchText(term)).filter((term) => term.length > 0);
  if (normalizedTerms.length === 0) return false;
  const haystack = pageHaystack(page);
  return normalizedTerms.every((term) => haystack.includes(term));
}

/** 需要收藏的页面 id 列表（gate.requiresCollected；缺失时退回 collectible 页面）。 */
export function requiredClueIds(config: WebSearchConfig | null | undefined): string[] {
  if (!config) return [];
  const gate = config.gate;
  if (gate && Array.isArray(gate.requiresCollected)) {
    const ids = gate.requiresCollected.filter((id): id is string => typeof id === "string" && id.trim().length > 0);
    if (ids.length > 0) return ids;
  }
  const pages = Array.isArray(config.pages) ? config.pages : [];
  return pages.filter((page) => page?.collectible === true && typeof page.id === "string").map((page) => page.id);
}

/** 读取 flags.newsClues（对象 { pageId: true }），仅保留严格等于 true 的项。 */
export function readNewsClues(flags: Flags | undefined | null): Record<string, true> {
  const raw = flags?.newsClues;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, true> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (value === true) result[key] = true;
  }
  return result;
}

export function isClueCollected(flags: Flags | undefined | null, pageId: string): boolean {
  return readNewsClues(flags)[pageId] === true;
}

/** 生成收藏某页后的 newsClues 新对象（不修改原对象）：{ ...旧, [pageId]: true }。 */
export function nextNewsClues(flags: Flags | undefined | null, pageId: string): Record<string, true> {
  return { ...readNewsClues(flags), [pageId]: true };
}

/** 已收藏数量：以 gate.requiresCollected 中已收藏的数量为准（0..total）。 */
export function countCollectedClues(config: WebSearchConfig | null | undefined, flags: Flags | undefined | null): number {
  if (!config) return 0;
  const clues = readNewsClues(flags);
  return requiredClueIds(config).filter((id) => clues[id] === true).length;
}

export function totalRequiredClues(config: WebSearchConfig | null | undefined): number {
  return requiredClueIds(config).length;
}

/** 是否已集齐全部必需报道。 */
export function isAllCluesCollected(config: WebSearchConfig | null | undefined, flags: Flags | undefined | null): boolean {
  const required = requiredClueIds(config);
  if (required.length === 0) return false;
  return countCollectedClues(config, flags) >= required.length;
}

/** 查询是否命中锁定词（规范化后等于或包含任一锁定词）。 */
export function matchesLockedKeyword(query: string, gate: WebSearchGate | null | undefined): boolean {
  const normalized = normalizeSearchText(query);
  if (!normalized) return false;
  const lockedKeywords = Array.isArray(gate?.lockedKeywords) ? gate.lockedKeywords : [];
  return lockedKeywords
    .map((keyword) => normalizeSearchText(typeof keyword === "string" ? keyword : ""))
    .filter((keyword) => keyword.length > 0)
    .some((keyword) => normalized === keyword || normalized.includes(keyword));
}

function fillCountTemplate(template: string, collected: number, total: number, missing: number): string {
  return template
    .replace(/\{n\}/g, String(missing))
    .replace(/\{collected\}/g, String(collected))
    .replace(/\{total\}/g, String(total));
}

/** 门控锁定提示（{n} 替换为已收藏数量，{total} 可选替换为总数）。 */
export function formatLockMessage(
  config: WebSearchConfig | null | undefined,
  collected: number,
): string {
  const gate = config?.gate;
  const total = totalRequiredClues(config);
  const template =
    typeof gate?.lockMessage === "string" && gate.lockMessage.trim().length > 0
      ? gate.lockMessage
      : "相关资料不足（{n}/{total}）。";
  return template
    .replace(/\{n\}/g, String(collected))
    .replace(/\{total\}/g, String(total));
}

export interface WebSearchOutcome {
  /** 命中锁定词且尚未集齐：仅显示不可点提示 */
  locked: boolean;
  /** 锁定时要显示的提示文本（{n} 已替换） */
  message: string | null;
  /** 命中的页面（锁定时为空） */
  pages: WebSearchPage[];
  collected: number;
  required: number;
  query: string;
}

/**
 * 执行一次离线检索（契约 8.3.6）：
 * - 空白查询 → 无结果；
 * - 命中锁定词且已收藏数 < requiresCollected.length → 仅返回一条锁定提示；
 * - 已集齐 → 解除门控，unlockPageId 页面按普通匹配返回（其它命中页照常显示）；
 * - 未集齐时 unlockPageId 页面不得出现在任何结果中（即使以非锁定词命中）。
 */
export function searchWebPages(
  config: WebSearchConfig | null | undefined,
  query: string,
  flags: Flags | undefined | null,
): WebSearchOutcome {
  const empty: WebSearchOutcome = {
    locked: false,
    message: null,
    pages: [],
    collected: 0,
    required: 0,
    query: normalizeSearchText(query),
  };
  if (!config) return empty;

  const collected = countCollectedClues(config, flags);
  const required = totalRequiredClues(config);
  const allCollected = required > 0 && collected >= required;
  const terms = splitSearchTerms(query);
  const base = { collected, required, query: normalizeSearchText(query) };

  if (terms.length === 0) {
    return { ...base, locked: false, message: null, pages: [] };
  }

  const lockedKeywordHit = matchesLockedKeyword(query, config.gate);
  if (lockedKeywordHit && !allCollected) {
    return {
      ...base,
      locked: true,
      message: formatLockMessage(config, collected),
      pages: [],
    };
  }

  const unlockPageId = typeof config.gate?.unlockPageId === "string" ? config.gate.unlockPageId : "";
  const pages = Array.isArray(config.pages) ? config.pages : [];
  let matched = pages.filter((page) => {
    if (!page || typeof page.id !== "string") return false;
    if (!allCollected && unlockPageId && page.id === unlockPageId) return false;
    return pageMatchesTerms(page, terms);
  });
  // 已集齐且命中锁定词：确保返回解锁页（其它命中页照常列出）
  if (lockedKeywordHit && allCollected && unlockPageId) {
    const unlockPage = pages.find((page) => page?.id === unlockPageId);
    if (unlockPage && !matched.includes(unlockPage)) {
      matched = [unlockPage, ...matched];
    }
  }
  return { ...base, locked: false, message: null, pages: matched };
}

export function findWebPage(config: WebSearchConfig | null | undefined, pageId: string): WebSearchPage | null {
  const pages = Array.isArray(config?.pages) ? config?.pages : [];
  return pages.find((page) => page?.id === pageId) ?? null;
}

/** 已收藏且可回看的新闻页面（按 pages 顺序；不含不可收藏的解锁页）。 */
export function getCollectedPages(config: WebSearchConfig | null | undefined, flags: Flags | undefined | null): WebSearchPage[] {
  if (!config) return [];
  const clues = readNewsClues(flags);
  const required = new Set(requiredClueIds(config));
  const pages = Array.isArray(config.pages) ? config.pages : [];
  return pages.filter(
    (page) =>
      typeof page?.id === "string" &&
      clues[page.id] === true &&
      (page.collectible === true || (page.collectible === undefined && required.has(page.id))),
  );
}

/** 剪报夹工具栏计数文案（clipping.countLabel，{n} 实时替换）。 */
export function formatClippingCountLabel(
  config: WebSearchConfig | null | undefined,
  flags: Flags | undefined | null,
): string {
  const collected = countCollectedClues(config, flags);
  const total = totalRequiredClues(config);
  const clipping: WebSearchClipping | undefined = config?.clipping;
  const template =
    typeof clipping?.countLabel === "string" && clipping.countLabel.trim().length > 0
      ? clipping.countLabel
      : `${clipping?.title?.trim() || "剪报夹"} ({n}/{total})`;
  return template
    .replace(/\{n\}/g, String(collected))
    .replace(/\{total\}/g, String(total));
}

export interface ClippingStatus {
  collected: number;
  total: number;
  missing: number;
  complete: boolean;
  empty: boolean;
  /** 空/部分/集齐对应的主文案 */
  text: string;
}

/** 剪报夹状态文案：emptyText / incompleteText（还差 n 篇）/ completeText。 */
export function getClippingStatus(
  config: WebSearchConfig | null | undefined,
  flags: Flags | undefined | null,
): ClippingStatus {
  const collected = countCollectedClues(config, flags);
  const total = totalRequiredClues(config);
  const missing = Math.max(0, total - collected);
  const complete = total > 0 && collected >= total;
  const empty = collected === 0;
  const clipping = config?.clipping;
  if (empty) {
    return {
      collected,
      total,
      missing,
      complete,
      empty,
      text: typeof clipping?.emptyText === "string" ? clipping.emptyText : "",
    };
  }
  if (complete) {
    return {
      collected,
      total,
      missing,
      complete,
      empty,
      text: typeof clipping?.completeText === "string" ? clipping.completeText : "",
    };
  }
  const template =
    typeof clipping?.incompleteText === "string" && clipping.incompleteText.trim().length > 0
      ? clipping.incompleteText
      : "还差 {n} 篇报道";
  return {
    collected,
    total,
    missing,
    complete,
    empty,
    text: fillCountTemplate(template, collected, total, missing),
  };
}

export function hasSourceHtml(page: WebSearchPage | null | undefined): boolean {
  return typeof page?.sourceHtml === "string" && page.sourceHtml.trim().length > 0;
}

/** 正文视图角落的弱引导入口文案（sourceHint 优先，其次 viewSourceLabel）。 */
export function getViewSourceLabel(page: WebSearchPage | null | undefined): string {
  if (!page) return "";
  const hint = typeof page.sourceHint === "string" ? page.sourceHint.trim() : "";
  if (hint.length > 0) return hint;
  const label = typeof page.viewSourceLabel === "string" ? page.viewSourceLabel.trim() : "";
  return label.length > 0 ? label : "查看源代码";
}

/**
 * Browser 是否渲染 2026 旧闻检索视图：
 * - 章节无 webSearch 配置 → 否（第一章保持 CodeHub 行为不变）；
 * - 由 browser-2026 特殊图标打开（payload.webSearch）→ 是；
 * - 当前处于 2026 场景（“现实场景”，由 glitch/passphrase 配置推导）→ 是（不经过 CodeHub）。
 */
export function shouldUseWebSearch(
  content: ChapterContent | null | undefined,
  flags: Flags | undefined | null,
  openFromSpecialIcon: boolean,
): boolean {
  if (!content?.webSearch) return false;
  if (openFromSpecialIcon) return true;
  const realSceneId = getRealSceneId(content);
  if (!realSceneId) return false;
  const scene = resolveActiveScene(content, flags);
  return scene !== null && scene.id === realSceneId;
}
