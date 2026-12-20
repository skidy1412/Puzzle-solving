import { useEffect, useState, type ReactElement } from "react";
import type { CleanupConfig } from "../api/types";
import { Modal } from "../components/Modal";
import {
  CLEANUP_SUCCESS_HOLD_MS,
  CLEANUP_TICK_MS,
  canTriggerCleanup,
  cleanupElapsedMs,
  cleanupProgressPercent,
  cleanupSuccessFlags,
  cleanupTimeoutFlags,
  cleanupWrongOnTimeout,
  isCleanupSceneActive,
  isCleanupTimedOut,
  runningCleanupLine,
} from "../lib/cleanup";
import { useCleanupStore } from "../state/cleanupStore";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";

const EMPTY_FLAGS: Record<string, unknown> = {};

/**
 * M2 v0.3（10.3）：章末清理倒计时浮窗（非阻塞）+ 超时【再试一次】提示。
 * - 触发：flags[cleanup.triggerFlag] === true 且 flags[cleanup.flag] !== true 且当前非 2026 场景；
 *   白猫 twist 播放结束写完 triggerFlag 后由本组件自动开始；刷新后进入桌面同样自动开新一轮；
 *   离开周工场景（去 2026）时取消且不惩罚，回来再重新开始；
 *   BUG-312-03：旧通关存档（clueEmailSent=true 且 filesRescued 未 true）不自动启动清理（由 canTriggerCleanup 判定）；
 * - 计时：时间戳 + interval；unmount / 成功 / 超时 / 切换场景时清理；
 * - 成功：显示 successText/stoppedText（进度停在 stopPercent）→ 写 flags（立即保存）→ 短暂停留后关闭；
 * - 超时：recordWrongAttempt × wrongOnTimeout、写 cleanupFailed（立即保存）、弹窗【再试一次】重开一轮。
 */
export function CleanupWindow(): ReactElement | null {
  const content = useGameStore((s) => s.content);
  const flags = useGameStore((s) => s.state?.chapters[s.chapterId]?.flags ?? EMPTY_FLAGS);
  const round = useCleanupStore((s) => s.round);
  const config: CleanupConfig | null = content?.cleanup ?? null;

  const [now, setNow] = useState<number>(() => Date.now());

  const sceneAllowed = content && config ? isCleanupSceneActive(content, flags) : false;
  const triggerReady = content && config ? canTriggerCleanup(content, flags) : false;
  const rescued = config ? flags?.[config.flag] === true : false;

  // 卸载（离开桌面）时复位，避免残留旧计时/旧收集进度
  useEffect(() => {
    return () => {
      useCleanupStore.getState().reset();
    };
  }, []);

  // 自动开始 / 场景切换取消 / 已存活复位（严格单实例：仅 idle 时开新一轮）
  useEffect(() => {
    const store = useCleanupStore.getState();
    if (!config) {
      store.reset();
      return;
    }
    if (!sceneAllowed) {
      // 离开周工场景（2026）：进行中的倒计时取消，不惩罚、不计错
      if (store.round.phase !== "idle") store.reset();
      return;
    }
    if (triggerReady) {
      // timeout 阶段等待玩家点【再试一次】，不自动重开；running/success 保持当前轮
      if (store.round.phase === "idle") {
        // 倒计时开始时若小猫窗口仍挡在桌面上，先最小化（可在任务栏恢复），让玩家能看到并拖拽桌面图标
        const ui = useUiStore.getState();
        const catWindow = ui.windows.find((win) => win.dedupeKey === "white-cat" && !win.minimized);
        if (catWindow) ui.minimizeWindow(catWindow.id);
        store.startRound(Date.now());
      }
      return;
    }
    // 已存活（filesRescued）且处于成功展示中：交由成功效果定时关闭
    if (rescued && store.round.phase === "success") return;
    if (store.round.phase !== "idle") store.reset();
  }, [config, sceneAllowed, triggerReady, rescued]);

  // 计时与超时判定（仅 running 阶段存在 interval）
  useEffect(() => {
    if (round.phase !== "running" || !config) return;
    const tick = (): void => {
      const t = Date.now();
      setNow(t);
      const store = useCleanupStore.getState();
      const current = store.round;
      if (current.phase !== "running") return;
      if (!isCleanupTimedOut(config, current, t)) return;
      // 先切换为 timeout，保证超时副作用只执行一次
      store.markTimeout();
      const game = useGameStore.getState();
      const wrongCount = cleanupWrongOnTimeout(config);
      for (let index = 0; index < wrongCount; index += 1) {
        game.recordWrongAttempt();
      }
      const latest = useGameStore.getState();
      const latestFlags = latest.state?.chapters[latest.chapterId]?.flags ?? {};
      latest.setFlags(cleanupTimeoutFlags(latestFlags), { immediate: true });
    };
    tick();
    const timer = setInterval(tick, CLEANUP_TICK_MS);
    return () => clearInterval(timer);
  }, [round.phase, config]);

  // 成功：写入 flags（立即保存），短暂展示 successText/stoppedText 后关闭浮窗
  useEffect(() => {
    if (round.phase !== "success" || !config) return;
    useGameStore.getState().setFlags(cleanupSuccessFlags(config), { immediate: true });
    const timer = setTimeout(() => {
      const store = useCleanupStore.getState();
      if (store.round.phase === "success") store.reset();
    }, CLEANUP_SUCCESS_HOLD_MS);
    return () => clearTimeout(timer);
  }, [round.phase, config]);

  if (!config) return null;

  const startRound = (): void => {
    useCleanupStore.getState().retry(Date.now());
  };

  if (round.phase === "timeout") {
    return (
      <Modal title="系统提示" width={420} className="xp-cleanup-timeout-dialog">
        <div className="xp-cleanup-timeout">
          <p className="xp-cleanup-timeout-text" role="alert">
            {config.timeoutText ?? ""}
          </p>
          <div className="xp-modal-actions">
            <button type="button" className="xp-btn xp-btn-primary" onClick={startRound}>
              {config.retryLabel?.trim() || "再试一次"}
            </button>
          </div>
        </div>
      </Modal>
    );
  }

  if (round.phase === "idle") return null;

  const running = round.phase === "running";
  const elapsed = cleanupElapsedMs(round, now);
  const percent = cleanupProgressPercent(config, round, now);
  const displayPercent = Math.max(0, Math.min(100, Math.floor(percent)));
  const line = running ? runningCleanupLine(config, elapsed) : "";
  const title = config.title?.trim() || "远程清理程序";

  return (
    <div className="xp-cleanup-layer">
      <div
        className={`xp-cleanup-window ${running ? "is-running" : "is-success"}`}
        role="dialog"
        aria-label={title}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div className="xp-cleanup-title">
          <span className="xp-cleanup-title-dot" aria-hidden="true" />
          <span className="xp-cleanup-title-text">{title}</span>
        </div>
        <div className="xp-cleanup-body">
          <div
            className="xp-cleanup-progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={displayPercent}
            aria-label={title}
          >
            <div className="xp-cleanup-progress-fill" style={{ width: `${percent}%` }} />
          </div>
          <div className="xp-cleanup-percent">{displayPercent}%</div>
          {running ? (
            <div className="xp-cleanup-line" key={line} aria-live="polite">
              {line}
            </div>
          ) : (
            <div className="xp-cleanup-success">
              <div className="xp-cleanup-success-text">{config.successText ?? ""}</div>
              <div className="xp-cleanup-stopped-text">{config.stoppedText ?? ""}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
