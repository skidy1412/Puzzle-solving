import type { ReactElement } from "react";
import { buildCleanLogDisplayContent } from "../lib/cleanup";
import { findAccountFile, isAdFlyerFile } from "../lib/files";
import { isFloppyFileRestored } from "../lib/restore";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";
import type { AppProps } from "./types";

/** 复古文本查看器：等宽字体、可滚动；显示文件名（修改时间仅在「属性」弹窗中查看）。 */
export function TextViewer({ payload }: AppProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const openAdPopup = useUiStore((s) => s.openAdPopup);

  if (!content || !chapter || !chapter.currentAccountId) {
    return <div className="xp-app-empty">文件不存在或已被移除。</div>;
  }
  const file = payload.fileId
    ? findAccountFile(content, chapter.currentAccountId, chapter.flags, payload.fileId)
    : null;
  if (!file) {
    return <div className="xp-app-empty">文件不存在或已被移除。</div>;
  }
  if (file.lock && chapter.flags.encryptedMemoUnlocked !== true) {
    return <div className="xp-app-empty">此文件已加密，请先输入密码。</div>;
  }

  const isAd = isAdFlyerFile(file);
  // M2 v0.3（10.2）：A: 软盘中尚未“取消删除”恢复的文件按 0 字节空文件处理（getAccountFiles 已清除正文）
  const isEmptyFloppy = file.floppyRestore !== undefined && !isFloppyFileRestored(file, chapter.flags);
  // M2 v0.3（10.3）：clean.log 在 cleanupFailed 后于正文末尾追加 failCleanLogLine（不修改 content 原文）
  const displayContent = isEmptyFloppy
    ? "（空文件，0 字节）"
    : buildCleanLogDisplayContent(file, chapter.flags, content.cleanup);

  return (
    <div className="xp-textviewer">
      <div className="xp-textviewer-bar">
        <span className="xp-textviewer-name">{file.name}</span>
        {isAd && (
          <button type="button" className="xp-btn xp-textviewer-adbtn" onClick={openAdPopup}>
            再看一次中奖弹窗
          </button>
        )}
      </div>
      <pre className={`xp-textviewer-content ${isEmptyFloppy ? "is-empty-file" : ""}`}>{displayContent}</pre>
    </div>
  );
}
