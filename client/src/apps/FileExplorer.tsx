import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactElement } from "react";
import type { GameFile } from "../api/types";
import { ContextMenu } from "../components/ContextMenu";
import { PixelIcon, iconForFile } from "../components/PixelIcon";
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

/** BUG-306-05：工具栏“↑ 向上”/“此电脑”是否可用（桌面根目录不可用；软盘/回收站等虚拟根目录可返回桌面）。 */
export function canExplorerGoUp(
  currentFolder: GameFile | null,
  isRecycleRoot: boolean,
  isFloppyRoot: boolean,
): boolean {
  return Boolean(currentFolder) || isRecycleRoot || isFloppyRoot;
}

/** 复古文件管理器：只能浏览当前登录系统账户的文件，可进入文件夹/返回上级/打开文件/查看属性。 */
export function FileExplorer({ payload }: AppProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const openFile = useUiStore((s) => s.openFile);
  const openProperties = useUiStore((s) => s.openProperties);
  const openEncodingTool = useUiStore((s) => s.openEncodingTool);
  const setFlag = useGameStore((s) => s.setFlag);

  const [folderId, setFolderId] = useState<string | null>(payload.folderId ?? null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menu, setMenu] = useState<ExplorerMenuState | null>(null);
  const [dateInput, setDateInput] = useState("");
  const [dateBusy, setDateBusy] = useState(false);
  const [dateError, setDateError] = useState<string | null>(null);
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

  const selected = entries.find((file) => file.id === selectedId) ?? null;

  const openMenu = (event: MouseEvent, file: GameFile): void => {
    event.preventDefault();
    event.stopPropagation();
    setSelectedId(file.id);
    setMenu({ x: event.clientX, y: event.clientY, file });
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
            <div
              key={file.id}
              role="row"
              tabIndex={0}
              className={`xp-explorer-row ${selectedId === file.id ? "is-selected" : ""}`}
              onClick={() => setSelectedId(file.id)}
              onDoubleClick={() => openEntry(file)}
              onContextMenu={(event) => openMenu(event, file)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  openEntry(file);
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
                { label: "属性", onSelect: () => openProperties(menu.file) },
              ]}
            />
          );
        })()}
    </div>
  );
}
