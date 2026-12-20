import type { ReactElement } from "react";
import type { SettlementAchievement } from "../api/types";
import { formatDuration } from "../lib/activeTime";
import type { ChapterSettlementDetail } from "../lib/settlement";

interface AchievementBadgesProps {
  achievements: SettlementAchievement[];
}

/** 成就徽章列表（名称 + 描述）；空数组时不渲染。 */
export function AchievementBadges({ achievements }: AchievementBadgesProps): ReactElement | null {
  if (!achievements || achievements.length === 0) return null;
  return (
    <ul className="xp-settlement-badges" aria-label="成就徽章">
      {achievements.map((item) => (
        <li key={item.id} className="xp-settlement-badge">
          <span className="xp-settlement-badge-name">{item.name}</span>
          <span className="xp-settlement-badge-desc">{item.description}</span>
        </li>
      ))}
    </ul>
  );
}

interface SettlementStatsProps {
  activeTimeMs: number;
  wrongAttempts: number;
  hintsUsed: number;
  achievementScore: number;
  title: string;
}

/** 结算统计网格：活跃用时 / 错误次数 / 提示次数 / 成就值 / 称号。 */
export function SettlementStats({
  activeTimeMs,
  wrongAttempts,
  hintsUsed,
  achievementScore,
  title,
}: SettlementStatsProps): ReactElement {
  return (
    <div className="xp-settlement-stats">
      <div className="xp-settlement-stat">
        <span className="xp-settlement-stat-label">活跃用时</span>
        <strong className="xp-settlement-stat-value">{formatDuration(activeTimeMs)}</strong>
      </div>
      <div className="xp-settlement-stat">
        <span className="xp-settlement-stat-label">错误次数</span>
        <strong className="xp-settlement-stat-value">{wrongAttempts}</strong>
      </div>
      <div className="xp-settlement-stat">
        <span className="xp-settlement-stat-label">提示次数</span>
        <strong className="xp-settlement-stat-value">{hintsUsed}</strong>
      </div>
      <div className="xp-settlement-stat">
        <span className="xp-settlement-stat-label">成就值</span>
        <strong className="xp-settlement-stat-value">{achievementScore} / 100</strong>
      </div>
      <div className="xp-settlement-stat xp-settlement-stat-title">
        <span className="xp-settlement-stat-label">称号</span>
        <strong className="xp-settlement-stat-value">{title}</strong>
      </div>
    </div>
  );
}

interface ChapterSettlementTableProps {
  chapters: ChapterSettlementDetail[];
}

/** 章节明细表：每章用时 / 错误 / 提示 / 成就值 / 称号。 */
export function ChapterSettlementTable({ chapters }: ChapterSettlementTableProps): ReactElement | null {
  if (!chapters || chapters.length === 0) return null;
  return (
    <div className="xp-settlement-table-wrap">
      <table className="xp-settlement-table">
        <thead>
          <tr>
            <th scope="col">章节</th>
            <th scope="col">用时</th>
            <th scope="col">错误</th>
            <th scope="col">提示</th>
            <th scope="col">成就值</th>
            <th scope="col">称号</th>
          </tr>
        </thead>
        <tbody>
          {chapters.map((chapter) => (
            <tr key={chapter.chapterId}>
              <th scope="row">
                {chapter.chapterTitle}
                {!chapter.cleared && <span className="xp-settlement-uncleared">未通关</span>}
              </th>
              <td>{formatDuration(chapter.activeTimeMs)}</td>
              <td>{chapter.wrongAttempts}</td>
              <td>{chapter.hintsUsed}</td>
              <td>{chapter.achievementScore}</td>
              <td>{chapter.title}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
