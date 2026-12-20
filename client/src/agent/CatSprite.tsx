import type { ReactElement } from "react";
import catUrl from "./assets/cat.png";

/**
 * 小黑猫「煤球」形象：用户提供的动漫 Q 版黑猫透明底 PNG（512×512，由 Vite 打包进资源）。
 * 悬浮呼吸 / hover 轻晃 / 柔和描边光晕等动效由 agent.css 提供，支持 prefers-reduced-motion。
 * 默认 64px；面板头像、空状态等可按需传入不同 size。
 */
interface CatSpriteProps {
  size?: number;
  animated?: boolean;
  className?: string;
}

export function CatSprite({ size = 64, animated = true, className }: CatSpriteProps): ReactElement {
  return (
    <img
      className={`xp-cat-sprite${animated ? " is-animated" : ""}${className ? ` ${className}` : ""}`}
      src={catUrl}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      decoding="async"
    />
  );
}
