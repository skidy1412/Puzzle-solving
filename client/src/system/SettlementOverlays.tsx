import { useEffect, type ReactElement } from "react";
import { useGameStore } from "../state/gameStore";
import { useSettlementStore } from "../state/settlementStore";
import { ChapterSettlementOverlay } from "./ChapterSettlementOverlay";
import { FinalSettlementOverlay } from "./FinalSettlementOverlay";

/**
 * M3（9.3.2）：结算触发器，仅在 App.tsx 的 phase === "desktop" 时挂载。
 * 订阅 gameStore：当章节通关/状态变化时重新判定待展示结算；离开桌面时清理展示状态。
 */
export function SettlementOverlays(): ReactElement | null {
  const activeChapterId = useSettlementStore((s) => s.activeChapterId);
  const finalOpen = useSettlementStore((s) => s.finalOpen);

  useEffect(() => {
    const settlement = useSettlementStore.getState();
    settlement.checkPending();

    const unsubscribe = useGameStore.subscribe((state, prevState) => {
      if (state.phase !== "desktop") return;
      if (
        state.state === prevState.state &&
        state.chapterId === prevState.chapterId &&
        state.player === prevState.player &&
        state.chapters === prevState.chapters
      ) {
        return;
      }
      const current = useSettlementStore.getState();
      // 章节结算/总结算展示中不重复触发（关闭/标记后会主动推进）
      if (current.activeChapterId || current.finalOpen) return;
      current.checkPending();
    });

    return () => {
      unsubscribe();
      useSettlementStore.getState().reset();
    };
  }, []);

  if (activeChapterId) return <ChapterSettlementOverlay chapterId={activeChapterId} />;
  if (finalOpen) return <FinalSettlementOverlay />;
  return null;
}
