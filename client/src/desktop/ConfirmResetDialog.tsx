import type { ReactElement } from "react";
import { Modal } from "../components/Modal";

interface ConfirmResetDialogProps {
  /** 当前章节标题（用于说明重置范围）。 */
  currentChapterTitle?: string;
  onCancel: () => void;
  onResetCurrent: () => void;
  onResetAll: () => void;
}

/** 重置进度二次确认（M2）：提供「重置当前章节」「重置全部章节」两个选项。 */
export function ConfirmResetDialog({
  currentChapterTitle,
  onCancel,
  onResetCurrent,
  onResetAll,
}: ConfirmResetDialogProps): ReactElement {
  return (
    <Modal title="重置进度" width={480} onClose={onCancel}>
      <div className="xp-confirm-body">
        <p className="xp-confirm-title">请选择要重置的范围：</p>
        <div className="xp-reset-option">
          <div className="xp-reset-option-text">
            <strong>重置当前章节{currentChapterTitle ? `（${currentChapterTitle}）` : ""}</strong>
            <span>
              仅清空当前章节的已解锁账户、谜题进度、提示进度、记事本内容，以及终端 / 邮箱 / 浏览器的会话状态，并重新开始当前章节。其他章节与设置保留。
            </span>
          </div>
          <button type="button" className="xp-btn xp-btn-danger" onClick={onResetCurrent}>
            重置当前章节
          </button>
        </div>
        <div className="xp-reset-option">
          <div className="xp-reset-option-text">
            <strong>重置全部章节</strong>
            <span>
              清空所有章节的进度，回到第一章开头并重新播放开机画面，音量等设置保留。
            </span>
          </div>
          <button type="button" className="xp-btn xp-btn-danger" onClick={onResetAll}>
            重置全部章节
          </button>
        </div>
        <p className="xp-confirm-warn">此操作无法撤销。</p>
      </div>
      <div className="xp-modal-actions">
        <button type="button" className="xp-btn" onClick={onCancel}>
          取消
        </button>
      </div>
    </Modal>
  );
}
