import type {
  AuditExeCard,
  AuditExeConfig,
  ChapterState,
  Flags,
  GameFile,
} from "../api/types";
import { isShowIfSatisfied } from "./files";

/**
 * 第三章收尾（T-414）：audit.exe（pz3-audit）纯逻辑。
 * - 命令解析（大小写不敏感 / trim / 连续空格规范化）；
 * - load / check（toggle）/ commit / debug / exit / help；
 * - 驳回规则完全由 content.auditExe.rejections + rejectionOrder 键名推导：
 *   `has<卡号>` = 禁入卡，`missing<卡号>` = 必需卡（不在前端源码硬编码任何卡号）；
 * - 冗余卡数量与 `redundantText` 的 `{n}` 替换；
 * - 证据卡（被标记为不可信的那张）背面跨章批注拼接（只读 chapter-01 / chapter-02 flags，不写回）；
 * - T-417：check/commit 仅对“当前可见”的证据卡生效（按内容 files 的 showIf 门控，防止跳过第二幕）。
 * 本模块不包含任何谜题答案；所有文案来自内容配置。
 */

export const DEFAULT_AUDIT_FLAG = "chainBuilt";
/** T-417：passing commit 成功时同时写入的冗余卡数量 flag（number，0 也写）。 */
export const AUDIT_REDUNDANT_COUNT_FLAG = "auditRedundantCount";
export const AUDIT_EVIDENCE_REMOVED_PREFIX = "已移出：";
export const AUDIT_UNTRUSTED_MARKER = "[已标记为不可信]";
export const DEFAULT_AUDIT_REJECT_TEXT = "驳回：证据链不成立。";
export const CHAPTER_1_ID = "chapter-01";
export const CHAPTER_2_ID = "chapter-02";

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function splitTextLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/g, ""))
    .filter((line, index, list) => !(line === "" && (index === 0 || index === list.length - 1)));
}

// ---------- 驳回规则推导（由 rejections / rejectionOrder 键名） ----------

export interface AuditRule {
  key: string;
  kind: "forbidden" | "required";
  cardId: number;
  text: string;
}

/** 解析驳回键名：`hasN` → forbidden（禁入卡）；`missingN` → required（必需卡）；其余返回 null。 */
export function parseAuditRejectionKey(key: string): { kind: "forbidden" | "required"; cardId: number } | null {
  if (typeof key !== "string") return null;
  const match = /^(has|missing)(\d+)$/i.exec(key.trim());
  if (!match) return null;
  const kind = (match[1] as string).toLowerCase() === "has" ? "forbidden" : "required";
  const cardId = Number.parseInt(match[2] as string, 10);
  if (!Number.isFinite(cardId) || cardId < 0) return null;
  return { kind, cardId };
}

/**
 * 按 rejectionOrder 顺序生成驳回规则；rejectionOrder 未列出但存在于 rejections 的键追加在后。
 * 仅保留 rejections 中确实有文案的键；无法解析的键跳过。
 */
export function deriveAuditRules(config: AuditExeConfig | null | undefined): AuditRule[] {
  if (!config) return [];
  const rejections = config.rejections ?? {};
  const seenKeys: string[] = [];
  const consider = (value: unknown): void => {
    if (typeof value !== "string") return;
    const key = value.trim();
    if (!key || seenKeys.includes(key)) return;
    if (!Object.prototype.hasOwnProperty.call(rejections, key)) return;
    seenKeys.push(key);
  };
  if (Array.isArray(config.rejectionOrder)) {
    for (const key of config.rejectionOrder) consider(key);
  }
  for (const key of Object.keys(rejections)) consider(key);
  const rules: AuditRule[] = [];
  for (const key of seenKeys) {
    const parsed = parseAuditRejectionKey(key);
    if (!parsed) continue;
    const text = typeof rejections[key] === "string" ? (rejections[key] as string) : "";
    rules.push({ key, kind: parsed.kind, cardId: parsed.cardId, text });
  }
  return rules;
}

// ---------- 命令解析 ----------

export type AuditCommand =
  | { type: "empty" }
  | { type: "help" }
  | { type: "load" }
  | { type: "check"; arg: string }
  | { type: "commit" }
  | { type: "debug" }
  | { type: "exit" }
  | { type: "unknown"; raw: string };

/** 规范化输入：trim、连续空白折叠为单个空格、转小写。 */
export function normalizeAuditCommand(raw: string): string {
  if (typeof raw !== "string") return "";
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}

export function parseAuditCommand(raw: string, debugTrigger?: string | null): AuditCommand {
  const norm = normalizeAuditCommand(raw);
  if (!norm) return { type: "empty" };
  if (norm === "help") return { type: "help" };
  if (norm === "load evidence") return { type: "load" };
  if (norm === "commit") return { type: "commit" };
  if (norm === "exit") return { type: "exit" };
  if (norm === "debug") return { type: "debug" };
  const trigger = normalizeAuditCommand(typeof debugTrigger === "string" ? debugTrigger : "");
  if (trigger && norm === trigger) return { type: "debug" };
  if (norm === "check" || norm.startsWith("check ")) return { type: "check", arg: norm.slice("check".length).trim() };
  return { type: "unknown", raw: norm };
}

// ---------- 本地会话（load / check toggle） ----------

export interface AuditSessionState {
  loaded: boolean;
  /** 当前证据链集合中的卡号（唯一，保留加入顺序）。 */
  evidence: number[];
}

export const EMPTY_AUDIT_SESSION: AuditSessionState = { loaded: false, evidence: [] };

export type AuditCheckOutcome =
  | { kind: "not-loaded" }
  | { kind: "invalid-card" }
  | { kind: "added"; card: AuditExeCard; state: AuditSessionState }
  | { kind: "removed"; card: AuditExeCard; state: AuditSessionState };

/** 执行 `check <n>`：未载入 → not-loaded；非 1..99 或卡不存在 → invalid-card；否则 toggle。 */
export function evaluateAuditCheck(
  rawArg: string,
  session: AuditSessionState,
  cards: AuditExeCard[] | undefined | null,
): AuditCheckOutcome {
  if (!session.loaded) return { kind: "not-loaded" };
  const arg = trimmed(rawArg);
  if (!/^\d+$/.test(arg)) return { kind: "invalid-card" };
  const cardId = Number.parseInt(arg, 10);
  if (!Number.isFinite(cardId) || cardId < 1 || cardId > 99) return { kind: "invalid-card" };
  const card = (Array.isArray(cards) ? cards : []).find((item) => item && item.id === cardId) ?? null;
  if (!card) return { kind: "invalid-card" };
  if (session.evidence.includes(cardId)) {
    return {
      kind: "removed",
      card,
      state: { ...session, evidence: session.evidence.filter((id) => id !== cardId) },
    };
  }
  return { kind: "added", card, state: { ...session, evidence: [...session.evidence, cardId] } };
}

// ---------- commit 本地驳回判定 ----------

export type AuditCommitEvaluation =
  | { kind: "rejected"; rule: AuditRule; text: string }
  | { kind: "accepted"; input: string; redundantCount: number };

/**
 * 按 rejectionOrder 顺序本地判定当前证据集合：
 * - 命中禁入卡（hasN）立即驳回；
 * - 缺必需卡（missingN）立即驳回；
 * - 全部通过 → 卡号升序 join(",") 作为 input，并统计冗余卡数量。
 */
export function evaluateAuditCommit(
  evidence: number[],
  config: AuditExeConfig | null | undefined,
): AuditCommitEvaluation {
  const set = new Set(evidence.filter((id) => typeof id === "number" && Number.isFinite(id)));
  const rules = deriveAuditRules(config);
  for (const rule of rules) {
    if (rule.kind === "forbidden" && set.has(rule.cardId)) {
      return { kind: "rejected", rule, text: trimmed(rule.text) || DEFAULT_AUDIT_REJECT_TEXT };
    }
    if (rule.kind === "required" && !set.has(rule.cardId)) {
      return { kind: "rejected", rule, text: trimmed(rule.text) || DEFAULT_AUDIT_REJECT_TEXT };
    }
  }
  const sorted = Array.from(set).sort((a, b) => a - b);
  const redundant = Array.isArray(config?.redundant)
    ? config.redundant.filter((id): id is number => typeof id === "number" && Number.isFinite(id))
    : [];
  const redundantCount = sorted.filter((id) => redundant.includes(id)).length;
  return { kind: "accepted", input: sorted.join(","), redundantCount };
}

/** `redundantText` 的 `{n}` 替换；count <= 0 时返回 null（不打印）。 */
export function formatAuditRedundantText(template: string | undefined | null, count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  const raw = typeof template === "string" ? template.trim() : "";
  const text = raw.length > 0 ? raw : "冗余项 {n} 个";
  return text.replace(/\{n\}/g, String(Math.floor(count)));
}

/**
 * T-417：passing commit 成功时写入的 flags：`[flag]=true` 且同时写 `auditRedundantCount`（number，0 也写）。
 * 冗余数量非法按 0 处理。
 */
export function auditSolvedFlags(flagKey: string, redundantCount: number): Record<string, unknown> {
  const key = trimmed(flagKey);
  const count =
    typeof redundantCount === "number" && Number.isFinite(redundantCount) && redundantCount > 0
      ? Math.floor(redundantCount)
      : 0;
  return {
    ...(key.length > 0 ? { [key]: true } : {}),
    [AUDIT_REDUNDANT_COUNT_FLAG]: count,
  };
}

// ---------- 单条命令的纯执行结果（不发起校验请求） ----------

export interface AuditOutputLine {
  kind: "output" | "ok" | "warn" | "error" | "debug";
  text: string;
}

export interface AuditCommandContext {
  config: AuditExeConfig | null | undefined;
  session: AuditSessionState;
  /** flags[config.flag] === true（证据链已成立）。 */
  alreadySolved: boolean;
  /** flags[bridge.flag] === true（材料已提交）。 */
  submitted: boolean;
  /** T-417：内容 files（判断证据卡当前是否可见）；缺省 undefined 时不做可见性门控。 */
  files?: readonly GameFile[] | null;
  /** T-417：当前章节 flags（配合 files 的 showIf 门控）。 */
  flags?: Flags | null;
}

export interface AuditCommandResult {
  lines: AuditOutputLine[];
  session: AuditSessionState;
  /** 需要写入的 debug flag 名（由调用方 immediate 写 true）；不需要时为 null。 */
  writeDebugFlag: string | null;
  exit: boolean;
  /** 已成立后再次 commit，且尚未提交：调用方应打开外发通道。 */
  openBridge: boolean;
  /** 需要通过 store.validate(puzzleId, input) 确认的提交；其余情况为 null。 */
  validate: { input: string; redundantCount: number } | null;
}

function pushText(lines: AuditOutputLine[], kind: AuditOutputLine["kind"], text: unknown): void {
  const value = typeof text === "string" ? text : "";
  if (!value) return;
  for (const line of splitTextLines(value)) {
    lines.push({ kind, text: line });
  }
}

/**
 * 执行一条 audit 命令（纯函数）：
 * - `help / load evidence / check <n> / commit（本地驳回）/ debug / exit / 未知 / 空`
 * - commit 本地规则通过时返回 `validate`，由调用方异步调用 store.validate 并写入 chainBuilt / 打开通道。
 */
export function executeAuditCommand(command: AuditCommand, ctx: AuditCommandContext): AuditCommandResult {
  const config = ctx.config;
  const gating = Array.isArray(ctx.files);
  const allCards = Array.isArray(config?.cards) ? config.cards : [];
  const visibleCards = gating
    ? allCards.filter((card) => isAuditCardAvailable(card, ctx.files, ctx.flags))
    : allCards;
  const visibleIds = new Set(visibleCards.map((card) => card.id));
  const base: AuditCommandResult = {
    lines: [],
    session: ctx.session,
    writeDebugFlag: null,
    exit: false,
    openBridge: false,
    validate: null,
  };
  switch (command.type) {
    case "empty":
      return base;
    case "help": {
      const lines: AuditOutputLine[] = [];
      pushText(lines, "output", config?.helpText);
      return { ...base, lines };
    }
    case "load": {
      const lines: AuditOutputLine[] = [];
      pushText(lines, "output", config?.loadedText);
      return { ...base, lines, session: { ...ctx.session, loaded: true } };
    }
    case "check": {
      const outcome = evaluateAuditCheck(command.arg, ctx.session, visibleCards);
      const lines: AuditOutputLine[] = [];
      if (outcome.kind === "not-loaded") {
        pushText(lines, "output", config?.notLoadedText);
        return { ...base, lines };
      }
      if (outcome.kind === "invalid-card") {
        pushText(lines, "warn", config?.invalidCardText);
        return { ...base, lines };
      }
      if (outcome.kind === "added") {
        pushText(lines, "output", outcome.card.checkLine);
      } else {
        pushText(lines, "output", `${AUDIT_EVIDENCE_REMOVED_PREFIX}${outcome.card.title}`);
      }
      return { ...base, lines, session: outcome.state };
    }
    case "commit": {
      const successText = trimmed(config?.successText);
      if (ctx.alreadySolved) {
        const lines: AuditOutputLine[] = [];
        pushText(lines, "ok", successText);
        return { ...base, lines, openBridge: !ctx.submitted };
      }
      if (!ctx.session.loaded) {
        const lines: AuditOutputLine[] = [];
        pushText(lines, "output", config?.notLoadedText);
        return { ...base, lines };
      }
      const evidence = gating
        ? ctx.session.evidence.filter((id) => visibleIds.has(id))
        : ctx.session.evidence;
      const evaluation = evaluateAuditCommit(evidence, config);
      const lines: AuditOutputLine[] = [];
      if (evaluation.kind === "rejected") {
        pushText(lines, "warn", evaluation.text);
        return { ...base, lines };
      }
      const puzzleId = trimmed(config?.puzzleId);
      if (!puzzleId) {
        pushText(lines, "warn", DEFAULT_AUDIT_REJECT_TEXT);
        return { ...base, lines };
      }
      return { ...base, lines, validate: { input: evaluation.input, redundantCount: evaluation.redundantCount } };
    }
    case "debug": {
      const lines: AuditOutputLine[] = [];
      const debug = config?.debug;
      if (debug && Array.isArray(debug.lines)) {
        for (const line of debug.lines) {
          if (typeof line === "string") lines.push({ kind: "debug", text: line });
        }
      }
      return { ...base, lines, writeDebugFlag: trimmed(debug?.flag) || null };
    }
    case "exit":
      return { ...base, exit: true };
    case "unknown": {
      const lines: AuditOutputLine[] = [];
      pushText(lines, "warn", config?.unknownText);
      return { ...base, lines };
    }
    default:
      return base;
  }
}

// ---------- 证据卡背面跨章批注（只读 chapter-01 / chapter-02） ----------

export type AuditEvidenceFile = Pick<GameFile, "id" | "name" | "content" | "meta">;

/** 找出内容中带 forgedFlag 的证据卡（真实内容为卡 4；不硬编码卡号）。 */
export function findForgedAuditCard(config: AuditExeConfig | null | undefined): AuditExeCard | null {
  const cards = Array.isArray(config?.cards) ? config.cards : [];
  return cards.find((card) => card && trimmed(card.forgedFlag).length > 0) ?? null;
}

/** 文件是否对应某张证据卡（由 id / 文件名前缀 / 描述匹配，兼容 `evidence-<id>` 与 `卡NN_…`）。 */
export function isAuditCardFile(file: Pick<GameFile, "id" | "name" | "meta"> | null | undefined, card: AuditExeCard | null | undefined): boolean {
  if (!file || !card) return false;
  const fileId = trimmed(file.id);
  if (fileId === `evidence-${card.id}`) return true;
  if (fileId === String(card.id)) return true;
  const padded = String(card.id).padStart(2, "0");
  const name = trimmed(file.name);
  if (name.startsWith(`卡${padded}`) || name.startsWith(`卡${card.id}_`) || name.startsWith(`卡${card.id}.`)) return true;
  const desc = trimmed(file.meta?.description);
  if (desc.includes(`证据卡 ${card.id}`) || desc.includes(`证据卡${card.id}`)) return true;
  return false;
}

/**
 * T-417：某张证据卡当前是否可用（“在证据文件夹中可见”）：
 * 内容 files 中存在对应证据文件（isAuditCardFile 匹配），且该文件及上级文件夹的 showIf 均满足。
 * 文件不存在 / showIf 未满足 → 不可用（check 返回 invalidCardText、不加入集合）。
 */
export function isAuditCardAvailable(
  card: AuditExeCard | null | undefined,
  files: readonly GameFile[] | null | undefined,
  flags: Flags | undefined | null,
): boolean {
  if (!card) return false;
  const list = Array.isArray(files) ? files : [];
  const byId = new Map<string, GameFile>();
  for (const file of list) {
    if (file && typeof file.id === "string") byId.set(file.id, file);
  }
  const ancestorsVisible = (file: GameFile): boolean => {
    let parentId = typeof file.parentId === "string" ? file.parentId : null;
    const visited = new Set<string>();
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId);
      const parent = byId.get(parentId);
      if (!parent) break;
      if (!isShowIfSatisfied(parent.showIf, flags)) return false;
      parentId = typeof parent.parentId === "string" ? parent.parentId : null;
    }
    return true;
  };
  return list.some(
    (file) =>
      Boolean(file) &&
      isAuditCardFile(file, card) &&
      isShowIfSatisfied(file.showIf, flags) &&
      ancestorsVisible(file),
  );
}

export interface EvidenceCardBackResult {
  annotated: boolean;
  appendedLines: string[];
  displayContent: string;
}

/**
 * 打开证据卡文件时的显示正文：
 * - 仅当该文件是带 forgedFlag 的证据卡，且 flags[forgedFlag] === true 时追加批注；
 * - 追加 `[已标记为不可信]`（原文未含时）+ card4Back.pencilLine；
 * - 只读检查 chapter-01.flags[ch1Flag] 与 chapter-02.flags[ch2Flag]，为 true 时追加对应行；
 * - bothCatLine 由黑猫 agent 说，不写入卡片文本。
 */
export function buildAuditEvidenceCardBack(
  file: AuditEvidenceFile | null | undefined,
  config: AuditExeConfig | null | undefined,
  flags: Flags | undefined | null,
  chapters: Record<string, ChapterState> | undefined | null,
): EvidenceCardBackResult {
  const original = typeof file?.content === "string" ? file.content : "";
  const unchanged: EvidenceCardBackResult = { annotated: false, appendedLines: [], displayContent: original };
  const card = findForgedAuditCard(config);
  if (!file || !card) return unchanged;
  const forgedFlag = trimmed(card.forgedFlag);
  if (!forgedFlag || flags?.[forgedFlag] !== true) return unchanged;
  if (!isAuditCardFile(file, card)) return unchanged;
  const back = config?.card4Back;
  if (!back) return unchanged;

  const appended: string[] = [];
  if (!original.includes(AUDIT_UNTRUSTED_MARKER)) appended.push(AUDIT_UNTRUSTED_MARKER);
  const pencil = trimmed(back.pencilLine);
  if (pencil) appended.push(pencil);

  const ch1Flag = trimmed(back.ch1Flag);
  const ch1Line = trimmed(back.ch1Line);
  if (ch1Flag && ch1Line && chapters?.[CHAPTER_1_ID]?.flags?.[ch1Flag] === true) appended.push(ch1Line);

  const ch2Flag = trimmed(back.ch2Flag);
  const ch2Line = trimmed(back.ch2Line);
  if (ch2Flag && ch2Line && chapters?.[CHAPTER_2_ID]?.flags?.[ch2Flag] === true) appended.push(ch2Line);

  if (appended.length === 0) return unchanged;
  const displayContent = original.length > 0 ? `${original}\n\n${appended.join("\n")}` : appended.join("\n");
  return { annotated: true, appendedLines: appended, displayContent };
}
