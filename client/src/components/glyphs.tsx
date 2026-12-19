import type { ReactElement } from "react";
import { PixelIcon } from "./PixelIcon";

/** 窗口标题栏按钮的像素风小图标。 */

export function MinimizeGlyph(): ReactElement {
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="1" y="6" width="6" height="1" fill="currentColor" />
    </svg>
  );
}

export function MaximizeGlyph(): ReactElement {
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="1" y="1" width="6" height="1" fill="currentColor" />
      <rect x="1" y="2" width="1" height="5" fill="currentColor" />
      <rect x="6" y="2" width="1" height="5" fill="currentColor" />
      <rect x="1" y="6" width="6" height="1" fill="currentColor" />
    </svg>
  );
}

export function RestoreGlyph(): ReactElement {
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="2" y="1" width="5" height="1" fill="currentColor" />
      <rect x="6" y="2" width="1" height="4" fill="currentColor" />
      <rect x="0" y="2" width="1" height="1" fill="currentColor" />
      <rect x="1" y="3" width="5" height="1" fill="currentColor" />
      <rect x="1" y="4" width="1" height="3" fill="currentColor" />
      <rect x="5" y="4" width="1" height="3" fill="currentColor" />
      <rect x="1" y="6" width="5" height="1" fill="currentColor" />
    </svg>
  );
}

export function CloseGlyph(): ReactElement {
  return (
    <svg width="8" height="8" viewBox="0 0 8 8" shapeRendering="crispEdges" aria-hidden="true">
      <rect x="1" y="1" width="1" height="1" fill="currentColor" />
      <rect x="2" y="2" width="1" height="1" fill="currentColor" />
      <rect x="3" y="3" width="1" height="1" fill="currentColor" />
      <rect x="4" y="4" width="1" height="1" fill="currentColor" />
      <rect x="5" y="5" width="1" height="1" fill="currentColor" />
      <rect x="6" y="6" width="1" height="1" fill="currentColor" />
      <rect x="6" y="1" width="1" height="1" fill="currentColor" />
      <rect x="5" y="2" width="1" height="1" fill="currentColor" />
      <rect x="4" y="3" width="1" height="1" fill="currentColor" />
      <rect x="3" y="4" width="1" height="1" fill="currentColor" />
      <rect x="2" y="5" width="1" height="1" fill="currentColor" />
      <rect x="1" y="6" width="1" height="1" fill="currentColor" />
    </svg>
  );
}

/** 开始菜单图标：使用原创像素电脑图标（不使用任何真实系统品牌 logo）。 */
export function StartLogo({ size = 18 }: { size?: number }): ReactElement {
  return <PixelIcon name="computer" size={size} />;
}
