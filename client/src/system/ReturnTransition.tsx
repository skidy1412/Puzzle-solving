import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import {
  RETURN_WINDOW_TITLE,
  getReturnDurationMs,
  getReturnLineSchedule,
  getReturnProgressLines,
  getReturnProgressPercent,
  returnCompletionFlags,
  visibleReturnLineCount,
} from "../lib/returnFlow";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";

const TICK_MS = 40;

/**
 * M2（8.3.7）：回程程序连接进度覆盖层（不调用 requestFullscreen、不发起网络请求）。
 * 逐行显示 returnProgram.progressLines，时长 returnProgram.durationMs（可点击跳过/加速）；
 * 结束写入 { returnedFlag: true, activeScene: toScene, on2026: false }（立即保存）→ 关闭 2026 场景窗口并切回周工场景。
 * 层级低于 DDoS 覆盖层（2147483000）。
 */
export function ReturnTransition(): ReactElement | null {
  const content = useGameStore((s) => s.content);
  const program = content?.jumpPc?.returnProgram ?? null;
  const durationMs = getReturnDurationMs(program);
  const lines = getReturnProgressLines(program);
  const scheduleRef = useRef<number[]>(getReturnLineSchedule(lines.length, durationMs));
  const finishedRef = useRef(false);
  const [elapsed, setElapsed] = useState(0);

  const finish = useCallback((): void => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const game = useGameStore.getState();
    const currentContent = game.content;
    const currentProgram = currentContent?.jumpPc?.returnProgram;
    if (currentContent && currentProgram) {
      game.setFlags(returnCompletionFlags(currentContent, currentProgram), { immediate: true });
    }
    // 关闭 2026 场景已打开的窗口（含浏览器等）并结束覆盖层；closeAllWindows 同时清理 returnTransitionActive
    useUiStore.getState().closeAllWindows();
    useUiStore.getState().finishReturnTransition();
  }, []);

  useEffect(() => {
    if (!program) {
      finish();
      return;
    }
    finishedRef.current = false;
    setElapsed(0);
    scheduleRef.current = getReturnLineSchedule(lines.length, durationMs);
    if (durationMs <= 0) {
      finish();
      return;
    }
    const startedAt = Date.now();
    const timer = setInterval(() => {
      if (finishedRef.current) return;
      const next = Date.now() - startedAt;
      if (next >= durationMs) {
        finish();
        return;
      }
      setElapsed(next);
    }, TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [program, durationMs, lines.length, finish]);

  if (!program) return null;

  const progress = getReturnProgressPercent(elapsed, durationMs);
  const visibleCount = Math.max(1, visibleReturnLineCount(scheduleRef.current, elapsed));
  const visibleLines = lines.slice(0, Math.min(lines.length, visibleCount));

  return (
    <div
      className="xp-return-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={RETURN_WINDOW_TITLE}
      onClick={finish}
    >
      <div className="xp-dialog xp-return-dialog">
        <div className="xp-titlebar xp-dialog-titlebar">
          <span className="xp-titlebar-title">{RETURN_WINDOW_TITLE}</span>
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
            aria-label="连接进度"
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
