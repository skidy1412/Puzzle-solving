import { useEffect, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { computeContextMenuLayout, getViewportSize, isTouchDevice, readDeviceSnapshot } from "../lib/mobile";

export interface ContextMenuItem {
  label: string;
  onSelect: () => void;
  disabled?: boolean;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

/** 复古右键菜单（Portal 渲染，点击菜单外或按 Esc 关闭）；T-455：按视口适配、触屏项高 ≥36px、过长可滚动。 */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps): ReactElement {
  useEffect(() => {
    const handleClose = (): void => onClose();
    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("pointerdown", handleClose);
    window.addEventListener("keydown", handleKey);
    window.addEventListener("resize", handleClose);
    window.addEventListener("blur", handleClose);
    return () => {
      window.removeEventListener("pointerdown", handleClose);
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", handleClose);
      window.removeEventListener("blur", handleClose);
    };
  }, [onClose]);

  const touch = isTouchDevice(readDeviceSnapshot());
  const viewport = touch
    ? getViewportSize()
    : {
        width: typeof window !== "undefined" ? window.innerWidth : 1024,
        height: typeof window !== "undefined" ? window.innerHeight : 768,
      };
  const layout = computeContextMenuLayout({ x, y, itemCount: items.length, viewport, touch });

  return createPortal(
    <div
      className="xp-context-menu"
      role="menu"
      style={{
        left: layout.left,
        top: layout.top,
        width: layout.width,
        maxHeight: layout.maxHeight,
        overflowY: "auto",
      }}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          className="xp-context-menu-item"
          style={{ height: layout.itemHeight }}
          disabled={item.disabled}
          onClick={() => {
            onClose();
            item.onSelect();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>,
    document.body,
  );
}
