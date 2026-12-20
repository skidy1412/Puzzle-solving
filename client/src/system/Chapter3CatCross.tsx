import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { Chapter3CatArt } from "../components/Chapter3CatArt";
import { CAT_CARRIED_FLAG } from "../lib/chapter3Ending";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";

const WALK_DURATION_MS = 2600;

/**
 * 猫.exe 跨屏动画：黑猫从左侧 2003 桌面（复古灰蓝）走到右侧 2026 桌面（干净浅色），
 * 走完（或点击跳过）写 flags.catCarried = true（immediate）。可反复观看（幂等）。
 */
export function CatCrossOverlay(): ReactElement {
  const closeCatCross = useUiStore((s) => s.closeCatCross);
  const mountedRef = useRef(true);
  const finishedRef = useRef(false);
  const startChapterRef = useRef<string>(useGameStore.getState().chapterId);
  const [done, setDone] = useState(false);

  const finish = useCallback((): void => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const game = useGameStore.getState();
    if (mountedRef.current && game.chapterId === startChapterRef.current) {
      const chapter = game.state?.chapters[game.chapterId];
      if (chapter && chapter.flags[CAT_CARRIED_FLAG] !== true) {
        game.setFlag(CAT_CARRIED_FLAG, true, { immediate: true });
      }
    }
    if (mountedRef.current) setDone(true);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const timer = setTimeout(finish, WALK_DURATION_MS);
    return () => {
      mountedRef.current = false;
      clearTimeout(timer);
    };
  }, [finish]);

  return (
    <div className={`xp-catcross ${done ? "is-done" : ""}`} role="dialog" aria-modal="true" aria-label="猫.exe">
      <div className="xp-catcross-left" aria-hidden="true">
        <span className="xp-catcross-win" />
        <span className="xp-catcross-win" />
        <span className="xp-catcross-win" />
      </div>
      <div className="xp-catcross-right" aria-hidden="true">
        <span className="xp-catcross-folder" />
      </div>
      <div className="xp-catcross-cat" aria-hidden="true">
        <Chapter3CatArt pose="walk" />
      </div>
      {done ? (
        <div className="xp-catcross-done">
          <button type="button" className="xp-btn xp-btn-primary" onClick={closeCatCross}>
            好的
          </button>
        </div>
      ) : (
        <button type="button" className="xp-catcross-skip" onClick={finish}>
          跳过
        </button>
      )}
    </div>
  );
}
