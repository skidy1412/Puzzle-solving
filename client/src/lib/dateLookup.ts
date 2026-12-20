import type { DateLookupConfig, GameFile } from "../api/types";

/**
 * M2 v0.3（10.2/10.3）：工作文件夹「按日期打开」纯逻辑。
 * - 先匹配当前文件夹中可见的子文件（输入 ↔ 文件名，大小写不敏感）；
 * - 没有匹配时才直接调用后端 validatePuzzle 校验（不经过 gameStore.validate：
 *   失败不计 wrongAttempts、不写 solvedPuzzles/flags）；
 * - 校验成功由调用方写 successFlag 并打开新出现的文件。
 * 本模块不包含任何答案或提示文案（文案全部来自章节内容）。
 */

/** 规范化输入：去首尾空白。 */
export function normalizeDateLookupInput(raw: string): string {
  return typeof raw === "string" ? raw.trim() : "";
}

function normalizeExtension(extension: string | undefined): string {
  const trimmed = typeof extension === "string" ? extension.trim().toLowerCase() : "";
  if (!trimmed) return "";
  return trimmed.startsWith(".") ? trimmed : `.${trimmed}`;
}

/**
 * 在当前文件夹的可见子文件中按输入匹配：
 * - 文件名等于「输入 + extension」（大小写不敏感）；
 * - 或输入本身已带扩展名（文件名等于输入）。
 */
export function findDateLookupFile(
  files: readonly GameFile[],
  input: string,
  extension: string | undefined,
): GameFile | null {
  const normalized = normalizeDateLookupInput(input);
  if (!normalized) return null;
  const lower = normalized.toLowerCase();
  const ext = normalizeExtension(extension);
  for (const file of files) {
    if (!file || typeof file.name !== "string") continue;
    const name = file.name.trim().toLowerCase();
    if (name === lower) return file;
    if (ext && name === `${lower}${ext}`) return file;
  }
  return null;
}

export type DateLookupTarget =
  | { kind: "empty" }
  | { kind: "open"; file: GameFile }
  | { kind: "validate"; input: string };

/** 决定一次提交是直接打开现有文件、走校验，还是忽略空输入。 */
export function resolveDateLookupTarget(
  visibleFiles: readonly GameFile[],
  rawInput: string,
  extension: string | undefined,
): DateLookupTarget {
  const input = normalizeDateLookupInput(rawInput);
  if (!input) return { kind: "empty" };
  const file = findDateLookupFile(visibleFiles, input, extension);
  if (file) return { kind: "open", file };
  return { kind: "validate", input };
}

export interface DateLookupValidateResponse {
  success: boolean;
  /** BUG-306-04：校验在途期间切章/重置，响应已过期。 */
  stale?: boolean;
  /** BUG-306-04：未过期的请求异常（网络错误）。 */
  requestError?: boolean;
}

export interface DateLookupDeps {
  /** 当前文件夹的可见子文件（用于直接匹配）。 */
  visibleFiles: readonly GameFile[];
  /** 原始输入。 */
  input: string;
  config: DateLookupConfig;
  /** 直接调用后端校验（store.validateDateLookup 的薄包装）；抛错视为网络错误。 */
  validate: (puzzleId: string, input: string) => Promise<DateLookupValidateResponse>;
  /** 校验成功后回调：调用方写 successFlag 并返回新出现的文件（找不到则 null）。 */
  onSolved: () => GameFile | null;
  /** 可选的过期判定（组件卸载/切章/重置）；返回 true 时静默丢弃，不调用 onSolved。 */
  isStale?: () => boolean;
}

export type DateLookupResult =
  | { kind: "empty" }
  | { kind: "opened"; file: GameFile }
  | { kind: "solved"; file: GameFile | null }
  | { kind: "not_found"; message: string }
  | { kind: "network" }
  /** BUG-306-04：在途期间切章/重置/卸载，结果已静默丢弃。 */
  | { kind: "stale" };

export const DATE_LOOKUP_NETWORK_TEXT = "无法连接服务器，请稍后重试。";
export const DATE_LOOKUP_DEFAULT_NOT_FOUND = "没有找到这一天的日志。";
export const DATE_LOOKUP_OPEN_LABEL = "打开";

/**
 * 执行一次「按日期打开」提交：
 * - 空输入 → empty；
 * - 命中现有可见文件 → opened（不调用 validate）；
 * - 否则调用 validate：成功 → onSolved()；失败 → not_found（文案取 config.notFoundText）；
 * - validate 抛错 → network（可重试，不判错）；
 * - 响应标记 stale 或 isStale() 为真（切章/重置/卸载）→ stale（静默丢弃，不调用 onSolved）。
 */
export async function submitDateLookup(deps: DateLookupDeps): Promise<DateLookupResult> {
  const { visibleFiles, input, config, validate, onSolved, isStale } = deps;
  const target = resolveDateLookupTarget(visibleFiles, input, config.extension);
  if (target.kind === "empty") return { kind: "empty" };
  if (target.kind === "open") {
    if (isStale?.() === true) return { kind: "stale" };
    return { kind: "opened", file: target.file };
  }
  let response: DateLookupValidateResponse;
  try {
    response = await validate(config.puzzleId, target.input);
  } catch {
    if (isStale?.() === true) return { kind: "stale" };
    return { kind: "network" };
  }
  if (isStale?.() === true || response?.stale === true) return { kind: "stale" };
  if (response?.requestError === true) return { kind: "network" };
  if (response?.success !== true) {
    const message =
      typeof config.notFoundText === "string" && config.notFoundText.trim().length > 0
        ? config.notFoundText
        : DATE_LOOKUP_DEFAULT_NOT_FOUND;
    return { kind: "not_found", message };
  }
  const file = onSolved();
  return { kind: "solved", file: file ?? null };
}
