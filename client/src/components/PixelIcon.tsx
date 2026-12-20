import type { ReactElement } from "react";

/**
 * 原创手写像素风 SVG 图标（16x16 网格）。
 */

interface PixelIconProps {
  name: string;
  size?: number;
  className?: string;
}

function FolderArt(): ReactElement {
  return (
    <>
      <rect x="1" y="3" width="6" height="2" fill="#c9961c" />
      <rect x="1" y="4" width="14" height="10" fill="#e0ad24" />
      <rect x="2" y="5" width="12" height="8" fill="#f5cf4a" />
      <rect x="2" y="5" width="12" height="1" fill="#fff0a8" />
      <rect x="3" y="7" width="10" height="1" fill="#ffe07a" />
      <rect x="2" y="12" width="12" height="1" fill="#a87c12" />
      <rect x="1" y="13" width="14" height="1" fill="#7a5a0c" />
    </>
  );
}

function TextPageArt(): ReactElement {
  return (
    <>
      <rect x="3" y="1" width="11" height="14" fill="#4a4a4a" />
      <rect x="4" y="2" width="9" height="12" fill="#fbfbf2" />
      <rect x="10" y="2" width="3" height="3" fill="#bdbdbd" />
      <rect x="10" y="2" width="1" height="1" fill="#fbfbf2" />
      <rect x="5" y="6" width="6" height="1" fill="#4b6fa8" />
      <rect x="5" y="8" width="7" height="1" fill="#7a8aa3" />
      <rect x="5" y="10" width="5" height="1" fill="#7a8aa3" />
      <rect x="5" y="12" width="6" height="1" fill="#7a8aa3" />
    </>
  );
}

function TextLockedArt(): ReactElement {
  return (
    <>
      <TextPageArt />
      <rect x="8" y="7" width="7" height="8" fill="#3a3a3a" />
      <rect x="10" y="8" width="3" height="2" fill="#c9c9c9" />
      <rect x="9" y="10" width="5" height="4" fill="#e0b02a" />
      <rect x="9" y="10" width="5" height="1" fill="#ffe58a" />
      <rect x="11" y="11" width="1" height="2" fill="#5a4308" />
    </>
  );
}

function ImageArt(): ReactElement {
  return (
    <>
      <rect x="1" y="2" width="14" height="12" fill="#4a3b2a" />
      <rect x="2" y="3" width="12" height="10" fill="#7fb6e8" />
      <rect x="10" y="4" width="2" height="2" fill="#ffe066" />
      <rect x="9" y="4" width="1" height="1" fill="#fff3a8" />
      <rect x="2" y="9" width="3" height="4" fill="#4c8a4c" />
      <rect x="3" y="8" width="2" height="5" fill="#4c8a4c" />
      <rect x="4" y="7" width="2" height="6" fill="#5d9e5d" />
      <rect x="6" y="9" width="2" height="4" fill="#3a6e3a" />
      <rect x="8" y="8" width="2" height="5" fill="#3a6e3a" />
      <rect x="10" y="10" width="4" height="3" fill="#3a6e3a" />
      <rect x="1" y="13" width="14" height="1" fill="#2a2015" />
    </>
  );
}

function TerminalArt(): ReactElement {
  return (
    <>
      <rect x="1" y="2" width="14" height="12" fill="#3b3b3b" />
      <rect x="1" y="2" width="14" height="2" fill="#1f3f8f" />
      <rect x="2" y="3" width="2" height="1" fill="#e6e6e6" />
      <rect x="2" y="5" width="12" height="8" fill="#06120a" />
      <rect x="4" y="6" width="1" height="1" fill="#59ff7a" />
      <rect x="5" y="7" width="1" height="1" fill="#59ff7a" />
      <rect x="4" y="8" width="1" height="1" fill="#59ff7a" />
      <rect x="7" y="10" width="4" height="1" fill="#59ff7a" />
      <rect x="7" y="9" width="1" height="1" fill="#59ff7a" />
    </>
  );
}

function MailArt(): ReactElement {
  return (
    <>
      <rect x="1" y="3" width="14" height="10" fill="#6f5a33" />
      <rect x="2" y="4" width="12" height="8" fill="#f1e7c9" />
      <rect x="2" y="4" width="1" height="1" fill="#8a7448" />
      <rect x="3" y="5" width="1" height="1" fill="#8a7448" />
      <rect x="4" y="6" width="1" height="1" fill="#8a7448" />
      <rect x="5" y="7" width="1" height="1" fill="#8a7448" />
      <rect x="6" y="8" width="4" height="1" fill="#8a7448" />
      <rect x="10" y="7" width="1" height="1" fill="#8a7448" />
      <rect x="11" y="6" width="1" height="1" fill="#8a7448" />
      <rect x="12" y="5" width="1" height="1" fill="#8a7448" />
      <rect x="13" y="4" width="1" height="1" fill="#8a7448" />
      <rect x="2" y="11" width="12" height="1" fill="#d7c9a2" />
      <rect x="10" y="8" width="3" height="3" fill="#3d6fc4" />
      <rect x="11" y="9" width="1" height="1" fill="#cfe0ff" />
    </>
  );
}

function BrowserArt(): ReactElement {
  return (
    <>
      <rect x="1" y="2" width="14" height="12" fill="#3a3a3a" />
      <rect x="2" y="3" width="12" height="10" fill="#dcdcdc" />
      <rect x="2" y="3" width="12" height="2" fill="#1a4fa0" />
      <rect x="2" y="5" width="12" height="8" fill="#e8f3ff" />
      <rect x="5" y="6" width="6" height="1" fill="#2f78d0" />
      <rect x="4" y="7" width="8" height="4" fill="#2f78d0" />
      <rect x="5" y="11" width="6" height="1" fill="#2f78d0" />
      <rect x="7" y="6" width="1" height="6" fill="#8fc7ff" />
      <rect x="6" y="8" width="4" height="1" fill="#8fc7ff" />
      <rect x="8" y="8" width="1" height="1" fill="#2f78d0" />
    </>
  );
}

function HintsArt(): ReactElement {
  return (
    <>
      <rect x="6" y="1" width="4" height="1" fill="#ffd94a" />
      <rect x="5" y="2" width="6" height="2" fill="#ffe066" />
      <rect x="4" y="4" width="8" height="4" fill="#ffd94a" />
      <rect x="5" y="8" width="6" height="1" fill="#c99a1e" />
      <rect x="6" y="3" width="1" height="2" fill="#fff8c9" />
      <rect x="5" y="5" width="1" height="2" fill="#fff8c9" />
      <rect x="6" y="9" width="4" height="2" fill="#9a9a9a" />
      <rect x="6" y="11" width="4" height="1" fill="#6b6b6b" />
      <rect x="7" y="12" width="2" height="1" fill="#4a4a4a" />
      <rect x="1" y="5" width="2" height="1" fill="#ffd94a" />
      <rect x="13" y="5" width="2" height="1" fill="#ffd94a" />
      <rect x="2" y="3" width="1" height="1" fill="#ffd94a" />
      <rect x="13" y="3" width="1" height="1" fill="#ffd94a" />
    </>
  );
}

function NotepadArt(): ReactElement {
  return (
    <>
      <rect x="3" y="2" width="11" height="12" fill="#4a4a4a" />
      <rect x="4" y="3" width="9" height="10" fill="#fffdf0" />
      <rect x="4" y="3" width="9" height="1" fill="#3d6fc4" />
      <rect x="5" y="1" width="1" height="3" fill="#8a8a8a" />
      <rect x="8" y="1" width="1" height="3" fill="#8a8a8a" />
      <rect x="11" y="1" width="1" height="3" fill="#8a8a8a" />
      <rect x="6" y="6" width="5" height="1" fill="#9aa7b8" />
      <rect x="6" y="8" width="6" height="1" fill="#9aa7b8" />
      <rect x="6" y="10" width="4" height="1" fill="#9aa7b8" />
    </>
  );
}

function SpeakerArt(): ReactElement {
  return (
    <>
      <rect x="2" y="6" width="2" height="4" fill="#3a3a3a" />
      <rect x="4" y="5" width="2" height="6" fill="#3a3a3a" />
      <rect x="6" y="4" width="1" height="8" fill="#3a3a3a" />
      <rect x="7" y="3" width="1" height="10" fill="#3a3a3a" />
      <rect x="8" y="2" width="1" height="12" fill="#3a3a3a" />
    </>
  );
}

function SpeakerWaves(): ReactElement {
  return (
    <>
      <rect x="10" y="5" width="1" height="1" fill="#1a4fa0" />
      <rect x="11" y="6" width="1" height="4" fill="#1a4fa0" />
      <rect x="10" y="10" width="1" height="1" fill="#1a4fa0" />
      <rect x="12" y="4" width="1" height="1" fill="#1a4fa0" />
      <rect x="13" y="5" width="1" height="6" fill="#1a4fa0" />
      <rect x="12" y="11" width="1" height="1" fill="#1a4fa0" />
    </>
  );
}

function SpeakerMutedArt(): ReactElement {
  return (
    <>
      <rect x="10" y="5" width="1" height="2" fill="#c62828" />
      <rect x="11" y="6" width="1" height="1" fill="#c62828" />
      <rect x="12" y="7" width="1" height="2" fill="#c62828" />
      <rect x="13" y="9" width="1" height="2" fill="#c62828" />
      <rect x="13" y="5" width="1" height="2" fill="#c62828" />
      <rect x="12" y="6" width="1" height="1" fill="#c62828" />
      <rect x="11" y="8" width="1" height="1" fill="#c62828" />
      <rect x="10" y="9" width="1" height="2" fill="#c62828" />
    </>
  );
}

function GiftArt(): ReactElement {
  return (
    <>
      <rect x="5" y="1" width="2" height="2" fill="#ffd94a" />
      <rect x="9" y="1" width="2" height="2" fill="#ffd94a" />
      <rect x="4" y="2" width="2" height="2" fill="#ffd94a" />
      <rect x="10" y="2" width="2" height="2" fill="#ffd94a" />
      <rect x="2" y="4" width="12" height="3" fill="#e84a52" />
      <rect x="7" y="4" width="2" height="10" fill="#ffd94a" />
      <rect x="2" y="7" width="12" height="7" fill="#d6363f" />
      <rect x="2" y="4" width="12" height="1" fill="#ff8a90" />
      <rect x="2" y="13" width="12" height="1" fill="#8f1c22" />
      <rect x="7" y="4" width="2" height="10" fill="#ffd94a" />
      <rect x="7" y="4" width="1" height="10" fill="#fff3a8" />
    </>
  );
}

function ComputerArt(): ReactElement {
  return (
    <>
      <rect x="1" y="2" width="14" height="9" fill="#e6e6e6" />
      <rect x="1" y="2" width="14" height="1" fill="#ffffff" />
      <rect x="1" y="10" width="14" height="1" fill="#7a7a7a" />
      <rect x="2" y="3" width="12" height="6" fill="#0b3a6b" />
      <rect x="3" y="4" width="4" height="1" fill="#3d8ad6" />
      <rect x="3" y="5" width="2" height="1" fill="#3d8ad6" />
      <rect x="6" y="11" width="4" height="2" fill="#9a9a9a" />
      <rect x="4" y="13" width="8" height="1" fill="#6b6b6b" />
    </>
  );
}

function LockArt(): ReactElement {
  return (
    <>
      <rect x="4" y="7" width="8" height="7" fill="#7a5a0c" />
      <rect x="5" y="8" width="6" height="5" fill="#e0b02a" />
      <rect x="5" y="4" width="6" height="3" fill="#5a5a5a" />
      <rect x="6" y="4" width="4" height="4" fill="#cfd6dd" />
      <rect x="5" y="7" width="6" height="1" fill="#5a5a5a" />
      <rect x="7" y="9" width="2" height="3" fill="#5a4308" />
    </>
  );
}

function QuestionArt(): ReactElement {
  return (
    <>
      <rect x="5" y="2" width="6" height="2" fill="#1a4fa0" />
      <rect x="4" y="4" width="2" height="2" fill="#1a4fa0" />
      <rect x="10" y="4" width="2" height="2" fill="#1a4fa0" />
      <rect x="9" y="6" width="2" height="2" fill="#1a4fa0" />
      <rect x="8" y="7" width="2" height="2" fill="#1a4fa0" />
      <rect x="7" y="9" width="2" height="2" fill="#1a4fa0" />
      <rect x="7" y="12" width="2" height="2" fill="#1a4fa0" />
    </>
  );
}

function RecycleBinArt(): ReactElement {
  return (
    <>
      <rect x="3" y="2" width="10" height="2" fill="#9aa3ad" />
      <rect x="6" y="1" width="4" height="1" fill="#c3cad2" />
      <rect x="3" y="4" width="10" height="11" fill="#7d8792" />
      <rect x="4" y="5" width="8" height="9" fill="#b7c0c9" />
      <rect x="4" y="5" width="8" height="1" fill="#e6ecf1" />
      <rect x="5" y="7" width="1" height="6" fill="#8f99a4" />
      <rect x="7" y="7" width="1" height="6" fill="#8f99a4" />
      <rect x="9" y="7" width="1" height="6" fill="#8f99a4" />
      <rect x="3" y="14" width="10" height="1" fill="#4d555e" />
      <rect x="6" y="9" width="3" height="1" fill="#3d7fc4" />
      <rect x="5" y="10" width="1" height="1" fill="#3d7fc4" />
      <rect x="9" y="8" width="1" height="1" fill="#3d7fc4" />
    </>
  );
}

function FloppyArt(): ReactElement {
  return (
    <>
      <rect x="1" y="2" width="14" height="12" fill="#3a4a5c" />
      <rect x="2" y="3" width="12" height="10" fill="#2f6fa8" />
      <rect x="2" y="3" width="12" height="1" fill="#5fa0d8" />
      <rect x="2" y="12" width="12" height="1" fill="#1f4a74" />
      <rect x="4" y="1" width="8" height="6" fill="#b8c2cc" />
      <rect x="5" y="2" width="6" height="4" fill="#e6ecf1" />
      <rect x="6" y="2" width="1" height="4" fill="#8f99a4" />
      <rect x="8" y="2" width="1" height="4" fill="#8f99a4" />
      <rect x="4" y="8" width="8" height="4" fill="#e9eef2" />
      <rect x="4" y="8" width="8" height="1" fill="#ffffff" />
      <rect x="5" y="10" width="4" height="1" fill="#7a8aa3" />
      <rect x="10" y="10" width="1" height="1" fill="#c0563a" />
    </>
  );
}

function ArchiveArt(): ReactElement {
  return (
    <>
      <rect x="2" y="2" width="12" height="12" fill="#6b4a17" />
      <rect x="3" y="3" width="10" height="10" fill="#d9a441" />
      <rect x="3" y="3" width="10" height="1" fill="#f5cf7a" />
      <rect x="6" y="2" width="3" height="12" fill="#b9872c" />
      <rect x="6" y="3" width="2" height="1" fill="#fff0c0" />
      <rect x="7" y="4" width="1" height="1" fill="#6b4a17" />
      <rect x="6" y="5" width="1" height="1" fill="#fff0c0" />
      <rect x="7" y="6" width="1" height="1" fill="#6b4a17" />
      <rect x="6" y="7" width="1" height="1" fill="#fff0c0" />
      <rect x="7" y="8" width="1" height="1" fill="#6b4a17" />
      <rect x="6" y="9" width="2" height="2" fill="#8a8a8a" />
      <rect x="7" y="10" width="1" height="1" fill="#3d3d3d" />
    </>
  );
}

function WorksheetArt(): ReactElement {
  return (
    <>
      <rect x="2" y="2" width="12" height="12" fill="#2f6b3a" />
      <rect x="3" y="3" width="10" height="10" fill="#f7fbf3" />
      <rect x="3" y="3" width="10" height="2" fill="#3f8a4f" />
      <rect x="3" y="6" width="10" height="1" fill="#b9d3bd" />
      <rect x="3" y="8" width="10" height="1" fill="#b9d3bd" />
      <rect x="3" y="10" width="10" height="1" fill="#b9d3bd" />
      <rect x="6" y="3" width="1" height="10" fill="#b9d3bd" />
      <rect x="10" y="3" width="1" height="10" fill="#b9d3bd" />
      <rect x="4" y="7" width="2" height="1" fill="#5b7fa8" />
      <rect x="7" y="9" width="2" height="1" fill="#5b7fa8" />
      <rect x="11" y="11" width="1" height="1" fill="#c0563a" />
    </>
  );
}

function ProgramArt(): ReactElement {
  return (
    <>
      <rect x="1" y="2" width="14" height="12" fill="#3b3b3b" />
      <rect x="1" y="2" width="14" height="2" fill="#1f3f8f" />
      <rect x="2" y="3" width="2" height="1" fill="#e6e6e6" />
      <rect x="2" y="5" width="12" height="8" fill="#cfd6dd" />
      <rect x="4" y="6" width="2" height="6" fill="#5c6873" />
      <rect x="6" y="7" width="5" height="2" fill="#e0ad24" />
      <rect x="9" y="9" width="2" height="2" fill="#5c6873" />
      <rect x="3" y="12" width="10" height="1" fill="#8f99a4" />
    </>
  );
}

function CatArt(): ReactElement {
  return (
    <>
      <rect x="3" y="3" width="2" height="3" fill="#f4f6fb" />
      <rect x="11" y="3" width="2" height="3" fill="#f4f6fb" />
      <rect x="4" y="4" width="1" height="2" fill="#f2b8c8" />
      <rect x="11" y="4" width="1" height="2" fill="#f2b8c8" />
      <rect x="4" y="5" width="8" height="7" fill="#f4f6fb" />
      <rect x="3" y="6" width="10" height="5" fill="#f4f6fb" />
      <rect x="5" y="7" width="2" height="2" fill="#5da8e6" />
      <rect x="9" y="7" width="2" height="2" fill="#5da8e6" />
      <rect x="6" y="8" width="1" height="1" fill="#263253" />
      <rect x="9" y="8" width="1" height="1" fill="#263253" />
      <rect x="7" y="9" width="2" height="1" fill="#f28fa8" />
      <rect x="6" y="12" width="5" height="2" fill="#f4f6fb" />
      <rect x="4" y="11" width="1" height="1" fill="#e4eaf7" />
      <rect x="11" y="11" width="1" height="1" fill="#e4eaf7" />
    </>
  );
}

function renderArt(name: string): ReactElement {
  switch (name) {
    case "folder":
      return <FolderArt />;
    case "text":
      return <TextPageArt />;
    case "text-locked":
      return <TextLockedArt />;
    case "image":
      return <ImageArt />;
    case "terminal":
      return <TerminalArt />;
    case "mail":
      return <MailArt />;
    case "browser":
      return <BrowserArt />;
    case "hints":
      return <HintsArt />;
    case "notepad":
      return <NotepadArt />;
    case "recycle-bin":
      return <RecycleBinArt />;
    case "floppy":
      return <FloppyArt />;
    case "archive":
      return <ArchiveArt />;
    case "worksheet":
      return <WorksheetArt />;
    case "program":
      return <ProgramArt />;
    case "cat":
      return <CatArt />;
    case "speaker":
      return (
        <>
          <SpeakerArt />
          <SpeakerWaves />
        </>
      );
    case "speaker-muted":
      return (
        <>
          <SpeakerArt />
          <SpeakerMutedArt />
        </>
      );
    case "gift":
      return <GiftArt />;
    case "computer":
      return <ComputerArt />;
    case "lock":
      return <LockArt />;
    case "question":
      return <QuestionArt />;
    default:
      return <TextPageArt />;
  }
}

export function PixelIcon({ name, size = 32, className }: PixelIconProps): ReactElement {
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
      {renderArt(name)}
    </svg>
  );
}

/** 根据文件类型/锁状态返回图标 key。 */
export function iconForFile(file: { type: string; lock?: unknown; programId?: string }): string {
  if (file.type === "folder") return "folder";
  if (file.type === "image") return "image";
  if (file.type === "archive") return "archive";
  if (file.type === "program") return file.programId === "white-cat" ? "cat" : "program";
  if (file.type === "worksheet") return "worksheet";
  if (file.lock) return "text-locked";
  return "text";
}
