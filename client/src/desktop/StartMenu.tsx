import { useState, type ReactElement } from "react";
import { PixelIcon } from "../components/PixelIcon";
import { programmerMenuItems } from "../config/programmerMenu";
import { isChapterUnlocked, sortChapters } from "../lib/chapters";
import { logoutToLogin, switchToChapter } from "../state/sessions";
import { useGameStore } from "../state/gameStore";
import { useUiStore, type OpenWindowOptions } from "../state/uiStore";
import { requestOpenAccountEmailDialog } from "./AccountEmailDialog";

interface StartMenuProps {
  onClose: () => void;
  onRequestReset: () => void;
  onRequestSwitchAccount: () => void;
}

interface ProgramEntry {
  id: string;
  label: string;
  icon: string;
  window: OpenWindowOptions;
}

const PROGRAM_ENTRIES: ProgramEntry[] = [
  {
    id: "terminal",
    label: "终端",
    icon: "terminal",
    window: { app: "terminal", title: "终端", icon: "terminal", dedupeKey: "terminal", width: 700, height: 450 },
  },
  {
    id: "mail",
    label: "虚拟邮件客户端",
    icon: "mail",
    window: { app: "mail", title: "虚拟邮件客户端", icon: "mail", dedupeKey: "mail", width: 880, height: 580 },
  },
  {
    id: "browser",
    label: "浏览器",
    icon: "browser",
    window: { app: "browser", title: "浏览器", icon: "browser", dedupeKey: "browser", width: 900, height: 600 },
  },
  {
    id: "notepad",
    label: "记事本",
    icon: "notepad",
    window: { app: "notepad", title: "记事本", icon: "notepad", dedupeKey: "notepad", width: 540, height: 430 },
  },
];

/** 开始菜单：程序列表、程序员工具子菜单（占位）、章节切换子菜单、结算与排行榜、重新启动、注销/切换用户、切换账号、重置进度。 */
export function StartMenu({ onClose, onRequestReset, onRequestSwitchAccount }: StartMenuProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const chapters = useGameStore((s) => s.chapters);
  const chapterId = useGameStore((s) => s.chapterId);
  const playerState = useGameStore((s) => s.state);
  const restartBoot = useGameStore((s) => s.restartBoot);
  const openAppWindow = useUiStore((s) => s.openAppWindow);
  const openSettlementBoard = useUiStore((s) => s.openSettlementBoard);
  const [programmerOpen, setProgrammerOpen] = useState(false);
  const [chaptersOpen, setChaptersOpen] = useState(false);
  const orderedChapters = sortChapters(chapters);

  const currentAccount = chapter?.currentAccountId
    ? (content?.accounts.find((account) => account.id === chapter.currentAccountId) ?? null)
    : null;

  const launch = (window: OpenWindowOptions): void => {
    openAppWindow(window);
    onClose();
  };

  return (
    <div className="xp-startmenu xp-raised" role="menu" aria-label="开始菜单">
      <div className="xp-startmenu-banner" aria-hidden="true">
        <span className="xp-startmenu-banner-text">DEV-LIN 2003</span>
      </div>
      <div className="xp-startmenu-content">
        <div className="xp-startmenu-user">
          <PixelIcon name="computer" size={20} />
          <span>{currentAccount ? `${currentAccount.displayName} · 已登录` : "DEV-LIN 工作站"}</span>
        </div>

        <div className="xp-startmenu-programs">
          {PROGRAM_ENTRIES.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="menuitem"
              className="xp-startmenu-item"
              onClick={() => launch(entry.window)}
            >
              <PixelIcon name={entry.icon} size={18} />
              <span>{entry.label}</span>
            </button>
          ))}

          <div
            className="xp-startmenu-submenu-wrap"
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") setChaptersOpen(true);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") setChaptersOpen(false);
            }}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="true"
              aria-expanded={chaptersOpen}
              className={`xp-startmenu-item xp-startmenu-hassub ${chaptersOpen ? "is-open" : ""}`}
              onClick={() => setChaptersOpen((value) => !value)}
            >
              <PixelIcon name="folder" size={18} />
              <span>章节切换</span>
              <span className="xp-startmenu-arrow" aria-hidden="true">
                ▸
              </span>
            </button>
            {chaptersOpen && (
              <div className="xp-startmenu-submenu xp-startmenu-submenu-chapters xp-raised" role="menu" aria-label="章节切换">
                {orderedChapters.map((item) => {
                  const isCurrent = item.id === chapterId;
                  const unlocked = isChapterUnlocked(playerState, item.id, chapterId);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitem"
                      aria-current={isCurrent ? "true" : undefined}
                      className={`xp-startmenu-item xp-startmenu-subitem xp-startmenu-chapter ${isCurrent ? "is-current" : ""}`}
                      disabled={!unlocked}
                      onClick={() => {
                        onClose();
                        if (!isCurrent) void switchToChapter(item.id);
                      }}
                    >
                      <span className="xp-startmenu-chapter-check" aria-hidden="true">
                        {isCurrent ? "✓" : unlocked ? "·" : ""}
                      </span>
                      <span className="xp-startmenu-chapter-text">
                        <span className="xp-startmenu-chapter-title">{item.title}</span>
                        {!unlocked && <span className="xp-startmenu-chapter-lock">尚未解锁</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div
            className="xp-startmenu-submenu-wrap"
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") setProgrammerOpen(true);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") setProgrammerOpen(false);
            }}
          >
            <button
              type="button"
              role="menuitem"
              aria-haspopup="true"
              aria-expanded={programmerOpen}
              className={`xp-startmenu-item xp-startmenu-hassub ${programmerOpen ? "is-open" : ""}`}
              onClick={() => setProgrammerOpen((value) => !value)}
            >
              <PixelIcon name="terminal" size={18} />
              <span>程序员工具</span>
              <span className="xp-startmenu-arrow" aria-hidden="true">
                ▸
              </span>
            </button>
            {programmerOpen && (
              <div className="xp-startmenu-submenu xp-raised" role="menu" aria-label="程序员工具">
                {programmerMenuItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    className="xp-startmenu-item xp-startmenu-subitem"
                    disabled={!item.enabled}
                    onClick={() => {
                      if (item.enabled) onClose();
                    }}
                  >
                    <PixelIcon name="question" size={16} />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="xp-startmenu-sep" role="separator" />

        <button
          type="button"
          role="menuitem"
          className="xp-startmenu-item"
          onClick={() => {
            onClose();
            openSettlementBoard();
          }}
        >
          <PixelIcon name="gift" size={18} />
          <span>结算与排行榜</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className="xp-startmenu-item xp-startmenu-account-email"
          onClick={() => {
            onClose();
            requestOpenAccountEmailDialog();
          }}
        >
          <PixelIcon name="lock" size={18} />
          <span>账号与邮箱</span>
        </button>

        <div className="xp-startmenu-sep" role="separator" />

        <button
          type="button"
          role="menuitem"
          className="xp-startmenu-item"
          onClick={() => {
            onClose();
            restartBoot();
          }}
        >
          <PixelIcon name="computer" size={18} />
          <span>重新启动</span>
        </button>

        <div className="xp-startmenu-sep" role="separator" />

        <button
          type="button"
          role="menuitem"
          className="xp-startmenu-item"
          onClick={() => {
            onClose();
            logoutToLogin();
          }}
        >
          <PixelIcon name="lock" size={18} />
          <span>注销 / 切换用户</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className="xp-startmenu-item"
          onClick={() => {
            onClose();
            onRequestSwitchAccount();
          }}
        >
          <PixelIcon name="lock" size={18} />
          <span>切换账号 / 退出登录</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className="xp-startmenu-item"
          onClick={() => {
            onClose();
            onRequestReset();
          }}
        >
          <PixelIcon name="question" size={18} />
          <span>重置进度</span>
        </button>
      </div>
    </div>
  );
}
