import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
} from "react";
import type { Flags } from "../api/types";
import {
  MOUNT_DURATION_MS,
  advanceMathQuestion,
  applyTouchTimeLimitToHackerConfig,
  clickFirewallNode,
  clickScanNode,
  createHackerGame,
  formatMountProgress,
  hackerFailureText,
  hackerMathTimeLimitMs,
  hackerSecondsLeft,
  hackerStageGuide,
  isHackerStageActive,
  normalizeShortCode,
  resolveHackerConfig,
  retryHacker,
  setInjectInput,
  setMathInput,
  skipMathQuestion,
  startHackerGame,
  submitInjectCode,
  submitMathAnswer,
  tickHacker,
  type HackerGameState,
  type ResolvedHackerConfig,
} from "../lib/hacker";
import { isTouchDevice, readDeviceSnapshot } from "../lib/mobile";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";

const EMPTY_FLAGS: Flags = {};
const TICK_MS = 100;
const MOUNT_STEP_MS = 30;
const MOUNT_STEP_PERCENT = Math.max(1, Math.round((100 / MOUNT_DURATION_MS) * MOUNT_STEP_MS));
/** 第 4 阶段答对后的短暂“密钥正确”反馈时长。 */
const MATH_CORRECT_FEEDBACK_MS = 700;

const MATH_TYPE_LABELS: Record<string, string> = {
  rsa: "RSA",
  xor: "XOR",
  congruence: "同余方程",
  checksum: "校验和",
  radix: "进制转换",
};

// ---------- 倒计时：基于绝对截止时间，按真实经过时间结算 ----------

export interface HackerCountdownTracker {
  /** 当前阶段/题目倒计时归零的绝对时间戳（Date.now() 基准）；null 表示未计时。 */
  deadline: number | null;
  /** 计时段标识（阶段/重试/题号），变化时重新锚定截止时间。 */
  segment: string | null;
  /** 上次同步时的配置引用，配置变化时重新锚定截止时间。 */
  config: ResolvedHackerConfig | null;
}

export function createHackerCountdownTracker(): HackerCountdownTracker {
  return { deadline: null, segment: null, config: null };
}

function hackerCountdownSegment(game: HackerGameState): string {
  return `${game.phase}|${game.attempt}|${game.mathIndex}`;
}

/** 以 now + 当前剩余时间重新锚定截止时间（开始/换阶段/重试/换题/暂停恢复/配置变更）。 */
export function armHackerCountdown(
  tracker: HackerCountdownTracker,
  game: HackerGameState,
  config: ResolvedHackerConfig,
  now: number,
): void {
  tracker.segment = hackerCountdownSegment(game);
  tracker.config = config;
  tracker.deadline = game.timeLeftMs > 0 ? now + game.timeLeftMs : null;
}

/**
 * 按绝对截止时间结算真实经过时间：剩余时间恒为 deadline - now，
 * 不受定时器节流（切后台）或主线程卡顿影响；到期由 tickHacker 置为对应超时失败。
 */
export function tickHackerCountdown(
  state: HackerGameState,
  tracker: HackerCountdownTracker,
  now: number,
): HackerGameState {
  if (!isHackerStageActive(state.phase) || state.failure) return state;
  const deadline = tracker.deadline;
  if (deadline === null) return state;
  const remainingMs = Math.max(0, deadline - now);
  const elapsedMs = state.timeLeftMs - remainingMs;
  if (elapsedMs <= 0) return state;
  return tickHacker(state, elapsedMs);
}

/**
 * 状态变更时同步截止时间：
 * - 阶段/重试/题号/配置变化或剩余时间回升 → 以 now + 新剩余时间重置；
 * - 蜜罐/不匹配、答错、换题等扣时（剩余时间减少）→ 截止时间同步前移（等价扣秒）；
 * - 失败/归零 → 清除截止时间。
 */
export function syncHackerCountdown(
  tracker: HackerCountdownTracker,
  prev: HackerGameState,
  next: HackerGameState,
  config: ResolvedHackerConfig,
  now: number,
): void {
  if (next === prev) return;
  const segment = hackerCountdownSegment(next);
  const segmentChanged = tracker.segment !== segment;
  const configChanged = tracker.config !== config;
  tracker.segment = segment;
  tracker.config = config;
  if (segmentChanged || configChanged || next.timeLeftMs > prev.timeLeftMs) {
    tracker.deadline = next.timeLeftMs > 0 ? now + next.timeLeftMs : null;
    return;
  }
  if (next.timeLeftMs < prev.timeLeftMs && tracker.deadline !== null) {
    tracker.deadline -= prev.timeLeftMs - next.timeLeftMs;
  }
  if (next.failure || next.timeLeftMs <= 0) tracker.deadline = null;
}

/**
 * 黑客控制台模拟小游戏（M2 契约 8.2 + T-423 第 4 阶段）：纯前端、离线模拟，无真实网络请求/命令、无外部资源。
 * 四阶段：① 端口扫描 → ② 防火墙端口配对（避开红色蜜罐，错点扣 3 秒）→ ③ 会话注入（本局随机短码）
 * → ④ 密钥破解（数学题，由 content.hackerConsole.math 配置；math.enabled === false 时为原三阶段）。
 * 失败/超时仅提示并可无限重试，不写 flag、不计 wrongAttempts；全部阶段通过后写 hackCompleted + imageMounted
 * （立即保存）→ 挂载进度 → ensureChapterState → switchChapter(enterChapterId)（进入第二章 boot）。
 * 已完成后再次双击：显示“已接管”并提供【进入第二章】（可重复进入）。
 */
export function HackerConsole(): ReactElement | null {
  const content = useGameStore((s) => s.content);
  const flags = useGameStore((s) => s.state?.chapters[s.chapterId]?.flags ?? EMPTY_FLAGS);
  const setFlags = useGameStore((s) => s.setFlags);
  const closeHackerConsole = useUiStore((s) => s.closeHackerConsole);

  const touchMode = isTouchDevice(readDeviceSnapshot());
  const baseConfig = useMemo(() => resolveHackerConfig(content?.hackerConsole), [content?.hackerConsole]);
  // T-456 / §22.2：触屏设备有效限时 = 配置限时 × 1.5（桌面端保持原配置；全部阶段/重试/换题/进度条共用该配置）。
  const config = useMemo(
    () => applyTouchTimeLimitToHackerConfig(baseConfig, touchMode),
    [baseConfig, touchMode],
  );
  const completed = flags[config.flag] === true;

  const [game, setGame] = useState<HackerGameState>(() => createHackerGame(config));
  const [paused, setPaused] = useState(false);
  const [mountProgress, setMountProgress] = useState(0);
  const [entering, setEntering] = useState(false);
  const [enterError, setEnterError] = useState<string | null>(null);
  const enteringRef = useRef(false);
  const flagsWrittenRef = useRef(false);
  const mathInputRef = useRef<HTMLInputElement | null>(null);
  const trackerRef = useRef<HackerCountdownTracker>(createHackerCountdownTracker());
  const lastTransitionRef = useRef<{ prev: HackerGameState; timeLeftMs: number } | null>(null);

  const commitGame = useCallback(
    (updater: (prev: HackerGameState) => HackerGameState): void => {
      setGame((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        const last = lastTransitionRef.current;
        if (last && last.prev === prev && last.timeLeftMs === next.timeLeftMs) return next;
        lastTransitionRef.current = { prev, timeLeftMs: next.timeLeftMs };
        syncHackerCountdown(trackerRef.current, prev, next, config, Date.now());
        return next;
      });
    },
    [config],
  );

  const activeStage = isHackerStageActive(game.phase);
  const failed = game.failure !== null;
  const mathTotal = config.math.questionCount;
  const currentMathQuestion = game.phase === "math" ? game.mathQuestions[game.mathIndex] ?? null : null;

  // 全部阶段通过（phase === "success"）时才写入 flag 并立即保存；阶段中失败/重试不写任何存档字段。
  useEffect(() => {
    if (game.phase !== "success" || flagsWrittenRef.current) return;
    flagsWrittenRef.current = true;
    setFlags({ [config.flag]: true, imageMounted: true }, { immediate: true });
  }, [game.phase, config.flag, setFlags]);

  // 第 4 阶段：答对后的短暂“密钥正确”反馈 → 进入下一题或成功。
  useEffect(() => {
    if (game.phase !== "math" || game.mathFeedback !== "correct" || failed || paused) return;
    const timer = setTimeout(() => {
      commitGame((prev) => advanceMathQuestion(prev, config));
    }, MATH_CORRECT_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [game.phase, game.mathFeedback, game.mathIndex, game.attempt, failed, paused, config, commitGame]);

  // 第 4 阶段：题目出现/切题时自动聚焦输入框。
  useEffect(() => {
    if (game.phase !== "math" || failed || paused || game.mathFeedback === "correct") return;
    mathInputRef.current?.focus();
  }, [game.phase, game.mathIndex, game.mathFeedback, game.attempt, failed, paused]);

  const enterTargetChapter = useCallback(async (): Promise<void> => {
    if (enteringRef.current) return;
    enteringRef.current = true;
    setEntering(true);
    setEnterError(null);
    const store = useGameStore.getState();
    store.ensureChapterState(config.enterChapterId);
    let ok = false;
    try {
      ok = await store.switchChapter(config.enterChapterId);
    } catch {
      ok = false;
    }
    enteringRef.current = false;
    if (ok) {
      useUiStore.getState().closeHackerConsole();
    } else {
      setEntering(false);
      setEnterError("无法进入下一章：请确认章节内容可用后重试。");
    }
  }, [config.enterChapterId]);

  // 阶段倒计时：基于绝对截止时间按真实经过时间结算（仅在激活阶段、未暂停、未失败时推进；
  // 暂停/切后台恢复后按真实经过时间补扣，暂停期间不计时）。
  useEffect(() => {
    if (!activeStage || paused || failed) return;
    const tracker = trackerRef.current;
    armHackerCountdown(tracker, game, config, Date.now());
    const timer = setInterval(() => {
      setGame((prev) => tickHackerCountdown(prev, trackerRef.current, Date.now()));
    }, TICK_MS);
    return () => {
      clearInterval(timer);
      tracker.deadline = null;
    };
    // 仅在这些状态变化（开始/换阶段/重试/失败/暂停/配置变更）时重启计时；timeLeftMs 变化不重启。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStage, paused, failed, game.phase, game.attempt, config]);

  // 成功后的挂载进度动画（约 1.5s）→ 自动进入下一章。
  useEffect(() => {
    if (game.phase !== "success") return;
    setMountProgress(0);
    let current = 0;
    const timer = setInterval(() => {
      current = Math.min(100, current + MOUNT_STEP_PERCENT);
      setMountProgress(current);
      if (current >= 100) {
        clearInterval(timer);
        void enterTargetChapter();
      }
    }, MOUNT_STEP_MS);
    return () => clearInterval(timer);
  }, [game.phase, enterTargetChapter]);

  if (!content?.hackerConsole) return null;

  const handleStart = (): void => {
    setPaused(false);
    commitGame((prev) => startHackerGame(prev, config));
  };

  const handleRetry = (): void => {
    setPaused(false);
    commitGame((prev) => retryHacker(prev, config));
  };

  const handleExit = (): void => {
    closeHackerConsole();
  };

  const handleSubmitInject = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (game.phase !== "inject" || failed || paused) return;
    if (normalizeShortCode(game.injectInput).length === 0) return;
    commitGame((prev) => submitInjectCode(prev, config));
  };

  const handleSubmitMath = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (game.phase !== "math" || failed || paused) return;
    if (game.mathInput.trim().length === 0) return;
    commitGame((prev) => submitMathAnswer(prev, config));
  };

  const handleSkipMath = (): void => {
    if (game.phase !== "math" || failed || paused || game.mathFeedback === "correct") return;
    commitGame((prev) => skipMathQuestion(prev, config));
  };

  const renderHeader = (): ReactElement => (
    <div className="xp-hacker-head">
      <span className="xp-hacker-title">{config.title}</span>
      <span className="xp-hacker-target">目标：{config.fileId}（{config.targetLabel}）</span>
    </div>
  );

  const renderTopButtons = (showPause: boolean): ReactElement => (
    <div className="xp-hacker-topbtns">
      {showPause && (
        <button type="button" className="xp-btn xp-btn-small" onClick={() => setPaused((value) => !value)}>
          {paused ? "继续" : "暂停"}
        </button>
      )}
      <button type="button" className="xp-btn xp-btn-small" onClick={handleExit}>
        退出
      </button>
    </div>
  );

  const renderIntro = (): ReactElement => (
    <div className="xp-hacker-screen">
      <h2 className="xp-hacker-h2">{config.title}</h2>
      <p className="xp-hacker-line">目标：{config.fileId}（{config.targetLabel}）</p>
      <p className="xp-hacker-line xp-hacker-dim">尝试建立临时会话…</p>
      <p className="xp-hacker-line xp-hacker-dim">
        {config.math.enabled
          ? `模拟入侵分四步：端口扫描 → 防火墙破解 → 会话注入 → ${config.math.title}。每步限时，失败可无限重试。`
          : "模拟入侵分三步：端口扫描 → 防火墙破解 → 会话注入。每步限时，失败可无限重试。"}
      </p>
      <div className="xp-hacker-actions">
        <button type="button" className="xp-btn xp-btn-primary" onClick={handleStart}>
          开始
        </button>
        <button type="button" className="xp-btn" onClick={handleExit}>
          退出
        </button>
      </div>
    </div>
  );

  const renderAlready = (): ReactElement => (
    <div className="xp-hacker-screen">
      <h2 className="xp-hacker-h2 xp-hacker-success">{config.successText}</h2>
      <p className="xp-hacker-line">{formatMountProgress(config.mountText, 100)}</p>
      <p className="xp-hacker-line">连接建立。</p>
      {enterError && (
        <p className="xp-hacker-error" role="alert">
          {enterError}
        </p>
      )}
      <div className="xp-hacker-actions">
        <button
          type="button"
          className="xp-btn xp-btn-primary"
          disabled={entering}
          onClick={() => void enterTargetChapter()}
        >
          {entering ? "正在进入…" : "进入第二章"}
        </button>
        <button type="button" className="xp-btn" onClick={handleExit}>
          退出
        </button>
      </div>
    </div>
  );

  const renderFailure = (): ReactElement => (
    <div className="xp-hacker-screen">
      <h2 className="xp-hacker-h2 xp-hacker-error-title">连接中断</h2>
      <p className="xp-hacker-error" role="alert">
        {hackerFailureText(game.failure, config)}
      </p>
      <div className="xp-hacker-actions">
        <button type="button" className="xp-btn xp-btn-primary" onClick={handleRetry}>
          重试
        </button>
        <button type="button" className="xp-btn" onClick={handleExit}>
          退出
        </button>
      </div>
    </div>
  );

  const stepLabelFor = (phase: "scan" | "firewall" | "inject" | "math"): string =>
    hackerStageGuide(phase, config)?.stepLabel ?? "";

  const renderScan = (): ReactElement => (
    <div className="xp-hacker-stage">
      <h3 className="xp-hacker-stage-title">
        <span className="xp-hacker-step">{stepLabelFor("scan")}</span> 端口扫描
      </h3>
      <p className="xp-hacker-line">在倒计时内点击所有闪烁的开放端口。</p>
      <div className="xp-hacker-grid" role="group" aria-label="端口列表">
        {game.scanNodes.map((node) => {
          const disabled = !node.open || node.lit || paused;
          return (
            <button
              key={node.id}
              type="button"
              className={`xp-hacker-port ${node.open ? "is-open" : "is-closed"} ${node.lit ? "is-lit" : ""}`}
              disabled={disabled}
              onClick={() => commitGame((prev) => clickScanNode(prev, node.id, config))}
              aria-label={`端口 ${node.port} ${node.open ? (node.lit ? "已点亮" : "开放") : "关闭"}`}
            >
              <span className="xp-hacker-port-num">:{node.port}</span>
              <span className="xp-hacker-port-state">
                {node.lit ? "OPEN ✓" : node.open ? "OPEN" : "CLOSED"}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  const renderFirewall = (): ReactElement => (
    <div className="xp-hacker-stage">
      <h3 className="xp-hacker-stage-title">
        <span className="xp-hacker-step">{stepLabelFor("firewall")}</span> 防火墙
      </h3>
      <p className="xp-hacker-line">匹配同一来源的端口对，避开蜜罐节点（红色）。错点扣 3 秒。</p>
      <div className="xp-hacker-grid xp-hacker-grid-fw" role="group" aria-label="防火墙节点">
        {game.firewallNodes.map((node) => {
          const selected = game.selectedFirewallId === node.id;
          const honeypot = node.kind === "honeypot";
          return (
            <button
              key={node.id}
              type="button"
              className={`xp-hacker-fw ${honeypot ? "is-honeypot" : "is-service"} ${selected ? "is-selected" : ""} ${
                node.matched ? "is-matched" : ""
              }`}
              disabled={node.matched || paused}
              onClick={() => commitGame((prev) => clickFirewallNode(prev, node.id, config))}
              aria-label={
                honeypot
                  ? `蜜罐节点 ${node.source}`
                  : `来源 ${node.source} 端口${node.matched ? " 已匹配" : ""}`
              }
            >
              <span className="xp-hacker-fw-src">{honeypot ? "HONEY" : `SRC ${node.source}`}</span>
              <span className="xp-hacker-fw-tag">
                {node.matched ? "已匹配" : honeypot ? "蜜罐" : selected ? "已选中" : "端口"}
              </span>
            </button>
          );
        })}
      </div>
      <div className="xp-hacker-feedback" aria-live="polite">
        {game.firewallFeedback === "matched"
          ? "端口对匹配成功。"
          : game.firewallFeedback === "mismatch"
            ? "规则拒绝：端口不匹配，错点扣 3 秒。"
            : game.firewallFeedback === "honeypot"
              ? "规则拒绝：触碰到蜜罐，错点扣 3 秒。"
              : ""}
      </div>
    </div>
  );

  const renderInject = (): ReactElement => (
    <div className="xp-hacker-stage">
      <h3 className="xp-hacker-stage-title">
        <span className="xp-hacker-step">{stepLabelFor("inject")}</span> 会话注入
      </h3>
      <p className="xp-hacker-line">输入屏幕上显示的会话短码。</p>
      <div className="xp-hacker-code" aria-label={`会话短码 ${game.shortCode}`}>
        <span className="xp-hacker-code-label">SESSION CODE</span>
        <span className="xp-hacker-code-value">{game.shortCode}</span>
      </div>
      <form className="xp-hacker-inject-form" onSubmit={handleSubmitInject}>
        <input
          className="xp-input xp-hacker-input"
          type="text"
          value={game.injectInput}
          onChange={(event) => commitGame((prev) => setInjectInput(prev, event.target.value))}
          placeholder="输入短码，例如 XX-XX"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          disabled={paused}
          aria-label="会话短码"
        />
        <button type="submit" className="xp-btn xp-btn-primary" disabled={paused || game.injectInput.trim().length === 0}>
          注入
        </button>
      </form>
    </div>
  );

  const renderMath = (): ReactElement => {
    const question = currentMathQuestion;
    const total = game.mathQuestions.length > 0 ? game.mathQuestions.length : mathTotal;
    if (!question) return <div className="xp-hacker-stage" />;
    const isCorrect = game.mathFeedback === "correct";
    const isLast = game.mathIndex + 1 >= total;
    const limitMs = hackerMathTimeLimitMs(config);
    const ratio = Math.max(0, Math.min(100, (game.timeLeftMs / limitMs) * 100));
    const typeLabel = MATH_TYPE_LABELS[question.type] ?? question.type;
    return (
      <div
        className={`xp-hacker-stage xp-hacker-math ${
          game.mathFeedback === "wrong" ? "is-wrong" : game.mathFeedback === "correct" ? "is-correct" : ""
        }`}
      >
        <h3 className="xp-hacker-stage-title">
          <span className="xp-hacker-step">{stepLabelFor("math")}</span> {config.math.title}
        </h3>
        <p className="xp-hacker-line">{config.math.guideText}</p>
        <div className="xp-hacker-math-meta">
          <span className="xp-hacker-math-count">
            密钥 {game.mathIndex + 1}/{total}
          </span>
          <span className="xp-hacker-math-type">{typeLabel}</span>
        </div>
        <div className="xp-hacker-math-timebar" aria-hidden="true">
          <div
            className={`xp-hacker-math-timebar-fill ${game.timeLeftMs <= 10_000 ? "is-urgent" : ""}`}
            style={{ width: `${ratio}%` }}
          />
        </div>
        <div className="xp-hacker-math-prompt">{question.prompt}</div>
        <form className="xp-hacker-inject-form" onSubmit={handleSubmitMath}>
          <input
            ref={mathInputRef}
            className="xp-input xp-hacker-input xp-hacker-math-input"
            type="text"
            value={game.mathInput}
            onChange={(event) => commitGame((prev) => setMathInput(prev, event.target.value))}
            placeholder={question.answerFormat === "hex" ? "输入答案（十六进制）" : "输入答案（数字）"}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            disabled={paused || isCorrect}
            aria-label="密钥答案"
          />
          <button
            type="submit"
            className="xp-btn xp-btn-primary"
            disabled={paused || isCorrect || game.mathInput.trim().length === 0}
          >
            提交
          </button>
        </form>
        <div className="xp-hacker-math-actions">
          <button type="button" className="xp-btn xp-btn-small" onClick={handleSkipMath} disabled={paused || isCorrect}>
            {config.math.skipLabel}
          </button>
        </div>
        <div className="xp-hacker-feedback" aria-live="polite">
          {game.mathFeedback === "correct"
            ? isLast
              ? "密钥正确。密钥破解完成，正在打开通道…"
              : "密钥正确。"
            : game.mathFeedback === "wrong"
              ? config.math.wrongText
              : ""}
        </div>
      </div>
    );
  };

  const renderSuccess = (): ReactElement => (
    <div className="xp-hacker-screen">
      <h2 className="xp-hacker-h2 xp-hacker-success">{config.successText}</h2>
      <p className="xp-hacker-line">{formatMountProgress(config.mountText, mountProgress)}</p>
      <div className="xp-hacker-mountbar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={mountProgress}>
        <div className="xp-hacker-mountbar-fill" style={{ width: `${mountProgress}%` }} />
      </div>
      {mountProgress >= 100 && <p className="xp-hacker-line">连接建立。</p>}
      {mountProgress >= 100 && entering && <p className="xp-hacker-line xp-hacker-dim">正在进入 {config.enterChapterId} …</p>}
      {enterError && (
        <div className="xp-hacker-error-box">
          <p className="xp-hacker-error" role="alert">
            {enterError}
          </p>
          <div className="xp-hacker-actions">
            <button
              type="button"
              className="xp-btn xp-btn-primary"
              disabled={entering}
              onClick={() => void enterTargetChapter()}
            >
              重试进入
            </button>
            <button type="button" className="xp-btn" onClick={handleExit}>
              退出
            </button>
          </div>
        </div>
      )}
    </div>
  );

  const renderStageBody = (): ReactElement => {
    if (game.phase === "success") return renderSuccess();
    if (completed) return renderAlready();
    if (game.phase === "intro") return renderIntro();
    if (failed) return renderFailure();
    if (game.phase === "scan") return renderScan();
    if (game.phase === "firewall") return renderFirewall();
    if (game.phase === "inject") return renderInject();
    return renderMath();
  };

  const guide = hackerStageGuide(game.phase, config);
  const showTimer = activeStage && !failed && !completed;
  const secondsLeft = hackerSecondsLeft(game.timeLeftMs);
  const urgent = secondsLeft <= 10;

  return (
    <div className="xp-hacker-overlay" role="dialog" aria-modal="true" aria-label={config.title}>
      <div className="xp-hacker-panel">
        <div className="xp-hacker-bar">
          {renderHeader()}
          {showTimer && (
            <span className={`xp-hacker-timer ${urgent ? "is-urgent" : ""}`} aria-live="off">
              剩余 {secondsLeft}s
            </span>
          )}
          {renderTopButtons(activeStage && !failed && !completed)}
        </div>
        {guide && !completed && !failed && (
          <div className="xp-hacker-guide">
            {guide.stepLabel} {guide.title}
          </div>
        )}
        <div className="xp-hacker-body">{renderStageBody()}</div>
        {paused && activeStage && !failed && !completed && (
          <div className="xp-hacker-paused" role="status">
            <p>已暂停</p>
            <div className="xp-hacker-actions">
              <button type="button" className="xp-btn xp-btn-primary" onClick={() => setPaused(false)}>
                继续
              </button>
              <button type="button" className="xp-btn" onClick={handleExit}>
                退出
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
