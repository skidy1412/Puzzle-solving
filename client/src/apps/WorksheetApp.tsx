import { useState, type FormEvent, type ReactElement } from "react";
import { findAccountFile } from "../lib/files";
import { shouldTriggerGlitch } from "../lib/glitch";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";
import type { AppProps } from "./types";

type SubmitStatus = "idle" | "wrong" | "network";

/**
 * M2（8.3.1）：表格谜题窗口（值班表.xls）。
 * - 等宽字体展示表格正文（保留换行）；
 * - 输入答案 → validate(worksheet.puzzleId)（失败由 store 统一计数，不泄露答案）；
 * - 成功后写 flags[worksheet.solvedFlag]=true（立即保存），表格下方追加显示 unlockedContent（批注）；
 * - 若 worksheet.glitchTrigger 且存在 content.glitch：批注显示后延迟 glitch.delayMs 触发一次性故障转场。
 */
export function WorksheetApp({ payload }: AppProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const validate = useGameStore((s) => s.validate);
  const setFlag = useGameStore((s) => s.setFlag);

  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<SubmitStatus>("idle");

  if (!content || !chapter || !chapter.currentAccountId) {
    return <div className="xp-app-empty">文件不存在或已被移除。</div>;
  }
  const file = payload.fileId
    ? findAccountFile(content, chapter.currentAccountId, chapter.flags, payload.fileId)
    : null;
  const worksheet = file?.worksheet;
  if (!file || !worksheet) {
    return <div className="xp-app-empty">文件不存在或已被移除。</div>;
  }

  const solvedFlag = worksheet.solvedFlag;
  const solved =
    (solvedFlag ? chapter.flags[solvedFlag] === true : false) ||
    chapter.solvedPuzzles.includes(worksheet.puzzleId);
  const description = file.meta?.description;

  const scheduleGlitchIfNeeded = (): void => {
    if (worksheet.glitchTrigger !== true) return;
    const game = useGameStore.getState();
    const glitch = game.content?.glitch ?? null;
    if (!glitch) return;
    if (glitch.triggerPuzzleId && glitch.triggerPuzzleId !== worksheet.puzzleId) return;
    const flags = game.state?.chapters[game.chapterId]?.flags ?? {};
    if (!shouldTriggerGlitch(glitch, flags)) return;
    const delay = typeof glitch.delayMs === "number" && Number.isFinite(glitch.delayMs) ? glitch.delayMs : 1000;
    useUiStore.getState().scheduleGlitch(delay);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    const value = answer.trim();
    if (!value || busy) return;
    setBusy(true);
    setStatus("idle");
    const result = await validate(worksheet.puzzleId, value);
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
    if (solvedFlag) setFlag(solvedFlag, true, { immediate: true });
    setBusy(false);
    setAnswer("");
    // 批注显示后延迟触发故障转场（一次性；store 状态已同步更新）
    scheduleGlitchIfNeeded();
  };

  return (
    <div className="xp-worksheet">
      <div className="xp-worksheet-bar">
        <span className="xp-worksheet-name">{file.name}</span>
        {description && <span className="xp-worksheet-desc">{description}</span>}
      </div>
      <div className="xp-worksheet-scroll">
        <pre className="xp-worksheet-content" aria-label={`${file.name} 内容`}>
          {file.content ?? ""}
        </pre>

        {solved && worksheet.unlockedContent && (
          <section className="xp-worksheet-annotation" aria-label="批注" role="status">
            {worksheet.unlockedContent.split("\n").map((line, index) => (
              <div key={index} className="xp-worksheet-annotation-line">
                {line}
              </div>
            ))}
          </section>
        )}
      </div>

      {!solved && (
        <form className="xp-worksheet-form" onSubmit={(event) => void handleSubmit(event)}>
          <label className="xp-worksheet-prompt" htmlFor={`worksheet-input-${file.id}`}>
            {worksheet.promptLabel ?? "请填写答案："}
          </label>
          <div className="xp-worksheet-row">
            <input
              id={`worksheet-input-${file.id}`}
              className="xp-input xp-worksheet-input"
              type="text"
              value={answer}
              onChange={(event) => {
                setAnswer(event.target.value);
                if (status !== "idle") setStatus("idle");
              }}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={busy}
              aria-label={worksheet.promptLabel ?? "答案"}
            />
            <button type="submit" className="xp-btn xp-btn-primary" disabled={busy || answer.trim().length === 0}>
              {busy ? "校验中…" : "提交"}
            </button>
          </div>
          <div className="xp-mail-error" role="alert">
            {status === "wrong"
              ? (worksheet.wrongText ?? "答案不正确。")
              : status === "network"
                ? "无法连接服务器，请稍后重试"
                : ""}
          </div>
        </form>
      )}
    </div>
  );
}
