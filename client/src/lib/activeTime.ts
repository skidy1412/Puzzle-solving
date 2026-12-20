import type { ChapterState, PlayerState } from "../api/types";

/**
 * 活跃计时纯逻辑（M3 契约 9.2）。
 * 仅当页面可见且窗口聚焦时累计；统计口径为 state.chapters[*].stats.activeTimeMs。
 */

/** 当前是否处于“活跃游戏”状态：页面可见且窗口聚焦。 */
export function isActiveNow(visibilityState: string, hasFocus: boolean): boolean {
  return visibilityState === "visible" && hasFocus === true;
}

function safeMs(ms: unknown): number {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return 0;
  return Math.floor(ms);
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** 格式化活跃时长：不足 1 小时显示 mm:ss，≥1 小时显示 hh:mm:ss。非法/负数按 00:00。 */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.floor(safeMs(ms) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${pad2(minutes)}:${pad2(seconds)}`;
}

/** 某章活跃用时（毫秒，缺失/非法按 0）。 */
export function getChapterActiveTimeMs(chapter: ChapterState | null | undefined): number {
  return safeMs(chapter?.stats?.activeTimeMs);
}

/** 总用时 = state 中所有章节 stats.activeTimeMs 之和（仅统计 state 中存在的章节）。 */
export function computeTotalTimeMs(state: PlayerState | null | undefined): number {
  if (!state || !state.chapters) return 0;
  let total = 0;
  for (const chapter of Object.values(state.chapters)) {
    total += safeMs(chapter?.stats?.activeTimeMs);
  }
  return total;
}
