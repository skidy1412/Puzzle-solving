import { useEffect, useRef, useState, type ReactElement } from "react";
import { getGlitchTimeline, glitchCompletionFlags, glitchLineRevealSchedule } from "../lib/glitch";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";

type GlitchPhase = "noise" | "bsod";

/**
 * M2（8.3.3）：故障转场全屏覆盖层（不调用 requestFullscreen、不发起网络请求）。
 * 流程：花屏/扫描线错位约 1s（纯 CSS 动画）→ 蓝屏逐行显示 glitch.lines（durationMs）
 *      → 写入 { glitch.flag: true, on2026: true, activeScene: glitch.toScene }（立即保存）
 *      → 关闭覆盖层并关闭旧场景窗口，桌面切到 toScene 场景。
 * 层级：高于普通窗口/Modal（1000）与黑客控制台（1100），低于 DDoS 覆盖层（2147483000）。
 */
export function GlitchTransition(): ReactElement | null {
  const content = useGameStore((s) => s.content);
  const glitch = content?.glitch ?? null;
  const [phase, setPhase] = useState<GlitchPhase>("noise");
  const [shownLines, setShownLines] = useState(0);
  const finishedRef = useRef(false);

  useEffect(() => {
    if (!glitch) return;
    finishedRef.current = false;
    setPhase("noise");
    setShownLines(0);

    const lines = Array.isArray(glitch.lines) ? glitch.lines : [];
    const { noiseMs, screenMs } = getGlitchTimeline(glitch);
    const timers: Array<ReturnType<typeof setTimeout>> = [];

    timers.push(
      setTimeout(() => {
        setPhase("bsod");
        const schedule = glitchLineRevealSchedule(lines.length, screenMs);
        schedule.forEach((delay, index) => {
          timers.push(
            setTimeout(() => {
              setShownLines((current) => Math.max(current, index + 1));
            }, delay),
          );
        });
      }, noiseMs),
    );

    timers.push(
      setTimeout(() => {
        if (finishedRef.current) return;
        finishedRef.current = true;
        useGameStore.getState().setFlags(glitchCompletionFlags(glitch), { immediate: true });
        // 关闭旧场景全部窗口并结束覆盖层（closeAllWindows 同时清理 glitchActive 与计时器）
        useUiStore.getState().closeAllWindows();
      }, noiseMs + screenMs),
    );

    return () => {
      timers.forEach((timer) => clearTimeout(timer));
    };
  }, [glitch]);

  if (!glitch) return null;

  const lines = Array.isArray(glitch.lines) ? glitch.lines : [];
  const visibleLines = phase === "bsod" ? lines.slice(0, Math.max(shownLines, 1)) : [];

  return (
    <div
      className={`xp-glitch-overlay is-${phase}`}
      role="alert"
      aria-live="assertive"
      aria-label="系统故障"
    >
      {phase === "noise" ? (
        <div className="xp-glitch-noise" aria-hidden="true">
          <div className="xp-glitch-noise-band is-a" />
          <div className="xp-glitch-noise-band is-b" />
          <div className="xp-glitch-noise-band is-c" />
          <div className="xp-glitch-noise-scan" />
          <div className="xp-glitch-noise-text">▓▒░ SIGNAL LOST ░▒▓</div>
        </div>
      ) : (
        <div className="xp-glitch-bsod">
          <div className="xp-glitch-bsod-lines">
            {visibleLines.map((line, index) => (
              <div key={index} className="xp-glitch-bsod-line">
                {line}
              </div>
            ))}
            {visibleLines.length === 0 && <div className="xp-glitch-bsod-line">&nbsp;</div>}
          </div>
          <div className="xp-glitch-bsod-cursor" aria-hidden="true">
            _
          </div>
        </div>
      )}
    </div>
  );
}
