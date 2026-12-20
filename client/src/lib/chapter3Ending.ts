import type {
  BridgeChannel,
  BridgeConfig,
  ChapterState,
  EndingArchiveConfig,
  EndingArchiveOption,
  EndingCommitsConfig,
  EndingConfig,
  EndingNewsConfig,
  EndingScoreThresholds,
  EndingSearchConfig,
  EndingSearchItem,
  EndingSearchKeyword,
  EndingSearchResult,
  EndingTierConfig,
  Flags,
  PlayerState,
} from "../api/types";

/**
 * 第三章收尾（T-414）：外发通道（pz3-bridge）、档案屏、回到 2026 结局层纯逻辑。
 * 所有关键词 / 标题 / 正文模板 / 年份 / 阈值 / 选项均来自内容配置，不硬编码谜题答案。
 * 结局三档 = 全章累计 stats 计算 score（100 - 2*wrong - hints）：>= insight → insight；>= restore → restore；否则 price。
 */

export const ENDINGS_STORAGE_KEY = "puzzle-computer:endings";
export const CAT_CARRIED_FLAG = "catCarried";
/** 搜齐四主线词后 Claude 补的半句（文案草案 §6；内容未单列该半句，作为界面常量）。 */
export const CLAUDE_HALF_LINE = "还有一处。";

export const DEFAULT_ARCHIVE_FLAG = "archiveNamed";
export const DEFAULT_ENDING_CHOSEN_FLAG = "endingChosen";
export const DEFAULT_BRIDGE_SUBMITTED_FLAG = "submitted";
export const DEFAULT_BRIDGE_CHOICE_FLAG = "bridgeChoice";
export const DEFAULT_BRIDGE_PUZZLE_ID = "pz3-bridge";
export const DEFAULT_BRIDGE_MAX_SELECT = 2;
export const DEFAULT_BRIDGE_FORMAT_ERROR = "格式：A+B";
/** BUG-416-03：大结局“再看一次通道”改选标记（一次性；写后入口隐藏）。 */
export const BRIDGE_REVISED_FLAG = "bridgeRevised";
/** BUG-416-03：改选成功后的界面提示。 */
export const BRIDGE_REVISED_NOTICE = "已改选。已经寄出的信不会重发。";
/** T-417：终端手抄与所选结论不一致时的提示（不调 validate、不计错误次数）。 */
export const DEFAULT_BRIDGE_MISMATCH_ERROR = "与所选结论不一致。";

export const NEWS_SEARCHED_FLAG = "newsSearched";
export const CLAUDE_SEEN_FLAG = "claudeSeen";
export const COMMIT_SEEN_FLAG = "commitSeen";
export const ENDING_SEEN_FLAG = "endingSeen";
/** 黑屏三行播放完毕后写入（用于刷新恢复到现实邮箱页）。 */
export const CLOSING_SEEN_FLAG = "closingSeen";
/** 第三章现实邮箱已发送（M3 章节通关判定，与 mailSession 一致）。 */
export const CH3_CLUE_EMAIL_SENT_FLAG = "clueEmailSent";

export type EndingTier = "insight" | "restore" | "price";
export const ENDING_TIER_ORDER: EndingTier[] = ["insight", "restore", "price"];

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stringFlag(flags: Flags | undefined | null, key: string): string | null {
  if (!flags) return null;
  const raw = flags[key];
  if (typeof raw === "string" && raw.trim().length > 0) return raw;
  return null;
}

function readNonNegativeInt(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.floor(value);
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

// ---------- flag 名解析（内容配置优先，缺省回退） ----------

export function resolveArchiveFlag(config: EndingConfig | null | undefined): string {
  return trimmed(config?.archive?.flag) || DEFAULT_ARCHIVE_FLAG;
}

export function resolveBridgeSubmittedFlag(config: BridgeConfig | null | undefined): string {
  return trimmed(config?.flag) || DEFAULT_BRIDGE_SUBMITTED_FLAG;
}

export function resolveBridgeChoiceFlag(config: BridgeConfig | null | undefined): string {
  return trimmed(config?.choiceFlag) || DEFAULT_BRIDGE_CHOICE_FLAG;
}

export function resolveBridgeChoiceFlagName(config: BridgeConfig | null | undefined): string {
  return trimmed(config?.choiceFlagName) || DEFAULT_ENDING_CHOSEN_FLAG;
}

export function resolveBridgePuzzleId(config: BridgeConfig | null | undefined): string {
  return trimmed(config?.puzzleId) || DEFAULT_BRIDGE_PUZZLE_ID;
}

export function resolveBridgeMaxSelect(config: BridgeConfig | null | undefined): number {
  const raw = config?.maxSelect;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return DEFAULT_BRIDGE_MAX_SELECT;
}

export function resolveBridgeFormatErrorText(config: BridgeConfig | null | undefined): string {
  return trimmed(config?.terminal?.formatErrorText) || DEFAULT_BRIDGE_FORMAT_ERROR;
}

/** 读取 flag 字符串（缺失/非字符串返回 null）。 */
export function readStringFlag(flags: Flags | undefined | null, key: string): string | null {
  return stringFlag(flags, key);
}

// ---------- 外发通道：选择与手抄输入 ----------

export function resolveBridgeOptionIds(config: BridgeConfig | null | undefined): string[] {
  const options = Array.isArray(config?.options) ? config!.options! : [];
  return options
    .map((option) => trimmed(option?.id).toUpperCase())
    .filter((id) => id.length > 0);
}

export interface BridgeSelectionResult {
  selected: string[];
  outcome: "added" | "removed" | "max";
}

/** 复选切换：已选则取消；未选且已达上限 → 保持已选（忽略）。 */
export function toggleBridgeSelection(selected: string[], optionId: string, maxSelect: number): BridgeSelectionResult {
  const limit = Number.isFinite(maxSelect) && maxSelect > 0 ? Math.floor(maxSelect) : DEFAULT_BRIDGE_MAX_SELECT;
  const current = Array.isArray(selected) ? selected.filter((id): id is string => typeof id === "string") : [];
  if (current.includes(optionId)) {
    return { selected: current.filter((id) => id !== optionId), outcome: "removed" };
  }
  if (current.length >= limit) {
    return { selected: [...current], outcome: "max" };
  }
  return { selected: [...current, optionId], outcome: "added" };
}

export type BridgeInputParse = { ok: true; canonical: string } | { ok: false };

/**
 * 解析 2026 终端手抄输入：接受 `A+B` / `A B` / `AB` / 小写 / 多余空白；
 * 必须恰好两个不同字母，且都在可选选项 id 中（缺省 A–D）。
 * 规范化输出：字母升序 + `+`（如 `b + a` → `A+B`）。
 */
export function normalizeBridgeInput(raw: string, optionIds?: string[] | null): BridgeInputParse {
  if (typeof raw !== "string") return { ok: false };
  const compact = raw.replace(/\s+/g, "").toUpperCase();
  const match = /^([A-Z])\+?([A-Z])$/.exec(compact);
  if (!match) return { ok: false };
  const first = match[1] as string;
  const second = match[2] as string;
  if (first === second) return { ok: false };
  const allowed =
    Array.isArray(optionIds) && optionIds.length > 0
      ? optionIds.map((id) => trimmed(id).toUpperCase()).filter((id) => id.length > 0)
      : ["A", "B", "C", "D"];
  if (!allowed.includes(first) || !allowed.includes(second)) return { ok: false };
  const canonical = [first, second].sort().join("+");
  return { ok: true, canonical };
}

/** 所选两项规范化组合（升序 + `+`）；不足/超过两项或有重复/非法返回 null。 */
export function bridgeSelectionCanonical(selected: readonly string[] | null | undefined): string | null {
  const ids = (Array.isArray(selected) ? selected : [])
    .map((id) => trimmed(id).toUpperCase())
    .filter((id) => id.length > 0);
  if (ids.length !== 2) return null;
  const first = ids[0] as string;
  const second = ids[1] as string;
  if (first === second) return null;
  return first < second ? `${first}+${second}` : `${second}+${first}`;
}

/** 终端手抄的规范化组合是否与所选两项一致（不一致时不调 validate、不计错误次数）。 */
export function doesBridgeInputMatchSelection(
  selected: readonly string[] | null | undefined,
  canonicalInput: string | null | undefined,
): boolean {
  const selection = bridgeSelectionCanonical(selected);
  if (!selection || typeof canonicalInput !== "string") return false;
  return selection === canonicalInput.trim().toUpperCase();
}

/** BUG-416-03：结局层是否显示【再看一次通道】入口（已提交 + 已选渠道进入结局层 + 尚未改选过）。 */
export function canReviseBridge(flags: Flags | undefined | null, bridge: BridgeConfig | null | undefined): boolean {
  if (!flags) return false;
  if (flags[resolveBridgeSubmittedFlag(bridge)] !== true) return false;
  const chosen = flags[resolveBridgeChoiceFlagName(bridge)];
  if (typeof chosen !== "string" || chosen.trim().length === 0) return false;
  return flags[BRIDGE_REVISED_FLAG] !== true;
}

/** BUG-416-03：改选成功写入的 flags 片段（仅改 bridgeChoice + bridgeRevised，不动 submitted/渠道等）。 */
export function bridgeRevisedFlags(
  bridge: BridgeConfig | null | undefined,
  canonicalChoice: string,
): Record<string, unknown> {
  return {
    [resolveBridgeChoiceFlag(bridge)]: canonicalChoice,
    [BRIDGE_REVISED_FLAG]: true,
  };
}

export type BridgeChannelKind = "terminal" | "forum" | "silent";

/** 渠道呈现形态：论坛字段 → forum；地址/回执 → terminal；其余 → silent（无反馈）。 */
export function classifyBridgeChannel(channel: BridgeChannel | null | undefined): BridgeChannelKind {
  if (!channel) return "silent";
  if (trimmed(channel.forumLabel) || trimmed(channel.publishLabel) || trimmed(channel.postTitle)) return "forum";
  if (trimmed(channel.address) || (Array.isArray(channel.receiptLines) && channel.receiptLines.length > 0)) {
    return "terminal";
  }
  return "silent";
}

// ---------- 新闻标题 × 正文矩阵 ----------

export type NewsHeadlineKey = "AB" | "AC" | "AD" | "default";

/** 解析组合串为升序字母对（`B+A` → `["A","B"]`）；非两字母/相同字母返回 null。 */
export function parseChoicePair(choice: string | null | undefined): [string, string] | null {
  if (typeof choice !== "string") return null;
  const letters = choice.toUpperCase().replace(/[^A-Z]/g, "").split("");
  if (letters.length !== 2) return null;
  const first = letters[0] as string;
  const second = letters[1] as string;
  if (first === second) return null;
  return first < second ? [first, second] : [second, first];
}

/** 按内容矩阵归类：AB→AB；AC→AC；AD/BD→AD；其余（BC/CD/缺失/非法）→ default。 */
export function classifyBridgeChoice(choice: string | null | undefined): NewsHeadlineKey {
  const pair = parseChoicePair(choice);
  if (!pair) return "default";
  const key = pair.join("");
  if (key === "AB") return "AB";
  if (key === "AC") return "AC";
  if (key === "AD" || key === "BD") return "AD";
  return "default";
}

export interface NewsRenderContext {
  choice?: string | null;
  tier?: EndingTier | string | null;
  endingChosen?: string | null;
  archiveNamed?: string | null;
}

export function resolveNewsTitle(news: EndingNewsConfig | null | undefined, choice: string | null | undefined): string {
  const titles = news?.titles ?? {};
  const key = classifyBridgeChoice(choice);
  const value = titles[key] ?? titles.default ?? "";
  return typeof value === "string" ? value : "";
}

export function resolveNewsBody(news: EndingNewsConfig | null | undefined, ctx: NewsRenderContext): string {
  const bodies = news?.bodies ?? {};
  const tierKeys = Object.keys(bodies);
  const requested = typeof ctx.tier === "string" ? ctx.tier : "";
  const tierKey = requested && Object.prototype.hasOwnProperty.call(bodies, requested)
    ? requested
    : bodies.restore
      ? "restore"
      : (tierKeys[0] ?? "");
  const tierBodies = tierKey ? bodies[tierKey] : undefined;
  const key = classifyBridgeChoice(ctx.choice);
  const template = tierBodies?.[key] ?? tierBodies?.default ?? "";
  const source = (news?.sourcePrefix ?? {})[trimmed(ctx.endingChosen)] ?? "";
  const name = (news?.nameText ?? {})[trimmed(ctx.archiveNamed)] ?? "";
  // BUG-416-04 防御：模板自带“据{来源}”且来源文案本身以“据”开头时避免出现“据据”。
  const withSource = template.replace(/(据\s*)?\{来源\}/g, (_match: string, prefix: string | undefined) => {
    if (prefix === undefined) return source;
    return source.startsWith("据") ? source : `${prefix}${source}`;
  });
  return withSource.replace(/\{署名\}/g, name);
}

/** 搜索结果条目展示：dynamic 条目按 bridgeChoice / tier / 渠道 / 档案署名动态解析标题与正文。 */
export function resolveNewsItemDisplay(
  search: EndingSearchConfig | null | undefined,
  item: EndingSearchItem,
  ctx: NewsRenderContext,
): { title: string; snippet: string; body: string } {
  const snippet = typeof item.snippet === "string" ? item.snippet : "";
  const body = typeof item.body === "string" ? item.body : "";
  if (item.dynamic !== true) {
    return { title: typeof item.title === "string" ? item.title : "", snippet, body: body || snippet };
  }
  const dynamicTitle = resolveNewsTitle(search?.news, ctx.choice);
  return {
    title: dynamicTitle || (typeof item.title === "string" ? item.title : ""),
    snippet,
    body: resolveNewsBody(search?.news, ctx),
  };
}

// ---------- 12 词搜索与四主线词进度 ----------

export function normalizeSearchQuery(raw: string): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

export interface ResolvedSearchKeyword extends EndingSearchKeyword {
  main: boolean;
}

/** 关键词匹配（trim + 折叠空白 + 大小写不敏感，精确命中 mainKeywords / bonusKeywords）。 */
export function findSearchKeyword(
  query: string,
  search: EndingSearchConfig | null | undefined,
): ResolvedSearchKeyword | null {
  const q = normalizeSearchQuery(query);
  if (!q) return null;
  const main = Array.isArray(search?.mainKeywords) ? search!.mainKeywords! : [];
  for (const entry of main) {
    if (entry && typeof entry.keyword === "string" && normalizeSearchQuery(entry.keyword) === q) {
      return { id: String(entry.id), keyword: entry.keyword, main: true };
    }
  }
  const bonus = Array.isArray(search?.bonusKeywords) ? search!.bonusKeywords! : [];
  for (const entry of bonus) {
    if (entry && typeof entry.keyword === "string" && normalizeSearchQuery(entry.keyword) === q) {
      return { id: String(entry.id), keyword: entry.keyword, main: false };
    }
  }
  return null;
}

export function findSearchResult(
  search: EndingSearchConfig | null | undefined,
  keyword: EndingSearchKeyword | null | undefined,
): EndingSearchResult | null {
  if (!keyword) return null;
  const results = Array.isArray(search?.results) ? search!.results! : [];
  const byId = results.find((result) => result && typeof result.id === "string" && result.id === keyword.id);
  if (byId) return byId;
  const needle = normalizeSearchQuery(keyword.keyword);
  return results.find((result) => result && normalizeSearchQuery(result.keyword) === needle) ?? null;
}

export function getSearchItems(result: EndingSearchResult | null | undefined): EndingSearchItem[] {
  if (!result || !Array.isArray(result.items)) return [];
  return result.items.filter((item): item is EndingSearchItem => Boolean(item && typeof item === "object"));
}

export function readNewsSearched(flags: Flags | undefined | null): string[] {
  const raw = flags?.[NEWS_SEARCHED_FLAG];
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item === "string" && item.trim().length > 0 && !out.includes(item)) out.push(item);
  }
  return out;
}

/** 生成加入某主线词 id 后的 newsSearched 数组（去重；不含 bonus 词）。 */
export function withNewsSearched(flags: Flags | undefined | null, keywordId: string): string[] {
  const current = readNewsSearched(flags);
  const id = typeof keywordId === "string" ? keywordId.trim() : "";
  if (!id || current.includes(id)) return current;
  return [...current, id];
}

export function getMainKeywordIds(search: EndingSearchConfig | null | undefined): string[] {
  const main = Array.isArray(search?.mainKeywords) ? search!.mainKeywords! : [];
  return main
    .map((entry) => (entry && typeof entry.id === "string" ? entry.id : ""))
    .filter((id) => id.length > 0);
}

/** 四个主线词是否都已记录在 flags.newsSearched。 */
export function hasSearchedAllMain(flags: Flags | undefined | null, search: EndingSearchConfig | null | undefined): boolean {
  const ids = getMainKeywordIds(search);
  if (ids.length === 0) return false;
  const searched = readNewsSearched(flags);
  return ids.every((id) => searched.includes(id));
}

/** 是否已搜过“结果为 0 条”的主线词（搜“周工”0 条后 Claude 补第四句）。 */
export function hasSearchedZeroMain(flags: Flags | undefined | null, search: EndingSearchConfig | null | undefined): boolean {
  const searched = readNewsSearched(flags);
  const main = Array.isArray(search?.mainKeywords) ? search!.mainKeywords! : [];
  return main.some((entry) => {
    if (!entry || typeof entry.id !== "string" || !searched.includes(entry.id)) return false;
    return getSearchItems(findSearchResult(search, entry)).length === 0;
  });
}

/**
 * Claude 收束后（前三句播完、缩成光标后）需要补出的台词：
 * - 搜过 0 条主线词 → claudeLines[3]（如“她把自己删掉了。”）；
 * - 四主线词搜齐 → 半句 `还有一处。`（解锁 wk-01 仓库入口）。
 * 由 flags 持久化派生，天然“一次”，刷新后仍显示。
 */
export function deriveClaudeExtraLines(
  flags: Flags | undefined | null,
  search: EndingSearchConfig | null | undefined,
  claudeLines: string[] | undefined | null,
): string[] {
  const lines: string[] = [];
  if (hasSearchedZeroMain(flags, search)) {
    const fourth = Array.isArray(claudeLines) ? claudeLines[3] : undefined;
    if (typeof fourth === "string" && fourth.trim().length > 0) lines.push(fourth);
  }
  if (hasSearchedAllMain(flags, search)) lines.push(CLAUDE_HALF_LINE);
  return lines;
}

// ---------- 档案屏：送交人校验与行分类 ----------

export type ArchiveNameResolution = { ok: true; id: string } | { ok: false; error: string };

/**
 * 校验档案屏“送交人”：trim 后为空 → 匿名选项 id；命中非空 label（如“周工”）→ 该选项 id；
 * 其他非空内容 → 不接受并返回 invalidText（文案来自内容）。
 */
export function resolveArchiveName(
  input: string,
  archive: EndingArchiveConfig | null | undefined,
): ArchiveNameResolution {
  const rawOptions = Array.isArray(archive?.options) ? archive!.options! : [];
  const options = rawOptions.filter(
    (option): option is EndingArchiveOption => Boolean(option && typeof option.id === "string" && option.id.trim().length > 0),
  );
  const anonymous = options.find((option) => trimmed(option.label) === "") ?? { id: "anonymous", label: "" };
  const named = options.filter((option) => trimmed(option.label) !== "");
  const value = typeof input === "string" ? input.trim() : "";
  if (value.length === 0) return { ok: true, id: anonymous.id };
  const matched = named.find((option) => trimmed(option.label) === value);
  if (matched) return { ok: true, id: matched.id };
  return { ok: false, error: trimmed(archive?.invalidText) || "这一栏只写一个称呼。" };
}

export type ArchiveLineKind = "caseNo" | "submitter" | "assistant" | "name" | "remark" | "plain";

/** 按行内容（去空白后的中文前缀）分类档案页各行；不依赖固定行顺序。 */
export function classifyArchiveLine(line: string): ArchiveLineKind {
  const compact = (typeof line === "string" ? line : "").replace(/\s+/g, "");
  if (compact.startsWith("送交人")) return "submitter";
  if (compact.startsWith("姓名")) return "name";
  if (compact.startsWith("备注")) return "remark";
  if (compact.startsWith("案件编号")) return "caseNo";
  if (compact.startsWith("协助调查")) return "assistant";
  return "plain";
}

/** 拆出“标签：值”（保留原标签含空格），无冒号时 { label: "", value: line }。 */
export function splitArchiveLineValue(line: string): { label: string; value: string } {
  const text = typeof line === "string" ? line : "";
  const match = /[：:]/.exec(text);
  if (!match) return { label: "", value: text };
  const index = match.index;
  return { label: text.slice(0, index + 1), value: text.slice(index + 1) };
}

// ---------- 结局三档（跨章累计 stats） ----------

/** 阈值全部来自内容 ending.scoreThresholds；缺失的阈值以 null 表示（不硬编码兜底数值）。 */
export function resolveScoreThresholds(
  raw: EndingScoreThresholds | null | undefined,
): { insight: number | null; restore: number | null } {
  const insight = typeof raw?.insight === "number" && Number.isFinite(raw.insight) ? raw.insight : null;
  const restore = typeof raw?.restore === "number" && Number.isFinite(raw.restore) ? raw.restore : null;
  return { insight, restore };
}

/** 跨章累计 score = max(0, 100 - 2 * ΣwrongAttempts - ΣhintsUsed)。 */
export function computeEndingScore(chapters: Record<string, ChapterState> | null | undefined): number {
  let wrong = 0;
  let hints = 0;
  for (const chapter of Object.values(chapters ?? {})) {
    if (!chapter || typeof chapter !== "object") continue;
    const stats = chapter.stats;
    wrong += readNonNegativeInt(stats?.wrongAttempts);
    hints += readNonNegativeInt(stats?.hintsUsed);
  }
  return Math.max(0, 100 - 2 * wrong - hints);
}

export function computeEndingTier(score: number, thresholds: EndingScoreThresholds | null | undefined): EndingTier {
  const { insight, restore } = resolveScoreThresholds(thresholds);
  const safe = typeof score === "number" && Number.isFinite(score) ? score : 0;
  if (insight === null && restore === null) return "restore";
  if (insight !== null && safe >= insight) return "insight";
  if (restore !== null && safe >= restore) return "restore";
  return "price";
}

export function resolveEndingTier(state: PlayerState | null | undefined, thresholds: EndingScoreThresholds | null | undefined): EndingTier {
  return computeEndingTier(computeEndingScore(state?.chapters), thresholds);
}

export function resolveEndingTierIds(ending: EndingConfig | null | undefined): string[] {
  const endings = ending?.endings;
  if (!endings || typeof endings !== "object") return [...ENDING_TIER_ORDER];
  const keys = Object.keys(endings).filter((key) => key.trim().length > 0);
  return keys.length > 0 ? keys : [...ENDING_TIER_ORDER];
}

export function resolveEndingTierConfig(ending: EndingConfig | null | undefined, tier: string): EndingTierConfig {
  const config = ending?.endings?.[tier];
  return config && typeof config === "object" ? config : {};
}

// ---------- 每年一条 commit ----------

export interface YearlyCommitEntry {
  year: number;
  dateTime: string;
  author: string;
  message: string;
  current: boolean;
}

/** 从 startYear 到 endYear 每年一条（date/time/message 来自内容；最后一年作者显示 currentAuthor）。 */
export function buildYearlyCommits(config: EndingCommitsConfig | null | undefined): YearlyCommitEntry[] {
  if (!config) return [];
  const start = typeof config.startYear === "number" && Number.isFinite(config.startYear) ? Math.floor(config.startYear) : NaN;
  const end = typeof config.endYear === "number" && Number.isFinite(config.endYear) ? Math.floor(config.endYear) : NaN;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start + 1 > 500) return [];
  const date = trimmed(config.date);
  const time = trimmed(config.time);
  const message = typeof config.message === "string" ? config.message : "";
  const author = trimmed(config.author);
  const currentAuthor = trimmed(config.currentAuthor) || author;
  const entries: YearlyCommitEntry[] = [];
  for (let year = start; year <= end; year += 1) {
    const current = year === end;
    const ymd = date ? `${year}-${date}` : String(year);
    entries.push({
      year,
      dateTime: time ? `${ymd} ${time}` : ymd,
      author: current ? currentAuthor : author,
      message,
      current,
    });
  }
  return entries;
}

// ---------- 第三章成就（本地计算；不发“记住她”类） ----------

export interface Chapter3Achievement {
  id: string;
  name: string;
  description: string;
}

/** 第三章新增成就（文案草案 §9，逐字）。 */
export const CHAPTER3_ACHIEVEMENTS: Chapter3Achievement[] = [
  { id: "not-accident", name: "不是意外", description: "一次就推对了那个不存在的生日" },
  { id: "not-fooled", name: "你没被骗", description: "拆穿了伪证，也没把它放上桌" },
  { id: "own-walk", name: "你自己走了一遍", description: "没有用提示，把证据链自己走完" },
  { id: "two-sentences", name: "两句话", description: "在 32 字节里选了最重的那两句" },
  { id: "empty-chair", name: "空椅子", description: "三个结局都看过了" },
];

export interface Chapter3AchievementInput {
  flags: Flags | undefined | null;
  /** 第三章 stats.hintsUsed（用于 own-walk）。 */
  hintsUsed?: number | null;
  /** 已看过的结局档位（含本次，来自 localStorage puzzle-computer:endings）。 */
  seenEndings?: string[] | null;
  /** 全部结局档位 id（来自内容 ending.endings 的键；缺省为 insight/restore/price）。 */
  tierIds?: string[] | null;
  /** bridgeChoice 所在 flag 名（来自内容 bridge.choiceFlag；缺省 bridgeChoice）。 */
  bridgeChoiceFlag?: string | null;
}

/** 计算当前已获得的第三章成就（顺序固定为 CHAPTER3_ACHIEVEMENTS）。 */
export function computeChapter3Achievements(input: Chapter3AchievementInput): Chapter3Achievement[] {
  const flags = input.flags ?? {};
  const hintsUsed = readNonNegativeInt(input.hintsUsed);
  const loginFailCount = readNonNegativeInt(flags.loginFailCount);
  const choiceFlagName = trimmed(input.bridgeChoiceFlag) || DEFAULT_BRIDGE_CHOICE_FLAG;
  const rawChoice = flags[choiceFlagName];
  const parsedChoice = normalizeBridgeInput(typeof rawChoice === "string" ? rawChoice : "", null);
  const seen = normalizeEndingTierList(input.seenEndings);
  const tiers =
    Array.isArray(input.tierIds) && input.tierIds.length > 0
      ? input.tierIds.map((tier) => trimmed(tier)).filter((tier) => tier.length > 0)
      : [...ENDING_TIER_ORDER];
  const achieved = (id: string): boolean => {
    switch (id) {
      case "not-accident":
        // BUG-416-07：优先使用首次登录快照；旧存档缺省时回退 loginFailCount === 0。
        return typeof flags.bootFirstTry === "boolean" ? flags.bootFirstTry === true : loginFailCount === 0;
      case "not-fooled":
        return flags.forgeryFound === true && flags.chainBuilt === true;
      case "own-walk":
        return flags.chainBuilt === true && hintsUsed === 0;
      case "two-sentences":
        return parsedChoice.ok && parsedChoice.canonical === "A+B";
      case "empty-chair":
        return tiers.length > 0 && tiers.every((tier) => seen.includes(tier));
      default:
        return false;
    }
  };
  return CHAPTER3_ACHIEVEMENTS.filter((achievement) => achieved(achievement.id));
}

// ---------- 跨周目结局记录（localStorage 独立 key：重置进度不清） ----------

export interface EndingStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function defaultEndingStorage(): EndingStorageLike | null {
  try {
    if (typeof localStorage === "undefined") return null;
    return localStorage;
  } catch {
    return null;
  }
}

export function normalizeEndingTierList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const value = item.trim();
    if (value.length > 0 && !out.includes(value)) out.push(value);
  }
  return out;
}

/** 读取已看结局档位数组（localStorage["puzzle-computer:endings"]）；非法/缺失返回 []。 */
export function readSeenEndings(storage?: EndingStorageLike | null): string[] {
  const store = storage === undefined ? defaultEndingStorage() : storage;
  if (!store) return [];
  try {
    const raw = store.getItem(ENDINGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return normalizeEndingTierList(parsed);
  } catch {
    return [];
  }
}

/** 记录一个已看结局档位（去重累加并写回 localStorage；返回最新数组）。 */
export function recordEndingSeen(tier: string, storage?: EndingStorageLike | null): string[] {
  const store = storage === undefined ? defaultEndingStorage() : storage;
  const current = readSeenEndings(store);
  const value = trimmed(tier);
  if (!value || current.includes(value)) return current;
  const next = [...current, value];
  if (store) {
    try {
      store.setItem(ENDINGS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // 存储不可用（隐私模式/配额）时静默降级：仅本会话内生效
    }
  }
  return next;
}
