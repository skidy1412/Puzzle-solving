import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { mountImageProgress, mountVisibleLineCount } from "../lib/chapter3";
import { finishMountImage } from "../state/mountImageFlow";
import { useUiStore } from "../state/uiStore";

const TICK_MS = 40;

/**
 * 第二章 → 第三章（§13.1）：chen_ws.img 挂载进度覆盖层。
 * 逐行显示 mountImage.lines，时长 mountImage.durationMs（可点击/【跳过】立即完成）；
 * 完成 → finishMountImage（写 flag → ensureChapterState → switchChapter）。
 * 层级与 ReturnTransition 相同（z-index 1400），低于 DDoS 覆盖层。
 */
export function MountImageOverlay(): ReactElement | null {
  const config = useUiStore((s) => s.mountImage);
  const durationMs = config?.durationMs ?? 0;
  const lineCount = config?.lines?.length ?? 0;
  const [elapsed, setElapsed] = useState(0);
  const finishedRef = useRef(false);

  const finish = useCallback((): void => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    void finishMountImage();
  }, []);

  useEffect(() => {
    finishedRef.current = false;
    setElapsed(0);
    if (!config) return;
    if (durationMs <= 0) {
      finish();
      return;
    }
    const startedAt = Date.now();
    const timer = setInterval(() => {
      if (finishedRef.current) return;
      const next = Date.now() - startedAt;
      if (next >= durationMs) {
        setElapsed(durationMs);
        finish();
        return;
      }
      setElapsed(next);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [config, durationMs, finish]);

  if (!config) return null;

  const progress = mountImageProgress(elapsed, durationMs);
  const visibleLines = (config.lines ?? []).slice(0, mountVisibleLineCount(elapsed, durationMs, lineCount));

  return (
    <div
      className="xp-return-overlay xp-mount-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="挂载镜像"
      onClick={finish}
    >
      <div className="xp-dialog xp-return-dialog">
        <div className="xp-titlebar xp-dialog-titlebar">
          <span className="xp-titlebar-title">挂载镜像</span>
        </div>
        <div className="xp-dialog-body xp-return-body">
          <div className="xp-return-lines" role="status" aria-live="polite">
            {visibleLines.map((line, index) => (
              <p key={index} className="xp-return-line">
                {line}
              </p>
            ))}
          </div>
          <div
            className="xp-return-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            aria-label="挂载进度"
          >
            <div className="xp-return-progress-fill" style={{ width: `${progress}%` }} />
          </div>
          <div className="xp-return-footer">
            <span className="xp-return-percent">{progress}%</span>
            <button
              type="button"
              className="xp-btn xp-btn-small"
              onClick={(event) => {
                event.stopPropagation();
                finish();
              }}
            >
              跳过
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
