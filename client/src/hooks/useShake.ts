import { useEffect, useRef, useState } from "react";

/**
 * 失败抖动动画辅助：触发一次 xp-shake（不重挂载输入框，保留用户输入与焦点）。
 */
export function useShake(): {
  shaking: boolean;
  triggerShake: () => void;
  onAnimationEnd: () => void;
} {
  const [shaking, setShaking] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, []);

  const triggerShake = (): void => {
    setShaking(false);
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      setShaking(true);
    }, 10);
  };

  const onAnimationEnd = (): void => {
    setShaking(false);
  };

  return { shaking, triggerShake, onAnimationEnd };
}
