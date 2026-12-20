import type { ReactElement } from "react";
import { LeaderboardBoard } from "../components/LeaderboardBoard";
import { Modal } from "../components/Modal";
import { AchievementBadges, ChapterSettlementTable, SettlementStats } from "../components/SettlementParts";
import { useSettlementStore } from "../state/settlementStore";

/**
 * M3（9.3.2）：通关总结算模态（普通 Modal 层，z-index 1000）。
 * - 提交成功：展示个人全程汇总 + 章节明细 + 三榜排行榜（标出“我”）；
 * - 403 ACCOUNT_REQUIRED（匿名玩家）：仍展示本地个人总结算，排行榜区提示注册并展示公开榜；
 * - 提交失败：显示错误与【重试】/【稍后再说】，不阻塞游戏。
 */
export function FinalSettlementOverlay(): ReactElement | null {
  const finalOpen = useSettlementStore((s) => s.finalOpen);
  const finalStatus = useSettlementStore((s) => s.finalStatus);
  const finalError = useSettlementStore((s) => s.finalError);
  const finalView = useSettlementStore((s) => s.finalView);
  const finalAccountRequired = useSettlementStore((s) => s.finalAccountRequired);
  const finalLeaderboards = useSettlementStore((s) => s.finalLeaderboards);
  const finalLeaderboardsLoading = useSettlementStore((s) => s.finalLeaderboardsLoading);
  const finalLeaderboardsError = useSettlementStore((s) => s.finalLeaderboardsError);
  const retryFinalSettlement = useSettlementStore((s) => s.retryFinalSettlement);
  const retryFinalLeaderboards = useSettlementStore((s) => s.retryFinalLeaderboards);
  const closeFinalSettlement = useSettlementStore((s) => s.closeFinalSettlement);

  if (!finalOpen) return null;

  const submitting = finalStatus === "submitting";
  const hasError = finalStatus === "error";
  const ready = finalStatus === "ready";

  return (
    <Modal title="通关总结算" width={880}>
      <div className="xp-settlement xp-final-settlement">
        <div className="xp-settlement-head">
          <div className="xp-settlement-kicker">全部章节通关</div>
          <h2 className="xp-settlement-chapter-title">通关总结算</h2>
          {finalView && (
            <div className="xp-settlement-username">
              玩家：<strong>{finalView.username}</strong>
            </div>
          )}
        </div>

        {submitting && (
          <div className="xp-settlement-submitting" role="status" aria-live="polite">
            正在提交成绩并生成排行榜…
          </div>
        )}

        {hasError && (
          <div className="xp-settlement-error" role="alert">
            <div className="xp-settlement-error-text">{finalError ?? "提交成绩失败，请稍后重试。"}</div>
            <div className="xp-settlement-error-actions">
              <button
                type="button"
                className="xp-btn xp-btn-primary"
                onClick={() => void retryFinalSettlement()}
              >
                重试
              </button>
              <button type="button" className="xp-btn" onClick={closeFinalSettlement}>
                稍后再说
              </button>
            </div>
            <p className="xp-settlement-hint">稍后可从开始菜单「结算与排行榜」重新提交成绩。</p>
          </div>
        )}

        {finalView && (
          <>
            <div className="xp-settlement-title-badge">{finalView.title}</div>

            <SettlementStats
              activeTimeMs={finalView.totalTimeMs}
              wrongAttempts={finalView.wrongAttempts}
              hintsUsed={finalView.hintsUsed}
              achievementScore={finalView.achievementScore}
              title={finalView.title}
            />

            <section className="xp-settlement-section" aria-label="成就徽章">
              <h3 className="xp-settlement-section-title">成就徽章</h3>
              <AchievementBadges achievements={finalView.achievements} />
            </section>

            <section className="xp-settlement-section" aria-label="章节明细">
              <h3 className="xp-settlement-section-title">章节明细</h3>
              <ChapterSettlementTable chapters={finalView.chapters} />
            </section>
          </>
        )}

        {ready && (
          <section className="xp-settlement-section xp-settlement-leaderboard-section" aria-label="排行榜">
            <h3 className="xp-settlement-section-title">排行榜</h3>
            {finalAccountRequired && (
              <p className="xp-settlement-note" role="note">
                当前为匿名玩家，注册账号后才会进入排行榜。以下为公开排行榜。
              </p>
            )}
            <LeaderboardBoard
              leaderboards={finalLeaderboards}
              loading={finalLeaderboardsLoading}
              error={finalLeaderboardsError}
              onRetry={() => void retryFinalLeaderboards()}
              myUsername={finalAccountRequired ? null : (finalView?.username ?? null)}
            />
          </section>
        )}

        {ready && (
          <div className="xp-modal-actions">
            <button type="button" className="xp-btn xp-btn-primary" onClick={closeFinalSettlement}>
              继续
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
