import { useState, type ReactElement } from "react";
import type { Leaderboards } from "../api/types";
import {
  LEADERBOARD_EMPTY_TEXT,
  LEADERBOARD_TABS,
  formatLeaderboardMetric,
  formatLeaderboardSecondary,
  getLeaderboardRows,
  isSelfRow,
  type LeaderboardTab,
} from "../lib/leaderboard";

interface LeaderboardBoardProps {
  leaderboards: Leaderboards | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  /** 公开榜无 isMe 时用于按用户名标出“我”；匿名玩家传 null。 */
  myUsername?: string | null;
  initialTab?: LeaderboardTab;
}

/** 三榜排行榜面板（用时榜 / 成就榜 / 错误榜；Top 50；标出“我”；空榜提示）。 */
export function LeaderboardBoard({
  leaderboards,
  loading = false,
  error = null,
  onRetry,
  myUsername = null,
  initialTab = "time",
}: LeaderboardBoardProps): ReactElement {
  const [tab, setTab] = useState<LeaderboardTab>(initialTab);
  const rows = getLeaderboardRows(leaderboards, tab);
  const currentTab = LEADERBOARD_TABS.find((item) => item.id === tab) ?? LEADERBOARD_TABS[0]!;

  return (
    <div className="xp-leaderboard">
      <div className="xp-leaderboard-tabs" role="tablist" aria-label="排行榜榜单">
        {LEADERBOARD_TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            id={`xp-lb-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls="xp-lb-panel"
            className={`xp-leaderboard-tab ${tab === item.id ? "is-active" : ""}`}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div
        id="xp-lb-panel"
        role="tabpanel"
        aria-labelledby={`xp-lb-tab-${tab}`}
        className="xp-leaderboard-panel"
      >
        {loading && (
          <div className="xp-leaderboard-status" role="status" aria-live="polite">
            正在加载排行榜…
          </div>
        )}
        {!loading && error && (
          <div className="xp-leaderboard-error" role="alert">
            <span>{error}</span>
            {onRetry && (
              <button type="button" className="xp-btn xp-btn-small" onClick={onRetry}>
                重试
              </button>
            )}
          </div>
        )}
        {!loading && !error && rows.length === 0 && (
          <div className="xp-leaderboard-empty">{currentTab.emptyText || LEADERBOARD_EMPTY_TEXT}</div>
        )}
        {!loading && !error && rows.length > 0 && (
          <div className="xp-leaderboard-table-wrap">
            <table className="xp-leaderboard-table">
              <thead>
                <tr>
                  <th scope="col">排名</th>
                  <th scope="col">玩家</th>
                  <th scope="col">{currentTab.metricLabel}</th>
                  <th scope="col">详情</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const self = isSelfRow(row, myUsername);
                  return (
                    <tr
                      key={`${row.rank}-${row.username}-${index}`}
                      className={self ? "xp-leaderboard-row is-me" : "xp-leaderboard-row"}
                    >
                      <td className="xp-leaderboard-rank">{row.rank}</td>
                      <td className="xp-leaderboard-name">
                        <span>{row.username}</span>
                        {self && <span className="xp-leaderboard-me-tag">我</span>}
                      </td>
                      <td className="xp-leaderboard-metric">{formatLeaderboardMetric(tab, row)}</td>
                      <td className="xp-leaderboard-secondary">{formatLeaderboardSecondary(tab, row)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
