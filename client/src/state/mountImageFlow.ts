import { useGameStore } from "./gameStore";
import { useUiStore } from "./uiStore";

/**
 * 第二章 → 第三章（§13.1）：chen_ws.img 挂载完成后的转场流程。
 * 写 flags[mountImage.flag]=true（immediate）→ ensureChapterState(enterChapterId) → switchChapter（进入目标章节 boot）。
 * 已挂载后再次双击可重复进入；失败时关闭覆盖层并给出可见提示。
 */
export async function finishMountImage(): Promise<boolean> {
  const config = useUiStore.getState().mountImage;
  if (!config) return false;
  const game = useGameStore.getState();
  if (config.flag) {
    game.setFlag(config.flag, true, { immediate: true });
  }
  game.ensureChapterState(config.enterChapterId);
  useUiStore.getState().closeMountImage();
  let ok = false;
  try {
    ok = await useGameStore.getState().switchChapter(config.enterChapterId);
  } catch {
    ok = false;
  }
  if (!ok) {
    useUiStore.getState().showNotice("无法进入下一章：请确认章节内容可用后重试。");
  }
  return ok;
}
