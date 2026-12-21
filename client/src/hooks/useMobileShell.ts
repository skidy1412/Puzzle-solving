import { useEffect, useState } from "react";
import {
  applyMobileShellClasses,
  classifyMobileShell,
  clearMobileShellClasses,
  getViewportSize,
  isTextEntryElement,
  readDeviceSnapshot,
} from "../lib/mobile";

export interface MobileShellState {
  touch: boolean;
  landscape: boolean;
  portrait: boolean;
}

function readShellState(): MobileShellState {
  const shell = classifyMobileShell(readDeviceSnapshot());
  return { touch: shell.touch, landscape: shell.landscape, portrait: shell.portrait };
}

function scrollElementIntoView(el: Element | null): void {
  if (!(el instanceof HTMLElement)) return;
  const tag = el.tagName;
  const inputType = tag === "INPUT" ? (el as HTMLInputElement).type : null;
  if (!isTextEntryElement(tag, inputType, el.isContentEditable === true)) return;
  try {
    el.scrollIntoView({ block: "center", inline: "nearest" });
  } catch {
    // 忽略旧环境不支持 options 的情况
    try {
      el.scrollIntoView();
    } catch {
      // 忽略
    }
  }
}

/**
 * 手机端全局外壳（T-455 / docs/ARCHITECTURE.md §22.1）：
 * - 监听 resize / orientationchange / visualViewport，维护 --xp-vw / --xp-vh 与 documentElement class；
 * - 触屏下输入框聚焦（focusin）及键盘改变视口高度后，把当前输入框滚入可视区域（键盘避让）；
 * - 桌面端（非触屏）不写任何 class/变量，行为与外观完全不变。
 */
export function useMobileShell(): MobileShellState {
  const [state, setState] = useState<MobileShellState>(() => readShellState());

  useEffect(() => {
    let focusTimer: ReturnType<typeof setTimeout> | null = null;
    let scrollTimer: ReturnType<typeof setTimeout> | null = null;

    const sync = (): void => {
      const snapshot = readDeviceSnapshot();
      const viewport = getViewportSize();
      applyMobileShellClasses(snapshot, viewport);
      const shell = classifyMobileShell(snapshot);
      setState((prev) =>
        prev.touch === shell.touch && prev.landscape === shell.landscape && prev.portrait === shell.portrait
          ? prev
          : { touch: shell.touch, landscape: shell.landscape, portrait: shell.portrait },
      );
    };

    const scheduleActiveScroll = (): void => {
      if (scrollTimer !== null) clearTimeout(scrollTimer);
      scrollTimer = null;
      if (!classifyMobileShell(readDeviceSnapshot()).touch) return;
      scrollTimer = setTimeout(() => {
        scrollTimer = null;
        if (typeof document === "undefined") return;
        scrollElementIntoView(document.activeElement);
      }, 150);
    };

    const onResize = (): void => sync();
    const onOrientation = (): void => {
      sync();
      scheduleActiveScroll();
    };
    const onVisualViewportResize = (): void => {
      sync();
      scheduleActiveScroll();
    };
    const onVisualViewportScroll = (): void => sync();

    const onFocusIn = (event: FocusEvent): void => {
      if (!classifyMobileShell(readDeviceSnapshot()).touch) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (focusTimer !== null) clearTimeout(focusTimer);
      focusTimer = setTimeout(() => {
        focusTimer = null;
        scrollElementIntoView(target);
      }, 120);
    };

    sync();

    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onOrientation);
    window.addEventListener("focusin", onFocusIn);
    const visualViewport = typeof window.visualViewport !== "undefined" ? window.visualViewport : null;
    visualViewport?.addEventListener("resize", onVisualViewportResize);
    visualViewport?.addEventListener("scroll", onVisualViewportScroll);

    let coarseQuery: MediaQueryList | null = null;
    try {
      if (typeof window.matchMedia === "function") coarseQuery = window.matchMedia("(pointer: coarse)");
    } catch {
      coarseQuery = null;
    }
    const onMediaChange = (): void => sync();
    coarseQuery?.addEventListener?.("change", onMediaChange);

    return () => {
      if (focusTimer !== null) clearTimeout(focusTimer);
      if (scrollTimer !== null) clearTimeout(scrollTimer);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onOrientation);
      window.removeEventListener("focusin", onFocusIn);
      visualViewport?.removeEventListener("resize", onVisualViewportResize);
      visualViewport?.removeEventListener("scroll", onVisualViewportScroll);
      coarseQuery?.removeEventListener?.("change", onMediaChange);
      clearMobileShellClasses();
    };
  }, []);

  return state;
}
