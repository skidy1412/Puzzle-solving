import { useEffect, useRef, useState, type ReactElement } from "react";
import type { MergeConfig } from "../api/types";

/** 合并动画时长（契约 8.3.8：约 1.5~2.5s）与完成提示停留时长。 */
export const MERGE_DURATION_MS = 2000;
export const MERGE_DONE_HOLD_MS = 1000;
const TICK_MS = 100;

interface MergeOverlayProps {
  config: MergeConfig;
  /** 进度到 100% 时调用一次（写入合并 flag） */
  onMerged: () => void;
  /** 完成提示停留结束、动画结束时调用一次（关闭覆盖层并触发后续反转） */
  onFinished: () => void;
}

/**
 * M2（8.3.8）：拖拽合并名单动画覆盖层。
 * 进度 0→100%（显示 mergingText）→ 显示 doneText 停留片刻 → 回调 onFinished。
 */
export function MergeOverlay({ config, onMerged, onFinished }: MergeOverlayProps): ReactElement {
  const [progress, setProgress] = useState(0);
  const [done, setDone] = useState(false);
  const mergedRef = useRef(false);
  const finishedRef = useRef(false);
  const onMergedRef = useRef(onMerged);
  const onFinishedRef = useRef(onFinished);
  onMergedRef.current = onMerged;
  onFinishedRef.current = onFinished;

  useEffect(() => {
    const startedAt = Date.now();
    let holdTimer: ReturnType<typeof setTimeout> | null = null;
    const timer = setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const next = Math.min(100, Math.round((elapsed / MERGE_DURATION_MS) * 100));
      setProgress(next);
      if (next >= 100) {
        clearInterval(timer);
        setDone(true);
        if (!mergedRef.current) {
          mergedRef.current = true;
          onMergedRef.current();
        }
        holdTimer = setTimeout(() => {
          if (finishedRef.current) return;
          finishedRef.current = true;
          onFinishedRef.current();
        }, MERGE_DONE_HOLD_MS);
      }
    }, TICK_MS);
    return () => {
      clearInterval(timer);
      if (holdTimer !== null) clearTimeout(holdTimer);
    };
  }, []);

  const mergingText = config.mergingText ?? "正在合并…";
  const doneText = config.doneText ?? "合并完成。";

  return (
    <div className="xp-merge-overlay" role="dialog" aria-modal="true" aria-label={done ? doneText : mergingText}>
      <div className="xp-merge-card xp-raised">
        <div className="xp-merge-title">{done ? doneText : mergingText}</div>
        <div className="xp-merge-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
          <div className="xp-merge-bar-fill" style={{ width: `${progress}%` }} />
        </div>
        <div className="xp-merge-percent">{progress}%</div>
      </div>
    </div>
  );
}
