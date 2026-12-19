import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import type { GameFile } from "../api/types";
import { Modal } from "../components/Modal";
import { PixelIcon } from "../components/PixelIcon";
import { useShake } from "../hooks/useShake";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";

interface LockPromptDialogProps {
  file: GameFile;
  onClose: () => void;
}

/** 加密文件密码弹窗：校验通过写 flags.encryptedMemoUnlocked 并打开正文。 */
export function LockPromptDialog({ file, onClose }: LockPromptDialogProps): ReactElement | null {
  const validate = useGameStore((s) => s.validate);
  const setFlag = useGameStore((s) => s.setFlag);
  const openFileUnlocked = useUiStore((s) => s.openFileUnlocked);
  const closeLockPrompt = useUiStore((s) => s.closeLockPrompt);

  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const shake = useShake();
  const lock = file.lock;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  if (!lock) return null;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    if (password.trim().length === 0) {
      setError("密码错误");
      shake.triggerShake();
      return;
    }
    setBusy(true);
    setError(null);
    const result = await validate(lock.puzzleId, password);
    if (result.ok) {
      setBusy(false);
      setFlag("encryptedMemoUnlocked", true, { immediate: true });
      closeLockPrompt();
      openFileUnlocked(file);
      return;
    }
    setBusy(false);
    if (result.error) {
      setError("无法连接服务器，请稍后重试");
    } else {
      setError("密码错误");
      shake.triggerShake();
    }
  };

  return (
    <Modal title={lock.prompt || "请输入密码"} onClose={onClose} width={400}>
      <div
        className={`xp-lock-body ${shake.shaking ? "xp-shake" : ""}`}
        onAnimationEnd={shake.onAnimationEnd}
      >
        <div className="xp-lock-file">
          <PixelIcon name="lock" size={36} />
          <div>
            <div className="xp-lock-name">{file.name}</div>
            <div className="xp-lock-prompt">{lock.prompt || "请输入密码"}</div>
          </div>
        </div>
        {lock.hint && <div className="xp-lock-hint">提示：{lock.hint}</div>}
        <form onSubmit={(event) => void handleSubmit(event)}>
          <input
            ref={inputRef}
            className="xp-input xp-lock-input"
            type="password"
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              setError(null);
            }}
            placeholder="请输入密码"
            autoComplete="off"
            disabled={busy}
            aria-label="文件密码"
          />
          <div className="xp-login-error" role="alert">
            {error ?? ""}
          </div>
          <div className="xp-modal-actions">
            <button type="submit" className="xp-btn xp-btn-primary" disabled={busy}>
              {busy ? "验证中…" : "确定"}
            </button>
            <button type="button" className="xp-btn" onClick={onClose} disabled={busy}>
              取消
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
