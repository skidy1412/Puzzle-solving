/**
 * 第三章《上面的人》的 agent 专属逻辑（ARCHITECTURE §13 / 第三章文案草案 §4、§5、§8）。
 * - 纯函数，只读 AgentProgress；不读取 notes、不携带任何答案；
 * - 第三章不配 hints（不再给提示）；固定台词由 flags 一次性触发，
 *   seen key 全部以 ch3: 开头（session.ts 持久化到 sessionStorage：刷新不重复、重置后重新触发）；
 * - 跨章回收只读取 chapter-01.flags.commitForgedFound 与 chapter-02.flags.ghostEntryFound
 *   （由 progress.ts 的只读快照提供，不写回、不进入 LLM 上下文）。
 */
import type { AgentProgress, CrossChapterSignals } from "./types";

export const CHAPTER_03_ID = "chapter-03";
/** 第三章一次性主动台词在 sessionStorage 中的持久化键前缀（刷新不重复、重置后清空）。 */
export const CH3_SEEN_PREFIX = "ch3:";

/** 失败提示阈值（缺省值；content.login.maxFailuresHint / content.vss.failHintThreshold 可覆盖）。 */
export const CH3_DEFAULT_LOGIN_FAIL_THRESHOLD = 5;
export const CH3_DEFAULT_VSS_FAIL_THRESHOLD = 3;

// ---------- 第三章固定台词（第三章文案草案 §8，逐字） ----------

export const CH3_ENTER_LINE = "他走的时候没关显示器。人一般会关的。";
export const CH3_SESSION_LINE = "这张盘他写过两遍。第一遍他自己删了。";
export const CH3_PIVOT_LINE = "那天以后，他的账号还能用。";
export const CH3_FORGERY_LINE = "有人一直在用。那天上午他还在公司。他给别人倒过水。";
export const CH3_DIFF_LINE = "你在她那儿见过这个名字。";
export const CH3_CHAIN_LINE = "他不让我碰这些。他说要有人自己走一遍。";
export const CH3_SUBMITTED_LINE = "她说她该走了。";
export const CH3_LOGIN_FAIL_LINE = "她不是他女儿。你想想为什么照片上有三个小孩。";
export const CH3_VSS_FAIL_LINE = "他所有密码都跟“第一次”有关。";
export const CH3_CROSS_CHAPTER_LINE = "他每次动手，都在凌晨两点十一。";

/** 一次性主动台词的 seen key（全部以 ch3: 开头，会被会话层持久化到 sessionStorage）。 */
export const CH3_ENTER_KEY = "ch3:enter";
export const CH3_SESSION_KEY = "ch3:session";
export const CH3_PIVOT_KEY = "ch3:pivot";
export const CH3_FORGERY_KEY = "ch3:forgery";
export const CH3_DIFF_KEY = "ch3:diff";
export const CH3_CHAIN_KEY = "ch3:chain";
export const CH3_SUBMITTED_KEY = "ch3:submitted";
export const CH3_LOGIN_FAIL_KEY = "ch3:login-fail";
export const CH3_VSS_FAIL_KEY = "ch3:vss-fail";
export const CH3_CROSS_CHAPTER_KEY = "ch3:cross-chapter";

// ---------- 第三章规则文案（不再给提示；少说、不点破、不含答案） ----------

export const CH3_NO_HINT_TEXT = "这一章我不给提示了。照你自己的判断来。";
export const CH3_ANSWER_REFUSALS: string[] = [
  "这一章我不直接说。你自己看到的，才算数。",
  "答案得你自己看出来。我在这儿陪着。",
];
export const CH3_LORE: string[] = [
  "这台机器停在一个下午。我就在角落里看着。",
  "这一章我话不多。有些东西，你自己看。",
  "别急。屏幕上的字，比我说得准。",
];
export const CH3_GREETING_LINES: string[] = ["嗯。我在。", "喵。我在角落里。"];
export const CH3_FALLBACK_LINES: string[] = ["你先自己看看屏幕吧。我在这儿。", "这个我不多说。慢慢看。"];

// ---------- 阶段 ----------

export type Ch3Stage =
  | "ch3-login"
  | "ch3-explore"
  | "ch3-audit"
  | "ch3-bridge"
  | "ch3-ending"
  | "ch3-complete";

export const CH3_STAGE_ORDER: Ch3Stage[] = [
  "ch3-login",
  "ch3-explore",
  "ch3-audit",
  "ch3-bridge",
  "ch3-ending",
  "ch3-complete",
];

/** 一旦出现这些 flag 中的任一，说明玩家已进入“对证据”的阶段（ch3-audit）。 */
const CH3_EVIDENCE_FLAGS = [
  "sessionOpened",
  "vssRestored",
  "filterDiffed",
  "pivotFound",
  "forgeryFound",
  "realExportFound",
  "signatureFound",
  "outlookRepaired",
  "drawerOpened",
  "linNoteFound",
  "photoCompared",
];

/** 第三章全部进度 flag（用于活动识别 / 进度签名 / 重置判定）。 */
const CH3_ACTIVITY_FLAGS = [
  "chenLoggedIn",
  "sessionOpened",
  "vssRestored",
  "filterDiffed",
  "pivotFound",
  "forgeryFound",
  "realExportFound",
  "signatureFound",
  "outlookRepaired",
  "drawerOpened",
  "linNoteFound",
  "photoCompared",
  "chainBuilt",
  "bridgeChoice",
  "submitted",
  "endingChosen",
  "archiveNamed",
  "claudeSeen",
  "newsSearched",
  "commitSeen",
  "debugSeen",
  "catCarried",
  "endingSeen",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function flagIs(p: AgentProgress, key: string): boolean {
  return p.flags[key] === true;
}

function nonNegativeInt(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.floor(value);
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

function hasAnyValue(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === "number") return Number.isFinite(value) && value > 0;
  if (typeof value === "string") return value.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (isRecord(value)) return Object.keys(value).length > 0;
  return false;
}

function positiveIntOr(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.floor(value);
  return fallback;
}

export interface Ch3Thresholds {
  loginFailThreshold: number;
  vssFailThreshold: number;
  /** 登录失败提示文案（content.login.failHintText；缺失回退 CH3_LOGIN_FAIL_LINE）。 */
  loginFailText: string;
  /** VSS 失败提示文案（content.vss.failHintText；缺失回退 CH3_VSS_FAIL_LINE）。 */
  vssFailText: string;
}

function nonEmptyStringOr(value: unknown, fallback: string): string {
  if (typeof value === "string" && value.trim().length > 0) return value;
  return fallback;
}

/**
 * 从章节内容读取失败提示阈值与文案：
 * content.login.maxFailuresHint / content.login.failHintText、
 * content.vss.failHintThreshold / content.vss.failHintText；缺失/非法回退缺省常量。
 */
export function readCh3Thresholds(content: unknown): Ch3Thresholds {
  let loginFailThreshold = CH3_DEFAULT_LOGIN_FAIL_THRESHOLD;
  let vssFailThreshold = CH3_DEFAULT_VSS_FAIL_THRESHOLD;
  let loginFailText = CH3_LOGIN_FAIL_LINE;
  let vssFailText = CH3_VSS_FAIL_LINE;
  if (isRecord(content)) {
    if (isRecord(content.login)) {
      loginFailThreshold = positiveIntOr(content.login.maxFailuresHint, loginFailThreshold);
      loginFailText = nonEmptyStringOr(content.login.failHintText, loginFailText);
    }
    if (isRecord(content.vss)) {
      vssFailThreshold = positiveIntOr(content.vss.failHintThreshold, vssFailThreshold);
      vssFailText = nonEmptyStringOr(content.vss.failHintText, vssFailText);
    }
  }
  return { loginFailThreshold, vssFailThreshold, loginFailText, vssFailText };
}

export function isChapter03Progress(p: AgentProgress): boolean {
  return p.chapterId === CHAPTER_03_ID;
}

export function isChenLoggedIn(p: AgentProgress): boolean {
  return flagIs(p, "chenLoggedIn");
}

export function isSessionOpened(p: AgentProgress): boolean {
  return flagIs(p, "sessionOpened");
}

export function isFilterDiffed(p: AgentProgress): boolean {
  return flagIs(p, "filterDiffed");
}

export function isPivotFound(p: AgentProgress): boolean {
  return flagIs(p, "pivotFound");
}

export function isForgeryFound(p: AgentProgress): boolean {
  return flagIs(p, "forgeryFound");
}

export function isChainBuilt(p: AgentProgress): boolean {
  return flagIs(p, "chainBuilt");
}

export function isSubmitted(p: AgentProgress): boolean {
  return flagIs(p, "submitted");
}

/** 登录连续失败次数（前端在登录失败时写入 flags.loginFailCount；缺失/非法按 0）。 */
export function readLoginFailCount(p: AgentProgress): number {
  return nonNegativeInt(p.flags.loginFailCount);
}

/** VSS 密码失败次数（契约 13.2：content.vss.failCountFlag = "vssFailCount"；缺失/非法按 0）。 */
export function readVssFailCount(p: AgentProgress): number {
  return nonNegativeInt(p.flags.vssFailCount);
}

/** 跨章一次性台词条件：第一章 pz-commit-forge 与第二章 pz2-ghost-entry 都做过。 */
export function hasCrossChapterBoth(p: AgentProgress): boolean {
  const cross: CrossChapterSignals | undefined = p.crossChapter;
  return cross?.commitForgedFound === true && cross?.ghostEntryFound === true;
}

/** 第三章阶段推导：未登录 → 桌面探索 → 对证据 → 通道屏 → 结局层 → 完成。 */
export function deriveCh3Stage(p: AgentProgress): Ch3Stage {
  if (!isChenLoggedIn(p)) return "ch3-login";
  if (isSubmitted(p)) return flagIs(p, "endingSeen") ? "ch3-complete" : "ch3-ending";
  if (isChainBuilt(p)) return "ch3-bridge";
  if (CH3_EVIDENCE_FLAGS.some((key) => flagIs(p, key))) return "ch3-audit";
  return "ch3-explore";
}

/** 第三章当前阶段目标指引（不消耗 hintsUsed、不泄露答案）。 */
export function buildCh3StageGuidance(p: AgentProgress): string {
  switch (deriveCh3Stage(p)) {
    case "ch3-login":
      return "先想办法登进这台机器。登录框上的提示，值得多想一层。";
    case "ch3-explore":
      return "桌面上的东西先都过一遍：那张盘、工作副本、几个文档和程序，别漏了属性。";
    case "ch3-audit":
      return "有些东西已经对上了。把能互相印证的收齐，去 audit.exe 里提交。";
    case "ch3-bridge":
      return "证据提交过了？通道屏在等两句话。想清楚要先让他们看见什么。";
    case "ch3-ending":
      return "送出去的已经送出去了。剩下的路，跟着屏幕走。";
    case "ch3-complete":
      return "这台电脑的事，到这里就结束了。";
    default:
      return "你先自己看看屏幕吧。我在这儿。";
  }
}

/** 第三章问候语：进入桌面用固定台词第 1 句；未登录前不抢话。 */
export function buildCh3GreetingText(p: AgentProgress): string {
  return isChenLoggedIn(p) ? CH3_ENTER_LINE : "……";
}

/**
 * 第三章“已有明显进度”判定（BUG-416-08）：首次评估 / 切章返回时用于静默基线，
 * 避免把切回第三章时已经完成的台词全部重放一次。
 * - 仅 chenLoggedIn（刚进桌面）不算已有进度：重置后重新登录仍应说第 1 句；
 * - loginFailCount / vssFailCount 不算：它们是当次登录 / 当前会话新产生的事件，允许首次评估补发；
 * - wrongAttempts 不算：登录密码错误同样计入 wrongAttempts，不能据此把 login-fail 静默掉；
 * - 其余章节进度 flag（sessionOpened / pivotFound / forgeryFound / filterDiffed / chainBuilt /
 *   submitted / newsSearched / debugSeen / endingSeen 等）、已解 pz3-*、已读邮件、提示记录均算已有进度。
 */
export function hasCh3EstablishedProgress(p: AgentProgress): boolean {
  if (p.solvedPuzzles.some((id) => id.startsWith("pz3-"))) return true;
  if (p.readEmails.length > 0) return true;
  if (p.hintsUsed > 0) return true;
  if (Object.values(p.hintLevels).some((level) => level > 0)) return true;
  return CH3_ACTIVITY_FLAGS.some((key) => key !== "chenLoggedIn" && hasAnyValue(p.flags[key]));
}

/** 第三章“有过进度痕迹”（用于识别重置：上一次有、现在全部归零）。 */
export function hasCh3ProgressActivity(p: AgentProgress): boolean {
  return (
    p.wrongAttempts > 0 ||
    p.hintsUsed > 0 ||
    p.solvedPuzzles.length > 0 ||
    p.readEmails.length > 0 ||
    Object.values(p.hintLevels).some((level) => level > 0) ||
    readLoginFailCount(p) > 0 ||
    readVssFailCount(p) > 0 ||
    CH3_ACTIVITY_FLAGS.some((key) => hasAnyValue(p.flags[key]))
  );
}

/** 第三章进度签名（用于判断是否有新进展，决定阶段/活动时间是否重置）。 */
export function ch3ProgressSignature(p: AgentProgress): string {
  const hintEntries = Object.entries(p.hintLevels).sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify({
    chapterId: CHAPTER_03_ID,
    stage: deriveCh3Stage(p),
    flags: CH3_ACTIVITY_FLAGS.map((key) => hasAnyValue(p.flags[key])),
    loginFail: readLoginFailCount(p),
    vssFail: readVssFailCount(p),
    cross: hasCrossChapterBoth(p),
    solved: p.solvedPuzzles,
    hints: hintEntries,
    wrong: p.wrongAttempts,
    hintsUsed: p.hintsUsed,
    emails: p.readEmails.length,
  });
}
