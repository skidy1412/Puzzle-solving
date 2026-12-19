import type { ReactElement } from "react";

/**
 * 原创像素风账户头像：支持契约内置 key guest / owner / admin，未知 key 回退 guest 样式。
 */

interface PixelAvatarProps {
  avatar: string;
  size?: number;
  className?: string;
}

function GuestArt(): ReactElement {
  return (
    <>
      <rect width="16" height="16" fill="#cfe0ef" />
      <rect x="2" y="2" width="12" height="12" fill="#dcebf8" />
      <rect x="5" y="12" width="6" height="4" fill="#6f86a1" />
      <rect x="3" y="13" width="10" height="3" fill="#6f86a1" />
      <rect x="7" y="11" width="2" height="2" fill="#e8c39e" />
      <rect x="4" y="4" width="8" height="7" fill="#6f86a1" />
      <rect x="5" y="5" width="6" height="6" fill="#f0cfa8" />
      <rect x="5" y="5" width="6" height="1" fill="#5a6f88" />
      <rect x="4" y="6" width="1" height="4" fill="#5a6f88" />
      <rect x="11" y="6" width="1" height="4" fill="#5a6f88" />
      <rect x="6" y="7" width="1" height="1" fill="#333333" />
      <rect x="9" y="7" width="1" height="1" fill="#333333" />
      <rect x="7" y="9" width="2" height="1" fill="#c98b6b" />
    </>
  );
}

function OwnerArt(): ReactElement {
  return (
    <>
      <rect width="16" height="16" fill="#d6ead9" />
      <rect x="2" y="2" width="12" height="12" fill="#e3f1e5" />
      <rect x="3" y="13" width="10" height="3" fill="#3e6b52" />
      <rect x="6" y="12" width="4" height="2" fill="#3e6b52" />
      <rect x="5" y="2" width="6" height="2" fill="#2e2a28" />
      <rect x="4" y="3" width="8" height="6" fill="#2e2a28" />
      <rect x="5" y="5" width="6" height="6" fill="#f2d3b0" />
      <rect x="5" y="4" width="6" height="1" fill="#2e2a28" />
      <rect x="5" y="6" width="2" height="2" fill="#2e2a28" />
      <rect x="9" y="6" width="2" height="2" fill="#2e2a28" />
      <rect x="6" y="7" width="1" height="1" fill="#3b3b3b" />
      <rect x="9" y="7" width="1" height="1" fill="#3b3b3b" />
      <rect x="7" y="6" width="2" height="1" fill="#2e2a28" />
      <rect x="7" y="9" width="2" height="1" fill="#b98463" />
      <rect x="5" y="11" width="6" height="1" fill="#f2d3b0" />
    </>
  );
}

function AdminArt(): ReactElement {
  return (
    <>
      <rect width="16" height="16" fill="#2b3a55" />
      <rect x="2" y="2" width="12" height="12" fill="#344767" />
      <rect x="3" y="13" width="10" height="3" fill="#1f2a3d" />
      <rect x="6" y="12" width="4" height="2" fill="#1f2a3d" />
      <rect x="4" y="3" width="8" height="2" fill="#4a5a76" />
      <rect x="3" y="5" width="10" height="5" fill="#4a5a76" />
      <rect x="4" y="6" width="8" height="3" fill="#0f1b2c" />
      <rect x="5" y="7" width="2" height="1" fill="#4de2ff" />
      <rect x="9" y="7" width="2" height="1" fill="#4de2ff" />
      <rect x="5" y="11" width="6" height="1" fill="#4a5a76" />
      <rect x="3" y="5" width="1" height="1" fill="#6f84a6" />
    </>
  );
}

export function PixelAvatar({ avatar, size = 48, className }: PixelAvatarProps): ReactElement {
  let art: ReactElement;
  if (avatar === "owner") art = <OwnerArt />;
  else if (avatar === "admin") art = <AdminArt />;
  else art = <GuestArt />;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {art}
    </svg>
  );
}
