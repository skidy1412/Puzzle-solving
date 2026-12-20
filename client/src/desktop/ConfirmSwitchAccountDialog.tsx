import type { ReactElement } from "react";
import { Modal } from "../components/Modal";

interface ConfirmSwitchAccountDialogProps {
  onCancel: () => void;
  onConfirm: () => void;
}

/** M3（9.1.3）：切换账号 / 退出登录二次确认（提示进度已保存在云端，重新登录可恢复）。 */
export function ConfirmSwitchAccountDialog({
  onCancel,
  onConfirm,
}: ConfirmSwitchAccountDialogProps): ReactElement {
  return (
    <Modal title="切换账号 / 退出登录" width={430} onClose={onCancel}>
      <div className="xp-confirm-body">
        <p className="xp-confirm-title">确定要退出当前账号吗？</p>
        <p className="xp-confirm-text">
          你的进度已保存在云端，重新登录同一账号即可恢复。此操作只会清除本机登录凭证，不会删除服务端数据。
        </p>
        <p className="xp-confirm-warn">退出后将返回账号注册 / 登录界面。</p>
      </div>
      <div className="xp-modal-actions">
        <button type="button" className="xp-btn" onClick={onCancel}>
          取消
        </button>
        <button type="button" className="xp-btn xp-btn-primary" onClick={onConfirm}>
          确认退出
        </button>
      </div>
    </Modal>
  );
}
