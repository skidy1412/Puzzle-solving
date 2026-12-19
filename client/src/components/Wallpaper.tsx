import type { ReactElement } from "react";

/**
 * 桌面壁纸：内置三种原创像素风壁纸（classic-blue / classic-teal / classic-gray），
 * 未知 key 回退 classic-blue；以 "/" 或 "http" 开头的值按 URL 渲染。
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
  const kind =
    wallpaper === "classic-teal" || wallpaper === "classic-gray" ? wallpaper : "classic-blue";
  return (
    <div className={`xp-wallpaper xp-wallpaper-${kind}`} aria-hidden="true">
      {kind === "classic-teal" ? (
        <ClassicTealArt />
      ) : kind === "classic-gray" ? (
        <ClassicGrayArt />
      ) : (
        <ClassicBlueArt />
      )}
    </div>
  );
}
