import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import type { GameFile } from "../api/types";
import { ContextMenu, type ContextMenuItem } from "../components/ContextMenu";
import { Modal } from "../components/Modal";
import { PixelIcon, iconForFile } from "../components/PixelIcon";
import { useTouchGesture } from "../hooks/useTouchGesture";
import { isPhotoCompareAvailable } from "../lib/chapter3";
import {
  DATE_LOOKUP_NETWORK_TEXT,
  DATE_LOOKUP_OPEN_LABEL,
  findDateLookupFile,
  normalizeDateLookupInput,
  submitDateLookup,
} from "../lib/dateLookup";
import {
  fileSizeLabel,
  fileTypeLabel,
  getAccountFiles,
  getDesktopEntries,
} from "../lib/files";
import {
  countWorkLogsRead,
  findGhostEntryFolderById,
  findVisibleWorkLogFile,
  getWorkLogDateOptions,
  ghostSolvedFlags,
  isGhostEntryButtonVisible,
} from "../lib/ghostEntry";
import { isFileRestored, isFloppyFileRestored } from "../lib/restore";
import {
  FLOPPY_ROOT_ID,
  fileScene,
  getFloppyFiles,
  getRecycleBinFiles,
  getSceneRootFiles,
  resolveActiveScene,
  specialIconLabel,
} from "../lib/scenes";
import { getStateEpoch, useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";
import type { AppProps } from "./types";

interface ExplorerMenuState {
  x: number;
  y: number;
  file: GameFile;
}

type GhostStage = "closed" | "pick" | "confirm";

/** BUG-306-05：工具栏“↑ 向上”/“此电脑”是否可用（桌面根目录不可用；软盘/回收站等虚拟根目录可返回桌面）。 */
export function canExplorerGoUp(
  currentFolder: GameFile | null,
  isRecycleRoot: boolean,
  isFloppyRoot: boolean,
): boolean {
  return Boolean(currentFolder) || isRecycleRoot || isFloppyRoot;
}

interface ExplorerRowProps {
  file: GameFile;
  selected: boolean;
  onSelectRow: (file: GameFile) => void;
  onOpenRow: (file: GameFile) => void;
  onOpenMenuAt: (file: GameFile, x: number, y: number) => void;
}

/**
 * 文件列表行（T-455 / §22.2）：
 * - 桌面鼠标：单击选中、双击打开、右键菜单（行为不变）；
 * - 触屏：单击即打开/进入，长按约 500ms 弹出右键菜单（触点定位）。
 */
function ExplorerRow({ file, selected, onSelectRow, onOpenRow, onOpenMenuAt }: ExplorerRowProps): ReactElement {
  const gesture = useTouchGesture({
    sourceId: file.id,
    canDrag: false,
    handlers: {
      onTap: () => onOpenRow(file),
      onLongPress: (x, y) => onOpenMenuAt(file, x, y),
    },
  });

  return (
    <div
      role="row"
      tabIndex={0}
      className={`xp-explorer-row ${selected ? "is-selected" : ""}`}
      onPointerDown={(event) => gesture.onPointerDown(event)}
      onClick={() => {
        if (gesture.consumeClickSuppression()) return;
        onSelectRow(file);
      }}
      onDoubleClick={() => {
        if (gesture.isTouchRecent()) return;
        onOpenRow(file);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (gesture.shouldSuppressContextMenu()) return;
        onOpenMenuAt(file, event.clientX, event.clientY);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          onOpenRow(file);
        }
      }}
      title="双击打开；右键查看属性"
    >
      <span className="xp-explorer-col-name">
        <PixelIcon name={iconForFile(file)} size={16} />
        <span className="xp-explorer-filename">
          {file.name}
          {file.lock && <span className="xp-explorer-lock">（加密）</span>}
        </span>
      </span>
      <span className="xp-explorer-col-type">{fileTypeLabel(file.type)}</span>
      <span className="xp-explorer-col-size">{fileSizeLabel(file)}</span>
    </div>
  );
}

/** 复古文件管理器：只能浏览当前登录系统账户的文件，可进入文件夹/返回上级/打开文件/查看属性。 */
export function FileExplorer({ payload }: AppProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const playerState = useGameStore((s) => s.state);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const openFile = useUiStore((s) => s.openFile);
  const openProperties = useUiStore((s) => s.openProperties);
  const openEncodingTool = useUiStore((s) => s.openEncodingTool);
  const setFlag = useGameStore((s) => s.setFlag);
  const setFlags = useGameStore((s) => s.setFlags);
  const validate = useGameStore((s) => s.validate);

  const [folderId, setFolderId] = useState<string | null>(payload.folderId ?? null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menu, setMenu] = useState<ExplorerMenuState | null>(null);
  const [dateInput, setDateInput] = useState("");
  const [dateBusy, setDateBusy] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);
  const [ghostStage, setGhostStage] = useState<GhostStage>("closed");
  const [ghostPickedDate, setGhostPickedDate] = useState<string | null>(null);
  const [ghostBusy, setGhostBusy] = useState(false);
  const [ghostError, setGhostError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const account = useMemo(() => {
    if (!content || !chapter?.currentAccountId) return null;
    return content.accounts.find((item) => item.id === chapter.currentAccountId) ?? null;
  }, [content, chapter?.currentAccountId]);

  const files = useMemo(() => {
    if (!content || !account || !chapter) return [];
    return getAccountFiles(content, account.id, chapter.flags);
  }, [content, account, chapter]);

  const scene = useMemo(() => {
    if (!content || !chapter) return null;
    return resolveActiveScene(content, chapter.flags);
  }, [content, chapter]);

  // 回收站 / M2 v0.3 A: 软盘 是虚拟根目录（payload.folderId === "recycle-bin" / "floppy-a"）
  const isRecycleRoot = folderId === "recycle-bin";
  const isFloppyRoot = folderId === FLOPPY_ROOT_ID;

  const currentFolder: GameFile | null = useMemo(() => {
    if (!folderId || isRecycleRoot || isFloppyRoot) return null;
    const found = files.find((file) => file.id === folderId && file.type === "folder");
    return found ?? null;
  }, [files, folderId, isRecycleRoot, isFloppyRoot]);

  const effectiveFolderId = currentFolder ? currentFolder.id : null;

  const entries = useMemo(() => {
    if (!content || !account || !chapter) return [];
    if (isRecycleRoot) {
      return getRecycleBinFiles(content, scene, account.id, chapter.flags);
    }
    if (isFloppyRoot) {
      return getFloppyFiles(content, scene, account.id, chapter.flags);
    }
    if (effectiveFolderId === null) {
      if (scene) return getSceneRootFiles(content, scene, account.id, chapter.flags);
      return getDesktopEntries(content, account, chapter.flags);
    }
    const children = files.filter(
      (file) =>
        file.parentId === effectiveFolderId &&
        file.parentId !== "recycle-bin" &&
        (!scene || fileScene(content, file) === scene.id),
    );
    return children.slice().sort((a, b) => {
      if (a.type === "folder" && b.type !== "folder") return -1;
      if (a.type !== "folder" && b.type === "folder") return 1;
      return a.name.localeCompare(b.name, "zh-Hans-CN");
    });
  }, [content, account, chapter, files, effectiveFolderId, isRecycleRoot, isFloppyRoot, scene]);

  // M2 v1.2（§12.2）：带 ghostEntry 配置的工作文件夹（阅读记录/判断型谜题）。
  const ghostFolder = useMemo(() => findGhostEntryFolderById(content, effectiveFolderId), [content, effectiveFolderId]);
  const ghostConfig = ghostFolder?.ghostEntry ?? null;
  const ghostDateOptions = useMemo(
    () => (ghostFolder ? getWorkLogDateOptions(content, ghostFolder.id) : []),
    [content, ghostFolder],
  );
  const ghostReadCount = useMemo(
    () => countWorkLogsRead(chapter?.flags, ghostDateOptions),
    [chapter?.flags, ghostDateOptions],
  );
  const showGhostButton =
    ghostConfig !== null && isGhostEntryButtonVisible(ghostConfig, chapter?.flags, ghostReadCount);

  useEffect(() => {
    setGhostStage("closed");
    setGhostPickedDate(null);
    setGhostBusy(false);
    setGhostError(null);
  }, [effectiveFolderId]);

  const lookupConfig = currentFolder?.dateLookup ?? null;

  if (!content || !chapter || !account) {
    return <div className="xp-app-empty">无法浏览文件：当前没有登录的账户。</div>;
  }

  const pathChain: string[] = [];
  let cursor: GameFile | null = currentFolder;
  let guard = 0;
  while (cursor && guard < 20) {
    pathChain.unshift(cursor.name);
    const parentId: string | null = cursor.parentId;
    cursor = parentId ? (files.find((file) => file.id === parentId) ?? null) : null;
    guard += 1;
  }

  const resetDateLookupUi = (): void => {
    setDateInput("");
    setDateError(null);
  };

  const goUp = (): void => {
    if (isRecycleRoot || isFloppyRoot) {
      setFolderId(null);
      setSelectedId(null);
      resetDateLookupUi();
      return;
    }
    if (!currentFolder) return;
    setFolderId(currentFolder.parentId);
    setSelectedId(null);
    resetDateLookupUi();
  };

  const openEntry = (file: GameFile): void => {
    if (file.type === "folder") {
      setFolderId(file.id);
      setSelectedId(null);
      resetDateLookupUi();
      return;
    }
    openFile(file);
  };

  /**
   * M2 v0.3（10.2/10.3）：按日期打开。
   * 先匹配当前文件夹的可见子文件；无匹配时经 store.validateDateLookup 直接校验（带章节代次保护，
   * 失败不计 wrongAttempts、不写 solvedPuzzles/flags）。成功写 successFlag 并打开新出现的那份日志。
   * BUG-306-04：响应回来时若已切章/重置/组件卸载，则静默丢弃（不写 flag、不开文件、不 setState、不弹错）。
   */
  const handleDateLookupSubmit = async (): Promise<void> => {
    if (!content || !account || !chapter || !lookupConfig || dateBusy) return;
    if (normalizeDateLookupInput(dateInput).length === 0) return;
    setDateBusy(true);
    setDateError(null);
    const submitted = dateInput;
    const startChapterId = useGameStore.getState().chapterId;
    const startEpoch = getStateEpoch();
    const isStale = (): boolean =>
      !mountedRef.current || useGameStore.getState().chapterId !== startChapterId || getStateEpoch() !== startEpoch;
    const result = await submitDateLookup({
      visibleFiles: entries,
      input: submitted,
      config: lookupConfig,
      validate: async (puzzleId, value) => {
        const res = await useGameStore.getState().validateDateLookup(puzzleId, value);
        if (res.stale) return { success: false, stale: true };
        if (res.requestError) return { success: false, requestError: true };
        return { success: res.ok };
      },
      isStale,
      onSolved: () => {
        if (isStale()) return null;
        setFlag(lookupConfig.successFlag, true, { immediate: true });
        const game = useGameStore.getState();
        const latestFlags = game.state?.chapters[game.chapterId]?.flags ?? chapter.flags;
        const filesAfter = getAccountFiles(content, account.id, {
          ...latestFlags,
          [lookupConfig.successFlag]: true,
        });
        return findDateLookupFile(filesAfter, submitted, lookupConfig.extension);
      },
    });
    if (isStale() || result.kind === "stale") return;
    setDateBusy(false);
    if (result.kind === "empty") return;
    if (result.kind === "opened") {
      setDateInput("");
      openEntry(result.file);
      return;
    }
    if (result.kind === "solved") {
      setDateInput("");
      if (result.file) openFile(result.file);
      return;
    }
    if (result.kind === "not_found") {
      setDateError(result.message);
      return;
    }
    setDateError(DATE_LOOKUP_NETWORK_TEXT);
  };

  /** M2 v1.2（§12.2）：关闭工作文件夹判断题的选择/确认界面。 */
  const closeGhostUi = (): void => {
    if (ghostBusy) return;
    setGhostStage("closed");
    setGhostPickedDate(null);
    setGhostError(null);
  };

  /** 选择某一天 → 进入确认步骤（不加任何异常标记，选项等宽高亮）。 */
  const pickGhostDate = (date: string): void => {
    setGhostPickedDate(date);
    setGhostError(null);
    setGhostStage("confirm");
  };

  /**
   * M2 v1.2（§12.2）：确认所选日期 → store.validate(ghostEntry.puzzleId, 所选日期)。
   * 失败：显示 wrongText 并回到选择界面可重选（不列判据；validate 已计一次错误）。
   * 成功：写 solvedFlag + ghostEntryFile（玩家所选日期对应的文件名）；若该日志当前可见则直接打开。
   */
  const handleGhostConfirm = async (): Promise<void> => {
    if (!ghostConfig || !ghostFolder || !ghostPickedDate || ghostBusy) return;
    const chosenDate = ghostPickedDate;
    setGhostBusy(true);
    setGhostError(null);
    const startChapterId = useGameStore.getState().chapterId;
    const startEpoch = getStateEpoch();
    const result = await validate(ghostConfig.puzzleId, chosenDate);
    if (
      !mountedRef.current ||
      useGameStore.getState().chapterId !== startChapterId ||
      getStateEpoch() !== startEpoch
    ) {
      if (mountedRef.current) setGhostBusy(false);
      return;
    }
    setGhostBusy(false);
    if (result.error) {
      setGhostError(DATE_LOOKUP_NETWORK_TEXT);
      setGhostPickedDate(null);
      setGhostStage("pick");
      return;
    }
    if (!result.ok) {
      setGhostError(ghostConfig.wrongText);
      setGhostPickedDate(null);
      setGhostStage("pick");
      return;
    }
    const solvedFlags = ghostSolvedFlags(ghostConfig, chosenDate);
    setFlags(solvedFlags, { immediate: true });
    setGhostStage("closed");
    setGhostPickedDate(null);
    setGhostError(null);
    const game = useGameStore.getState();
    const latestFlags = game.state?.chapters[game.chapterId]?.flags ?? { ...chapter.flags, ...solvedFlags };
    const latestFiles = getAccountFiles(content, account.id, latestFlags);
    const target = findVisibleWorkLogFile(latestFiles, ghostFolder.id, chosenDate);
    if (target) openFile(target);
  };

  const selected = entries.find((file) => file.id === selectedId) ?? null;

  const openMenuAt = (file: GameFile, x: number, y: number): void => {
    setSelectedId(file.id);
    setMenu({ x, y, file });
  };

  return (
    <div className="xp-explorer" onPointerDown={() => setMenu(null)}>
      <div className="xp-explorer-toolbar">
        <button
          type="button"
          className="xp-btn xp-btn-small"
          onClick={goUp}
          disabled={!canExplorerGoUp(currentFolder, isRecycleRoot, isFloppyRoot)}
          title="返回上级"
        >
          ↑ 向上
        </button>
        <button
          type="button"
          className="xp-btn xp-btn-small"
          onClick={() => {
            setFolderId(null);
            setSelectedId(null);
            resetDateLookupUi();
          }}
          disabled={!canExplorerGoUp(currentFolder, isRecycleRoot, isFloppyRoot)}
          title="回到桌面"
        >
          此电脑
        </button>
        <button
          type="button"
          className="xp-btn xp-btn-small"
          onClick={() => {
            if (selected) openProperties(selected);
          }}
          disabled={!selected}
          title="查看所选项目的属性"
        >
          属性
        </button>
        <div className="xp-explorer-address xp-sunken" aria-label="当前地址">
          {isRecycleRoot ? (
            <>
              此电脑 <span className="xp-explorer-sep">&gt;</span> 回收站
            </>
          ) : isFloppyRoot ? (
            <>
              此电脑 <span className="xp-explorer-sep">&gt;</span> {specialIconLabel("floppy-a", content)}
            </>
          ) : (
            <>
              此电脑 <span className="xp-explorer-sep">&gt;</span> 桌面
              {pathChain.map((name, index) => (
                <span key={`${name}-${index}`}>
                  <span className="xp-explorer-sep"> &gt; </span>
                  {name}
                </span>
              ))}
            </>
          )}
        </div>
        {showGhostButton && ghostConfig && (
          <button
            type="button"
            className="xp-btn xp-btn-small xp-explorer-ghostbtn"
            onClick={() => {
              setGhostError(null);
              setGhostPickedDate(null);
              setGhostStage("pick");
            }}
          >
            {ghostConfig.buttonLabel}
          </button>
        )}
      </div>

      <div className="xp-explorer-list" role="grid" aria-label="文件列表">
        <div className="xp-explorer-header" role="row">
          <span className="xp-explorer-col-name">名称</span>
          <span className="xp-explorer-col-type">类型</span>
          <span className="xp-explorer-col-size">大小</span>
        </div>
        <div className="xp-explorer-rows">
          {entries.length === 0 && <div className="xp-explorer-empty">此文件夹为空。</div>}
          {entries.map((file) => (
            <ExplorerRow
              key={file.id}
              file={file}
              selected={selectedId === file.id}
              onSelectRow={(target) => setSelectedId(target.id)}
              onOpenRow={openEntry}
              onOpenMenuAt={openMenuAt}
            />
          ))}
        </div>
      </div>

      {lookupConfig && (
        <form
          className="xp-explorer-dateform"
          onSubmit={(event) => {
            event.preventDefault();
            void handleDateLookupSubmit();
          }}
        >
          <label className="xp-explorer-dateform-label" htmlFor="xp-explorer-date-input">
            {lookupConfig.label}
          </label>
          <input
            id="xp-explorer-date-input"
            className="xp-input xp-explorer-date-input"
            type="text"
            value={dateInput}
            onChange={(event) => {
              setDateInput(event.target.value);
              if (dateError !== null) setDateError(null);
            }}
            placeholder={lookupConfig.placeholder ?? ""}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={dateBusy}
            aria-label={lookupConfig.label}
          />
          <button
            type="submit"
            className="xp-btn xp-btn-small xp-explorer-datebtn"
            disabled={dateBusy || dateInput.trim().length === 0}
          >
            {dateBusy ? "…" : DATE_LOOKUP_OPEN_LABEL}
          </button>
          {dateError && (
            <span className="xp-explorer-date-error" role="alert">
              {dateError}
            </span>
          )}
        </form>
      )}

      <div className="xp-explorer-status">
        <span>共 {entries.length} 个项目</span>
        {selected && <span>已选择：{selected.name}</span>}
      </div>

      {menu &&
        (() => {
          const floppy = menu.file.floppyRestore;
          const canFloppyRestore = floppy !== undefined && !isFloppyFileRestored(menu.file, chapter.flags);
          return (
            <ContextMenu
              x={menu.x}
              y={menu.y}
              onClose={() => setMenu(null)}
              items={[
                { label: "打开", onSelect: () => openEntry(menu.file) },
                ...(canFloppyRestore && floppy
                  ? [
                      {
                        label: floppy.menuLabel,
                        onSelect: () => setFlag(floppy.flag, true, { immediate: true }),
                      },
                    ]
                  : []),
                ...(menu.file.restore && !isFileRestored(menu.file, chapter.flags)
                  ? [{ label: "还原", onSelect: () => openEncodingTool(menu.file) }]
                  : []),
                ...(content.photoCompare && menu.file.programId === "image-compare"
                  ? [
                      {
                        label: content.photoCompare.label?.trim() || "与第一章对照",
                        disabled: !isPhotoCompareAvailable(content.photoCompare, playerState),
                        onSelect: () => openFile(menu.file),
                      } satisfies ContextMenuItem,
                    ]
                  : []),
                { label: "属性", onSelect: () => openProperties(menu.file) },
              ]}
            />
          );
        })()}

      {ghostConfig && ghostStage !== "closed" && (
        <Modal title={ghostConfig.buttonLabel} width={440} onClose={closeGhostUi}>
          {ghostStage === "confirm" && ghostPickedDate !== null ? (
            <div className="xp-ghost-body">
              <p className="xp-ghost-confirm-text">{ghostConfig.confirmText}</p>
              <div className="xp-modal-actions">
                <button
                  type="button"
                  className="xp-btn"
                  disabled={ghostBusy}
                  onClick={() => {
                    if (ghostBusy) return;
                    setGhostPickedDate(null);
                    setGhostStage("pick");
                  }}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="xp-btn xp-btn-primary"
                  disabled={ghostBusy}
                  onClick={() => void handleGhostConfirm()}
                >
                  {ghostBusy ? "…" : "确定"}
                </button>
              </div>
            </div>
          ) : (
            <div className="xp-ghost-body">
              {ghostError && (
                <div className="xp-ghost-error" role="alert">
                  {ghostError}
                </div>
              )}
              <div className="xp-ghost-dates" role="group" aria-label={ghostConfig.buttonLabel}>
                {ghostDateOptions.map((date) => (
                  <button
                    key={date}
                    type="button"
                    className="xp-ghost-date"
                    onClick={() => pickGhostDate(date)}
                  >
                    {date}
                  </button>
                ))}
              </div>
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
