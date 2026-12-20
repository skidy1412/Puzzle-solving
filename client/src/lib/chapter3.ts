import type {
  Account,
  ChapterContent,
  ChapterLoginConfig,
  DiffConfig,
  DrawerConfig,
  Flags,
  GameFile,
  MountImageConfig,
  PhotoCompareConfig,
  PlayerState,
  VssConfig,
} from "../api/types";
import { getAccountFiles } from "./files";
import { toCodeLines } from "./repo";

/**
 * 第三章《上面的人》前端纯逻辑（契约 §13）：
 * - 自定义登录配置解析、失败次数计数；
 * - chen_ws.img 挂载进度；
 * - 程序 programId 分发（已实现 / 占位）；
 * - 源码对比行比较；
 * - 合影对照可用性与图片来源；
 * - 抽屉密码客户端比对；
 * - flags 名称常量。
 */

/** 第三章登录失败次数 flag（供黑猫第 5 次提示；每次失败 +1，immediate 保存）。 */
export const LOGIN_FAIL_COUNT_FLAG = "loginFailCount";
/** BUG-416-07：首次成功登录时的快照（是否一次答对），用于“不是意外”成就与已登录免密。 */
export const BOOT_FIRST_TRY_FLAG = "bootFirstTry";
/** VSS 失败次数 flag 缺省键（内容可配置 vss.failCountFlag；供黑猫第 3 次提示）。 */
export const VSS_FAIL_COUNT_FLAG = "vssFailCount";

export const DEFAULT_LOGIN_FLAG = "chenLoggedIn";
export const DEFAULT_IOMEGA_FLAG = "sessionOpened";
export const DEFAULT_VSS_FLAG = "vssRestored";
export const DEFAULT_DIFF_FLAG = "filterDiffed";
export const DEFAULT_DRAWER_FLAG = "drawerOpened";
export const DEFAULT_PHOTO_COMPARE_FLAG = "photoCompared";
export const DEFAULT_MOUNT_IMAGE_FLAG = "imageMounted";

export const DEFAULT_MOUNT_DURATION_MS = 2000;
export const DEFAULT_PROGRAM_WRONG_TEXT = "未确认。";
export const DEFAULT_PROGRAM_SOLVED_TEXT = "已确认。";

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

// ---------- 自定义登录（第三章） ----------

/** 解析章节自定义登录配置；无固定用户名或提示文案时返回 null（沿用第一章登录界面）。 */
export function resolveChapterLogin(content: ChapterContent | null | undefined): ChapterLoginConfig | null {
  const login = content?.login;
  if (!login) return null;
  const fixedUsername = trimmed(login.fixedUsername);
  if (!fixedUsername) return null;
  return {
    ...login,
    fixedUsername,
    hintText: typeof login.hintText === "string" ? login.hintText : "",
    flag: trimmed(login.flag) || undefined,
  };
}

/** 自定义登录对应的系统账户：按固定用户名匹配；否则取首个配置了登录谜题的账户。 */
export function findLoginAccount(
  content: ChapterContent | null | undefined,
  login: ChapterLoginConfig | null | undefined,
): Account | null {
  const accounts = content?.accounts ?? [];
  if (!login) return null;
  const exact = accounts.find((account) => account.id === login.fixedUsername);
  if (exact) return exact;
  return accounts.find((account) => typeof account.loginPuzzleId === "string" && account.loginPuzzleId.length > 0) ?? null;
}

/** 读取数值型 flag（非法/缺失按 0 处理）。 */
export function getFlagCount(flags: Flags | undefined | null, key: string): number {
  const raw = key ? flags?.[key] : undefined;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return 0;
  return Math.floor(raw);
}

/** 计算累加 1 后的新计数（不修改入参）。 */
export function nextFlagCount(flags: Flags | undefined | null, key: string): number {
  return getFlagCount(flags, key) + 1;
}

/** 自定义登录对应的登录 flag 名（内容 login.flag 优先，缺省 chenLoggedIn）。 */
export function resolveChapterLoginFlag(login: ChapterLoginConfig | null | undefined): string {
  return trimmed(login?.flag) || DEFAULT_LOGIN_FLAG;
}

/**
 * BUG-416-07：第三章自定义登录是否已完成（已登录过则免密进入桌面）。
 * 任一项满足即视为已完成：登录 flag 为 true / 账户已解锁 / 账户登录谜题已解出。
 */
export function isCharacterLoginComplete(
  login: ChapterLoginConfig | null | undefined,
  account: Account | null | undefined,
  flags: Flags | undefined | null,
  unlockedAccounts?: readonly string[] | null,
  solvedPuzzles?: readonly string[] | null,
): boolean {
  if (!login || !account) return false;
  if (flags?.[resolveChapterLoginFlag(login)] === true) return true;
  if (Array.isArray(unlockedAccounts) && unlockedAccounts.includes(account.id)) return true;
  const puzzleId = trimmed(account.loginPuzzleId);
  if (puzzleId && Array.isArray(solvedPuzzles) && solvedPuzzles.includes(puzzleId)) return true;
  return false;
}

/** BUG-416-07：首次成功登录快照值（失败次数缺省/为 0 即一次答对）。 */
export function computeBootFirstTry(flags: Flags | undefined | null): boolean {
  return getFlagCount(flags, LOGIN_FAIL_COUNT_FLAG) === 0;
}

// ---------- chen_ws.img 挂载 ----------

export interface NormalizedMountImageConfig {
  enterChapterId: string;
  flag: string | null;
  durationMs: number;
  lines: string[];
}

/** 规范化挂载配置（enterChapterId 缺失视为无效；durationMs 缺省 2000ms；lines 缺省空）。 */
export function normalizeMountImageConfig(
  raw: MountImageConfig | null | undefined,
): NormalizedMountImageConfig | null {
  if (!raw) return null;
  const enterChapterId = trimmed(raw.enterChapterId);
  if (!enterChapterId) return null;
  const durationMs =
    typeof raw.durationMs === "number" && Number.isFinite(raw.durationMs) && raw.durationMs >= 0
      ? Math.floor(raw.durationMs)
      : DEFAULT_MOUNT_DURATION_MS;
  const lines = Array.isArray(raw.lines)
    ? raw.lines.filter((line): line is string => typeof line === "string")
    : [];
  return {
    enterChapterId,
    flag: trimmed(raw.flag) || null,
    durationMs,
    lines,
  };
}

/** 挂载进度百分比（0–100，整数；durationMs<=0 视为 100）。 */
export function mountImageProgress(elapsedMs: number, durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 100;
  const safeElapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const ratio = Math.min(1, safeElapsed / durationMs);
  return Math.floor(ratio * 100);
}

/** 当前已显示的挂载文本行数（至少显示第一行；结束后全部显示）。 */
export function mountVisibleLineCount(elapsedMs: number, durationMs: number, lineCount: number): number {
  const count = Number.isFinite(lineCount) ? Math.max(0, Math.floor(lineCount)) : 0;
  if (count === 0) return 0;
  if (!Number.isFinite(durationMs) || durationMs <= 0) return count;
  const safeElapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  if (safeElapsed >= durationMs) return count;
  const ratio = Math.min(1, safeElapsed / durationMs);
  return Math.max(1, Math.min(count, Math.floor(ratio * count) + 1));
}

// ---------- 程序 programId 分发（§13.2） ----------

const IMPLEMENTED_PROGRAMS = [
  "iomega",
  "vss",
  "diff-view",
  "image-compare",
  "drawer",
  "csv-table",
  "audit-log",
  "pdf-scan",
  "outlook",
  "scanpst",
  "audit-exe",
  "cat-exe",
] as const;
/** T-414：第三章全部 programId 均已实现，占位列表为空（保留结构兼容）。 */
const PLACEHOLDER_PROGRAMS = [] as const;

export type ImplementedProgramId = (typeof IMPLEMENTED_PROGRAMS)[number];
export type PlaceholderProgramId = (typeof PLACEHOLDER_PROGRAMS)[number];

export type ProgramOpenKind = "implemented" | "placeholder";

/** 解析第三章程序 programId 的分发类型；未知/其它章节程序返回 null。 */
export function resolveChapter3Program(programId: string | undefined | null): ProgramOpenKind | null {
  const id = trimmed(programId);
  if (!id) return null;
  if ((IMPLEMENTED_PROGRAMS as readonly string[]).includes(id)) return "implemented";
  if ((PLACEHOLDER_PROGRAMS as readonly string[]).includes(id)) return "placeholder";
  return null;
}

export function isImplementedProgram(programId: string | undefined | null): programId is ImplementedProgramId {
  return resolveChapter3Program(programId) === "implemented";
}

export function isPlaceholderProgram(programId: string | undefined | null): programId is PlaceholderProgramId {
  return resolveChapter3Program(programId) === "placeholder";
}

/** 程序窗口标题：优先取内容配置（Iomega/VSS windowTitle、扫描件/Outlook title），其次文件名。 */
export function resolveProgramWindowTitle(
  content: ChapterContent | null | undefined,
  file: Pick<GameFile, "name" | "programId"> | null | undefined,
): string {
  if (!file) return "";
  if (file.programId === "iomega") return trimmed(content?.iomega?.windowTitle) || file.name;
  if (file.programId === "vss") return trimmed(content?.vss?.windowTitle) || file.name;
  if (file.programId === "pdf-scan") return trimmed(content?.signature?.title) || file.name;
  if (file.programId === "outlook") return trimmed(content?.outlook?.title) || file.name;
  if (file.programId === "audit-exe") return trimmed(content?.auditExe?.title) || file.name;
  if (file.programId === "cat-exe") return file.name;
  return file.name;
}

/** 在当前账户可见文件中查找某 programId（或文件 id）对应的程序文件。 */
export function findVisibleProgramFile(
  content: ChapterContent,
  accountId: string,
  flags: Flags | undefined | null,
  programIdOrFileId: string,
): GameFile | null {
  const target = trimmed(programIdOrFileId);
  if (!target) return null;
  const files = getAccountFiles(content, accountId, flags);
  return files.find((file) => file.programId === target) ?? files.find((file) => file.id === target) ?? null;
}

// ---------- 源码对比（diff-view） ----------

export type SourceDiffKind = "same" | "removed" | "added";

export interface SourceDiffCell {
  text: string;
  kind: SourceDiffKind;
}

/** 左右并排 diff 的一行：左侧（旧版本）/ 右侧（新版本），缺失侧为 null。 */
export interface SourceDiffRow {
  left: SourceDiffCell | null;
  right: SourceDiffCell | null;
}

/** 按行 LCS 计算左右并排 diff：相同行标 same，仅左侧为 removed（−），仅右侧为 added（+）。 */
export function computeDiffRows(leftText: string | undefined | null, rightText: string | undefined | null): SourceDiffRow[] {
  const a = toCodeLines(leftText ?? "");
  const b = toCodeLines(rightText ?? "");
  const n = a.length;
  const m = b.length;
  if (n === 0 && m === 0) return [];
  // dp[i][j] = a[i:] 与 b[j:] 的最长公共子序列长度
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      const row = dp[i] as number[];
      dp[i]![j] = a[i] === b[j] ? (dp[i + 1]![j + 1] as number) + 1 : Math.max(dp[i + 1]![j] as number, row[j + 1] as number);
    }
  }
  type Op = { type: "same"; text: string } | { type: "del"; text: string } | { type: "ins"; text: string };
  const ops: Op[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: "same", text: a[i] as string });
      i += 1;
      j += 1;
    } else if ((dp[i + 1]![j] as number) >= (dp[i]![j + 1] as number)) {
      ops.push({ type: "del", text: a[i] as string });
      i += 1;
    } else {
      ops.push({ type: "ins", text: b[j] as string });
      j += 1;
    }
  }
  while (i < n) {
    ops.push({ type: "del", text: a[i] as string });
    i += 1;
  }
  while (j < m) {
    ops.push({ type: "ins", text: b[j] as string });
    j += 1;
  }

  const rows: SourceDiffRow[] = [];
  let pendingDel: string[] = [];
  let pendingIns: string[] = [];
  const flush = (): void => {
    const pairs = Math.max(pendingDel.length, pendingIns.length);
    for (let k = 0; k < pairs; k += 1) {
      const del = pendingDel[k];
      const ins = pendingIns[k];
      rows.push({
        left: del !== undefined ? { text: del, kind: "removed" } : null,
        right: ins !== undefined ? { text: ins, kind: "added" } : null,
      });
    }
    pendingDel = [];
    pendingIns = [];
  };
  for (const op of ops) {
    if (op.type === "del") {
      pendingDel.push(op.text);
    } else if (op.type === "ins") {
      pendingIns.push(op.text);
    } else {
      flush();
      rows.push({ left: { text: op.text, kind: "same" }, right: { text: op.text, kind: "same" } });
    }
  }
  flush();
  return rows;
}

export type SourceLineClass = "add" | "del" | "hunk" | "context";

/** 按 unified diff 前缀分类单行（+ 新增 / - 删除 / @@ 段头 / 其余普通）。 */
export function classifySourceLine(line: string): SourceLineClass {
  if (line.startsWith("+")) return "add";
  if (line.startsWith("-")) return "del";
  if (line.startsWith("@@")) return "hunk";
  return "context";
}

// ---------- 合影对照（image-compare） ----------

/** 合影对照是否可用：requireChapterFlag 缺省则可用；否则要求该章节已存在且对应 flag 为 true。 */
export function isPhotoCompareAvailable(
  config: PhotoCompareConfig | null | undefined,
  state: PlayerState | null | undefined,
): boolean {
  if (!config) return false;
  const req = config.requireChapterFlag;
  const chapterId = trimmed(req?.chapterId);
  const flag = trimmed(req?.flag);
  if (!chapterId || !flag) return true;
  const chapter = state?.chapters?.[chapterId];
  if (!chapter) return false;
  return chapter.flags?.[flag] === true;
}

/** 对照用第一章图片地址：otherFileId 为绝对路径/URL 时直接使用，否则按内容素材路径拼出。 */
export function resolvePhotoCompareOtherSrc(config: PhotoCompareConfig | null | undefined): string | null {
  const explicit = trimmed(config?.otherSrc);
  if (explicit) return explicit;
  const fileId = trimmed(config?.otherFileId);
  if (!fileId) return null;
  if (fileId.startsWith("/") || fileId.startsWith("http://") || fileId.startsWith("https://")) return fileId;
  const chapterId = trimmed(config?.otherChapterId);
  if (!chapterId) return null;
  return `/content-assets/${chapterId}/${fileId}`;
}

// ---------- 抽屉（drawer，客户端比对） ----------

/** 抽屉密码客户端比对（去首尾空白后与 content.drawer.code 完全一致；配置缺失返回 false）。 */
export function isDrawerCodeMatch(config: DrawerConfig | null | undefined, input: string): boolean {
  const code = trimmed(config?.code);
  if (!code) return false;
  return input.trim() === code;
}

// ---------- VSS 状态文案 ----------

/** VSS 签出状态文本：`已签出（{who}，{at}），未签入`。 */
export function formatVssCheckoutStatus(config: VssConfig | null | undefined): string {
  const who = trimmed(config?.checkedOutBy);
  const at = trimmed(config?.checkedOutAt);
  if (who && at) return `已签出（${who}，${at}），未签入`;
  if (who) return `已签出（${who}），未签入`;
  return "已签出，未签入";
}

/** 某 flag 是否已置为 true（已解出/已完成状态）。 */
export function isFlagSolved(flags: Flags | undefined | null, flag: string | null | undefined): boolean {
  const key = trimmed(flag);
  return key.length > 0 && flags?.[key] === true;
}

/** 读取合成后的“差异行分类”：给纯文本 diff 行返回 class 名（供 UI 复用）。 */
export function sourceDiffCellClass(kind: SourceDiffKind): string {
  return kind === "removed" ? "is-del" : kind === "added" ? "is-add" : "is-same";
}

/** 程序错误提示文本回退（文案来自内容配置）。 */
export function programWrongText(wrongText: string | undefined | null): string {
  return trimmed(wrongText) || DEFAULT_PROGRAM_WRONG_TEXT;
}

/** 摘要：VSS 恢复后的条目展示名（优先 diff.leftLabel，其次 fileName + 版本标注）。 */
export function resolveVssRestoredLabel(content: ChapterContent | null | undefined): string {
  const diff: DiffConfig | undefined = content?.diff;
  const leftLabel = trimmed(diff?.leftLabel);
  if (leftLabel) return leftLabel;
  const fileName = trimmed(content?.vss?.fileName) || "文件";
  return `${fileName}（已恢复）`;
}
