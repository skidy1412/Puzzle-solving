import type { DragEvent, MouseEvent, ReactElement } from "react";
import { PixelIcon } from "../components/PixelIcon";
import { useTouchGesture } from "../hooks/useTouchGesture";

interface DesktopIconProps {
  id: string;
  name: string;
  /** 像素图标 key（文件类型图标/特殊图标/白猫等） */
  icon: string;
  selected: boolean;
  /** M2（8.3.8）：是否允许拖拽（仅第二章非 2026 场景文件图标） */
  draggable?: boolean;
  /** 拖拽悬停高亮 */
  dragOver?: boolean;
  /** M2 v0.3（10.3）：清理倒计时中已复制到软盘的文件（显示“已复制”角标并置灰） */
  collected?: boolean;
  /** T-455（§22.2）：触屏设备（单击即打开；桌面鼠标仍双击打开） */
  touchMode?: boolean;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onContextMenu?: (event: MouseEvent, id: string) => void;
  /** T-455（§22.2）：触屏长按约 500ms 弹出右键菜单（坐标为触点） */
  onLongPress?: (id: string, x: number, y: number) => void;
  /** T-455（§22.2）：触屏 Pointer Events 拖拽（替代 HTML5 DnD） */
  onTouchDragStart?: (id: string) => void;
  onTouchDragMove?: (id: string, x: number, y: number) => void;
  onTouchDragEnd?: (sourceId: string, x: number, y: number) => void;
  onTouchDragCancel?: () => void;
  onDragStart?: (id: string) => void;
  onDragOver?: (id: string) => void;
  onDragLeave?: (id: string) => void;
  onDrop?: (targetId: string, sourceId: string) => void;
  onDragEnd?: () => void;
}

const DRAG_MIME = "text/plain";

/** 桌面图标：单击选中，双击（或回车）打开，右键弹出菜单；必要时支持 HTML5 拖拽合并；触屏单击打开/长按菜单/Pointer 拖拽。 */
export function DesktopIcon({
  id,
  name,
  icon,
  selected,
  draggable = false,
  dragOver = false,
  collected = false,
  touchMode = false,
  onSelect,
  onOpen,
  onContextMenu,
  onLongPress,
  onTouchDragStart,
  onTouchDragMove,
  onTouchDragEnd,
  onTouchDragCancel,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: DesktopIconProps): ReactElement {
  const gesture = useTouchGesture({
    sourceId: id,
    canDrag: draggable && Boolean(onTouchDragStart),
    handlers: {
      onTap: () => {
        onOpen(id);
      },
      onLongPress: (x, y) => {
        if (onLongPress) onLongPress(id, x, y);
      },
      onDragStart: () => onTouchDragStart?.(id),
      onDragMove: (x, y) => onTouchDragMove?.(id, x, y),
      onDragEnd: (x, y) => onTouchDragEnd?.(id, x, y),
      onDragCancel: () => onTouchDragCancel?.(),
    },
  });

  const handleDragStart = (event: DragEvent<HTMLButtonElement>): void => {
    if (!draggable || !onDragStart) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(DRAG_MIME, id);
    onDragStart(id);
  };

  const handleDragOver = (event: DragEvent<HTMLButtonElement>): void => {
    if (!onDragOver) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    onDragOver(id);
  };

  const handleDrop = (event: DragEvent<HTMLButtonElement>): void => {
    if (!onDrop) return;
    event.preventDefault();
    const sourceId = event.dataTransfer.getData(DRAG_MIME) || event.dataTransfer.getData("application/x-desktop-file");
    onDrop(id, sourceId);
  };

  return (
    <button
      type="button"
      className={`xp-desktop-icon ${selected ? "is-selected" : ""} ${dragOver ? "is-dragover" : ""} ${collected ? "is-collected" : ""}`}
      data-desktop-icon-id={id}
      draggable={draggable}
      onPointerDown={(event) => {
        gesture.onPointerDown(event);
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (gesture.consumeClickSuppression()) return;
        onSelect(id);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        if (gesture.isTouchRecent()) return;
        onOpen(id);
      }}
      onContextMenu={(event) => {
        event.stopPropagation();
        if (gesture.shouldSuppressContextMenu()) {
          event.preventDefault();
          return;
        }
        if (onContextMenu) onContextMenu(event, id);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          onOpen(id);
        }
      }}
      onDragStart={draggable ? handleDragStart : undefined}
      onDragOver={onDragOver ? handleDragOver : undefined}
      onDragLeave={onDragLeave ? () => onDragLeave(id) : undefined}
      onDrop={onDrop ? handleDrop : undefined}
      onDragEnd={onDragEnd}
      title={collected ? `${name}（已复制到软盘）` : name}
      aria-label={`${name}${collected ? "（已复制）" : ""}（${touchMode ? "点击打开，长按更多" : "双击打开"}）`}
    >
      <span className="xp-desktop-icon-glyph">
        <PixelIcon name={icon} size={42} />
      </span>
      <span className="xp-desktop-icon-label">{name}</span>
      {collected && (
        <span className="xp-desktop-icon-badge" aria-hidden="true">
          已复制
        </span>
      )}
    </button>
  );
}
