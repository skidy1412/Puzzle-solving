import type { ReactElement } from "react";
import { Modal } from "../components/Modal";

interface ConfirmResetDialogProps {
  onCancel: () => void;
  onConfirm: () => void;
}

/** 重置进度二次确认。 */
export function ConfirmResetDialog({ onCancel, onConfirm }: ConfirmResetDialogProps): ReactElement {
  return (
    <Modal title="重置进度" width={430} onClose={onCancel}>
      <div className="xp-confirm-body">
        <p className="xp-confirm-title">确认重置第一章的全部进度吗？</p>
        <p>
          将清空已解锁账户、谜题进度、提示进度、记事本内容，以及终端 / 邮箱 / 浏览器的会话状态，并重新开始第一章。
        </p>
        <p className="xp-confirm-warn">此操作无法撤销。</p>
      </div>
      <div className="xp-modal-actions">
        <button type="button" className="xp-btn xp-btn-danger" onClick={onConfirm}>
          确定重置
        </button>
        <button type="button" className="xp-btn" onClick={onCancel}>
          取消
        </button>
      </div>
    </Modal>
  );
}
