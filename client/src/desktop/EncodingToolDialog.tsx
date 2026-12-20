import { useMemo, useState, type FormEvent, type ReactElement } from "react";
import type { GameFile } from "../api/types";
import { Modal } from "../components/Modal";
import {
  buildEncodingPreviews,
  restoredNameFlagKey,
  restoreFlagKey,
  splitExtension,
} from "../lib/restore";
import { useGameStore } from "../state/gameStore";

interface EncodingToolDialogProps {
  file: GameFile;
  onClose: () => void;
}

type Step = "preview" | "rename";
type RenameStatus = "idle" | "wrong" | "network";

/**
 * M2（8.3.1）：回收站乱码文件名「编码转换小工具」+ 重命名对话框。
 * 预览由乱码文件名实时转码计算（不包含答案明文）；重命名输入交给后端 validate 校验：
 * - 失败显示 restore.wrongText（wrongAttempts 由 validate 统一累计，不重复计数、不泄露答案）；
 * - 成功写 restore.flag 与 restoredName:<fileId>（玩家输入），文件回到桌面根目录并显示新名字。
 */
export function EncodingToolDialog({ file, onClose }: EncodingToolDialogProps): ReactElement | null {
  const validate = useGameStore((s) => s.validate);
  const setFlags = useGameStore((s) => s.setFlags);

  const restore = file.restore;
  const tool = restore?.encodingTool;
  const sourceEncoding = tool?.sourceEncoding ?? "latin1";
  const targetEncodings = useMemo(
    () => (tool?.targetEncodings && tool.targetEncodings.length > 0 ? tool.targetEncodings : ["GBK", "Latin-1"]),
    [tool],
  );
  const previews = useMemo(
    () => buildEncodingPreviews(file.name, sourceEncoding, targetEncodings),
    [file.name, sourceEncoding, targetEncodings],
  );

  const [step, setStep] = useState<Step>("preview");
  const [selectedEncoding, setSelectedEncoding] = useState<string>(targetEncodings[0] ?? "GBK");
  const [nameInput, setNameInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<RenameStatus>("idle");

  if (!restore) return null;

  const selectedPreview = previews.find((item) => item.encoding === selectedEncoding) ?? previews[0] ?? null;
  const { ext } = splitExtension(file.name);
  const title = tool?.title ?? "编码转换小工具";
  const description = tool?.description ?? "检测到文件名使用了其他编码。请选择预览：";
  const confirmLabel = tool?.confirmLabel ?? "确认并重命名";
  const renamePrompt = restore.renamePrompt ?? "请输入正确的文件名（不含扩展名）：";

  const handleRenameSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const value = nameInput.trim();
    if (!value || busy) return;
    setBusy(true);
    setStatus("idle");
    const result = await validate(restore.puzzleId, value);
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
    setFlags(
      {
        [restoreFlagKey(restore)]: true,
        [restoredNameFlagKey(file.id)]: value,
      },
      { immediate: true },
    );
    setBusy(false);
    onClose();
  };

  return (
    <Modal title={title} onClose={onClose} width={480} className="xp-encoding-dialog">
      {step === "preview" ? (
        <div className="xp-encoding-body">
          <p className="xp-encoding-desc">{description}</p>
          <div className="xp-encoding-file" aria-label="原始文件名">
            <span className="xp-encoding-file-label">当前文件名</span>
            <code className="xp-encoding-file-name">{file.name}</code>
          </div>
          <div className="xp-encoding-tabs" role="tablist" aria-label="编码预览切换">
            {previews.map((preview) => {
              const active = preview.encoding === (selectedPreview?.encoding ?? "");
              return (
                <button
                  key={preview.encoding}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`xp-encoding-tab ${active ? "is-active" : ""}`}
                  onClick={() => setSelectedEncoding(preview.encoding)}
                >
                  {preview.encoding}
                </button>
              );
            })}
          </div>
          <div className="xp-encoding-preview xp-sunken" aria-live="polite">
            {selectedPreview ? (
              <>
                <div className="xp-encoding-preview-head">{selectedPreview.encoding} 预览：</div>
                {selectedPreview.supported && selectedPreview.text !== null ? (
                  <div className="xp-encoding-preview-name">{selectedPreview.text}</div>
                ) : (
                  <div className="xp-encoding-preview-unsupported">
                    （当前环境不支持 {selectedPreview.encoding} 预览）
                  </div>
                )}
              </>
            ) : (
              <div className="xp-encoding-preview-unsupported">（没有可用的预览编码）</div>
            )}
          </div>
          <div className="xp-modal-actions">
            <button type="button" className="xp-btn" onClick={onClose}>
              取消
            </button>
            <button type="button" className="xp-btn xp-btn-primary" onClick={() => setStep("rename")}>
              {confirmLabel}
            </button>
          </div>
        </div>
      ) : (
        <form className="xp-encoding-body" onSubmit={(event) => void handleRenameSubmit(event)}>
          <p className="xp-encoding-desc">{renamePrompt}</p>
          <div className="xp-encoding-rename-row">
            <input
              className="xp-input xp-encoding-input"
              type="text"
              value={nameInput}
              onChange={(event) => {
                setNameInput(event.target.value);
                if (status !== "idle") setStatus("idle");
              }}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={busy}
              aria-label="正确的文件名（不含扩展名）"
              autoFocus
            />
            {ext && <span className="xp-encoding-ext">{ext}</span>}
          </div>
          <div className="xp-mail-error" role="alert">
            {status === "wrong"
              ? (restore.wrongText ?? "这个名字不对。再看看工具里的预览。")
              : status === "network"
                ? "无法连接服务器，请稍后重试"
                : ""}
          </div>
          <div className="xp-modal-actions">
            <button type="button" className="xp-btn" onClick={() => setStep("preview")} disabled={busy}>
              返回预览
            </button>
            <button type="submit" className="xp-btn xp-btn-primary" disabled={busy || nameInput.trim().length === 0}>
              {busy ? "校验中…" : "确定"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
