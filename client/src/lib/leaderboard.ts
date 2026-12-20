import type { LeaderboardRow, Leaderboards } from "../api/types";
import { formatDuration } from "./activeTime";
import { ANONYMOUS_USERNAME } from "./auth";

/**
 * 排行榜展示纯逻辑（M3 契约 9.4.2）：
 * 三榜页签、成绩格式化、空榜文案、“我”高亮判定。
 */

export type LeaderboardTab = "time" | "achievement" | "mistakes";

export interface LeaderboardTabConfig {
  id: LeaderboardTab;
  label: string;
  /** 榜单空态文案 */
  emptyText: string;
  /** 成绩说明 */
  metricLabel: string;
}

export const LEADERBOARD_TABS: readonly LeaderboardTabConfig[] = [
  { id: "time", label: "用时榜", emptyText: "还没有人上榜", metricLabel: "总用时" },
  { id: "achievement", label: "成就榜", emptyText: "还没有人上榜", metricLabel: "成就值" },
  { id: "mistakes", label: "错误榜", emptyText: "还没有人上榜", metricLabel: "错误次数" },
];

export const LEADERBOARD_EMPTY_TEXT = "还没有人上榜";

export function getLeaderboardRows(
  leaderboards: Leaderboards | null | undefined,
  tab: LeaderboardTab,
): LeaderboardRow[] {
  const rows = leaderboards?.[tab];
  return Array.isArray(rows) ? rows : [];
}

/** 按页签格式化榜单成绩文案（排名/用户名之外的主成绩）。 */
export function formatLeaderboardMetric(tab: LeaderboardTab, row: LeaderboardRow): string {
  switch (tab) {
    case "time":
      return formatDuration(row.totalTimeMs);
    case "achievement":
      return `${row.achievementScore} 分 · ${row.title}`;
    case "mistakes":
      return `${row.wrongAttempts} 次错误 · ${row.hintsUsed} 次提示`;
    default:
      return "";
  }
}

/** 榜单次级信息（副标题/辅助列）。 */
export function formatLeaderboardSecondary(tab: LeaderboardTab, row: LeaderboardRow): string {
  switch (tab) {
    case "time":
      return `${row.achievementScore} 分 · ${row.title}`;
    case "achievement":
      return `用时 ${formatDuration(row.totalTimeMs)}`;
    case "mistakes":
      return `用时 ${formatDuration(row.totalTimeMs)}`;
    default:
      return "";
  }
}

/**
 * 判定某行是否为当前玩家“我”：
 * - 提交结算响应中带 isMe：以服务端标记为准；
 * - 公开榜（无 isMe）：按用户名匹配当前账号用户名（匿名玩家不猜测）。
 */
export function isSelfRow(row: LeaderboardRow, myUsername?: string | null): boolean {
  if (typeof row.isMe === "boolean") return row.isMe;
  const name = typeof myUsername === "string" ? myUsername.trim() : "";
  if (!name || name === ANONYMOUS_USERNAME) return false;
  return row.username === name;
}

/** 将公开榜行（无 isMe）标记为带 isMe 的视图行，便于统一渲染。 */
export function markSelfRows(rows: LeaderboardRow[], myUsername?: string | null): LeaderboardRow[] {
  return rows.map((row) => ({ ...row, isMe: isSelfRow(row, myUsername) }));
}
