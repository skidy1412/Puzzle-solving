import { useEffect, useRef, useState, type ReactElement } from "react";
import { bgmConfig } from "../config/audio";
import { StartLogo } from "../components/glyphs";
import { PixelIcon } from "../components/PixelIcon";
import { useGameStore } from "../state/gameStore";
import { useUiStore, type WindowState } from "../state/uiStore";
import { StartMenu } from "./StartMenu";

interface TaskbarProps {
  onRequestReset: () => void;
}

function pad2(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

function VolumePanel(): ReactElement {
  const settings = useGameStore((s) => s.state?.settings ?? null);
  const updateSettings = useGameStore((s) => s.updateSettings);
  const volume = settings?.volume ?? bgmConfig.defaultVolume;
  const muted = settings?.muted ?? false;
  const percent = Math.round(volume * 100);

  return (
    <div className="xp-volpanel xp-raised" role="dialog" aria-label="音量控制">
      <div className="xp-volpanel-title">音量</div>
      <div className="xp-volpanel-row">
        <span>音量：{percent}%</span>
        {muted && <span className="xp-volpanel-muted-tag">已静音</span>}
      </div>
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={percent}
        onChange={(event) => updateSettings({ volume: Number(event.target.value) / 100 })}
        className="xp-volume-slider"
        aria-label="音量滑块"
      />
      <label className="xp-volpanel-mute">
        <input
          type="checkbox"
          checked={muted}
          onChange={(event) => updateSettings({ muted: event.target.checked })}
        />
        <span>静音</span>
      </label>
    </div>
  );
}

/** 底部任务栏：开始菜单、运行中的窗口按钮、系统托盘（音量面板）、时钟。 */
export function Taskbar({ onRequestReset }: TaskbarProps): ReactElement {
  const windows = useUiStore((s) => s.windows);
  const activeWindowId = useUiStore((s) => s.activeWindowId);
  const focusWindow = useUiStore((s) => s.focusWindow);
  const restoreWindow = useUiStore((s) => s.restoreWindow);
  const minimizeWindow = useUiStore((s) => s.minimizeWindow);
  const muted = useGameStore((s) => s.state?.settings.muted ?? false);
  const volume = useGameStore((s) => s.state?.settings.volume ?? bgmConfig.defaultVolume);

  const [startMenuOpen, setStartMenuOpen] = useState(false);
  const [volumePanelOpen, setVolumePanelOpen] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());
  const startWrapRef = useRef<HTMLDivElement | null>(null);
  const trayWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!startMenuOpen && !volumePanelOpen) return;
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (!target) return;
      if (startMenuOpen && startWrapRef.current && !startWrapRef.current.contains(target)) {
        setStartMenuOpen(false);
      }
      if (volumePanelOpen && trayWrapRef.current && !trayWrapRef.current.contains(target)) {
        setVolumePanelOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setStartMenuOpen(false);
        setVolumePanelOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [startMenuOpen, volumePanelOpen]);

  const handleWindowClick = (win: WindowState): void => {
    if (win.minimized) restoreWindow(win.id);
    else if (activeWindowId === win.id) minimizeWindow(win.id);
    else focusWindow(win.id);
  };

  const timeText = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const volumePercent = Math.round(volume * 100);

  return (
    <footer className="xp-taskbar" role="contentinfo">
      <div className="xp-start-wrap" ref={startWrapRef}>
        {startMenuOpen && (
          <StartMenu
            onClose={() => setStartMenuOpen(false)}
            onRequestReset={() => {
              setStartMenuOpen(false);
              onRequestReset();
            }}
          />
        )}
        <button
          type="button"
          className={`xp-start-button ${startMenuOpen ? "is-pressed" : ""}`}
          onClick={() => {
            setStartMenuOpen((value) => !value);
            setVolumePanelOpen(false);
          }}
          aria-haspopup="menu"
          aria-expanded={startMenuOpen}
        >
          <StartLogo size={18} />
          <span>开始</span>
        </button>
      </div>

      <div className="xp-taskbar-divider" aria-hidden="true" />

      <div className="xp-taskbar-windows">
        {windows.map((win) => {
          const isActive = activeWindowId === win.id && !win.minimized;
          return (
            <button
              key={win.id}
              type="button"
              className={`xp-task-button ${isActive ? "is-active" : ""} ${win.minimized ? "is-minimized" : ""}`}
              onClick={() => handleWindowClick(win)}
              title={win.title}
            >
              <PixelIcon name={win.icon} size={16} />
              <span className="xp-task-button-label">{win.title}</span>
            </button>
          );
        })}
      </div>

      <div className="xp-tray-wrap" ref={trayWrapRef}>
        {volumePanelOpen && <VolumePanel />}
        <button
          type="button"
          className={`xp-tray-btn xp-sunken ${volumePanelOpen ? "is-pressed" : ""}`}
          onClick={() => {
            setVolumePanelOpen((value) => !value);
            setStartMenuOpen(false);
          }}
          aria-label={muted ? "音量（已静音）" : "音量"}
          title={muted ? "已静音" : `音量 ${volumePercent}%`}
        >
          <PixelIcon name={muted ? "speaker-muted" : "speaker"} size={18} />
        </button>
        <div className="xp-tray-clock" title={now.toLocaleDateString("zh-CN")}>
          {timeText}
        </div>
      </div>
    </footer>
  );
}
