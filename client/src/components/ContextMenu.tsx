import { useEffect, type ReactElement } from "react";
import { createPortal } from "react-dom";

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

const MENU_WIDTH = 148;
const MENU_ITEM_HEIGHT = 26;
const VIEWPORT_MARGIN = 6;

/** 复古右键菜单（Portal 渲染，点击菜单外或按 Esc 关闭）。 */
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

  const viewportW = typeof window !== "undefined" ? window.innerWidth : 1024;
  const viewportH = typeof window !== "undefined" ? window.innerHeight : 768;
  const menuH = items.length * MENU_ITEM_HEIGHT + 8;
  const left = Math.max(VIEWPORT_MARGIN, Math.min(x, viewportW - MENU_WIDTH - VIEWPORT_MARGIN));
  const top = Math.max(VIEWPORT_MARGIN, Math.min(y, viewportH - menuH - VIEWPORT_MARGIN));

  return createPortal(
    <div
      className="xp-context-menu"
      role="menu"
      style={{ left, top, width: MENU_WIDTH }}
      onPointerDown={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.label}
          type="button"
          role="menuitem"
          className="xp-context-menu-item"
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
