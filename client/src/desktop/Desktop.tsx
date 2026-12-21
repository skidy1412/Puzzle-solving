import { useEffect, useRef, useState, type MouseEvent, type ReactElement } from "react";
import type { GameFile } from "../api/types";
import { ContextMenu, type ContextMenuItem } from "../components/ContextMenu";
import { FilePropertiesDialog } from "../components/FilePropertiesDialog";
import { Modal } from "../components/Modal";
import { Wallpaper } from "../components/Wallpaper";
import { iconForFile } from "../components/PixelIcon";
import { hasAutoShownAd, markAutoShownAd } from "../lib/adMarker";
import { isPhotoCompareAvailable } from "../lib/chapter3";
import { resolveArchiveFlag } from "../lib/chapter3Ending";
import { evaluateCleanupDrop, requiredCleanupFileIds } from "../lib/cleanup";
import { getDesktopEntries } from "../lib/files";
import { findPendingGlitch } from "../lib/glitch";
import { evaluateMergeDrop, isMergeDone, mergeSuccessFlag } from "../lib/merge";
import { isTouchDevice, pickDropTarget, readDeviceSnapshot, type DropRect } from "../lib/mobile";
import {
  getJumpPcAction,
  getJumpPcCloseLabel,
  getJumpPcInfoLines,
  getJumpPcTitle,
  resolveReenterTargetScene,
  resolveReenterText,
} from "../lib/returnFlow";
import {
  getRealSceneId,
  getSceneDesktopEntries,
  reconcileSceneFlags,
  resolveActiveScene,
  specialIconKey,
  specialIconLabel,
  type SpecialIconId,
} from "../lib/scenes";
import { shouldAutoPlayTwist } from "../lib/whiteCat";
import { LeaderboardView } from "../apps/LeaderboardView";
import { useCleanupStore } from "../state/cleanupStore";
import { useGameStore } from "../state/gameStore";
import { resetAllProgress, resetCurrentChapter, switchToAuth } from "../state/sessions";
import { useUiStore } from "../state/uiStore";
import { AdPopup } from "./AdPopup";
import { AccountEmailDialog, subscribeAccountEmailDialogOpen } from "./AccountEmailDialog";
import { ArchiveDialog } from "./ArchiveDialog";
import { ConfirmResetDialog } from "./ConfirmResetDialog";
import { ConfirmSwitchAccountDialog } from "./ConfirmSwitchAccountDialog";
import { DesktopIcon } from "./DesktopIcon";
import { EncodingToolDialog } from "./EncodingToolDialog";
import { LockPromptDialog } from "./LockPromptDialog";
import { MergeOverlay } from "./MergeOverlay";
import { Taskbar } from "./Taskbar";
import { WindowManager } from "./WindowManager";
import { CleanupWindow } from "../system/CleanupWindow";

const EMPTY_FLAGS: Record<string, unknown> = {};

interface DesktopEntryView {
  id: string;
  name: string;
  icon: string;
  kind: "file" | "special";
  special?: SpecialIconId;
  file?: GameFile;
}

/** 复古桌面：壁纸、桌面图标、窗口层、任务栏与各类弹窗。 */
export function Desktop(): ReactElement {
  const content = useGameStore((s) => s.content);
  const playerState = useGameStore((s) => s.state);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const chapterId = useGameStore((s) => s.chapterId);
  const saveStatus = useGameStore((s) => s.saveStatus);
  const retrySave = useGameStore((s) => s.retrySave);
  const setFlags = useGameStore((s) => s.setFlags);

  const openFile = useUiStore((s) => s.openFile);
  const openAppWindow = useUiStore((s) => s.openAppWindow);
  const showNotice = useUiStore((s) => s.showNotice);
  const adPopupOpen = useUiStore((s) => s.adPopupOpen);
  const openAdPopup = useUiStore((s) => s.openAdPopup);
  const closeAdPopup = useUiStore((s) => s.closeAdPopup);
  const lockPrompt = useUiStore((s) => s.lockPrompt);
  const closeLockPrompt = useUiStore((s) => s.closeLockPrompt);
  const propertiesFile = useUiStore((s) => s.propertiesFile);
  const openProperties = useUiStore((s) => s.openProperties);
  const closeProperties = useUiStore((s) => s.closeProperties);
  const archivePrompt = useUiStore((s) => s.archivePrompt);
  const closeArchivePrompt = useUiStore((s) => s.closeArchivePrompt);
  const encodingTool = useUiStore((s) => s.encodingTool);
  const closeEncodingTool = useUiStore((s) => s.closeEncodingTool);
  const notice = useUiStore((s) => s.notice);
  const dismissNotice = useUiStore((s) => s.dismissNotice);
  const settlementBoardOpen = useUiStore((s) => s.settlementBoardOpen);
  const closeSettlementBoard = useUiStore((s) => s.closeSettlementBoard);
  const endingHidden = useUiStore((s) => s.endingHidden);
  const showEndingFlow = useUiStore((s) => s.showEndingFlow);
  const cleanupRound = useCleanupStore((s) => s.round);

  const [selectedIconId, setSelectedIconId] = useState<string | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [switchConfirmOpen, setSwitchConfirmOpen] = useState(false);
  const [iconMenu, setIconMenu] = useState<{ x: number; y: number; entry: DesktopEntryView } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [jumpPcInfoOpen, setJumpPcInfoOpen] = useState(false);
  const [accountEmailOpen, setAccountEmailOpen] = useState(false);
  const twistAutoRef = useRef(false);

  // §23.3：开始菜单【账号与邮箱】点击请求（StartMenu 位于 Taskbar 内，通过订阅转发到此处打开弹窗）
  useEffect(() => subscribeAccountEmailDialogOpen(() => setAccountEmailOpen(true)), []);

  const account =
    content && chapter?.currentAccountId
      ? (content.accounts.find((item) => item.id === chapter.currentAccountId) ?? null)
      : null;

  const flags = chapter?.flags ?? EMPTY_FLAGS;
  const scene = content ? resolveActiveScene(content, flags) : null;
  const realSceneId = content ? getRealSceneId(content) : null;

  // 主账户首次进入桌面：自动弹出一次中奖弹窗（同一会话只自动弹一次）
  useEffect(() => {
    if (!account) return;
    if (account.id === "owner" && !hasAutoShownAd()) {
      markAutoShownAd();
      openAdPopup();
    }
  }, [account, openAdPopup]);

  // M2（8.3.1/8.3.3）：以 flags.activeScene 为准同步 on2026；activeScene 缺失/非法时补默认场景
  useEffect(() => {
    if (!content?.scenes?.length || !chapter) return;
    const fix = reconcileSceneFlags(content, chapter.flags);
    if (fix) setFlags(fix, { immediate: true });
  }, [content, chapter, setFlags]);

  // M2（8.3.2）：刷新恢复兜底——已合并但反转台词尚未看完时，进入桌面后自动补播一次
  useEffect(() => {
    if (twistAutoRef.current) return;
    const game = useGameStore.getState();
    const currentContent = game.content;
    const currentChapter = game.state?.chapters[game.chapterId];
    if (!currentContent?.whiteCat || !currentChapter) return;
    if (shouldAutoPlayTwist(currentContent.whiteCat, currentChapter.flags)) {
      twistAutoRef.current = true;
      useUiStore.getState().openWhiteCat("twist");
    }
  }, []);

  // M2（8.3.3）：刷新恢复兜底——表格谜题已解出但故障转场尚未完成（例如在延迟/播放中刷新）时补播一次
  useEffect(() => {
    const game = useGameStore.getState();
    const currentContent = game.content;
    const currentChapter = game.state?.chapters[game.chapterId];
    if (!currentContent || !currentChapter) return;
    const pending = findPendingGlitch(currentContent, currentChapter.flags, currentChapter.solvedPuzzles);
    if (pending) {
      const delay = typeof pending.delayMs === "number" && Number.isFinite(pending.delayMs) ? Math.max(0, pending.delayMs) : 1000;
      useUiStore.getState().scheduleGlitch(delay);
    }
  }, []);

  if (!content || !chapter || !account) {
    return (
      <div className="xp-desktop">
        <div className="xp-app-empty">当前账户不可用，请注销后重新登录。</div>
      </div>
    );
  }

  const entries: DesktopEntryView[] = scene
    ? getSceneDesktopEntries(content, scene, account.id, flags).map((entry) =>
        entry.kind === "special"
          ? { id: entry.id, name: entry.name, icon: specialIconKey(entry.id), kind: "special" as const, special: entry.id }
          : { id: entry.id, name: entry.name, icon: iconForFile(entry.file), kind: "file" as const, file: entry.file },
      )
    : getDesktopEntries(content, account, flags).map((file) => ({
        id: file.id,
        name: file.name,
        icon: iconForFile(file),
        kind: "file" as const,
        file,
      }));

  // 仅第二章的非 2026 场景（周工笔记本）允许桌面拖拽合并
  const canDragDesktop = scene !== null && (realSceneId === null || scene.id !== realSceneId);
  // T-414：第三章结局层被“回到 2003 桌面”临时隐藏时，桌面右下提供“回到 2026”重开入口。
  const endingArchiveFlag = content.ending ? resolveArchiveFlag(content.ending) : "";
  const archivedName = endingArchiveFlag ? flags[endingArchiveFlag] : undefined;
  const showReturn2026 = endingHidden && typeof archivedName === "string" && archivedName.length > 0;
  // M2 v0.3（10.3）：清理倒计时进行中，仅允许把待收集文件拖到 A: 软盘；已收集文件标记“已复制”且不再可拖
  const cleanupRunning = content.cleanup !== undefined && cleanupRound.phase === "running";
  const cleanupActive =
    content.cleanup !== undefined && (cleanupRound.phase === "running" || cleanupRound.phase === "success");
  const cleanupRequired = content.cleanup ? requiredCleanupFileIds(content.cleanup) : [];
  const cleanupTargetId = content.cleanup?.targetIconId ?? null;
  const draggingCleanupFile =
    cleanupRunning && draggingId !== null && cleanupRequired.includes(draggingId);

  const openSpecial = (special: SpecialIconId): void => {
    switch (special) {
      case "recycle-bin":
        openAppWindow({
          app: "explorer",
          title: "回收站",
          icon: "recycle-bin",
          payload: { folderId: "recycle-bin" },
          dedupeKey: "explorer:recycle-bin",
          width: 640,
          height: 420,
        });
        break;
      case "floppy-a":
        // M2 v0.3（10.2）：A: 软盘 → 文件浏览窗口（虚拟目录 floppy-a，类似回收站）
        openAppWindow({
          app: "explorer",
          title: specialIconLabel("floppy-a", content),
          icon: "floppy",
          payload: { folderId: "floppy-a" },
          dedupeKey: "explorer:floppy-a",
          width: 640,
          height: 420,
        });
        break;
      case "mail":
        openAppWindow({
          app: "mail",
          title: content.mail?.title?.trim() || "邮件",
          icon: "mail",
          dedupeKey: "mail",
          width: 880,
          height: 580,
        });
        break;
      case "browser-2026":
        // M2（8.3.6）：2026 场景浏览器直接进入旧闻检索首页（payload.webSearch）
        openAppWindow({
          app: "browser",
          title: content.webSearch?.engineName?.trim() || "浏览器",
          icon: "browser",
          payload: { webSearch: true },
          dedupeKey: "browser",
          width: 900,
          height: 600,
        });
        break;
      case "jump-pc":
        // M2（8.3.7）：未获得回程程序 → 说明窗口（不写 flag、不报错、不计错）；已获得 → 等同双击回程.exe
        if (getJumpPcAction(content.jumpPc, flags) === "return") {
          useUiStore.getState().openReturnTransition();
        } else {
          setJumpPcInfoOpen(true);
        }
        break;
      case "jump-pc-reenter": {
        // M2（8.3.7）：周工场景再次前往 2026（短过渡显示 reenter.text 后切场景，不改变 returnedToZhou）
        const toScene = resolveReenterTargetScene(content);
        if (!toScene || useUiStore.getState().reenterTransition) break;
        useUiStore.getState().openReenterTransition(resolveReenterText(content), toScene);
        break;
      }
      default:
        break;
    }
  };

  const openEntry = (entry: DesktopEntryView): void => {
    if (entry.kind === "special" && entry.special) {
      openSpecial(entry.special);
      return;
    }
    if (entry.file) openFile(entry.file);
  };

  const handleDragStart = (id: string): void => {
    setDraggingId(id);
    setDragOverId(null);
    setSelectedIconId(null);
  };

  const handleDragEnd = (): void => {
    setDraggingId(null);
    setDragOverId(null);
  };

  const handleIconDrop = (targetId: string, sourceId: string): void => {
    setDraggingId(null);
    setDragOverId(null);
    if (!sourceId) return;
    // M2 v0.3（10.3）：清理倒计时进行中，把 requiredFileIds 中的文件拖到 targetIconId（A: 软盘）即收集
    const cleanup = content.cleanup;
    if (cleanup) {
      const roundNow = useCleanupStore.getState().round;
      if (evaluateCleanupDrop(cleanup, roundNow, sourceId, targetId) === "collect") {
        useCleanupStore.getState().collect(cleanup, sourceId);
        return;
      }
    }
    const merge = content.merge;
    if (!merge) return;
    const flagsNow = useGameStore.getState().state?.chapters[chapterId]?.flags ?? flags;
    if (isMergeDone(merge, flagsNow)) return;
    const visibleIds = entries.filter((entry) => entry.kind === "file").map((entry) => entry.id);
    const outcome = evaluateMergeDrop(sourceId, targetId, merge, visibleIds);
    if (outcome === "merge") {
      setMergeOpen(true);
    } else if (outcome === "missing" && merge.missingText) {
      showNotice(merge.missingText);
    }
  };

  /**
   * T-455（§22.2）：触屏拖拽落点判定——按桌面图标当前 DOM 矩形命中（外扩 8px 方便手指），
   * 仅把当前规则允许的落点（其他文件图标 / 清理倒计时中的 A: 软盘）作为候选。
   */
  const findTouchDropTarget = (sourceId: string, x: number, y: number): string | null => {
    const sourceIsCleanupFile = cleanupRunning && cleanupRequired.includes(sourceId);
    const candidateIds = new Set<string>();
    for (const entry of entries) {
      if (entry.id === sourceId) continue;
      const isFileTarget = entry.kind === "file";
      const isCleanupTarget =
        sourceIsCleanupFile && entry.kind === "special" && entry.special === cleanupTargetId;
      if (isFileTarget || isCleanupTarget) candidateIds.add(entry.id);
    }
    if (candidateIds.size === 0 || typeof document === "undefined") return null;
    const rects: DropRect[] = [];
    const nodes = document.querySelectorAll<HTMLElement>(".xp-desktop-icons [data-desktop-icon-id]");
    nodes.forEach((node) => {
      const id = node.dataset.desktopIconId;
      if (!id || !candidateIds.has(id)) return;
      const rect = node.getBoundingClientRect();
      rects.push({ id, left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
    });
    return pickDropTarget(x, y, rects, sourceId, 8);
  };

  const handleTouchDragStart = (id: string): void => {
    handleDragStart(id);
  };

  const handleTouchDragMove = (id: string, x: number, y: number): void => {
    const target = findTouchDropTarget(id, x, y);
    setDragOverId((current) => (current === target ? current : target));
  };

  const handleTouchDragEnd = (sourceId: string, x: number, y: number): void => {
    const target = findTouchDropTarget(sourceId, x, y);
    if (target) {
      handleIconDrop(target, sourceId);
    } else {
      handleDragEnd();
    }
  };

  const touchMode = isTouchDevice(readDeviceSnapshot());

  /** 合并进度到 100%：写 flags[merge.flag]=true（立即保存），roster.md 由 showIf 自动出现。 */
  const handleMergeProgressDone = (): void => {
    const flag = mergeSuccessFlag(content.merge);
    if (flag) setFlags({ [flag]: true }, { immediate: true });
  };

  /** 合并动画（含完成提示停留）结束：关闭覆盖层；若反转台词未看则自动弹出白猫窗口播放。 */
  const handleMergeAnimationFinished = (): void => {
    setMergeOpen(false);
    const game = useGameStore.getState();
    const currentContent = game.content;
    const currentChapter = game.state?.chapters[game.chapterId];
    if (currentContent?.whiteCat && currentChapter && shouldAutoPlayTwist(currentContent.whiteCat, currentChapter.flags)) {
      twistAutoRef.current = true;
      useUiStore.getState().openWhiteCat("twist");
    }
  };

  return (
    <div
      className="xp-desktop"
      onPointerDown={() => {
        if (selectedIconId !== null) setSelectedIconId(null);
        if (iconMenu !== null) setIconMenu(null);
      }}
    >
      <Wallpaper wallpaper={scene?.wallpaper ?? account.desktop?.wallpaper ?? "classic-blue"} />

      <div className="xp-desktop-area">
        <div className="xp-desktop-icons" role="list" aria-label="桌面图标">
          {entries.map((entry) => {
            const collected = cleanupActive && entry.kind === "file" && cleanupRound.collected.includes(entry.id);
            const canDrag = canDragDesktop && entry.kind === "file" && !mergeOpen && !collected;
            const canDropTarget =
              canDragDesktop &&
              draggingId !== null &&
              draggingId !== entry.id &&
              (entry.kind === "file" ||
                (draggingCleanupFile && entry.kind === "special" && entry.special === cleanupTargetId));
            return (
              <DesktopIcon
                key={entry.id}
                id={entry.id}
                name={entry.name}
                icon={entry.icon}
                selected={selectedIconId === entry.id}
                draggable={canDrag}
                collected={collected}
                dragOver={dragOverId === entry.id && canDropTarget}
                touchMode={touchMode}
                onSelect={setSelectedIconId}
                onOpen={(id) => {
                  setSelectedIconId(null);
                  const target = entries.find((item) => item.id === id);
                  if (target) openEntry(target);
                }}
                onContextMenu={(event: MouseEvent, id: string) => {
                  event.preventDefault();
                  setSelectedIconId(id);
                  const target = entries.find((item) => item.id === id);
                  if (target) setIconMenu({ x: event.clientX, y: event.clientY, entry: target });
                }}
                onLongPress={(id, x, y) => {
                  setSelectedIconId(id);
                  const target = entries.find((item) => item.id === id);
                  if (target) setIconMenu({ x, y, entry: target });
                }}
                onTouchDragStart={canDrag ? handleTouchDragStart : undefined}
                onTouchDragMove={canDrag ? handleTouchDragMove : undefined}
                onTouchDragEnd={canDrag ? handleTouchDragEnd : undefined}
                onTouchDragCancel={canDrag ? handleDragEnd : undefined}
                onDragStart={canDrag ? handleDragStart : undefined}
                onDragOver={canDropTarget ? setDragOverId : undefined}
                onDragLeave={(id) => {
                  setDragOverId((current) => (current === id ? null : current));
                }}
                onDrop={canDropTarget ? handleIconDrop : undefined}
                onDragEnd={canDrag ? handleDragEnd : undefined}
              />
            );
          })}
        </div>
        <WindowManager />
      </div>

      <Taskbar
        onRequestReset={() => setResetConfirmOpen(true)}
        onRequestSwitchAccount={() => setSwitchConfirmOpen(true)}
      />

      {notice && (
        <div className="xp-notice-toast" role="status" aria-live="polite" onClick={dismissNotice}>
          {notice}
        </div>
      )}

      {showReturn2026 && (
        <button type="button" className="xp-desktop-return-2026" onClick={showEndingFlow}>
          回到 2026
        </button>
      )}

      {/* M2 v0.3（10.3）：章末清理倒计时浮窗（非阻塞）+ 超时重试弹窗 */}
      <CleanupWindow />
      {adPopupOpen && <AdPopup onClose={closeAdPopup} />}
      {accountEmailOpen && <AccountEmailDialog onClose={() => setAccountEmailOpen(false)} />}
      {lockPrompt && <LockPromptDialog file={lockPrompt} onClose={closeLockPrompt} />}
      {propertiesFile && <FilePropertiesDialog file={propertiesFile} onClose={closeProperties} />}
      {archivePrompt && <ArchiveDialog file={archivePrompt} onClose={closeArchivePrompt} />}
      {encodingTool && <EncodingToolDialog file={encodingTool} onClose={closeEncodingTool} />}
      {mergeOpen && content.merge && (
        <MergeOverlay
          config={content.merge}
          onMerged={handleMergeProgressDone}
          onFinished={handleMergeAnimationFinished}
        />
      )}
      {jumpPcInfoOpen && (
        <Modal
          title={getJumpPcTitle(content.jumpPc)}
          onClose={() => setJumpPcInfoOpen(false)}
          width={430}
        >
          <div className="xp-jump-stub">
            {getJumpPcInfoLines(content.jumpPc).map((line, index) => (
              <p key={index} className="xp-jump-stub-line">
                {line}
              </p>
            ))}
            <div className="xp-modal-actions">
              <button
                type="button"
                className="xp-btn xp-btn-primary"
                onClick={() => setJumpPcInfoOpen(false)}
              >
                {getJumpPcCloseLabel(content.jumpPc)}
              </button>
            </div>
          </div>
        </Modal>
      )}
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
                openEntry(iconMenu.entry);
              },
            },
            ...(iconMenu.entry.kind === "file" && iconMenu.entry.file
              ? [
                  // 第三章（§13.2）：部门合影 → 与第一章对照（仅第一章完成后可用）
                  ...(content.photoCompare && iconMenu.entry.file.programId === "image-compare"
                    ? [
                        {
                          label: content.photoCompare.label?.trim() || "与第一章对照",
                          disabled: !isPhotoCompareAvailable(content.photoCompare, playerState),
                          onSelect: () => openFile(iconMenu.entry.file as GameFile),
                        } satisfies ContextMenuItem,
                      ]
                    : []),
                  { label: "属性", onSelect: () => openProperties(iconMenu.entry.file as GameFile) },
                ]
              : []),
          ]}
        />
      )}
      {resetConfirmOpen && (
        <ConfirmResetDialog
          currentChapterTitle={content.title}
          onCancel={() => setResetConfirmOpen(false)}
          onResetCurrent={() => {
            setResetConfirmOpen(false);
            resetCurrentChapter();
          }}
          onResetAll={() => {
            setResetConfirmOpen(false);
            resetAllProgress();
          }}
        />
      )}

      {switchConfirmOpen && (
        <ConfirmSwitchAccountDialog
          onCancel={() => setSwitchConfirmOpen(false)}
          onConfirm={() => {
            setSwitchConfirmOpen(false);
            void switchToAuth();
          }}
        />
      )}

      {settlementBoardOpen && (
        <Modal title="结算与排行榜" width={840} onClose={closeSettlementBoard}>
          <LeaderboardView onClose={closeSettlementBoard} />
        </Modal>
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
