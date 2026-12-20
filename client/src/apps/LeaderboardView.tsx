import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import * as api from "../api/client";
import { ApiError } from "../api/client";
import type { Leaderboards } from "../api/types";
import { LeaderboardBoard } from "../components/LeaderboardBoard";
import { AchievementBadges, ChapterSettlementTable, SettlementStats } from "../components/SettlementParts";
import { resolveDisplayUsername } from "../lib/auth";
import { sortChapters } from "../lib/chapters";
import {
  areAllChaptersCleared,
  buildLocalFullSettlement,
  isChapterCleared,
} from "../lib/settlement";
import { useGameStore } from "../state/gameStore";

interface LeaderboardViewProps {
  onClose: () => void;
}

function normalizeLeaderboards(raw: Leaderboards | null | undefined): Leaderboards {
  return {
    time: Array.isArray(raw?.time) ? raw.time : [],
    achievement: Array.isArray(raw?.achievement) ? raw.achievement : [],
    mistakes: Array.isArray(raw?.mistakes) ? raw.mistakes : [],
  };
}

/**
 * M3（9.3.2）：开始菜单“结算与排行榜”内容（在桌面模态中展示）。
 * - 公共三榜（GET /api/leaderboards）：加载中/错误重试/刷新；
 * - 当前玩家有已通关章节时：按当前 state 重算章节结算与全程汇总；
 * - 全部通关且已注册账号：提供【更新我的成绩】（POST settlement 并刷新榜单）；
 * - 匿名玩家提示“注册账号后才会进入排行榜”。
 */
export function LeaderboardView({ onClose }: LeaderboardViewProps): ReactElement {
  const chapters = useGameStore((s) => s.chapters);
  const state = useGameStore((s) => s.state);
  const player = useGameStore((s) => s.player);

  const [boards, setBoards] = useState<Leaderboards | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitNotice, setSubmitNotice] = useState<string | null>(null);
  const requestSeq = useRef(0);

  const loadBoards = useCallback(async (): Promise<void> => {
    const seq = ++requestSeq.current;
    setLoading(true);
    setError(null);
    try {
      const res = await api.getLeaderboards();
      if (seq !== requestSeq.current) return;
      setBoards(normalizeLeaderboards(res?.leaderboards));
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(
        err instanceof ApiError && (err.status === 0 || err.code === "NETWORK_ERROR")
          ? "无法连接服务器，请检查网络后重试。"
          : "加载排行榜失败，请稍后重试。",
      );
    } finally {
      if (seq === requestSeq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBoards();
    return () => {
      requestSeq.current += 1;
    };
  }, [loadBoards]);

  const registered = typeof player?.username === "string" && player.username.trim().length > 0;
  const displayName = resolveDisplayUsername(player?.username);
  const sortedChapters = useMemo(() => sortChapters(chapters), [chapters]);
  const clearedCount = useMemo(
    () => sortedChapters.filter((item) => isChapterCleared(state?.chapters[item.id])).length,
    [sortedChapters, state],
  );
  const allCleared = areAllChaptersCleared(chapters, state);
  const localFull = useMemo(
    () => (state ? buildLocalFullSettlement(chapters, state, displayName) : null),
    [chapters, state, displayName],
  );
  const hasCleared = clearedCount > 0;

  const handleSubmit = async (): Promise<void> => {
    if (!player || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    setSubmitNotice(null);
    try {
      const res = await api.submitSettlement(player.playerId, player.token);
      if (res?.leaderboards) setBoards(normalizeLeaderboards(res.leaderboards));
      setSubmitNotice("成绩已更新到排行榜。");
    } catch (err) {
      if (err instanceof ApiError && err.code === "ACCOUNT_REQUIRED") {
        setSubmitError("当前为匿名玩家，注册账号后才会进入排行榜。");
      } else if (err instanceof ApiError && err.code === "NOT_ALL_CLEARED") {
        setSubmitError("尚未完成全部章节，暂时无法提交成绩。");
      } else {
        setSubmitError("提交成绩失败，请检查网络后重试。");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="xp-leaderboard-view">
      {hasCleared && localFull && (
        <section className="xp-settlement-section xp-leaderboard-personal" aria-label="个人结算">
          <div className="xp-leaderboard-section-head">
            <h3 className="xp-settlement-section-title">
              个人结算（已通关 {clearedCount} / {sortedChapters.length} 章）
            </h3>
            {allCleared && registered && (
              <button
                type="button"
                className="xp-btn xp-btn-primary xp-btn-small"
                disabled={submitting}
                onClick={() => void handleSubmit()}
              >
                {submitting ? "提交中…" : "更新我的成绩"}
              </button>
            )}
          </div>

          <div className="xp-settlement-username">
            玩家：<strong>{displayName}</strong>
            {!registered && <span className="xp-leaderboard-anon-tag">匿名玩家</span>}
          </div>

          <SettlementStats
            activeTimeMs={localFull.totalTimeMs}
            wrongAttempts={localFull.wrongAttempts}
            hintsUsed={localFull.hintsUsed}
            achievementScore={localFull.achievementScore}
            title={localFull.title}
          />

          <AchievementBadges achievements={localFull.achievements} />
          <ChapterSettlementTable chapters={localFull.chapters} />

          {submitError && (
            <div className="xp-leaderboard-error" role="alert">
              {submitError}
            </div>
          )}
          {submitNotice && (
            <div className="xp-leaderboard-notice" role="status" aria-live="polite">
              {submitNotice}
            </div>
          )}
          {allCleared && !registered && (
            <p className="xp-settlement-note" role="note">
              当前为匿名玩家，注册账号后才会进入排行榜。可从开始菜单「切换账号 / 退出登录」重新注册。
            </p>
          )}
        </section>
      )}

      <section className="xp-leaderboard-section" aria-label="排行榜">
        <div className="xp-leaderboard-section-head">
          <h3 className="xp-leaderboard-title">排行榜 Top 50</h3>
          <button
            type="button"
            className="xp-btn xp-btn-small"
            disabled={loading}
            onClick={() => void loadBoards()}
          >
            {loading ? "刷新中…" : "刷新"}
          </button>
        </div>
        {!allCleared && (
          <p className="xp-settlement-hint">
            完成全部章节并发送线索邮件后，可在此提交成绩进入排行榜。
          </p>
        )}
        <LeaderboardBoard
          leaderboards={boards}
          loading={loading}
          error={error}
          onRetry={() => void loadBoards()}
          myUsername={registered ? displayName : null}
        />
      </section>

      <div className="xp-modal-actions">
        <button type="button" className="xp-btn" onClick={onClose}>
          关闭
        </button>
      </div>
    </div>
  );
}
