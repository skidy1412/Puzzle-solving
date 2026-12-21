import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type MutableRefObject,
  type ReactElement,
} from "react";
import type { BridgeChannel, BridgeConfig, Flags } from "../api/types";
import {
  BRIDGE_REVISED_NOTICE,
  DEFAULT_BRIDGE_MISMATCH_ERROR,
  applyBridgeTouchKey,
  bridgeRevisedFlags,
  classifyBridgeChannel,
  doesBridgeInputMatchSelection,
  normalizeBridgeInput,
  resolveBridgeChoiceFlag,
  resolveBridgeChoiceFlagName,
  resolveBridgeFormatErrorText,
  resolveBridgeMaxSelect,
  resolveBridgeOptionIds,
  resolveBridgePuzzleId,
  resolveBridgeSubmittedFlag,
  resolveBridgeTouchKeys,
  toggleBridgeSelection,
} from "../lib/chapter3Ending";
import { isTouchDevice, readDeviceSnapshot } from "../lib/mobile";
import { getStateEpoch, useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";

const NETWORK_ERROR_TEXT = "无法连接服务器，请稍后重试";
const TERMINAL_FAIL_TEXT = "无法提交，请稍后重试";
const LOGOUT_DURATION_MS = 3600;

export type BridgeFlowMode = "normal" | "revise";

type BridgeStep = "select" | "terminal" | "receipt" | "channels" | "laok" | "public" | "revised";

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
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

function isStaleResponse(mounted: boolean, startChapterId: string, startEpoch: number): boolean {
  return !mounted || useGameStore.getState().chapterId !== startChapterId || getStateEpoch() !== startEpoch;
}

export interface BridgeTouchKeypadProps {
  keys: readonly string[];
  disabled?: boolean;
  onKey: (key: string) => void;
}

/** 触屏辅助键面板（T-456 / §22.2）：仅触屏设备渲染，点击追加/删改手抄输入，不自动提交。 */
export function BridgeTouchKeypad({ keys, disabled = false, onKey }: BridgeTouchKeypadProps): ReactElement {
  return (
    <div className="xp-bridge-touchkeys" role="group" aria-label="触屏输入按键">
      {keys.map((key) => (
        <button
          key={key}
          type="button"
          className="xp-bridge-touchkey"
          disabled={disabled}
          onClick={() => onKey(key)}
        >
          {key}
        </button>
      ))}
    </div>
  );
}

/**
 * 外发通道（pz3-bridge）全屏流程：
 * 复选结论（最多 maxSelect）→ 2026 只读终端手抄（阻止粘贴、格式校验）→ validate(pz3-bridge, 规范化组合)
 * → 成功写 submitted + bridgeChoice → 回执 + 赵明邮件 → 渠道三选（写 endingChosen）→ 注销序列 → 档案屏。
 * 所有文案来自 content.bridge；黑猫“她说她该走了。”由 agent 在 submitted 时触发，不在此重复。
 * BUG-416-03：mode="revise" 时仅复用选择→终端手抄，成功后写 bridgeChoice + bridgeRevised 并返回结局层
 * （不写 submitted/渠道、不重发邮件、不重播注销/档案）。
 */
export function BridgeFlow({
  bridge,
  flags,
  mode = "normal",
}: {
  bridge: BridgeConfig;
  flags: Flags;
  mode?: BridgeFlowMode;
}): ReactElement {
  const validate = useGameStore((s) => s.validate);
  const setFlags = useGameStore((s) => s.setFlags);
  const closeBridge = useUiStore((s) => s.closeBridge);
  const mountedRef = useMountedRef();
  const revise = mode === "revise";
  const touchMode = isTouchDevice(readDeviceSnapshot());

  const submittedFlag = resolveBridgeSubmittedFlag(bridge);
  const choiceFlag = resolveBridgeChoiceFlag(bridge);
  const choiceFlagName = resolveBridgeChoiceFlagName(bridge);
  const puzzleId = resolveBridgePuzzleId(bridge);
  const maxSelect = resolveBridgeMaxSelect(bridge);
  const formatErrorText = resolveBridgeFormatErrorText(bridge);
  const options = Array.isArray(bridge.options) ? bridge.options.filter((item) => Boolean(item && typeof item.id === "string")) : [];
  const optionIds = resolveBridgeOptionIds(bridge);
  const channels = Array.isArray(bridge.channels)
    ? bridge.channels.filter((item): item is BridgeChannel => Boolean(item && typeof item.id === "string"))
    : [];
  const receiptLines = Array.isArray(bridge.receiptLines) ? bridge.receiptLines.filter((line): line is string => typeof line === "string") : [];
  const headerLines = Array.isArray(bridge.headerLines) ? bridge.headerLines.filter((line): line is string => typeof line === "string") : [];
  const title = trimmed(bridge.title) || headerLines[0] || "外发通道";

  const [step, setStep] = useState<BridgeStep>(() => (!revise && flags[submittedFlag] === true ? "receipt" : "select"));
  const [selected, setSelected] = useState<string[]>([]);
  const [terminalInput, setTerminalInput] = useState("");
  const [terminalError, setTerminalError] = useState<string | null>(null);
  const [pasteTick, setPasteTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [channelSelected, setChannelSelected] = useState<BridgeChannel | null>(null);
  const [publicPublished, setPublicPublished] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // 注销序列：约 3.6 秒视觉过渡后可点击跳过；结束时关闭通道层 → 档案屏接管。
  useEffect(() => {
    if (!loggingOut) return;
    const timer = setTimeout(() => {
      if (mountedRef.current) closeBridge();
    }, LOGOUT_DURATION_MS);
    return () => clearTimeout(timer);
  }, [loggingOut, closeBridge, mountedRef]);

  const submitReady = selected.length >= Math.min(maxSelect, options.length) && selected.length > 0;

  const handleToggle = (optionId: string): void => {
    setSelected(toggleBridgeSelection(selected, optionId, maxSelect).selected);
  };

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>): void => {
    event.preventDefault();
    setPasteTick((tick) => tick + 1);
  };

  // BUG-416-10：阻止拖放文本绕过“禁止粘贴”。
  const handleDragOver = (event: DragEvent<HTMLInputElement>): void => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
  };

  const handleDrop = (event: DragEvent<HTMLInputElement>): void => {
    event.preventDefault();
    event.stopPropagation();
    setPasteTick((tick) => tick + 1);
  };

  const handleTerminalSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const parsed = normalizeBridgeInput(terminalInput, optionIds);
    if (!parsed.ok) {
      // 格式错误：只提示，不调用 validate、不计错误次数。
      setTerminalError(formatErrorText);
      return;
    }
    // T-417：终端手抄必须与所选两项一致；不一致只提示，不调 validate、不计错误次数。
    if (!doesBridgeInputMatchSelection(selected, parsed.canonical)) {
      setTerminalError(DEFAULT_BRIDGE_MISMATCH_ERROR);
      return;
    }
    if (!puzzleId) {
      setTerminalError(NETWORK_ERROR_TEXT);
      return;
    }
    const startChapterId = useGameStore.getState().chapterId;
    const startEpoch = getStateEpoch();
    setBusy(true);
    setTerminalError(null);
    const outcome = await validate(puzzleId, parsed.canonical);
    if (isStaleResponse(mountedRef.current, startChapterId, startEpoch)) return;
    setBusy(false);
    if (outcome.ok) {
      if (revise) {
        // BUG-416-03：只改 bridgeChoice + bridgeRevised（immediate），不动 submitted/渠道/归档/寄信状态。
        setFlags(bridgeRevisedFlags(bridge, parsed.canonical), { immediate: true });
        setStep("revised");
        return;
      }
      setFlags({ [submittedFlag]: true, [choiceFlag]: parsed.canonical }, { immediate: true });
      setStep("receipt");
      return;
    }
    setTerminalError(outcome.error ? NETWORK_ERROR_TEXT : TERMINAL_FAIL_TEXT);
  };

  const handleChooseChannel = (channel: BridgeChannel): void => {
    setFlags({ [choiceFlagName]: channel.id }, { immediate: true });
    const kind = classifyBridgeChannel(channel);
    if (kind === "silent") {
      setLoggingOut(true);
      return;
    }
    setChannelSelected(channel);
    setPublicPublished(false);
    setStep(kind === "forum" ? "public" : "laok");
  };

  const skipLogout = (): void => {
    if (mountedRef.current) closeBridge();
  };

  const renderSelect = (): ReactElement => (
    <div className="xp-bridge-screen">
      <div className="xp-bridge-header">
        {headerLines.map((line, index) => (
          <div key={index} className={`xp-bridge-header-line ${index === 0 ? "is-title" : ""}`}>
            {line}
          </div>
        ))}
      </div>
      {bridge.question && <div className="xp-bridge-question">{bridge.question}</div>}
      <div className="xp-bridge-options" role="group" aria-label="结论选项">
        {options.map((option) => {
          const active = selected.includes(option.id);
          const full = selected.length >= maxSelect;
          return (
            <button
              key={option.id}
              type="button"
              className={`xp-bridge-option ${active ? "is-selected" : ""}`}
              aria-pressed={active}
              disabled={!active && full}
              onClick={() => handleToggle(option.id)}
            >
              <span className="xp-bridge-option-id">{option.id}</span>
              <span className="xp-bridge-option-text">{option.text}</span>
              {typeof option.bytes === "number" && <span className="xp-bridge-option-bytes">{option.bytes} B</span>}
            </button>
          );
        })}
      </div>
      <div className="xp-bridge-footer">
        <span className="xp-bridge-count" role="status">
          已选 {selected.length}/{maxSelect}
        </span>
        {submitReady && (
          <button type="button" className="xp-btn xp-btn-primary" onClick={() => setStep("terminal")}>
            提交
          </button>
        )}
      </div>
    </div>
  );

  const renderTerminal = (): ReactElement => {
    const terminal = bridge.terminal ?? {};
    const touchKeys = resolveBridgeTouchKeys(optionIds);
    return (
      <div className="xp-bridge-terminal">
        <div className="xp-bridge-term-bar">
          <span className="xp-bridge-term-title">{terminal.title ?? "终端"}</span>
          <span key={pasteTick} className="xp-bridge-term-notice" role="note">
            {terminal.notice ?? ""}
          </span>
        </div>
        <form className="xp-bridge-term-form" onSubmit={(event) => void handleTerminalSubmit(event)}>
          <label className="xp-bridge-term-prompt" htmlFor="xp-bridge-term-input">
            {terminal.prompt ?? "输入："}
          </label>
          <input
            id="xp-bridge-term-input"
            className="xp-bridge-term-input"
            type="text"
            value={terminalInput}
            onChange={(event) => {
              setTerminalInput(event.target.value);
              if (terminalError) setTerminalError(null);
            }}
            onPaste={handlePaste}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            autoFocus={!touchMode}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            disabled={busy}
            aria-label={terminal.prompt ?? "输入"}
          />
          <button type="submit" className="xp-btn xp-btn-primary" disabled={busy || terminalInput.trim().length === 0}>
            {busy ? "…" : "提交"}
          </button>
        </form>
        {touchMode && (
          <BridgeTouchKeypad
            keys={touchKeys}
            disabled={busy}
            onKey={(key) => {
              setTerminalInput((prev) => applyBridgeTouchKey(prev, key, optionIds));
              if (terminalError) setTerminalError(null);
            }}
          />
        )}
        {terminalError && (
          <div className="xp-bridge-term-error" role="alert">
            {terminalError}
          </div>
        )}
      </div>
    );
  };

  const renderReceipt = (): ReactElement => {
    const mail = bridge.zhaomingMail;
    const hasMail = Boolean(mail && (mail.subject || mail.body || mail.from));
    return (
      <div className="xp-bridge-receipt">
        <div className="xp-bridge-receipt-title">{bridge.terminal?.title ?? ""}</div>
        <div className="xp-bridge-receipt-lines" role="status">
          {receiptLines.map((line, index) => (
            <div key={index} className="xp-bridge-receipt-line">
              {line}
            </div>
          ))}
        </div>
        {hasMail && mail && (
          <div className="xp-zhaoming-mail" role="group" aria-label={mail.subject ?? "邮件"}>
            <div className="xp-zhaoming-mail-bar">
              <span>{mail.subject ?? ""}</span>
            </div>
            <div className="xp-zhaoming-mail-meta">
              {mail.from && <div>发件人：{mail.from}</div>}
              {mail.to && <div>收件人：{mail.to}</div>}
              {mail.cc && <div>抄送：{mail.cc}</div>}
            </div>
            <pre className="xp-zhaoming-mail-body">{mail.body ?? ""}</pre>
          </div>
        )}
        <div className="xp-bridge-actions">
          <button type="button" className="xp-btn xp-btn-primary" onClick={() => setStep("channels")}>
            继续
          </button>
        </div>
      </div>
    );
  };

  const renderChannels = (): ReactElement => (
    <div className="xp-bridge-channels">
      {receiptLines.length > 0 && (
        <div className="xp-bridge-channels-receipt">
          {receiptLines.map((line, index) => (
            <div key={index}>{line}</div>
          ))}
        </div>
      )}
      <div className="xp-bridge-channel-list" role="group" aria-label="处置渠道">
        {channels.map((channel) => (
          <button
            key={channel.id}
            type="button"
            className="xp-bridge-channel"
            onClick={() => handleChooseChannel(channel)}
          >
            <span className="xp-bridge-channel-label">{channel.label}</span>
            {channel.description && <span className="xp-bridge-channel-desc">{channel.description}</span>}
          </button>
        ))}
      </div>
      {channels.length === 0 && (
        <button type="button" className="xp-btn" onClick={() => setLoggingOut(true)}>
          继续
        </button>
      )}
    </div>
  );

  const renderLaok = (): ReactElement => {
    const channel = channelSelected;
    const lines = Array.isArray(channel?.receiptLines) ? channel!.receiptLines!.filter((line): line is string => typeof line === "string") : [];
    return (
      <div className="xp-bridge-terminal xp-bridge-laok">
        <div className="xp-bridge-term-bar">
          <span className="xp-bridge-term-title">{channel?.label ?? ""}</span>
        </div>
        {channel?.address && <div className="xp-bridge-laok-addr">{channel.address}</div>}
        <div className="xp-bridge-receipt-lines" role="status">
          {lines.map((line, index) => (
            <div key={index} className="xp-bridge-receipt-line">
              {line}
            </div>
          ))}
        </div>
        <div className="xp-bridge-actions">
          <button type="button" className="xp-btn xp-btn-primary" onClick={() => setLoggingOut(true)}>
            继续
          </button>
        </div>
      </div>
    );
  };

  const renderPublic = (): ReactElement => {
    const channel = channelSelected;
    const lines = Array.isArray(channel?.receiptLines) ? channel!.receiptLines!.filter((line): line is string => typeof line === "string") : [];
    return (
      <div className="xp-bridge-forum">
        <div className="xp-bridge-forum-bar">{channel?.forumLabel ?? ""}</div>
        <div className="xp-bridge-forum-title">{channel?.postTitle ?? ""}</div>
        <div className="xp-bridge-forum-body">{channel?.postBodyNote ?? ""}</div>
        {publicPublished ? (
          <>
            <div className="xp-bridge-forum-receipt" role="status">
              {lines.map((line, index) => (
                <div key={index}>{line}</div>
              ))}
            </div>
            <div className="xp-bridge-actions">
              <button type="button" className="xp-btn xp-btn-primary" onClick={() => setLoggingOut(true)}>
                继续
              </button>
            </div>
          </>
        ) : (
          <div className="xp-bridge-actions">
            <button type="button" className="xp-btn xp-btn-primary" onClick={() => setPublicPublished(true)}>
              {channel?.publishLabel ?? "发布"}
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderRevised = (): ReactElement => (
    <div className="xp-bridge-receipt xp-bridge-revised">
      <div className="xp-bridge-receipt-lines" role="status">
        <div className="xp-bridge-receipt-line">{BRIDGE_REVISED_NOTICE}</div>
      </div>
      <div className="xp-bridge-actions">
        <button type="button" className="xp-btn xp-btn-primary" onClick={closeBridge}>
          返回结局层
        </button>
      </div>
    </div>
  );

  return (
    <div
      className={`xp-finale-overlay xp-finale-bridge ${loggingOut ? "is-logging-out" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {loggingOut ? (
        <div className="xp-logout" onClick={skipLogout} role="presentation">
          <div className="xp-logout-windows" aria-hidden="true">
            <div className="xp-logout-win" />
            <div className="xp-logout-win" />
            <div className="xp-logout-win" />
          </div>
          <div className="xp-logout-spinner" aria-hidden="true" />
          <div className="xp-logout-caption">点击跳过</div>
        </div>
      ) : (
        <div className="xp-bridge-shell">
          {(step === "select" || step === "terminal") && (
            <button type="button" className="xp-bridge-exit" onClick={closeBridge}>
              {revise ? "返回结局层" : "返回桌面"}
            </button>
          )}
          {step === "select" && renderSelect()}
          {step === "terminal" && renderTerminal()}
          {step === "receipt" && renderReceipt()}
          {step === "channels" && renderChannels()}
          {step === "laok" && renderLaok()}
          {step === "public" && renderPublic()}
          {step === "revised" && renderRevised()}
        </div>
      )}
    </div>
  );
}
