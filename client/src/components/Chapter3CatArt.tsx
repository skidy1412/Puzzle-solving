import type { ReactElement } from "react";

interface Chapter3CatArtProps {
  /** 视觉姿态：走 / 坐 / 趴（不改变 SVG 语义，由 CSS 类控制姿态差异）。 */
  pose?: "walk" | "sit" | "lie";
  className?: string;
}

/**
 * 第三章收尾用的黑猫剪影（手写 SVG，不依赖外部素材/真实品牌）。
 * 仅作装饰：aria-hidden；不包含任何文字。
 */
export function Chapter3CatArt({ pose = "sit", className }: Chapter3CatArtProps): ReactElement {
  return (
    <svg
      className={`xp-ch3-catart xp-ch3-catart--${pose} ${className ?? ""}`}
      viewBox="0 0 120 96"
      role="presentation"
      aria-hidden="true"
      focusable="false"
    >
      {/* 尾巴 */}
      <path
        d="M92 70 C112 68 114 44 100 36 C106 48 100 58 88 60 Z"
        fill="currentColor"
      />
      {/* 身体 */}
      <ellipse cx="62" cy="66" rx="34" ry="22" fill="currentColor" />
      {/* 头 */}
      <circle cx="32" cy="46" r="20" fill="currentColor" />
      {/* 耳朵 */}
      <path d="M16 34 L14 12 L32 24 Z" fill="currentColor" />
      <path d="M36 24 L52 12 L50 34 Z" fill="currentColor" />
      {/* 眼睛 */}
      <ellipse cx="25" cy="46" rx="3" ry="3.6" fill="#f2e7b8" />
      <ellipse cx="40" cy="46" rx="3" ry="3.6" fill="#f2e7b8" />
      {/* 前爪 */}
      <rect x="26" y="82" width="14" height="8" rx="4" fill="currentColor" />
      <rect x="46" y="82" width="14" height="8" rx="4" fill="currentColor" />
    </svg>
  );
}
