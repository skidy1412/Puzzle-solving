import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MutableRefObject,
  type ReactElement,
} from "react";
import type { AuditExeConfig, Flags, GameFile } from "../api/types";
import { Chapter3CatArt } from "../components/Chapter3CatArt";
import {
  DEFAULT_AUDIT_FLAG,
  DEFAULT_AUDIT_REJECT_TEXT,
  EMPTY_AUDIT_SESSION,
  auditSolvedFlags,
  executeAuditCommand,
  formatAuditRedundantText,
  parseAuditCommand,
  type AuditOutputLine,
  type AuditSessionState,
} from "../lib/chapter3Audit";
import { CAT_CARRIED_FLAG, resolveBridgeSubmittedFlag } from "../lib/chapter3Ending";
import { isTouchDevice, readDeviceSnapshot } from "../lib/mobile";
import { getStateEpoch, useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";

const EMPTY_FLAGS: Flags = {};
const NETWORK_ERROR_TEXT = "无法连接服务器，请稍后重试";

type TerminalLineKind = "banner" | "input" | AuditOutputLine["kind"];

interface TerminalLine {
  kind: TerminalLineKind;
  text: string;
}

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function useFlags(): Flags {
  return useGameStore((s) => s.state?.chapters[s.chapterId]?.flags ?? EMPTY_FLAGS);
}

function useMountedRef(): MutableRefObject<boolean> {
  const ref = useRef(true);
  useEffect(() => {
    ref.current = true;
    return () => {
      ref.current = false;
    };
  }, []);
  return ref;
}

/** 等待校验返回后是否已过期（切章/重置/卸载）：过期则静默丢弃结果。 */
function isStaleResponse(mounted: boolean, startChapterId: string, startEpoch: number): boolean {
  return !mounted || useGameStore.getState().chapterId !== startChapterId || getStateEpoch() !== startEpoch;
}

function buildInitialHistory(config: AuditExeConfig): TerminalLine[] {
  const lines: TerminalLine[] = [];
  const version = trimmed(config.versionText);
  if (version) {
    for (const line of version.split(/\r?\n/)) lines.push({ kind: "banner", text: line });
  }
  return lines;
}

/**
 * audit.exe（pz3-audit）：CRT 绿字命令行举证工具。
 * - 命令：help / load evidence / check <n> / commit / debug / exit；
 * - 驳回判定、文案、卡号全部来自 content.auditExe（由 rejections / rejectionOrder 键名推导必需/禁入卡）；
 * - commit 本地规则通过后才调用 store.validate(puzzleId, "卡号升序 join(',')")，成功写 chainBuilt 并打开外发通道；
 * - debug 隐藏房间逐行打印并写 debugSeen，不列在 help。
 */
export function AuditExeWindow({ config, windowId }: { config: AuditExeConfig; windowId?: string }): ReactElement {
  const flags = useFlags();
  const content = useGameStore((s) => s.content);
  const validate = useGameStore((s) => s.validate);
  const setFlag = useGameStore((s) => s.setFlag);
  const setFlags = useGameStore((s) => s.setFlags);
  const submittedFlag = useGameStore((s) => resolveBridgeSubmittedFlag(s.content?.bridge));
  const closeWindow = useUiStore((s) => s.closeWindow);
  const openBridge = useUiStore((s) => s.openBridge);
  const mountedRef = useMountedRef();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const historyRef = useRef<HTMLDivElement | null>(null);
  const touchMode = isTouchDevice(readDeviceSnapshot());

  const [history, setHistory] = useState<TerminalLine[]>(() => buildInitialHistory(config));
  const [session, setSession] = useState<AuditSessionState>(EMPTY_AUDIT_SESSION);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);

  const promptText = trimmed(config.prompt) || "audit>";
  const flagKey = trimmed(config.flag) || DEFAULT_AUDIT_FLAG;
  const alreadySolved = flags[flagKey] === true;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // 新行追加后滚动到底部。
  useEffect(() => {
    const el = historyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history]);

  const appendLines = (lines: TerminalLine[]): void => {
    if (lines.length === 0) return;
    setHistory((prev) => [...prev, ...lines]);
  };

  const focusInput = (): void => {
    inputRef.current?.focus();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const raw = input;
    const command = parseAuditCommand(raw, config.debug?.trigger);
    if (command.type === "empty") {
      setInput("");
      return;
    }
    setInput("");
    const echo: TerminalLine = { kind: "input", text: `${promptText} ${raw.trim().replace(/\s+/g, " ")}` };
    const result = executeAuditCommand(command, {
      config,
      session,
      alreadySolved,
      submitted: flags[submittedFlag] === true,
      files: content?.files ?? [],
      flags,
    });
    setSession(result.session);

    const output: TerminalLine[] = result.lines.map((line) => ({ kind: line.kind, text: line.text }));

    if (result.writeDebugFlag) {
      const debugFlag = result.writeDebugFlag;
      if (flags[debugFlag] !== true) setFlag(debugFlag, true, { immediate: true });
    }

    if (result.exit) {
      appendLines([echo]);
      if (windowId) closeWindow(windowId);
      return;
    }

    if (result.openBridge) {
      appendLines([echo, ...output]);
      openBridge();
      focusInput();
      return;
    }

    if (result.validate) {
      const puzzleId = trimmed(config.puzzleId);
      if (!puzzleId) {
        appendLines([echo, { kind: "warn", text: DEFAULT_AUDIT_REJECT_TEXT }]);
        focusInput();
        return;
      }
      const startChapterId = useGameStore.getState().chapterId;
      const startEpoch = getStateEpoch();
      appendLines([echo]);
      setBusy(true);
      const outcome = await validate(puzzleId, result.validate.input);
      if (isStaleResponse(mountedRef.current, startChapterId, startEpoch)) return;
      setBusy(false);
      if (outcome.ok) {
        // T-417：同时记录本次冗余卡数量（number，0 也写，immediate）。
        setFlags(auditSolvedFlags(flagKey, result.validate.redundantCount), { immediate: true });
        const after: TerminalLine[] = [];
        const successText = trimmed(config.successText);
        if (successText) after.push({ kind: "ok", text: successText });
        const redundantLine = formatAuditRedundantText(config.redundantText, result.validate.redundantCount);
        if (redundantLine) after.push({ kind: "output", text: redundantLine });
        appendLines(after);
        openBridge();
        focusInput();
        return;
      }
      appendLines([
        outcome.error
          ? { kind: "error", text: NETWORK_ERROR_TEXT }
          : { kind: "warn", text: DEFAULT_AUDIT_REJECT_TEXT },
      ]);
      focusInput();
      return;
    }

    appendLines([echo, ...output]);
    focusInput();
  };

  return (
    <div className="xp-program xp-auditcrt" onClick={focusInput}>
      <div className="xp-auditcrt-screen">
        <div
          className="xp-auditcrt-history"
          ref={historyRef}
          role="log"
          aria-live="polite"
          aria-label="audit.exe 输出"
        >
          {history.map((line, index) => (
            <div key={index} className={`xp-auditcrt-line is-${line.kind}`}>
              {line.text}
            </div>
          ))}
        </div>
        <form className="xp-auditcrt-form" onSubmit={(event) => void handleSubmit(event)}>
          <label className="xp-auditcrt-prompt" htmlFor="xp-auditcrt-input">
            {promptText}
          </label>
          <input
            id="xp-auditcrt-input"
            ref={inputRef}
            className="xp-auditcrt-input"
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            disabled={busy}
            aria-busy={busy}
            aria-label={`${promptText} 输入命令`}
          />
          {touchMode && (
            <button type="submit" className="xp-btn xp-btn-small xp-auditcrt-submit" disabled={busy}>
              ↵ 执行
            </button>
          )}
        </form>
        <div className="xp-auditcrt-scanlines" aria-hidden="true" />
      </div>
    </div>
  );
}

/** 猫.exe（programId cat-exe）：运行后播放跨屏动画并写 catCarried（immediate）。 */
export function CatExeWindow({ file }: { file: GameFile | null }): ReactElement {
  const flags = useFlags();
  const openCatCross = useUiStore((s) => s.openCatCross);
  const name = trimmed(file?.name) || "猫.exe";
  const description = trimmed(file?.meta?.description);
  const carried = flags[CAT_CARRIED_FLAG] === true;

  return (
    <div className="xp-program xp-catexe">
      <div className="xp-catexe-art">
        <Chapter3CatArt pose="sit" />
      </div>
      <div className="xp-catexe-name">{name}</div>
      {description && <div className="xp-catexe-desc">{description}</div>}
      <div className="xp-catexe-actions">
        <button type="button" className="xp-btn xp-btn-primary" onClick={openCatCross}>
          {carried ? "再运行一次" : "运行"}
        </button>
      </div>
    </div>
  );
}
