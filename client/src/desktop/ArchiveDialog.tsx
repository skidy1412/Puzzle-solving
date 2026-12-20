import { useState, type FormEvent, type ReactElement } from "react";
import type { GameFile } from "../api/types";
import { Modal } from "../components/Modal";
import { useGameStore } from "../state/gameStore";

interface ArchiveDialogProps {
  file: GameFile;
  onClose: () => void;
}

type ArchiveStatus = "idle" | "wrong" | "network" | "success";

/**
 * M2（8.3.1）：加密压缩包解压密码弹窗。
 * 校验走后端 validate（失败由 store 统一累计 wrongAttempts，本组件不重复计数，不泄露答案）；
 * 成功显示 archive.successText 并写 flags[archive.flag]=true（立即保存），
 * 压缩包内文件由各文件 showIf 自动出现在桌面。
 */
export function ArchiveDialog({ file, onClose }: ArchiveDialogProps): ReactElement | null {
  const validate = useGameStore((s) => s.validate);
  const setFlag = useGameStore((s) => s.setFlag);

  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ArchiveStatus>("idle");

  const archive = file.archive;
  if (!archive) return null;

  const promptText = archive.prompt ?? "请输入解压密码。";
  const hintText = archive.hint;
  const description = file.meta?.description;
  const canSubmit = password.trim().length > 0 && !busy && status !== "success";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const value = password.trim();
    if (!value || busy || status === "success") return;
    setBusy(true);
    setStatus("idle");
    const result = await validate(archive.puzzleId, value);
    if (result.error) {
      setBusy(false);
      setStatus("network");
      return;
    }
    if (!result.ok) {
      setBusy(false);
      setStatus("wrong");
      return;
    }
    const flagKey = archive.flag || `archiveOpened:${archive.puzzleId}`;
    setFlag(flagKey, true, { immediate: true });
    setBusy(false);
    setStatus("success");
  };

  return (
    <Modal title={file.name} onClose={onClose} width={420} className="xp-archive-dialog">
      {status === "success" ? (
        <div className="xp-archive-body">
          <div className="xp-archive-success" role="status">
            {archive.successText ?? "解压成功。"}
          </div>
          {description && <div className="xp-archive-desc">{description}</div>}
          <div className="xp-modal-actions">
            <button type="button" className="xp-btn xp-btn-primary" onClick={onClose}>
              确定
            </button>
          </div>
        </div>
      ) : (
        <form className="xp-archive-body" onSubmit={(event) => void handleSubmit(event)}>
          <div className="xp-archive-icon-row">
            <span className="xp-archive-name">{file.name}</span>
          </div>
          <p className="xp-archive-prompt">{promptText}</p>
          {description && <p className="xp-archive-desc">{description}</p>}
          {hintText && (
            <div className="xp-archive-hint" aria-label="密码提示">
              <span className="xp-archive-hint-label">提示：</span>
              {hintText}
            </div>
          )}
          <label className="xp-field">
            <span className="xp-field-label">解压密码</span>
            <input
              className="xp-input xp-archive-input"
              type="password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (status === "wrong" || status === "network") setStatus("idle");
              }}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={busy}
              aria-label="解压密码"
            />
          </label>
          <div className="xp-mail-error" role="alert">
            {status === "wrong"
              ? (archive.wrongText ?? "密码不正确。")
              : status === "network"
                ? "无法连接服务器，请稍后重试"
                : ""}
          </div>
          <div className="xp-modal-actions">
            <button type="button" className="xp-btn" onClick={onClose} disabled={busy}>
              取消
            </button>
            <button type="submit" className="xp-btn xp-btn-primary" disabled={!canSubmit}>
              {busy ? "解压中…" : "解压"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
