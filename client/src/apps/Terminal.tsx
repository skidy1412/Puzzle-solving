import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from "react";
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

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (busy) return;
      const raw = input;
      setInput("");
      setHistoryIndex(null);
      void submit(raw);
      return;
    }
    if (event.key === "ArrowUp" && mode !== "password") {
      event.preventDefault();
      if (history.length === 0) return;
      const nextIndex = historyIndex === null ? history.length - 1 : Math.max(0, historyIndex - 1);
      setHistoryIndex(nextIndex);
      setInput(history[nextIndex] ?? "");
      return;
    }
    if (event.key === "ArrowDown" && mode !== "password") {
      event.preventDefault();
      if (historyIndex === null) return;
      const nextIndex = historyIndex + 1;
      if (nextIndex >= history.length) {
        setHistoryIndex(null);
        setInput("");
      } else {
        setHistoryIndex(nextIndex);
        setInput(history[nextIndex] ?? "");
      }
    }
  };

  return (
    <div
      className="xp-terminal"
      ref={rootRef}
      onMouseDown={() => {
        if (!busy) inputRef.current?.focus();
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
              <input
                ref={inputRef}
                className="xp-term-input xp-term-input-hidden"
                type="text"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={handleKeyDown}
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
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              aria-label="终端输入"
            />
          )}
        </div>
      )}
    </div>
  );
}
