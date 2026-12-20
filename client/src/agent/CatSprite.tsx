import type { ReactElement } from "react";

/**
 * 原创像素风小黑猫（16×16 网格手写 SVG）。
 * 使用 CSS 做轻微呼吸、眨眼、尾巴摆动（见 agent.css，支持 prefers-reduced-motion）。
 */
interface CatSpriteProps {
  size?: number;
  animated?: boolean;
  className?: string;
}

export function CatSprite({ size = 64, animated = true, className }: CatSpriteProps): ReactElement {
  return (
    <svg
      className={`xp-cat-sprite${animated ? " is-animated" : ""}${className ? ` ${className}` : ""}`}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {/* 尾巴（画在身体后面） */}
      <g className="xp-cat-tail">
        <rect x="12" y="13" width="2" height="1" fill="#12121a" />
        <rect x="13" y="12" width="2" height="1" fill="#12121a" />
        <rect x="14" y="10" width="1" height="2" fill="#12121a" />
        <rect x="14" y="9" width="1" height="1" fill="#1f1f2e" />
      </g>

      <g className="xp-cat-body">
        {/* 身体 */}
        <rect x="4" y="9" width="8" height="1" fill="#12121a" />
        <rect x="3" y="10" width="10" height="4" fill="#12121a" />
        <rect x="3" y="14" width="10" height="1" fill="#0c0c13" />
        {/* 胸口浅色毛 */}
        <rect x="6" y="10" width="4" height="3" fill="#202034" />
        <rect x="7" y="11" width="2" height="2" fill="#2a2a44" />
        {/* 前爪 */}
        <rect x="4" y="13" width="2" height="2" fill="#1a1a28" />
        <rect x="10" y="13" width="2" height="2" fill="#1a1a28" />

        {/* 头部 */}
        <rect x="2" y="3" width="12" height="1" fill="#12121a" />
        <rect x="2" y="4" width="12" height="4" fill="#12121a" />
        <rect x="3" y="8" width="10" height="1" fill="#12121a" />

        {/* 耳朵 */}
        <rect x="3" y="1" width="2" height="1" fill="#12121a" />
        <rect x="2" y="2" width="4" height="2" fill="#12121a" />
        <rect x="11" y="1" width="2" height="1" fill="#12121a" />
        <rect x="10" y="2" width="4" height="2" fill="#12121a" />
        {/* 内耳 */}
        <rect x="3" y="2" width="2" height="1" fill="#5a3a4a" />
        <rect x="11" y="2" width="2" height="1" fill="#5a3a4a" />
        {/* 头顶高光 */}
        <rect x="4" y="4" width="2" height="1" fill="#2a2a3e" />

        {/* 眼睛（眨眼动画分组） */}
        <g className="xp-cat-eyes">
          <rect x="4" y="5" width="2" height="2" fill="#ffd84a" />
          <rect x="10" y="5" width="2" height="2" fill="#ffd84a" />
          <rect x="4" y="5" width="1" height="1" fill="#fff4b0" />
          <rect x="10" y="5" width="1" height="1" fill="#fff4b0" />
          <rect x="5" y="6" width="1" height="1" fill="#1a1400" />
          <rect x="11" y="6" width="1" height="1" fill="#1a1400" />
        </g>

        {/* 鼻子与嘴 */}
        <rect x="7" y="7" width="2" height="1" fill="#d98fa0" />
        <rect x="6" y="8" width="4" height="1" fill="#202034" />

        {/* 胡须 */}
        <rect x="0" y="6" width="2" height="1" fill="#8f8fa8" />
        <rect x="0" y="8" width="1" height="1" fill="#8f8fa8" />
        <rect x="14" y="6" width="2" height="1" fill="#8f8fa8" />
        <rect x="15" y="8" width="1" height="1" fill="#8f8fa8" />
      </g>
    </svg>
  );
}
