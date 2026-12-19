import { useEffect, useRef, useState, type ReactElement } from "react";
import { PixelIcon } from "../components/PixelIcon";
import { findAccountFile } from "../lib/files";
import { useGameStore } from "../state/gameStore";
import type { AppProps } from "./types";

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;
const STAGE_PADDING = 24;

/** 图片查看器：等比适配显示，支持缩放/旋转，显示文件名与图片说明（修改时间仅在「属性」弹窗中查看）。 */
export function ImageViewer({ payload }: AppProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);

  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [stage, setStage] = useState({ w: 0, h: 0 });
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = (): void => {
      setStage({ w: el.clientWidth, h: el.clientHeight });
    };
    update();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(update);
      observer.observe(el);
    }
    window.addEventListener("resize", update);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [content, chapter]);

  if (!content || !chapter || !chapter.currentAccountId) {
    return <div className="xp-app-empty">图片不存在或已被移除。</div>;
  }
  const file = payload.fileId
    ? findAccountFile(content, chapter.currentAccountId, chapter.flags, payload.fileId)
    : null;
  if (!file || file.type !== "image") {
    return <div className="xp-app-empty">图片不存在或已被移除。</div>;
  }

  const src = file.src ?? "";
  const description = file.meta?.description;

  const rotated = rotation % 180 === 90;
  const ready = natural !== null && stage.w > 0 && stage.h > 0;
  let visW = 0;
  let visH = 0;
  let displayW = 0;
  let displayH = 0;
  if (ready && natural) {
    const availW = Math.max(40, stage.w - STAGE_PADDING);
    const availH = Math.max(40, stage.h - STAGE_PADDING);
    const baseScale = rotated
      ? Math.min(1, availW / Math.max(1, natural.h), availH / Math.max(1, natural.w))
      : Math.min(1, availW / Math.max(1, natural.w), availH / Math.max(1, natural.h));
    displayW = Math.max(1, natural.w * baseScale * zoom);
    displayH = Math.max(1, natural.h * baseScale * zoom);
    visW = rotated ? displayH : displayW;
    visH = rotated ? displayW : displayH;
  }

  const zoomIn = (): void => setZoom((z) => Math.min(MAX_ZOOM, Math.round((z + ZOOM_STEP) * 100) / 100));
  const zoomOut = (): void => setZoom((z) => Math.max(MIN_ZOOM, Math.round((z - ZOOM_STEP) * 100) / 100));
  const rotate = (): void => setRotation((r) => (r + 90) % 360);
  const reset = (): void => {
    setZoom(1);
    setRotation(0);
  };

  return (
    <div className="xp-imageviewer">
      <div className="xp-imageviewer-toolbar">
        <span className="xp-imageviewer-name">{file.name}</span>
        <div className="xp-imageviewer-controls">
          <button type="button" className="xp-btn xp-btn-small" onClick={zoomOut} disabled={zoom <= MIN_ZOOM}>
            缩小
          </button>
          <span className="xp-imageviewer-zoom">{Math.round(zoom * 100)}%</span>
          <button type="button" className="xp-btn xp-btn-small" onClick={zoomIn} disabled={zoom >= MAX_ZOOM}>
            放大
          </button>
          <button type="button" className="xp-btn xp-btn-small" onClick={rotate}>
            旋转 90°
          </button>
          <button type="button" className="xp-btn xp-btn-small" onClick={reset}>
            还原
          </button>
        </div>
      </div>
      <div className="xp-imageviewer-stage" ref={stageRef}>
        {loadError || !src ? (
          <div className="xp-imageviewer-fallback">
            <PixelIcon name="image" size={64} />
            <div>图片无法加载</div>
          </div>
        ) : (
          <div
            className="xp-imageviewer-frame"
            style={ready ? { width: visW, height: visH } : undefined}
          >
            <img
              key={src}
              className={`xp-imageviewer-img ${ready ? "" : "is-measuring"}`}
              src={src}
              alt={file.name}
              draggable={false}
              onLoad={(event) => {
                const el = event.currentTarget;
                setNatural({ w: el.naturalWidth || 1, h: el.naturalHeight || 1 });
              }}
              onError={() => setLoadError(true)}
              style={
                ready
                  ? {
                      width: displayW,
                      height: displayH,
                      transform: `rotate(${rotation}deg)`,
                    }
                  : { transform: `rotate(${rotation}deg)` }
              }
            />
          </div>
        )}
      </div>
      <div className="xp-imageviewer-footer">
        {description ? (
          <div className="xp-imageviewer-desc">
            <span className="xp-imageviewer-label">图片说明：</span>
            <span>{description}</span>
          </div>
        ) : (
          <div className="xp-imageviewer-time">—</div>
        )}
      </div>
    </div>
  );
}
