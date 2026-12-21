import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactElement } from "react";
import {
  BOOT_HINT_LAST_DESKTOP,
  BOOT_HINT_LAST_LOGIN,
  BOOT_HINT_TOUCH_LAST_DESKTOP,
  BOOT_HINT_TOUCH_LAST_LOGIN,
  advanceBootProgress,
  createBootProgress,
  getBootHint,
  isBootAdvanceKey,
  isBootAdvancePointer,
  resolveBootLineDelayMs,
  revealBootLine,
} from "../lib/boot";
import { isTouchDevice, readDeviceSnapshot } from "../lib/mobile";
import { useGameStore } from "../state/gameStore";

const EMPTY_BOOT_LINES: readonly { text: string; delayMs?: number }[] = [];

/**
 * 开机自检画面：首行按 delayMs（缺省 300）短暂延迟后出现并停住；
 * 之后每次只显示一行，必须玩家按 Enter 才显示下一行（不自动推进、不可点击/按键一键跳过）；
 * T-455（§22）：触屏设备上点击画面任意位置等价于按一次 Enter（同样逐行推进，不可一键跳过），
 * 底部提示文案改为“点击屏幕继续/进入登录/返回桌面”。
 * 最后一行推进后写 flags.biosSeen 并进入下一阶段。
 */
export function BootScreen(): ReactElement {
  const content = useGameStore((s) => s.content);
  const finishBoot = useGameStore((s) => s.finishBoot);
  const bootReturnTo = useGameStore((s) => s.bootReturnTo);
  const lines = content?.boot?.lines ?? EMPTY_BOOT_LINES;
  const [progress, setProgress] = useState(() => createBootProgress(lines.length));
  const progressRef = useRef(progress);
  const doneRef = useRef(false);
  const touchMode = isTouchDevice(readDeviceSnapshot());

  const finish = useCallback((): void => {
    if (doneRef.current) return;
    doneRef.current = true;
    finishBoot();
  }, [finishBoot]);

  // 空 lines 直接完成；否则首行延迟出现后停住，等待玩家 Enter / 触屏点击。
  useEffect(() => {
    doneRef.current = false;
    const initial = createBootProgress(lines.length);
    progressRef.current = initial;
    setProgress(initial);
    if (initial.completed) {
      finish();
      return;
    }
    const timer = setTimeout(() => {
      const next = revealBootLine(progressRef.current);
      progressRef.current = next;
      setProgress(next);
    }, resolveBootLineDelayMs(lines[0]));
    return () => clearTimeout(timer);
  }, [lines, finish]);

  const advanceOnce = useCallback((): void => {
    const current = progressRef.current;
    if (current.completed) return;
    const next = advanceBootProgress(current);
    if (next === current) return;
    progressRef.current = next;
    setProgress(next);
    if (next.completed) finish();
  }, [finish]);

  // 仅 Enter 推进一行；忽略其它按键、输入法组合与按住重复（鼠标点击仍不推进）。
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isBootAdvanceKey(event)) return;
      event.preventDefault();
      advanceOnce();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [advanceOnce]);

  // T-455：触屏点击画面任意位置推进一行（一次点击只推进一行；鼠标 pointerType=mouse 被忽略）。
  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (!isBootAdvancePointer(event)) return;
    advanceOnce();
  };

  const lastHint = bootReturnTo === "desktop" ? BOOT_HINT_LAST_DESKTOP : BOOT_HINT_LAST_LOGIN;
  const touchHint = touchMode
    ? bootReturnTo === "desktop"
      ? BOOT_HINT_TOUCH_LAST_DESKTOP
      : BOOT_HINT_TOUCH_LAST_LOGIN
    : undefined;
  const hint = getBootHint(progress, lastHint, touchHint);

  return (
    <div
      className={`xp-boot ${touchMode ? "is-touch-boot" : ""}`}
      role="application"
      aria-label="开机自检画面"
      onPointerUp={handlePointerUp}
    >
      <div className="xp-boot-inner">
        <div className="xp-boot-lines">
          {lines.slice(0, progress.shown).map((line, index) => (
            <div key={index} className="xp-boot-line">
              {line.text}
            </div>
          ))}
          <span className="xp-boot-cursor" aria-hidden="true" />
        </div>
      </div>
      <div className="xp-boot-hint" aria-live="polite">
        {hint ?? ""}
      </div>
    </div>
  );
}
