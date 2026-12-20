import type { ChapterContent, Flags, GameFile, GhostEntryConfig } from "../api/types";

/**
 * 第二章 v1.2（§12.2）：工作文件夹阅读记录与判断型谜题 `pz2-ghost-entry` 纯逻辑。
 * - 阅读记录：打开工作文件夹下任意 `MM-DD.txt` 日志时记入 flags.workLogsRead（去重、纯函数）；
 * - 按钮显示条件：已读日期数 >= minReadCount 且 solvedFlag 未为 true；
 * - 日期选项固定来自该文件夹全部子文件（含被 showIf/hidden 隐藏的 10-13），按日期排序；
 * - 解出后记录玩家所选日期对应的文件名到 flags.ghostEntryFile（玩家输入派生，不硬编码答案），
 *   打开同名日志时在正文顶部显示 config.revealedText。
 * 本模块不包含任何答案或提示文案（文案全部来自章节内容）。
 */

export const WORK_LOGS_READ_FLAG = "workLogsRead";
export const GHOST_ENTRY_FILE_FLAG = "ghostEntryFile";

const WORK_LOG_NAME_RE = /^(\d{2}-\d{2})\.txt$/i;
const WORK_LOG_DATE_RE = /^\d{2}-\d{2}$/;
/** 存档内已读日期键的严格格式（与 agent 侧兼容口径一致：01-01 … 12-31）。 */
const WORK_LOG_READ_KEY_RE = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** 从日志文件名（如 `10-01.txt`）提取日期字符串；不匹配返回 null。 */
export function extractWorkLogDate(fileName: string | undefined | null): string | null {
  if (typeof fileName !== "string") return null;
  const match = WORK_LOG_NAME_RE.exec(fileName.trim());
  if (!match) return null;
  return match[1] ?? null;
}

/** 日期字符串对应的日志文件名（`<date>.txt`，由玩家所选日期派生）。 */
export function ghostEntryFileName(date: string): string {
  return `${date.trim()}.txt`;
}

/** 配置是否有效（驱动 UI，不硬编码任何文案/答案）。 */
export function isValidGhostEntryConfig(config: GhostEntryConfig | null | undefined): config is GhostEntryConfig {
  return Boolean(
    config &&
      typeof config.puzzleId === "string" &&
      config.puzzleId.trim().length > 0 &&
      typeof config.solvedFlag === "string" &&
      config.solvedFlag.trim().length > 0 &&
      typeof config.buttonLabel === "string" &&
      config.buttonLabel.trim().length > 0,
  );
}

/** 按文件夹 id 查找带 ghostEntry 配置的文件夹。 */
export function findGhostEntryFolderById(
  content: ChapterContent | null | undefined,
  folderId: string | null | undefined,
): GameFile | null {
  if (!content || !folderId) return null;
  const found = (content.files ?? []).find(
    (file) => file && file.id === folderId && file.type === "folder" && isValidGhostEntryConfig(file.ghostEntry),
  );
  return found ?? null;
}

/** 查找内容中第一个带 ghostEntry 配置的文件夹。 */
export function findGhostEntryFolder(content: ChapterContent | null | undefined): GameFile | null {
  if (!content) return null;
  const found = (content.files ?? []).find(
    (file) => file && file.type === "folder" && isValidGhostEntryConfig(file.ghostEntry),
  );
  return found ?? null;
}

/**
 * 查找某个被打开文件所属的 ghostEntry 文件夹：
 * 优先按 parentId 匹配；若文件缺少 parentId（或来自动态副本），回退为“同名子文件属于某 ghostEntry 文件夹”。
 */
export function findGhostEntryFolderForFile(
  content: ChapterContent | null | undefined,
  file: Pick<GameFile, "parentId" | "name"> | null | undefined,
): GameFile | null {
  if (!content || !file) return null;
  const files = content.files ?? [];
  if (typeof file.parentId === "string" && file.parentId.length > 0) {
    const parent = files.find((item) => item && item.id === file.parentId && item.type === "folder");
    // 明确属于某个已知文件夹：只认该文件夹的 ghostEntry 配置（不跨文件夹按同名误判）
    if (parent) return isValidGhostEntryConfig(parent.ghostEntry) ? parent : null;
  }
  // parentId 缺失或在 content 中找不到（如动态副本）：按同名子文件回退
  if (typeof file.name === "string" && file.name.length > 0) {
    for (const folder of files) {
      if (!folder || folder.type !== "folder" || !isValidGhostEntryConfig(folder.ghostEntry)) continue;
      if (files.some((item) => item && item.parentId === folder.id && item.name === file.name)) return folder;
    }
  }
  return null;
}

/** 收集文件夹下全部日志文件（来自原始 content.files，包含 showIf/hidden 隐藏的日志，如 10-13）。 */
export function collectWorkLogFiles(
  content: ChapterContent | null | undefined,
  folderId: string | null | undefined,
): GameFile[] {
  if (!content || !folderId) return [];
  return (content.files ?? [])
    .filter(
      (file) =>
        Boolean(file) &&
        file.parentId === folderId &&
        file.type !== "folder" &&
        extractWorkLogDate(file.name) !== null,
    )
    .slice()
    .sort((a, b) => {
      const da = extractWorkLogDate(a.name) ?? "";
      const db = extractWorkLogDate(b.name) ?? "";
      if (da !== db) return da < db ? -1 : 1;
      return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
    });
}

/** 日期选项：该文件夹全部子日志的日期（去重、按日期排序，含隐藏日志）。 */
export function getWorkLogDateOptions(
  content: ChapterContent | null | undefined,
  folderId: string | null | undefined,
): string[] {
  const dates: string[] = [];
  const seen = new Set<string>();
  for (const file of collectWorkLogFiles(content, folderId)) {
    const date = extractWorkLogDate(file.name);
    if (!date || seen.has(date)) continue;
    seen.add(date);
    dates.push(date);
  }
  return dates;
}

/** 规范化已读日期键：去空白、去掉 `.txt` 后缀、校验 MM-DD；非法返回 null。 */
function normalizeWorkLogReadKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let key = raw.trim();
  if (key.toLowerCase().endsWith(".txt")) key = key.slice(0, -4);
  return WORK_LOG_READ_KEY_RE.test(key) ? key : null;
}

/** 兼容旧存档中已读标记的真值形式（与 agent 侧口径一致）。 */
function isTruthyReadMark(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === "number") return Number.isFinite(value) && value > 0;
  if (typeof value === "string") return value.length > 0 && value !== "false" && value !== "0";
  return false;
}

/**
 * 读取 flags.workLogsRead 中有效的已读日期集合（容忍缺失/非法值）。
 * BUG-416-06：同时支持对象 `{"10-01": true}` 与数组 `["10-01", "10-01.txt", ...]`（去重、忽略非法项）。
 */
export function getWorkLogsRead(flags: Flags | undefined | null): Record<string, true> {
  const out: Record<string, true> = {};
  const raw = flags?.[WORK_LOGS_READ_FLAG];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const key = normalizeWorkLogReadKey(item);
      if (key) out[key] = true;
    }
    return out;
  }
  if (!raw || typeof raw !== "object") return out;
  for (const [rawKey, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isTruthyReadMark(value)) continue;
    const key = normalizeWorkLogReadKey(rawKey);
    if (key) out[key] = true;
  }
  return out;
}

/**
 * 返回记录某个日期已读后的新 workLogsRead 对象；已记录过（或日期非法）返回 null。
 * 不修改传入的 flags / 原对象。
 */
export function withWorkLogRead(flags: Flags | undefined | null, date: string): Record<string, true> | null {
  const normalized = typeof date === "string" ? date.trim() : "";
  if (!WORK_LOG_DATE_RE.test(normalized)) return null;
  const existing = getWorkLogsRead(flags);
  if (existing[normalized] === true) return null;
  const next = { ...existing, [normalized]: true as const };
  const sorted: Record<string, true> = {};
  for (const key of Object.keys(next).sort()) {
    if (next[key] === true) sorted[key] = true;
  }
  return sorted;
}

/** 已读份数：workLogsRead 中属于工作文件夹日期选项的数量。 */
export function countWorkLogsRead(
  flags: Flags | undefined | null,
  dateOptions: readonly string[],
): number {
  const read = getWorkLogsRead(flags);
  let count = 0;
  for (const date of dateOptions) {
    if (read[date] === true) count += 1;
  }
  return count;
}

/** 打开日志文件时应记录的日期：仅当文件属于带 ghostEntry 的文件夹且是日志文件时返回。 */
export function getOpenedWorkLogDate(
  content: ChapterContent | null | undefined,
  file: Pick<GameFile, "parentId" | "name"> | null | undefined,
): string | null {
  if (!content || !file) return null;
  const folder = findGhostEntryFolderForFile(content, file);
  if (!folder) return null;
  return extractWorkLogDate(file.name);
}

/** 【buttonLabel】按钮显示条件：配置有效、未解出、已读日期数 >= minReadCount。 */
export function isGhostEntryButtonVisible(
  config: GhostEntryConfig | null | undefined,
  flags: Flags | undefined | null,
  readCount: number,
): boolean {
  if (!isValidGhostEntryConfig(config)) return false;
  if (flags?.[config.solvedFlag] === true) return false;
  const min =
    typeof config.minReadCount === "number" && Number.isFinite(config.minReadCount)
      ? Math.max(0, Math.floor(config.minReadCount))
      : Number.POSITIVE_INFINITY;
  return readCount >= min;
}

/** 解出后写入的 flags 片段：solvedFlag + 玩家所选日期对应的文件名。 */
export function ghostSolvedFlags(config: GhostEntryConfig, date: string): Record<string, unknown> {
  return {
    [config.solvedFlag]: true,
    [GHOST_ENTRY_FILE_FLAG]: ghostEntryFileName(date),
  };
}

/** 灰字显示条件：已解出，且当前文件正是玩家所选日期对应的日志文件。 */
export function isGhostEntryRevealed(
  config: GhostEntryConfig | null | undefined,
  flags: Flags | undefined | null,
  fileName: string | undefined | null,
): boolean {
  if (!isValidGhostEntryConfig(config)) return false;
  if (flags?.[config.solvedFlag] !== true) return false;
  const recorded = flags?.[GHOST_ENTRY_FILE_FLAG];
  if (typeof recorded !== "string" || recorded.trim().length === 0) return false;
  return typeof fileName === "string" && recorded === fileName;
}

/** 打开文件时正文顶部应显示的灰字；不满足显示条件返回 null。 */
export function getGhostRevealText(
  content: ChapterContent | null | undefined,
  file: Pick<GameFile, "parentId" | "name"> | null | undefined,
  flags: Flags | undefined | null,
): string | null {
  if (!content || !file) return null;
  const folder = findGhostEntryFolderForFile(content, file);
  const config = folder?.ghostEntry;
  if (!isValidGhostEntryConfig(config)) return null;
  if (!isGhostEntryRevealed(config, flags, file.name)) return null;
  return typeof config.revealedText === "string" && config.revealedText.length > 0 ? config.revealedText : null;
}

/** 在可见文件列表中按日期查找该文件夹下的日志（用于解出后“若当前可见则直接打开”）。 */
export function findVisibleWorkLogFile(
  files: readonly GameFile[],
  folderId: string | null | undefined,
  date: string,
): GameFile | null {
  if (!folderId) return null;
  const targetDate = typeof date === "string" ? date.trim() : "";
  if (!WORK_LOG_DATE_RE.test(targetDate)) return null;
  return files.find((file) => file && file.parentId === folderId && extractWorkLogDate(file.name) === targetDate) ?? null;
}
