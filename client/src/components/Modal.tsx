import type { ReactElement, ReactNode } from "react";
import { createPortal } from "react-dom";
import { CloseGlyph } from "./glyphs";

interface ModalProps {
  title: string;
  onClose?: () => void;
  width?: number | string;
  className?: string;
  titleClassName?: string;
  children: ReactNode;
}

/** 复古风格模态对话框（通过 Portal 渲染到 body 最上层）。 */
export function Modal({
  title,
  onClose,
  width = 420,
  className,
  titleClassName,
  children,
}: ModalProps): ReactElement {
  return createPortal(
    <div className="xp-modal-backdrop">
      <div
        className={`xp-dialog ${className ?? ""}`}
        style={{ width }}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className={`xp-titlebar xp-dialog-titlebar ${titleClassName ?? ""}`}>
          <span className="xp-titlebar-title">{title}</span>
          {onClose && (
            <div className="xp-titlebar-buttons">
              <button
                type="button"
                className="xp-titlebar-btn xp-titlebar-close"
                onClick={onClose}
                aria-label="关闭"
              >
                <CloseGlyph />
              </button>
            </div>
          )}
        </div>
        <div className="xp-dialog-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
