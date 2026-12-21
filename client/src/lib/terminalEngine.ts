/**
 * 终端 shell 命令解析（纯前端模拟，不执行任何真实命令）。
 */

export type ShellParseResult =
  | { type: "empty" }
  | { type: "help" }
  | { type: "clear" }
  | { type: "mysql"; username: string }
  | { type: "unknown"; raw: string };

export const SHELL_HELP_LINES: string[] = [
  "可用命令：",
  "  help                  显示本帮助",
  "  cls / clear           清屏",
  "  mysql -u <用户> -p    连接本机 MySQL 数据库",
];

export function parseShellCommand(input: string): ShellParseResult {
  const raw = input.trim();
  if (!raw) return { type: "empty" };
  const lower = raw.toLowerCase();
  if (lower === "help") return { type: "help" };
  if (lower === "cls" || lower === "clear") return { type: "clear" };

  // mysql -u <用户> -p（允许用户名为空，后续进入密码流程时统一按 Access denied 处理）
  const mysqlMatch = /^mysql\s+-u\s*(\S*)\s+-p$/i.exec(raw);
  if (mysqlMatch) {
    return { type: "mysql", username: mysqlMatch[1] ?? "" };
  }
  return { type: "unknown", raw };
}

export function mysqlAccessDenied(username: string): string {
  return `ERROR 1045 (28000): Access denied for user '${username}'@'localhost' (using password: YES)`;
}

export function unknownCommandMessage(raw: string): string {
  return `'${raw}' 不是内部或外部命令，也不是可运行的程序`;
}

export type HistoryDirection = "up" | "down";

export interface HistoryNavigationResult {
  /** 新的历史下标（null 表示回到当前输入） */
  historyIndex: number | null;
  /** 需要填入输入框的文本；null 表示保持当前输入不变 */
  input: string | null;
}

/**
 * 终端历史命令导航（键盘 ↑/↓ 与触屏历史按钮共用纯逻辑）：
 * - up：无历史时不变；未在浏览时跳到最新一条；否则上移一条（到顶后停住）；
 * - down：未在浏览时不变；越过最新一条时清空输入并回到当前输入。
 */
export function navigateHistory(
  history: readonly string[],
  historyIndex: number | null,
  direction: HistoryDirection,
): HistoryNavigationResult {
  if (direction === "up") {
    if (history.length === 0) return { historyIndex, input: null };
    const nextIndex = historyIndex === null ? history.length - 1 : Math.max(0, historyIndex - 1);
    return { historyIndex: nextIndex, input: history[nextIndex] ?? "" };
  }
  if (historyIndex === null) return { historyIndex: null, input: null };
  const nextIndex = historyIndex + 1;
  if (nextIndex >= history.length) return { historyIndex: null, input: "" };
  return { historyIndex: nextIndex, input: history[nextIndex] ?? "" };
}
