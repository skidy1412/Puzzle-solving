import type { CSSProperties, PointerEvent as ReactPointerEvent, ReactElement, ReactNode } from "react";
import { PixelIcon } from "../components/PixelIcon";
import { CloseGlyph, MaximizeGlyph, MinimizeGlyph, RestoreGlyph } from "../components/glyphs";
import {
  TOUCH_TASKBAR_HEIGHT,
  clampWindowPosition,
  getViewportSize,
  isTouchDevice,
  readDeviceSnapshot,
} from "../lib/mobile";
import { TASKBAR_HEIGHT, useUiStore, type WindowState } from "../state/uiStore";

interface WindowFrameProps {
  win: WindowState;
  active: boolean;
  children: ReactNode;
}

const MIN_VISIBLE_X = 80;
const TITLEBAR_HEIGHT = 24;

/** 复古窗口外框：标题栏拖动、最小化、最大化/还原、关闭、点击聚焦置顶。 */
export function WindowFrame({ win, active, children }: WindowFrameProps): ReactElement {
  const focusWindow = useUiStore((s) => s.focusWindow);
  const closeWindow = useUiStore((s) => s.closeWindow);
  const minimizeWindow = useUiStore((s) => s.minimizeWindow);
  const toggleMaximize = useUiStore((s) => s.toggleMaximize);
  const moveWindow = useUiStore((s) => s.moveWindow);

  const handleTitlePointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target && target.closest(".xp-titlebar-buttons")) return;
    if (win.maximized) return;

    const startX = event.clientX;
    const startY = event.clientY;
    const origX = win.x;
    const origY = win.y;
    const width = win.width;
    // T-455（§22.2）：触屏下使用动态视口（visualViewport）与触屏任务栏高度，桌面端保持 innerWidth/innerHeight。
    const touch = isTouchDevice(readDeviceSnapshot());
    const taskbarHeight = touch ? TOUCH_TASKBAR_HEIGHT : TASKBAR_HEIGHT;

    const onMove = (ev: PointerEvent): void => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const viewport = touch
        ? getViewportSize()
        : {
            width: typeof window !== "undefined" ? window.innerWidth : 1024,
            height: typeof window !== "undefined" ? window.innerHeight : 768,
          };
      const next = clampWindowPosition({
        x: origX + dx,
        y: origY + dy,
        width,
        viewport,
        taskbarHeight,
        minVisibleX: MIN_VISIBLE_X,
        titlebarHeight: TITLEBAR_HEIGHT,
      });
      moveWindow(win.id, next.x, next.y);
    };

    const finish = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
    };

    const onUp = (): void => {
      finish();
    };

    const onCancel = (): void => {
      finish();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
  };

  const style: CSSProperties = win.maximized
    ? { zIndex: win.z }
    : { left: win.x, top: win.y, width: win.width, height: win.height, zIndex: win.z };

  return (
    <div
      className={`xp-window ${active ? "is-active" : ""} ${win.maximized ? "is-maximized" : ""} ${win.minimized ? "is-minimized" : ""}`}
      style={style}
      role="dialog"
      aria-label={win.title}
      onPointerDownCapture={() => {
        if (!active) focusWindow(win.id);
      }}
    >
      <div
        className="xp-titlebar"
        onPointerDown={handleTitlePointerDown}
        onDoubleClick={(event) => {
          const target = event.target as HTMLElement | null;
          if (target && target.closest(".xp-titlebar-buttons")) return;
          toggleMaximize(win.id);
        }}
      >
        <span className="xp-titlebar-icon">
          <PixelIcon name={win.icon} size={16} />
        </span>
        <span className="xp-titlebar-title">{win.title}</span>
        <div className="xp-titlebar-buttons">
          <button
            type="button"
            className="xp-titlebar-btn"
            onClick={() => minimizeWindow(win.id)}
            aria-label="最小化"
            title="最小化"
          >
            <MinimizeGlyph />
          </button>
          <button
            type="button"
            className="xp-titlebar-btn"
            onClick={() => toggleMaximize(win.id)}
            aria-label={win.maximized ? "还原" : "最大化"}
            title={win.maximized ? "还原" : "最大化"}
          >
            {win.maximized ? <RestoreGlyph /> : <MaximizeGlyph />}
          </button>
          <button
            type="button"
            className="xp-titlebar-btn xp-titlebar-close"
            onClick={() => closeWindow(win.id)}
            aria-label="关闭"
            title="关闭"
          >
            <CloseGlyph />
          </button>
        </div>
      </div>
      <div className="xp-window-body">{children}</div>
    </div>
  );
}
