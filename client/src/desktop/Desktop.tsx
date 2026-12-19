import { useEffect, useState, type MouseEvent, type ReactElement } from "react";
import type { GameFile } from "../api/types";
import { ContextMenu } from "../components/ContextMenu";
import { FilePropertiesDialog } from "../components/FilePropertiesDialog";
import { Wallpaper } from "../components/Wallpaper";
import { hasAutoShownAd, markAutoShownAd } from "../lib/adMarker";
import { getDesktopEntries } from "../lib/files";
import { useGameStore } from "../state/gameStore";
import { resetAllProgress } from "../state/sessions";
import { useUiStore } from "../state/uiStore";
import { AdPopup } from "./AdPopup";
import { ConfirmResetDialog } from "./ConfirmResetDialog";
import { DesktopIcon } from "./DesktopIcon";
import { LockPromptDialog } from "./LockPromptDialog";
import { Taskbar } from "./Taskbar";
import { WindowManager } from "./WindowManager";

/** 复古桌面：壁纸、桌面图标、窗口层、任务栏与各类弹窗。 */
export function Desktop(): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const saveStatus = useGameStore((s) => s.saveStatus);
  const retrySave = useGameStore((s) => s.retrySave);

  const openFile = useUiStore((s) => s.openFile);
  const adPopupOpen = useUiStore((s) => s.adPopupOpen);
  const openAdPopup = useUiStore((s) => s.openAdPopup);
  const closeAdPopup = useUiStore((s) => s.closeAdPopup);
  const lockPrompt = useUiStore((s) => s.lockPrompt);
  const closeLockPrompt = useUiStore((s) => s.closeLockPrompt);
  const propertiesFile = useUiStore((s) => s.propertiesFile);
  const openProperties = useUiStore((s) => s.openProperties);
  const closeProperties = useUiStore((s) => s.closeProperties);

  const [selectedIconId, setSelectedIconId] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [iconMenu, setIconMenu] = useState<{ x: number; y: number; file: GameFile } | null>(null);

  const account =
    content && chapter?.currentAccountId
      ? (content.accounts.find((item) => item.id === chapter.currentAccountId) ?? null)
      : null;

  // 主账户首次进入桌面：自动弹出一次中奖弹窗（同一会话只自动弹一次）
  useEffect(() => {
    if (!account) return;
    if (account.id === "owner" && !hasAutoShownAd()) {
      markAutoShownAd();
      openAdPopup();
    }
  }, [account, openAdPopup]);

  if (!content || !chapter || !account) {
    return (
      <div className="xp-desktop">
        <div className="xp-app-empty">当前账户不可用，请注销后重新登录。</div>
      </div>
    );
  }

  const entries = getDesktopEntries(content, account, chapter.flags);

  return (
    <div
      className="xp-desktop"
      onPointerDown={() => {
        if (selectedIconId !== null) setSelectedIconId(null);
        if (iconMenu !== null) setIconMenu(null);
      }}
    >
      <Wallpaper wallpaper={account.desktop?.wallpaper ?? "classic-blue"} />

      <div className="xp-desktop-area">
        <div className="xp-desktop-icons" role="list" aria-label="桌面图标">
          {entries.map((file) => (
            <DesktopIcon
              key={file.id}
              file={file}
              selected={selectedIconId === file.id}
              onSelect={setSelectedIconId}
              onOpen={(target) => {
                setSelectedIconId(null);
                openFile(target);
              }}
              onContextMenu={(event: MouseEvent, file: GameFile) => {
                event.preventDefault();
                setSelectedIconId(file.id);
                setIconMenu({ x: event.clientX, y: event.clientY, file });
              }}
            />
          ))}
        </div>
        <WindowManager />
      </div>

      <Taskbar onRequestReset={() => setResetConfirmOpen(true)} />

      {adPopupOpen && <AdPopup onClose={closeAdPopup} />}
      {lockPrompt && <LockPromptDialog file={lockPrompt} onClose={closeLockPrompt} />}
      {propertiesFile && <FilePropertiesDialog file={propertiesFile} onClose={closeProperties} />}
      {iconMenu && (
        <ContextMenu
          x={iconMenu.x}
          y={iconMenu.y}
          onClose={() => setIconMenu(null)}
          items={[
            {
              label: "打开",
              onSelect: () => {
                setSelectedIconId(null);
                openFile(iconMenu.file);
              },
            },
            { label: "属性", onSelect: () => openProperties(iconMenu.file) },
          ]}
        />
      )}
      {resetConfirmOpen && (
        <ConfirmResetDialog
          onCancel={() => setResetConfirmOpen(false)}
          onConfirm={() => {
            setResetConfirmOpen(false);
            resetAllProgress();
          }}
        />
      )}

      {saveStatus === "error" && (
        <div className="xp-save-toast" role="status">
          <span>进度保存失败，正在自动重试…</span>
          <button type="button" className="xp-btn xp-btn-small" onClick={retrySave}>
            立即重试
          </button>
        </div>
      )}
    </div>
  );
}
