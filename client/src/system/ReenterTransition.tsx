import { useCallback, useEffect, useRef, type ReactElement } from "react";
import { REENTER_DURATION_MS, reenterCompletionFlags } from "../lib/returnFlow";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";

/**
 * M2（8.3.7）：周工场景双击 jump-pc-reenter 的短过渡。
 * 显示 jumpPc.reenter.text → 写 { activeScene: reenter.toScene, on2026: true }（立即保存）
 * → 关闭当前场景窗口并切到 2026 场景（不修改 returnedToZhou；newsClues 等 flags 保留）。
 */
export function ReenterTransition(): ReactElement | null {
  const transition = useUiStore((s) => s.reenterTransition);
  const finishedRef = useRef(false);

  const finish = useCallback((): void => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const current = useUiStore.getState().reenterTransition;
    if (!current) return;
    const game = useGameStore.getState();
    if (game.content) {
      game.setFlags(reenterCompletionFlags(game.content, current.toScene), { immediate: true });
    }
    useUiStore.getState().closeAllWindows();
    useUiStore.getState().finishReenterTransition();
  }, []);

  useEffect(() => {
    if (!transition) return;
    finishedRef.current = false;
    const timer = setTimeout(finish, REENTER_DURATION_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [transition, finish]);

  if (!transition) return null;

  return (
    <div
      className="xp-reenter-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={transition.text || "正在前往 2026"}
      onClick={finish}
    >
      <div className="xp-reenter-card">
        <div className="xp-reenter-text" role="status" aria-live="polite">
          {transition.text}
        </div>
        <div className="xp-reenter-bar" aria-hidden="true">
          <div className="xp-reenter-bar-fill" />
        </div>
      </div>
    </div>
  );
}
