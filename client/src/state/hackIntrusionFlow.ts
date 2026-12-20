import { resolveHackConsoleConfig } from "../lib/hackIntrusion";
import { useGameStore } from "./gameStore";
import { useUiStore } from "./uiStore";

/**
 * T-434：第二章 → 第三章「入侵程序」小游戏全部通过后的衔接流程（§16.2）：
 * 写 flags[hackConsole.flag]=true（默认 hackCompleted，immediate）→ 关闭入侵程序覆盖层
 * → 打开待衔接的原有挂载进度覆盖层（MountImageOverlay → finishMountImage：写 imageMounted →
 * ensureChapterState → switchChapter("chapter-03")）。
 * 未打开小游戏 / 配置未启用时不做任何写入，返回 false。
 */
export function finishHackIntrusion(): boolean {
  const ui = useUiStore.getState();
  const mount = ui.hackIntrusion;
  if (!mount) return false;
  const content = useGameStore.getState().content;
  const config = resolveHackConsoleConfig(content?.hackConsole);
  if (!config.enabled) {
    ui.closeHackIntrusion();
    return false;
  }
  useGameStore.getState().setFlag(config.flag, true, { immediate: true });
  ui.closeHackIntrusion();
  ui.openMountImage(mount);
  return true;
}
