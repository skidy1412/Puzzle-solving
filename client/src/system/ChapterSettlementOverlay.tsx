import type { ReactElement } from "react";
import { Modal } from "../components/Modal";
import { AchievementBadges, SettlementStats } from "../components/SettlementParts";
import { buildChapterSettlementView } from "../lib/settlement";
import { useGameStore } from "../state/gameStore";
import { useSettlementStore } from "../state/settlementStore";

interface ChapterSettlementOverlayProps {
  chapterId: string;
}

/**
 * M3（9.3.2）：章节结算模态（普通 Modal 层，z-index 1000，低于 DDoS 覆盖层）。
 * 点击【继续】写 flags["settlementSeen:<chapterId>"]=true（immediate）并关闭；刷新不重复自动弹出。
 */
export function ChapterSettlementOverlay({ chapterId }: ChapterSettlementOverlayProps): ReactElement | null {
  const chapters = useGameStore((s) => s.chapters);
  const chapter = useGameStore((s) => s.state?.chapters[chapterId] ?? null);
  const content = useGameStore((s) => s.content);
  const markChapterSeen = useSettlementStore((s) => s.markChapterSeen);

  if (!chapter) return null;
  const summary = chapters.find((item) => item.id === chapterId);
  const chapterTitle =
    summary?.title ?? (content && content.id === chapterId ? content.title : chapterId);
  const view = buildChapterSettlementView(chapterId, chapterTitle, chapter);

  return (
    <Modal title="章节结算" width={580}>
      <div className="xp-settlement xp-chapter-settlement">
        <div className="xp-settlement-head">
          <div className="xp-settlement-kicker">章节完成</div>
          <h2 className="xp-settlement-chapter-title">{chapterTitle}</h2>
          <div className="xp-settlement-title-badge">{view.title}</div>
        </div>

        <SettlementStats
          activeTimeMs={view.activeTimeMs}
          wrongAttempts={view.wrongAttempts}
          hintsUsed={view.hintsUsed}
          achievementScore={view.achievementScore}
          title={view.title}
        />

        <section className="xp-settlement-section" aria-label="成就徽章">
          <h3 className="xp-settlement-section-title">成就徽章</h3>
          <AchievementBadges achievements={view.achievements ?? []} />
        </section>

        <div className="xp-modal-actions">
          <button
            type="button"
            className="xp-btn xp-btn-primary"
            onClick={() => markChapterSeen(chapterId)}
          >
            继续
          </button>
        </div>
      </div>
    </Modal>
  );
}
