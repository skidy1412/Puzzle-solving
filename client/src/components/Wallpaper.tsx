import type { ReactElement } from "react";

/**
 * 桌面壁纸：内置原创像素风壁纸（第一章 classic-blue / classic-teal / classic-gray；
 * 第二章 pitch-old 老看台 / terminal-2026 极简远程终端风；
 * 第三章 desk-frozen 冻结的 2003 工位机桌面 / modern-2026 2026 结局层现代桌面），未知 key 回退 classic-blue；
 * 以 "/" 或 "http" 开头的值按 URL 渲染。
 */

interface WallpaperProps {
  wallpaper: string;
}

function ClassicBlueArt(): ReactElement {
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="320" height="200" fill="#0b2a63" />
      <rect y="38" width="320" height="34" fill="#0e3274" />
      <rect y="72" width="320" height="38" fill="#123d8a" />
      <rect y="110" width="320" height="42" fill="#16489e" />
      <rect y="152" width="320" height="48" fill="#0a2252" />
      <rect x="24" y="18" width="3" height="3" fill="#a9c8ff" />
      <rect x="62" y="34" width="2" height="2" fill="#7fa6ef" />
      <rect x="96" y="14" width="2" height="2" fill="#a9c8ff" />
      <rect x="140" y="44" width="3" height="3" fill="#7fa6ef" />
      <rect x="188" y="20" width="2" height="2" fill="#a9c8ff" />
      <rect x="224" y="48" width="2" height="2" fill="#7fa6ef" />
      <rect x="286" y="24" width="3" height="3" fill="#a9c8ff" />
      <rect x="44" y="58" width="2" height="2" fill="#5d88dc" />
      <rect x="164" y="68" width="2" height="2" fill="#5d88dc" />
      <rect x="256" y="62" width="2" height="2" fill="#5d88dc" />
      <rect x="272" y="30" width="18" height="18" fill="#f2e6a8" />
      <rect x="270" y="33" width="2" height="12" fill="#f2e6a8" />
      <rect x="290" y="33" width="2" height="12" fill="#f2e6a8" />
      <rect x="276" y="26" width="10" height="2" fill="#f2e6a8" />
      <rect x="276" y="50" width="10" height="2" fill="#f2e6a8" />
      <rect x="278" y="36" width="4" height="4" fill="#d9c980" />
      <rect x="0" y="152" width="56" height="10" fill="#071a40" />
      <rect x="12" y="142" width="30" height="10" fill="#071a40" />
      <rect x="22" y="132" width="12" height="10" fill="#071a40" />
      <rect x="56" y="152" width="40" height="10" fill="#092049" />
      <rect x="64" y="144" width="22" height="8" fill="#092049" />
      <rect x="180" y="152" width="70" height="10" fill="#071a40" />
      <rect x="196" y="142" width="38" height="10" fill="#071a40" />
      <rect x="208" y="134" width="16" height="8" fill="#071a40" />
      <rect x="250" y="152" width="70" height="10" fill="#092049" />
      <rect x="264" y="146" width="36" height="6" fill="#092049" />
      <rect x="0" y="162" width="320" height="38" fill="#061634" />
      <rect x="0" y="162" width="320" height="1" fill="#1b4aa0" />
      {Array.from({ length: 20 }, (_, i) => (
        <rect key={`g${i}`} x={i * 16} y={170} width="1" height="30" fill="#0c2450" />
      ))}
      {Array.from({ length: 5 }, (_, i) => (
        <rect key={`h${i}`} x="0" y={170 + i * 6} width="320" height="1" fill="#0c2450" />
      ))}
    </svg>
  );
}

function ClassicTealArt(): ReactElement {
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="320" height="200" fill="#0d6b6b" />
      <rect y="34" width="320" height="36" fill="#0f7a78" />
      <rect y="70" width="320" height="40" fill="#128b86" />
      <rect y="110" width="320" height="44" fill="#0b5c5d" />
      <rect y="154" width="320" height="46" fill="#083f45" />
      <rect x="36" y="42" width="34" height="8" fill="#8fd6cf" />
      <rect x="28" y="50" width="50" height="8" fill="#7cc9c3" />
      <rect x="44" y="34" width="18" height="8" fill="#a8e4dc" />
      <rect x="196" y="36" width="44" height="8" fill="#8fd6cf" />
      <rect x="188" y="44" width="60" height="8" fill="#7cc9c3" />
      <rect x="208" y="28" width="20" height="8" fill="#a8e4dc" />
      <rect x="238" y="56" width="26" height="6" fill="#5fb3ad" />
      <rect x="86" y="64" width="20" height="6" fill="#5fb3ad" />
      <rect x="64" y="74" width="22" height="6" fill="#a8e4dc" />
      <rect x="100" y="82" width="18" height="6" fill="#7cc9c3" />
      <rect x="0" y="154" width="70" height="12" fill="#06353c" />
      <rect x="12" y="142" width="42" height="12" fill="#06353c" />
      <rect x="24" y="132" width="20" height="10" fill="#06353c" />
      <rect x="120" y="154" width="80" height="12" fill="#074049" />
      <rect x="140" y="144" width="44" height="10" fill="#074049" />
      <rect x="156" y="134" width="20" height="10" fill="#074049" />
      <rect x="240" y="154" width="80" height="12" fill="#06353c" />
      <rect x="258" y="146" width="44" height="8" fill="#06353c" />
      <rect x="0" y="166" width="320" height="34" fill="#04292f" />
      <rect x="0" y="166" width="320" height="1" fill="#1c8c86" />
      {Array.from({ length: 13 }, (_, i) => (
        <rect key={`t${i}`} x={i * 26} y={172} width="2" height="20" fill="#0a4248" />
      ))}
    </svg>
  );
}

function ClassicGrayArt(): ReactElement {
  const cells: ReactElement[] = [];
  for (let y = 0; y < 200; y += 8) {
    for (let x = 0; x < 320; x += 8) {
      if (((x / 8 + y / 8) % 2 + 2) % 2 === 0) {
        cells.push(<rect key={`d${x}-${y}`} x={x} y={y} width="8" height="8" fill="#6f6f78" />);
      }
    }
  }
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="320" height="200" fill="#5a5a63" />
      {cells}
      <rect x="0" y="0" width="320" height="14" fill="#3f3f47" />
      <rect x="0" y="14" width="320" height="2" fill="#8a8a95" />
      <rect x="0" y="186" width="320" height="14" fill="#3f3f47" />
      <rect x="24" y="98" width="272" height="2" fill="#8a8a95" />
      <rect x="44" y="90" width="16" height="8" fill="#7e7e88" />
      <rect x="260" y="90" width="16" height="8" fill="#7e7e88" />
      <rect x="80" y="82" width="8" height="8" fill="#7e7e88" />
      <rect x="232" y="82" width="8" height="8" fill="#7e7e88" />
    </svg>
  );
}

/** 第二章：老看台像素风占位（原创 SVG：看台、顶棚、球场与灯光，不含任何真实标志）。 */
function PitchOldArt(): ReactElement {
  const seats: ReactElement[] = [];
  const seatColors = ["#8f2f2f", "#a13a34", "#c9c4b4", "#7a2626", "#b04a3e"];
  for (let row = 0; row < 7; row += 1) {
    for (let col = 0; col < 40; col += 1) {
      const seed = (row * 37 + col * 19) % 11;
      if (seed === 0) continue;
      seats.push(
        <rect
          key={`s${row}-${col}`}
          x={col * 8 + (row % 2) * 4}
          y={58 + row * 9}
          width="4"
          height="4"
          fill={seatColors[(row * 3 + col) % seatColors.length]}
          opacity={row < 3 ? 0.85 : 0.65}
        />,
      );
    }
  }
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="pitch-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#101a2e" />
          <stop offset="60%" stopColor="#243352" />
          <stop offset="100%" stopColor="#3d4a63" />
        </linearGradient>
        <linearGradient id="pitch-grass" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2f6a35" />
          <stop offset="100%" stopColor="#1c4423" />
        </linearGradient>
      </defs>
      <rect width="320" height="200" fill="url(#pitch-sky)" />
      {/* 灯光柱 */}
      <rect x="24" y="14" width="2" height="42" fill="#0b1220" />
      <rect x="14" y="10" width="22" height="8" fill="#0b1220" />
      {[16, 20, 24, 28, 32].map((x) => (
        <rect key={`l1-${x}`} x={x} y="11" width="2" height="2" fill="#fff2b0" opacity="0.95" />
      ))}
      <rect x="294" y="14" width="2" height="42" fill="#0b1220" />
      <rect x="284" y="10" width="22" height="8" fill="#0b1220" />
      {[286, 290, 294, 298, 302].map((x) => (
        <rect key={`l2-${x}`} x={x} y="11" width="2" height="2" fill="#fff2b0" opacity="0.95" />
      ))}
      {/* 顶棚 */}
      <rect x="0" y="24" width="320" height="12" fill="#1a2233" />
      <rect x="0" y="36" width="320" height="4" fill="#2b364d" />
      {Array.from({ length: 16 }, (_, i) => (
        <rect key={`roof-${i}`} x={i * 20 + 6} y="30" width="8" height="6" fill="#111827" />
      ))}
      {/* 看台 */}
      <rect x="0" y="40" width="320" height="82" fill="#2a2f3d" />
      <rect x="0" y="40" width="320" height="6" fill="#3a4254" />
      {seats}
      {[0, 1, 2, 3, 4].map((i) => (
        <rect key={`aisle-${i}`} x={i * 64 + 30} y="42" width="4" height="78" fill="#1d2230" />
      ))}
      <rect x="0" y="118" width="320" height="6" fill="#39404f" />
      {/* 广告围挡 */}
      <rect x="0" y="124" width="320" height="8" fill="#142d4d" />
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={`ad-${i}`} x={i * 40 + 8} y="126" width="24" height="4" fill={i % 2 === 0 ? "#d5d9e2" : "#c9a24a"} opacity="0.7" />
      ))}
      {/* 球场 */}
      <rect x="0" y="132" width="320" height="68" fill="url(#pitch-grass)" />
      {Array.from({ length: 7 }, (_, i) => (
        <rect key={`stripe-${i}`} x={i * 48 - 20} y="132" width="24" height="68" fill="#3a7c42" opacity="0.35" />
      ))}
      <rect x="0" y="132" width="320" height="2" fill="#e8f2e8" opacity="0.8" />
      <rect x="26" y="170" width="268" height="60" fill="none" stroke="#e8f2e8" strokeWidth="2" opacity="0.75" />
      <rect x="128" y="170" width="64" height="22" fill="none" stroke="#e8f2e8" strokeWidth="2" opacity="0.75" />
      <circle cx="160" cy="170" r="20" fill="none" stroke="#e8f2e8" strokeWidth="2" opacity="0.75" />
      {/* 远处微光 */}
      <rect x="150" y="18" width="20" height="4" fill="#0b1220" />
      {[152, 156, 160, 164, 168].map((x) => (
        <rect key={`l3-${x}`} x={x} y="19" width="2" height="2" fill="#fff2b0" opacity="0.8" />
      ))}
    </svg>
  );
}

/** 第二章 2026：极简远程终端风（深色网格 + 扫描线，无多余装饰）。 */
function Terminal2026Art(): ReactElement {
  const cells: ReactElement[] = [];
  for (let x = 0; x <= 320; x += 20) {
    cells.push(<rect key={`v${x}`} x={x} y="0" width="1" height="200" fill="#173241" opacity="0.55" />);
  }
  for (let y = 0; y <= 200; y += 20) {
    cells.push(<rect key={`h${y}`} x="0" y={y} width="320" height="1" fill="#173241" opacity="0.55" />);
  }
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="term-bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#050c10" />
          <stop offset="55%" stopColor="#08151c" />
          <stop offset="100%" stopColor="#04090c" />
        </linearGradient>
      </defs>
      <rect width="320" height="200" fill="url(#term-bg)" />
      {cells}
      <rect x="0" y="0" width="320" height="10" fill="#0b1c24" />
      <rect x="8" y="3" width="4" height="4" fill="#3ee08a" />
      <rect x="16" y="3" width="36" height="4" fill="#1f4a5c" />
      <rect x="270" y="3" width="42" height="4" fill="#1f4a5c" />
      {Array.from({ length: 40 }, (_, i) => (
        <rect key={`scan-${i}`} x="0" y={i * 5} width="320" height="1" fill="#000000" opacity="0.25" />
      ))}
      <rect x="40" y="70" width="46" height="3" fill="#2bd67b" opacity="0.75" />
      <rect x="40" y="78" width="90" height="3" fill="#1f7f5c" opacity="0.6" />
      <rect x="40" y="86" width="68" height="3" fill="#1f7f5c" opacity="0.6" />
      <rect x="40" y="94" width="12" height="3" fill="#2bd67b" opacity="0.8" />
      <rect x="240" y="150" width="48" height="24" fill="none" stroke="#1f4a5c" strokeWidth="1" opacity="0.7" />
      <rect x="246" y="156" width="20" height="3" fill="#1f7f5c" opacity="0.5" />
      <rect x="246" y="162" width="32" height="3" fill="#1f7f5c" opacity="0.4" />
    </svg>
  );
}

/** 第三章（§13.2）：冻结的 2003 工位机桌面——冷色调渐变、暗纹、结霜边缘与停在 16:40 的时钟。 */
function DeskFrozenArt(): ReactElement {
  const scanlines: ReactElement[] = [];
  for (let y = 0; y < 200; y += 4) {
    scanlines.push(<rect key={`s${y}`} x="0" y={y} width="320" height="1" fill="#000000" opacity="0.14" />);
  }
  const frost: ReactElement[] = [];
  for (let i = 0; i < 26; i += 1) {
    const x = (i * 53) % 316;
    const y = (i * 31) % 196;
    frost.push(<rect key={`f${i}`} x={x} y={y} width={i % 3 === 0 ? 3 : 2} height="2" fill="#cfe4ff" opacity="0.16" />);
  }
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="desk-frozen-bg" x1="0" y1="0" x2="0.2" y2="1">
          <stop offset="0%" stopColor="#101b30" />
          <stop offset="45%" stopColor="#172742" />
          <stop offset="100%" stopColor="#0a1222" />
        </linearGradient>
        <linearGradient id="desk-frozen-glow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2b4a74" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#0e1a2e" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="320" height="200" fill="url(#desk-frozen-bg)" />
      <rect x="0" y="0" width="320" height="92" fill="url(#desk-frozen-glow)" />
      {/* 暗纹网格 */}
      {Array.from({ length: 17 }, (_, i) => (
        <rect key={`v${i}`} x={i * 20} y="0" width="1" height="200" fill="#25395a" opacity="0.32" />
      ))}
      {Array.from({ length: 11 }, (_, i) => (
        <rect key={`h${i}`} x="0" y={i * 20} width="320" height="1" fill="#25395a" opacity="0.28" />
      ))}
      {/* 冻结的桌面窗口轮廓 */}
      <rect x="58" y="38" width="204" height="112" fill="#13223a" opacity="0.72" />
      <rect x="58" y="38" width="204" height="12" fill="#29456e" opacity="0.85" />
      <rect x="62" y="42" width="4" height="4" fill="#c7dcfb" opacity="0.7" />
      <rect x="70" y="42" width="46" height="4" fill="#c7dcfb" opacity="0.45" />
      <rect x="248" y="42" width="10" height="4" fill="#c7dcfb" opacity="0.5" />
      <rect x="66" y="58" width="92" height="3" fill="#8fb2e0" opacity="0.4" />
      <rect x="66" y="66" width="128" height="3" fill="#8fb2e0" opacity="0.28" />
      <rect x="66" y="74" width="74" height="3" fill="#8fb2e0" opacity="0.28" />
      <rect x="66" y="90" width="188" height="1" fill="#5d7fae" opacity="0.4" />
      <rect x="66" y="100" width="108" height="3" fill="#8fb2e0" opacity="0.24" />
      <rect x="66" y="108" width="140" height="3" fill="#8fb2e0" opacity="0.2" />
      <rect x="66" y="116" width="86" height="3" fill="#8fb2e0" opacity="0.2" />
      {/* 结霜 / 冰晶噪点 */}
      <rect x="0" y="0" width="320" height="2" fill="#cfe4ff" opacity="0.22" />
      <rect x="0" y="198" width="320" height="2" fill="#cfe4ff" opacity="0.18" />
      <rect x="0" y="0" width="2" height="200" fill="#cfe4ff" opacity="0.16" />
      <rect x="318" y="0" width="2" height="200" fill="#cfe4ff" opacity="0.16" />
      {frost}
      {/* 角落冻结时间 */}
      <rect x="232" y="168" width="76" height="20" fill="#081122" opacity="0.78" />
      <rect x="232" y="168" width="76" height="1" fill="#5d7fae" opacity="0.6" />
      <text x="270" y="182" textAnchor="middle" fill="#a9c4e8" fontSize="10" fontFamily="monospace">
        2003-11-14 16:40
      </text>
      {scanlines}
    </svg>
  );
}

/** 第三章结局层（2026，§19）：干净现代桌面壁纸——柔和渐变、远山与光晕，区别于 2003 复古与 desk-frozen。 */
function Modern2026Art(): ReactElement {
  return (
    <svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="modern-2026-sky" x1="0" y1="0" x2="0.25" y2="1">
          <stop offset="0%" stopColor="#dfeaf7" />
          <stop offset="42%" stopColor="#eef1f8" />
          <stop offset="72%" stopColor="#f7ece4" />
          <stop offset="100%" stopColor="#f3e3d6" />
        </linearGradient>
        <radialGradient id="modern-2026-sun" cx="0.72" cy="0.3" r="0.36">
          <stop offset="0%" stopColor="#fff7e8" stopOpacity="0.95" />
          <stop offset="55%" stopColor="#ffe9cf" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#ffe9cf" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="modern-2026-hill-far" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#b9c8de" />
          <stop offset="100%" stopColor="#9db0cc" />
        </linearGradient>
        <linearGradient id="modern-2026-hill-mid" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8ea4c4" />
          <stop offset="100%" stopColor="#7089ad" />
        </linearGradient>
        <linearGradient id="modern-2026-hill-near" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#5c7599" />
          <stop offset="100%" stopColor="#425a7d" />
        </linearGradient>
        <linearGradient id="modern-2026-water" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#c9d7e6" />
          <stop offset="100%" stopColor="#e9e3de" />
        </linearGradient>
      </defs>
      <rect width="320" height="200" fill="url(#modern-2026-sky)" />
      <rect width="320" height="200" fill="url(#modern-2026-sun)" />
      {/* 柔和云带 */}
      <path d="M0 58 C48 46 86 58 126 54 C168 50 198 38 240 46 C268 51 300 48 320 54 L320 72 L0 72 Z" fill="#ffffff" opacity="0.34" />
      <path d="M0 74 C52 66 96 76 150 70 C206 64 252 72 320 66 L320 84 L0 84 Z" fill="#ffffff" opacity="0.22" />
      {/* 远山 / 中山 / 近山（平滑抽象色块） */}
      <path d="M0 132 C42 104 76 92 112 100 C148 108 170 126 206 118 C248 108 280 92 320 106 L320 162 L0 162 Z" fill="url(#modern-2026-hill-far)" />
      <path d="M0 150 C46 128 82 118 122 126 C164 134 190 148 232 140 C266 134 296 124 320 132 L320 176 L0 176 Z" fill="url(#modern-2026-hill-mid)" />
      <path d="M0 168 C54 150 94 144 138 152 C182 160 214 168 258 160 C286 155 304 152 320 156 L320 200 L0 200 Z" fill="url(#modern-2026-hill-near)" />
      {/* 水面与倒影 */}
      <rect x="0" y="176" width="320" height="24" fill="url(#modern-2026-water)" opacity="0.86" />
      <path d="M96 184 C136 181 178 181 220 184" stroke="#ffffff" strokeWidth="1" fill="none" opacity="0.5" />
      <path d="M112 190 C146 188 176 188 208 190" stroke="#ffffff" strokeWidth="1" fill="none" opacity="0.36" />
      <path d="M70 195 C118 193 168 193 214 195" stroke="#ffffff" strokeWidth="1" fill="none" opacity="0.28" />
      {/* 细微光点 */}
      <circle cx="246" cy="44" r="14" fill="#ffffff" opacity="0.38" />
      <circle cx="246" cy="44" r="7" fill="#fff6e6" opacity="0.7" />
      <circle cx="58" cy="34" r="1.2" fill="#ffffff" opacity="0.6" />
      <circle cx="176" cy="26" r="1" fill="#ffffff" opacity="0.55" />
      <circle cx="292" cy="30" r="1.4" fill="#ffffff" opacity="0.5" />
    </svg>
  );
}

const BUILTIN_WALLPAPERS = ["classic-blue", "classic-teal", "classic-gray", "pitch-old", "terminal-2026", "desk-frozen", "modern-2026"] as const;

type BuiltinWallpaper = (typeof BUILTIN_WALLPAPERS)[number];

function isBuiltinWallpaper(value: string): value is BuiltinWallpaper {
  return (BUILTIN_WALLPAPERS as readonly string[]).includes(value);
}

export function Wallpaper({ wallpaper }: WallpaperProps): ReactElement {
  if (typeof wallpaper === "string" && (wallpaper.startsWith("/") || wallpaper.startsWith("http"))) {
    return (
      <div
        className="xp-wallpaper xp-wallpaper-url"
        style={{ backgroundImage: `url("${wallpaper.replace(/"/g, "%22")}")` }}
        aria-hidden="true"
      />
    );
  }
  const kind: BuiltinWallpaper = typeof wallpaper === "string" && isBuiltinWallpaper(wallpaper) ? wallpaper : "classic-blue";
  return (
    <div className={`xp-wallpaper xp-wallpaper-${kind}`} aria-hidden="true">
      {kind === "classic-teal" ? (
        <ClassicTealArt />
      ) : kind === "classic-gray" ? (
        <ClassicGrayArt />
      ) : kind === "pitch-old" ? (
        <PitchOldArt />
      ) : kind === "terminal-2026" ? (
        <Terminal2026Art />
      ) : kind === "desk-frozen" ? (
        <DeskFrozenArt />
      ) : kind === "modern-2026" ? (
        <Modern2026Art />
      ) : (
        <ClassicBlueArt />
      )}
    </div>
  );
}
