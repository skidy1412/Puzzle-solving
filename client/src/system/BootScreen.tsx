import { useEffect, useRef, useState, type ReactElement } from "react";
import { useGameStore } from "../state/gameStore";

/**
 * 开机自检画面：按 boot.lines 顺序与 delayMs 延迟显示；
 * 点击/按键可跳过；结束后写 flags.biosSeen 并进入下一阶段。
 */
export function BootScreen(): ReactElement {
  const content = useGameStore((s) => s.content);
  const finishBoot = useGameStore((s) => s.finishBoot);
  const lines = content?.boot?.lines ?? [];
  const [shown, setShown] = useState(0);
  const doneRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let index = 0;
    doneRef.current = false;

    const finish = (): void => {
      if (cancelled || doneRef.current) return;
      doneRef.current = true;
      finishBoot();
    };

    const step = (): void => {
      if (cancelled) return;
      if (index >= lines.length) {
        timer = setTimeout(finish, 800);
        return;
      }
      const line = lines[index];
      const delay = typeof line?.delayMs === "number" ? line.delayMs : 300;
      timer = setTimeout(() => {
        if (cancelled) return;
        const current = index;
        index += 1;
        setShown((prev) => Math.max(prev, current + 1));
        step();
      }, Math.max(0, delay));
    };

    step();

    const onSkip = (): void => finish();
    window.addEventListener("keydown", onSkip);
    window.addEventListener("pointerdown", onSkip);

    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
      window.removeEventListener("keydown", onSkip);
      window.removeEventListener("pointerdown", onSkip);
    };
  }, [lines, finishBoot]);

  return (
    <div className="xp-boot" role="application" aria-label="开机自检画面">
      <div className="xp-boot-inner">
        <div className="xp-boot-lines">
          {lines.slice(0, shown).map((line, index) => (
            <div key={index} className="xp-boot-line">
              {line.text}
            </div>
          ))}
          <span className="xp-boot-cursor" aria-hidden="true" />
        </div>
      </div>
      <div className="xp-boot-skip">按任意键或点击鼠标跳过</div>
    </div>
  );
}
