import type { Account, ChapterSummary, PlayerState } from "../api/types";

/**
 * 多章节生命周期纯逻辑（M2 契约 8.1）：
 * 章节排序、启动章节解析、章节解锁/可切换规则、自动登录账户查找。
 */

export const FIRST_CHAPTER_ID = "chapter-01";

/** 按 order 升序排列章节列表（不修改入参）。 */
export function sortChapters(chapters: ChapterSummary[] | undefined | null): ChapterSummary[] {
  return [...(chapters ?? [])].sort((a, b) => a.order - b.order);
}

/**
 * 启动时解析要加载的章节：
 * 1) state.currentChapterId 在章节列表中 → 使用它；
 * 2) 否则回退 chapter-01（若存在）；
 * 3) 再否则回退列表首个章节。
 */
export function resolveBootstrapChapterId(
  chapters: ChapterSummary[] | undefined | null,
  stateChapterId: string | null | undefined,
): string {
  const sorted = sortChapters(chapters);
  if (stateChapterId && sorted.some((chapter) => chapter.id === stateChapterId)) return stateChapterId;
  if (sorted.some((chapter) => chapter.id === FIRST_CHAPTER_ID)) return FIRST_CHAPTER_ID;
  return sorted[0]?.id ?? FIRST_CHAPTER_ID;
}

/**
 * 章节解锁规则（契约 8.1）：
 * - chapter-01 永远可切（回看第一章）；
 * - 其他章节仅当 state.chapters[id] 已存在，或 id 即当前章节时可切。
 */
export function isChapterUnlocked(
  state: PlayerState | null | undefined,
  chapterId: string,
  currentChapterId?: string,
): boolean {
  if (!chapterId) return false;
  if (chapterId === FIRST_CHAPTER_ID) return true;
  if (!state) return false;
  const current = currentChapterId ?? state.currentChapterId;
  if (current === chapterId) return true;
  return Boolean(state.chapters[chapterId]);
}

/** 是否允许切换到目标章节（目标在章节列表中且已解锁）。 */
export function canSwitchChapter(
  chapters: ChapterSummary[] | undefined | null,
  state: PlayerState | null | undefined,
  chapterId: string,
  currentChapterId?: string,
): boolean {
  if (!chapterId) return false;
  if (!sortChapters(chapters).some((chapter) => chapter.id === chapterId)) return false;
  return isChapterUnlocked(state, chapterId, currentChapterId);
}

/**
 * 自动登录账户（契约 8.1.1）：`accounts[].autoLogin === true` 的账户在 boot 结束后直接进入桌面。
 * 优先选择同时标记 isGuest 的免密账户（第二章 zhouyi）。
 */
export function findAutoLoginAccount(accounts: Account[] | undefined | null): Account | null {
  const list = accounts ?? [];
  const guestAuto = list.find((account) => account.autoLogin === true && account.isGuest === true);
  if (guestAuto) return guestAuto;
  return list.find((account) => account.autoLogin === true) ?? null;
}
