import type { ReactElement } from "react";

/**
 * 桌面壁纸：内置原创像素风壁纸（第一章 classic-blue / classic-teal / classic-gray；
 * 第二章 pitch-old 老看台 / terminal-2026 极简远程终端风），未知 key 回退 classic-blue；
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

const BUILTIN_WALLPAPERS = ["classic-blue", "classic-teal", "classic-gray", "pitch-old", "terminal-2026"] as const;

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
      ) : (
        <ClassicBlueArt />
      )}
    </div>
  );
}
