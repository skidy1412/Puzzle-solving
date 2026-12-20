import { useEffect } from "react";
import { isActiveNow } from "../lib/activeTime";
import {
  ACTIVE_TIME_TICK_MS,
  createActiveTimeTracker,
  isGamePhase,
  type ActiveTimeTrackerSnapshot,
} from "../lib/activeTimeTracker";
import { useGameStore } from "../state/gameStore";

/**
 * 活跃计时控制器（M3 契约 9.2）：
 * - 仅当 phase 为 boot/login/desktop（已认证进入游戏）且页面可见、窗口聚焦时累计；
 * - 每秒 tick：把经过的时间累加到“上一时间段所属章节”的 stats.activeTimeMs（仅内存，不每 tick PUT）；
 * - 每 ≥10 秒随现有存档机制保存（store.saveNow → 现有保存队列/重试）；
 * - visibilitychange→hidden / pagehide / beforeunload / 离开游戏阶段时先累计并 flush；
 * - 监听章节切换：切章前经过的时间归属旧章节，切章后计入新当前章；
 * - BUG-306-03：重置当前章/全部进度时丢弃重置前未结算时间，新章节 activeTimeMs 精确为 0。
 */
export function useActiveTimeTracker(): void {
  useEffect(() => {
    if (typeof document === "undefined" || typeof window === "undefined") return;

    let hasFocus = typeof document.hasFocus === "function" ? document.hasFocus() : true;

    const getSnapshot = (): ActiveTimeTrackerSnapshot => {
      const game = useGameStore.getState();
      return {
        phase: game.phase,
        chapterId: game.chapterId,
        resetSeq: game.activeTimeResetSeq,
        canAddToChapter: (chapterId) => Boolean(game.state?.chapters[chapterId]),
        canSave: Boolean(game.player && game.state && isGamePhase(game.phase)),
        addActiveTime: game.addActiveTime,
        saveNow: () => {
          void game.saveNow();
        },
      };
    };

    const tracker = createActiveTimeTracker({
      getSnapshot,
      computeActive: (phase) => isGamePhase(phase) && isActiveNow(document.visibilityState, hasFocus),
    });

    const interval = window.setInterval(() => tracker.accrue(), ACTIVE_TIME_TICK_MS);

    const onVisibilityChange = (): void => {
      tracker.accrue({ save: document.visibilityState === "hidden" });
    };
    const onFocus = (): void => {
      hasFocus = true;
      tracker.accrue();
    };
    const onBlur = (): void => {
      hasFocus = false;
      tracker.accrue();
    };
    const onPageHide = (): void => {
      tracker.accrue({ save: true });
    };
    const onBeforeUnload = (): void => {
      tracker.accrue({ save: true });
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("focus", onFocus);
    window.addEventListener("blur", onBlur);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);

    // 阶段/章节切换或重置：先按旧章节归属结算上一时间段（重置则丢弃），再切换到新状态
    const unsubscribe = useGameStore.subscribe((state, prevState) => {
      tracker.handleStoreChange(
        { phase: state.phase, chapterId: state.chapterId, resetSeq: state.activeTimeResetSeq },
        { phase: prevState.phase, chapterId: prevState.chapterId, resetSeq: prevState.activeTimeResetSeq },
      );
    });

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
      unsubscribe();
      tracker.accrue({ save: true });
    };
  }, []);
}
