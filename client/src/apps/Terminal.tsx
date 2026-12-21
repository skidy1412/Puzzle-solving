import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
import { navigateHistory, type HistoryDirection } from "../lib/terminalEngine";
import { useGameStore } from "../state/gameStore";
import { useTerminalSession } from "../state/terminalSession";
import type { AppProps } from "./types";

/** 复古命令行终端：纯前端模拟，不执行任何真实命令。 */
export function Terminal({ active }: AppProps): ReactElement {
  const mode = useTerminalSession((s) => s.mode);
  const lines = useTerminalSession((s) => s.lines);
  const busy = useTerminalSession((s) => s.busy);
  const history = useTerminalSession((s) => s.history);
  const init = useTerminalSession((s) => s.init);
  const submit = useTerminalSession((s) => s.submit);
  const flags = useGameStore((s) => s.state?.chapters[s.chapterId]?.flags);

  const [input, setInput] = useState("");
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    init(flags);
  }, [init, flags]);

  useEffect(() => {
    const el = rootRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [lines, busy, mode]);

  useEffect(() => {
    if (active) inputRef.current?.focus();
  }, [active, mode]);

  const promptLabel = mode === "shell" ? "C:\\>" : mode === "mysql" ? "mysql> " : "Enter password: ";

  const submitValue = (raw: string): void => {
    if (busy) return;
    setInput("");
    setHistoryIndex(null);
    void submit(raw);
  };

  /** 触屏历史按钮与键盘 ↑/↓ 共用（navigateHistory 纯函数）。 */
  const applyHistory = (direction: HistoryDirection): void => {
    if (mode === "password") return;
    const result = navigateHistory(history, historyIndex, direction);
    if (result.input === null) return;
    setHistoryIndex(result.historyIndex);
    setInput(result.input);
  };

  const handleExecuteClick = (): void => {
    if (busy) return;
    submitValue(input);
    inputRef.current?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    // 输入法组合中的 Enter 不提交（中文输入法选词确认）
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      submitValue(input);
      return;
    }
    if (event.key === "ArrowUp" && mode !== "password") {
      event.preventDefault();
      applyHistory("up");
      return;
    }
    if (event.key === "ArrowDown" && mode !== "password") {
      event.preventDefault();
      applyHistory("down");
    }
  };

  const canHistoryUp = mode !== "password" && !busy && history.length > 0;
  const canHistoryDown = mode !== "password" && !busy && historyIndex !== null;

  return (
    <div
      className="xp-terminal"
      ref={rootRef}
      onPointerDown={(event) => {
        if (busy) return;
        const target = event.target as HTMLElement | null;
        if (target && target.closest("button")) return;
        // 触屏与鼠标统一用 pointerdown：密码模式下点击整行也能聚焦隐藏输入框
        inputRef.current?.focus();
      }}
    >
      <div className="xp-terminal-output">
        {lines.map((line, index) => (
          <div key={index} className={`xp-term-line xp-term-${line.kind}`}>
            {line.text}
          </div>
        ))}
      </div>

      {busy ? (
        <div className="xp-terminal-inputrow">
          <span className="xp-term-prompt">...</span>
          <span className="xp-term-busy">正在验证…</span>
        </div>
      ) : (
        <div className="xp-terminal-inputrow">
          <span className="xp-term-prompt">{promptLabel}</span>
          {mode === "password" ? (
            <>
              <span className="xp-term-stars" data-testid="password-mask">
                {"*".repeat(input.length)}
              </span>
              <span className="xp-term-touch-hint">点击本行输入密码，回车或点「↵ 执行」确认</span>
              <input
                ref={inputRef}
                className="xp-term-input xp-term-input-hidden"
                type="text"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={handleKeyDown}
                enterKeyHint="send"
                inputMode="text"
                autoCapitalize="off"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                aria-label="MySQL 密码"
              />
            </>
          ) : (
            <input
              ref={inputRef}
              className="xp-term-input"
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={handleKeyDown}
              enterKeyHint="send"
              inputMode="text"
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              aria-label="终端输入"
            />
          )}
          <div className="xp-term-controls" role="group" aria-label="终端输入操作">
            <button
              type="button"
              className="xp-term-ctrl-btn"
              aria-label="上一条历史命令"
              disabled={!canHistoryUp}
              onClick={() => {
                applyHistory("up");
                inputRef.current?.focus();
              }}
            >
              ↑
            </button>
            <button
              type="button"
              className="xp-term-ctrl-btn"
              aria-label="下一条历史命令"
              disabled={!canHistoryDown}
              onClick={() => {
                applyHistory("down");
                inputRef.current?.focus();
              }}
            >
              ↓
            </button>
            <button
              type="button"
              className="xp-btn xp-btn-small xp-term-execbtn"
              aria-label="执行当前命令"
              disabled={busy}
              onClick={handleExecuteClick}
            >
              ↵ 执行
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
