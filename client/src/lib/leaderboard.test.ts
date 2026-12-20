import { describe, expect, it } from "vitest";
import type { LeaderboardRow, Leaderboards } from "../api/types";
import {
  LEADERBOARD_EMPTY_TEXT,
  LEADERBOARD_TABS,
  formatLeaderboardMetric,
  formatLeaderboardSecondary,
  getLeaderboardRows,
  isSelfRow,
  markSelfRows,
} from "./leaderboard";

function makeRow(partial: Partial<LeaderboardRow> = {}): LeaderboardRow {
  return {
    rank: 1,
    username: "Alice",
    totalTimeMs: 12 * 60 * 1000 + 5000,
    wrongAttempts: 2,
    hintsUsed: 1,
    achievementScore: 95,
    title: "独立思考",
    ...partial,
  };
}

const boards: Leaderboards = {
  time: [makeRow({ rank: 1, username: "Alice" }), makeRow({ rank: 2, username: "Bob", totalTimeMs: 30 * 60 * 1000 })],
  achievement: [makeRow({ rank: 1, username: "Bob", achievementScore: 100, title: "零失误" })],
  mistakes: [makeRow({ rank: 1, username: "Alice", wrongAttempts: 0, hintsUsed: 0 })],
};

describe("排行榜页签与数据取值", () => {
  it("三榜页签配置：用时榜/成就榜/错误榜，空榜提示“还没有人上榜”", () => {
    expect(LEADERBOARD_TABS.map((tab) => tab.id)).toEqual(["time", "achievement", "mistakes"]);
    expect(LEADERBOARD_TABS.map((tab) => tab.label)).toEqual(["用时榜", "成就榜", "错误榜"]);
    for (const tab of LEADERBOARD_TABS) {
      expect(tab.emptyText).toBe(LEADERBOARD_EMPTY_TEXT);
      expect(tab.emptyText).toBe("还没有人上榜");
    }
  });

  it("getLeaderboardRows 安全处理 null/缺失榜单", () => {
    expect(getLeaderboardRows(null, "time")).toEqual([]);
    expect(getLeaderboardRows(undefined, "achievement")).toEqual([]);
    expect(getLeaderboardRows(boards, "time")).toHaveLength(2);
    expect(getLeaderboardRows(boards, "achievement")).toHaveLength(1);
    expect(getLeaderboardRows(boards, "mistakes")).toHaveLength(1);
  });

  it("formatLeaderboardMetric 按页签格式化主成绩", () => {
    const row = makeRow();
    expect(formatLeaderboardMetric("time", row)).toBe("12:05");
    expect(formatLeaderboardMetric("achievement", row)).toBe("95 分 · 独立思考");
    expect(formatLeaderboardMetric("mistakes", row)).toBe("2 次错误 · 1 次提示");
  });

  it("formatLeaderboardMetric 时长 ≥1 小时显示 hh:mm:ss", () => {
    expect(formatLeaderboardMetric("time", makeRow({ totalTimeMs: 3_661_000 }))).toBe("01:01:01");
  });

  it("formatLeaderboardSecondary 提供辅助信息", () => {
    const row = makeRow();
    expect(formatLeaderboardSecondary("time", row)).toBe("95 分 · 独立思考");
    expect(formatLeaderboardSecondary("achievement", row)).toBe("用时 12:05");
    expect(formatLeaderboardSecondary("mistakes", row)).toBe("用时 12:05");
  });
});

describe("isSelfRow / markSelfRows（标出“我”）", () => {
  it("带 isMe 的服务端行（结算响应）以 isMe 为准", () => {
    expect(isSelfRow(makeRow({ isMe: true, username: "Other" }), "Alice")).toBe(true);
    expect(isSelfRow(makeRow({ isMe: false, username: "Alice" }), "Alice")).toBe(false);
  });

  it("公开榜无 isMe：按当前用户名精确匹配；匿名（无用户名）不高亮", () => {
    expect(isSelfRow(makeRow({ username: "Alice" }), "Alice")).toBe(true);
    expect(isSelfRow(makeRow({ username: "Alice" }), "  Alice  ")).toBe(true);
    expect(isSelfRow(makeRow({ username: "alice" }), "Alice")).toBe(false);
    expect(isSelfRow(makeRow({ username: "Alice" }), null)).toBe(false);
    expect(isSelfRow(makeRow({ username: "Alice" }), "")).toBe(false);
    expect(isSelfRow(makeRow({ username: "匿名玩家" }), "匿名玩家")).toBe(false);
  });

  it("markSelfRows 生成带 isMe 的视图行且不修改原数组", () => {
    const rows = [makeRow({ rank: 1, username: "Alice" }), makeRow({ rank: 2, username: "Bob" })];
    const marked = markSelfRows(rows, "Alice");
    expect(marked.map((r) => r.isMe)).toEqual([true, false]);
    expect(rows[0]?.isMe).toBeUndefined();
  });
});
