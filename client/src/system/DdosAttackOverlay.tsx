import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import {
  MORSE_CYCLE_PAUSE_MS,
  buildMorseSignalSteps,
  isDdosTimeoutReached,
  resolveDdosMorse,
  resolveDdosPuzzleId,
  resolveDdosTimeLimitSec,
  shouldAttemptFullscreen,
} from "../lib/ddos";
import { useBrowserSession } from "../state/browserSession";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";

const INITIAL_REQUESTS = 1284193;
const HALT_DISPLAY_MS = 1500;
const INTENSIFY_DISPLAY_MS = 2200;
const COUNTDOWN_TICK_MS = 1000;
const REQUESTS_TICK_MS = 130;

function requestFullscreenSilently(): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const activation = typeof navigator !== "undefined" ? navigator.userActivation : undefined;
  if (
    !shouldAttemptFullscreen({
      fullscreenElement: document.fullscreenElement,
      activation,
      canRequestFullscreen: typeof root.requestFullscreen === "function",
    })
  ) {
    // 无用户手势激活（如刷新后恢复攻击覆盖层）或已有全屏时直接跳过，避免浏览器拒绝并打印 warning；
    // 页内 fixed 遮罩仍覆盖整个视口。
    return;
  }
  try {
    void root.requestFullscreen().catch(() => undefined);
  } catch {
    // 浏览器拒绝或环境不支持时静默降级：页内 fixed 遮罩仍覆盖整个视口
  }
}

function exitFullscreenSilently(): void {
  if (typeof document === "undefined") return;
  if (!document.fullscreenElement) return;
  if (typeof document.exitFullscreen !== "function") return;
  try {
    void document.exitFullscreen().catch(() => undefined);
  } catch {
    // ignore
  }
}

/**
 * 全屏、不可取消的 DDoS 攻击覆盖层（挂载在 App 顶层）。
 * 只要 flags.ddosTriggered === true 且 flags.ddosStopped !== true 就持续覆盖整个视口，
 * 无关闭/取消入口；刷新后按 flags 自动恢复。成功输入停止密码后显示短暂绿色状态并解除。
 */
export function DdosAttackOverlay(): ReactElement | null {
  const content = useGameStore((s) => s.content);
  const triggered = useGameStore((s) => s.state?.chapters[s.chapterId]?.flags?.ddosTriggered === true);
  const stoppedFlag = useGameStore((s) => s.state?.chapters[s.chapterId]?.flags?.ddosStopped === true);
  const validate = useGameStore((s) => s.validate);
  const recordWrongAttempt = useGameStore((s) => s.recordWrongAttempt);
  const setFlag = useGameStore((s) => s.setFlag);

  const website = content?.websites?.[0] ?? null;
  const ddos = website?.ddos;
  const timeLimit = resolveDdosTimeLimitSec(ddos);
  const morse = resolveDdosMorse(ddos);
  const puzzleId = resolveDdosPuzzleId(ddos);
  const targetProject = website?.zhouProjects?.find((item) => item.underAttack) ?? website?.zhouProjects?.[0] ?? null;
  const targetName = targetProject?.id ?? "unknown";

  const attackActive = triggered && !stoppedFlag;

  const [halted, setHalted] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(timeLimit);
  const [requests, setRequests] = useState(INITIAL_REQUESTS);
  const [intensified, setIntensified] = useState(false);
  const [signalOn, setSignalOn] = useState(false);
  const [lit, setLit] = useState<{ tokenIndex: number; charIndex: number } | null>(null);
  const [morseReplayKey, setMorseReplayKey] = useState(0);
  const [shakeKey, setShakeKey] = useState(0);

  const overlayRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const submitLockRef = useRef(false);
  const haltTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intensifyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const visible = attackActive || halted;
  const urgent = secondsLeft <= 10;

  const triggerIntensify = useCallback((requestBump: number) => {
    setIntensified(true);
    setRequests((prev) => prev + requestBump);
    if (intensifyTimerRef.current !== null) clearTimeout(intensifyTimerRef.current);
    intensifyTimerRef.current = setTimeout(() => {
      intensifyTimerRef.current = null;
      setIntensified(false);
    }, INTENSIFY_DISPLAY_MS);
  }, []);

  // 进入攻击状态时重置本地状态；尝试进入浏览器全屏（失败静默）。
  useEffect(() => {
    if (!attackActive) return;
    setSecondsLeft(timeLimit);
    setInput("");
    setError(null);
    setBusy(false);
    setIntensified(false);
    setRequests(INITIAL_REQUESTS);
    setMorseReplayKey((key) => key + 1);
    requestFullscreenSilently();
  }, [attackActive, timeLimit]);

  // 卸载时清理定时器并退出全屏。
  useEffect(() => {
    return () => {
      if (haltTimerRef.current !== null) clearTimeout(haltTimerRef.current);
      if (intensifyTimerRef.current !== null) clearTimeout(intensifyTimerRef.current);
      exitFullscreenSilently();
    };
  }, []);

  // 覆盖层可见期间：拦截 Esc、Tab 焦点逃逸与发往背景的按键事件。
  useEffect(() => {
    if (!visible) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape" || event.key === "Esc") {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const root = overlayRef.current;
      if (!root) return;
      if (event.key === "Tab") {
        const focusables = Array.from(
          root.querySelectorAll<HTMLElement>(
            'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const activeEl = document.activeElement;
        if (event.shiftKey) {
          if (activeEl === first || !(activeEl instanceof Node) || !root.contains(activeEl)) {
            event.preventDefault();
            last.focus();
          }
        } else if (activeEl === last || !(activeEl instanceof Node) || !root.contains(activeEl)) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (event.target instanceof Node && !root.contains(event.target)) {
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [visible]);

  // 自动聚焦密码输入框（抖动后输入框重新挂载，也在此恢复焦点）。
  useEffect(() => {
    if (!attackActive || halted) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(timer);
  }, [attackActive, halted, shakeKey]);

  // 倒计时：每秒递减，归零触发攻击加剧并重置。
  useEffect(() => {
    if (!attackActive || halted) return;
    const timer = setInterval(() => {
      setSecondsLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, COUNTDOWN_TICK_MS);
    return () => clearInterval(timer);
  }, [attackActive, halted]);

  useEffect(() => {
    if (!attackActive || halted) return;
    if (!isDdosTimeoutReached(secondsLeft)) return;
    // 倒计时归零超时：本次攻击加剧，并计入一次错误尝试（8C.1）；输错密码由 validate 失败统一计数，不重复
    recordWrongAttempt();
    setSecondsLeft(timeLimit);
    setError("攻击加剧！");
    triggerIntensify(320000);
    setMorseReplayKey((key) => key + 1);
  }, [secondsLeft, attackActive, halted, timeLimit, triggerIntensify, recordWrongAttempt]);

  // 入站请求数高速飙升（加剧时跳变更大）。
  useEffect(() => {
    if (!attackActive || halted) return;
    const timer = setInterval(() => {
      setRequests((prev) => prev + 320 + Math.floor(Math.random() * 1500) + (intensified ? 1100 : 0));
    }, REQUESTS_TICK_MS);
    return () => clearInterval(timer);
  }, [attackActive, halted, intensified]);

  // 信号灯循环：短闪=点、长闪=划（节奏来自 content 的摩斯码字符串）。
  useEffect(() => {
    if (!attackActive || halted) return;
    const steps = buildMorseSignalSteps(morse);
    if (steps.length === 0) {
      setSignalOn(false);
      setLit(null);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const runStep = (index: number): void => {
      if (cancelled) return;
      if (index >= steps.length) {
        setSignalOn(false);
        setLit(null);
        timer = setTimeout(() => runStep(0), MORSE_CYCLE_PAUSE_MS);
        return;
      }
      const step = steps[index]!;
      if (step.kind === "on") {
        setSignalOn(true);
        setLit(
          step.tokenIndex !== null && step.charIndex !== null
            ? { tokenIndex: step.tokenIndex, charIndex: step.charIndex }
            : null,
        );
      } else {
        setSignalOn(false);
        setLit(null);
      }
      timer = setTimeout(() => runStep(index + 1), step.durationMs);
    };
    runStep(0);
    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
      setSignalOn(false);
      setLit(null);
    };
  }, [attackActive, halted, morse, morseReplayKey]);

  const returnToProjectPage = (): void => {
    const projectId = targetProject?.id;
    if (!projectId) return;
    const browser = useBrowserSession.getState();
    browser.showStoppedProject(projectId);
    const ui = useUiStore.getState();
    const existing = ui.windows.find((win) => win.app === "browser");
    if (existing) {
      if (existing.minimized) ui.restoreWindow(existing.id);
      ui.focusWindow(existing.id);
      return;
    }
    ui.openAppWindow({
      app: "browser",
      title: "浏览器",
      icon: "browser",
      dedupeKey: "browser",
      width: 900,
      height: 600,
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy || halted || submitLockRef.current) return;
    const value = input.trim();
    if (!value) {
      setError("请输入密码");
      setShakeKey((key) => key + 1);
      inputRef.current?.focus();
      return;
    }
    submitLockRef.current = true;
    setBusy(true);
    setError(null);
    const result = await validate(puzzleId, value);
    submitLockRef.current = false;
    setBusy(false);

    if (result.ok) {
      // 成功：立即写入并保存 ddosStopped，显示绿色状态约 1.5 秒后解除全屏并回到项目页
      setHalted(true);
      setSignalOn(false);
      setLit(null);
      setFlag("ddosStopped", true, { immediate: true });
      returnToProjectPage();
      if (haltTimerRef.current !== null) clearTimeout(haltTimerRef.current);
      haltTimerRef.current = setTimeout(() => {
        haltTimerRef.current = null;
        exitFullscreenSilently();
        setHalted(false);
      }, HALT_DISPLAY_MS);
      return;
    }

    if (result.error) {
      setError("无法连接服务器，请稍后重试");
      setSecondsLeft(timeLimit);
      setShakeKey((key) => key + 1);
      inputRef.current?.focus();
      return;
    }

    setError("密码错误");
    setSecondsLeft(timeLimit);
    setShakeKey((key) => key + 1);
    triggerIntensify(320000);
    setMorseReplayKey((key) => key + 1);
    inputRef.current?.focus();
  };

  if (!visible) return null;

  if (halted) {
    return (
      <div
        ref={overlayRef}
        className="xp-ddos-overlay is-halted"
        role="alertdialog"
        aria-modal="true"
        aria-label="攻击已停止"
      >
        <div className="xp-ddos-halted-box">
          <div className="xp-ddos-halted-title">ATTACK HALTED</div>
          <div className="xp-ddos-halted-sub">攻击已停止</div>
          <div className="xp-ddos-halted-note">正在恢复连接…</div>
        </div>
      </div>
    );
  }

  const morseTokens = morse ? morse.trim().split(/\s+/) : [];
  const progressPercent = Math.max(0, Math.min(100, (secondsLeft / timeLimit) * 100));

  return (
    <div
      ref={overlayRef}
      className={`xp-ddos-overlay ${intensified ? "is-intensified" : ""}`}
      role="alertdialog"
      aria-modal="true"
      aria-label="DDoS 攻击警报"
      onPointerDown={() => {
        if (attackActive) requestFullscreenSilently();
      }}
    >
      <div className="xp-ddos-frame">
        <div className="xp-ddos-warning xp-ddos-blink" role="alert">
          [WARNING] DDoS ATTACK DETECTED
        </div>

        <div className="xp-ddos-meta">
          <div className="xp-ddos-line">Target : {targetName}</div>
          <div className="xp-ddos-line xp-ddos-status">
            Status : UNDER ATTACK &nbsp;--&nbsp; ACCESS TEMPORARILY BLOCKED
          </div>
          <div className="xp-ddos-line xp-ddos-requests">
            Incoming requests : {requests.toLocaleString("en-US")} /s &nbsp;(↑)
          </div>
          <div className="xp-ddos-line">Traffic source &nbsp; : UNKNOWN / SPOOFED</div>
        </div>

        <div className="xp-ddos-countdown">
          <div className="xp-ddos-countdown-head">
            <span>倒计时</span>
            <span className={`xp-ddos-seconds ${urgent ? "is-urgent" : ""}`}>{secondsLeft}s</span>
          </div>
          <div className="xp-ddos-countdown-bar">
            <div
              className={`xp-ddos-countdown-fill ${urgent ? "is-urgent" : ""}`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        <div className="xp-ddos-signal-panel">
          <div className="xp-ddos-morse-label">MORSE SIGNAL</div>
          <div className="xp-ddos-morse-stage">
            <div
              className={`xp-ddos-signal ${signalOn ? "is-on" : ""}`}
              aria-hidden="true"
            />
            <div className="xp-ddos-morse-string" aria-label="摩斯密码信号">
              {morseTokens.length === 0 ? (
                <span className="xp-ddos-morse-empty">—</span>
              ) : (
                morseTokens.map((token, tokenIndex) => {
                  const chars = token
                    .split("")
                    .filter((ch): ch is "." | "-" => ch === "." || ch === "-");
                  return (
                    <span key={tokenIndex} className="xp-ddos-morse-token">
                      {chars.map((ch, charIndex) => {
                        const isLit =
                          lit !== null && lit.tokenIndex === tokenIndex && lit.charIndex === charIndex;
                        return (
                          <span key={charIndex} className={isLit ? "is-lit" : undefined}>
                            {ch}
                          </span>
                        );
                      })}
                      {tokenIndex < morseTokens.length - 1 ? " " : null}
                    </span>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <form className="xp-ddos-form" onSubmit={(event) => void handleSubmit(event)}>
          <div key={shakeKey} className={`xp-ddos-input-row ${error ? "xp-shake" : ""}`}>
            <input
              ref={inputRef}
              className="xp-ddos-input"
              type="text"
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                if (error) setError(null);
              }}
              placeholder="输入密码停止攻击"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={busy}
              aria-label="停止攻击密码"
            />
            <button type="submit" className="xp-ddos-submit" disabled={busy}>
              {busy ? "校验中…" : "停止攻击"}
            </button>
          </div>
          <div className="xp-ddos-error" role="alert">
            {error ?? ""}
          </div>
        </form>

        <div className="xp-ddos-foot">
          ACCESS BLOCKED · 桌面与窗口已锁定，输入正确密码以恢复连接
        </div>
      </div>
    </div>
  );
}
