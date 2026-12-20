import { useMemo, useState, type MouseEvent, type ReactElement } from "react";
import type { GameFile } from "../api/types";
import { ContextMenu } from "../components/ContextMenu";
import { PixelIcon, iconForFile } from "../components/PixelIcon";
import {
  fileSizeLabel,
  fileTypeLabel,
  getAccountFiles,
  getDesktopEntries,
} from "../lib/files";
import { isFileRestored } from "../lib/restore";
import { fileScene, getRecycleBinFiles, getSceneRootFiles, resolveActiveScene } from "../lib/scenes";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";
import type { AppProps } from "./types";

interface ExplorerMenuState {
  x: number;
  y: number;
  file: GameFile;
}

/** 复古文件管理器：只能浏览当前登录系统账户的文件，可进入文件夹/返回上级/打开文件/查看属性。 */
export function FileExplorer({ payload }: AppProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const openFile = useUiStore((s) => s.openFile);
  const openProperties = useUiStore((s) => s.openProperties);
  const openEncodingTool = useUiStore((s) => s.openEncodingTool);

  const [folderId, setFolderId] = useState<string | null>(payload.folderId ?? null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menu, setMenu] = useState<ExplorerMenuState | null>(null);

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

  // 回收站是虚拟根目录（payload.folderId === "recycle-bin"）
  const isRecycleRoot = folderId === "recycle-bin";

  const currentFolder: GameFile | null = useMemo(() => {
    if (!folderId || isRecycleRoot) return null;
    const found = files.find((file) => file.id === folderId && file.type === "folder");
    return found ?? null;
  }, [files, folderId, isRecycleRoot]);

  const effectiveFolderId = currentFolder ? currentFolder.id : null;

  const entries = useMemo(() => {
    if (!content || !account || !chapter) return [];
    if (isRecycleRoot) {
      return getRecycleBinFiles(content, scene, account.id, chapter.flags);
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
  }, [content, account, chapter, files, effectiveFolderId, isRecycleRoot, scene]);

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

  const goUp = (): void => {
    if (isRecycleRoot) {
      setFolderId(null);
      setSelectedId(null);
      return;
    }
    if (!currentFolder) return;
    setFolderId(currentFolder.parentId);
    setSelectedId(null);
  };

  const openEntry = (file: GameFile): void => {
    if (file.type === "folder") {
      setFolderId(file.id);
      setSelectedId(null);
      return;
    }
    openFile(file);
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
          disabled={!currentFolder && !isRecycleRoot}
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
          }}
          disabled={!currentFolder && !isRecycleRoot}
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

      <div className="xp-explorer-status">
        <span>共 {entries.length} 个项目</span>
        {selected && <span>已选择：{selected.name}</span>}
      </div>

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { label: "打开", onSelect: () => openEntry(menu.file) },
            ...(menu.file.restore && !isFileRestored(menu.file, chapter.flags)
              ? [{ label: "还原", onSelect: () => openEncodingTool(menu.file) }]
              : []),
            { label: "属性", onSelect: () => openProperties(menu.file) },
          ]}
        />
      )}
    </div>
  );
}
