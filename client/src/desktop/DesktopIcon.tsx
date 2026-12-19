import type { MouseEvent, ReactElement } from "react";
import type { GameFile } from "../api/types";
import { PixelIcon, iconForFile } from "../components/PixelIcon";

interface DesktopIconProps {
  file: GameFile;
  selected: boolean;
  onSelect: (id: string) => void;
  onOpen: (file: GameFile) => void;
  onContextMenu?: (event: MouseEvent, file: GameFile) => void;
}

/** 桌面图标：单击选中，双击（或回车）打开，右键弹出菜单。 */
export function DesktopIcon({
  file,
  selected,
  onSelect,
  onOpen,
  onContextMenu,
}: DesktopIconProps): ReactElement {
  return (
    <button
      type="button"
      className={`xp-desktop-icon ${selected ? "is-selected" : ""}`}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(file.id);
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
        onOpen(file);
      }}
      onContextMenu={(event) => {
        event.stopPropagation();
        if (onContextMenu) onContextMenu(event, file);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          onOpen(file);
        }
      }}
      title={file.name}
      aria-label={`${file.name}（双击打开）`}
    >
      <span className="xp-desktop-icon-glyph">
        <PixelIcon name={iconForFile(file)} size={42} />
      </span>
      <span className="xp-desktop-icon-label">{file.name}</span>
    </button>
  );
}
