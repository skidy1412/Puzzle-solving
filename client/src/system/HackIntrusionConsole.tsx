import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactElement } from "react";
import {
  activeHackStage,
  advanceHackMathQuestion,
  advanceHackStage,
  clearHackProcessFeedback,
  clickHackProcess,
  createHackIntrusion,
  currentHackSequence,
  finishHackSequenceDisplay,
  hackSecondsLeft,
  hackStageTimeLimitMs,
  inputHackSequenceChar,
  isHackStageActive,
  replayHackSequence,
  resolveHackConsoleConfig,
  retryHackStage,
  setHackMathInput,
  skipHackMathQuestion,
  startHackIntrusion,
  submitHackMathAnswer,
  tickHackIntrusion,
  type HackIntrusionState,
  type ResolvedHackStage,
  type ResolvedMathStage,
  type ResolvedProcessStage,
  type ResolvedSequenceStage,
} from "../lib/hackIntrusion";
import { finishHackIntrusion } from "../state/hackIntrusionFlow";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";

const TICK_MS = 100;
const MAX_TICK_DELTA_MS = 500;
/** 本关完成后的短暂反馈时长（随后自动进入下一关/成功）。 */
const STAGE_CLEAR_MS = 900;
/** 数学题答对后的短暂反馈时长。 */
const MATH_CORRECT_FEEDBACK_MS = 700;
/** 进程“误点”抖动反馈时长。 */
const PROCESS_WRONG_FEEDBACK_MS = 450;
/** 全部通过后显示 successText 的时长（0.8~1.2s）。 */
const SUCCESS_DELAY_MS = 1000;

const MATH_TYPE_LABELS: Record<string, string> = {
  rsa: "RSA",
  xor: "XOR",
  congruence: "同余方程",
  checksum: "校验和",
  radix: "进制转换",
  modinv: "模逆",
};

export interface HackIntrusionConsoleProps {
  /** 仅用于测试注入初始状态（默认从 intro 开始）。 */
  initialState?: HackIntrusionState;
}

/**
 * 第二章 → 第三章「入侵程序」小游戏覆盖层（T-434，契约 §16）：
 * 复古黑底绿字 / 扫描线风，纯前端离线模拟（不调用 requestFullscreen、无真实网络请求/命令）。
 * 三关按 hackConsole.stages 顺序：进程清理 → 恢复会话（序列记忆）→ 密钥破解（数学题）。
 * 失败/超时可无限重试，全程不写 flag、不计 wrongAttempts；全部通过后显示 successText 约 1s →
 * finishHackIntrusion 写 flags[hackConsole.flag]（immediate）→ 关闭本覆盖层 → 继续原 mountImage 挂载进度。
 */
export function HackIntrusionConsole({ initialState }: HackIntrusionConsoleProps): ReactElement | null {
  const content = useGameStore((s) => s.content);
  const hackIntrusion = useUiStore((s) => s.hackIntrusion);
  const closeHackIntrusion = useUiStore((s) => s.closeHackIntrusion);

  const config = useMemo(() => resolveHackConsoleConfig(content?.hackConsole), [content?.hackConsole]);

  const [game, setGame] = useState<HackIntrusionState>(() => initialState ?? createHackIntrusion(config));
  const [litIndex, setLitIndex] = useState(-1);
  const mathInputRef = useRef<HTMLInputElement | null>(null);
  const finishedRef = useRef(false);

  const stage = activeHackStage(game, config);
  const active = isHackStageActive(game.phase);
  const failed = game.failure !== null;
  const showTimer = active && !failed && !game.stageCleared;

  // 倒计时：仅在激活阶段、未失败、未完成本关时推进（数学题答对反馈期间由 tickHackIntrusion 内部冻结）。
  useEffect(() => {
    if (!active || failed || game.stageCleared) return;
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const delta = Math.min(MAX_TICK_DELTA_MS, Math.max(0, now - last));
      last = now;
      setGame((prev) => tickHackIntrusion(prev, delta));
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [active, failed, game.stageCleared, game.phase, game.attempt, game.stageIndex]);

  // 本关完成后的短暂反馈 → 自动进入下一关 / success。
  useEffect(() => {
    if (!game.stageCleared || failed || game.phase === "success") return;
    const timer = setTimeout(() => {
      setGame((prev) => advanceHackStage(prev, config));
    }, STAGE_CLEAR_MS);
    return () => clearTimeout(timer);
  }, [game.stageCleared, failed, game.phase, game.stageIndex, game.attempt, config]);

  // 第 3 关：答对后的短暂“密钥正确”反馈 → 进入下一题或完成本关。
  useEffect(() => {
    if (game.phase !== "math" || game.mathFeedback !== "correct" || failed || game.stageCleared) return;
    if (!stage || stage.id !== "math") return;
    const mathStage = stage;
    const timer = setTimeout(() => {
      setGame((prev) => advanceHackMathQuestion(prev, mathStage));
    }, MATH_CORRECT_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [game.phase, game.mathFeedback, game.mathIndex, game.attempt, game.stageIndex, failed, game.stageCleared, stage]);

  // 第 3 关：题目出现/切题时自动聚焦输入框。
  useEffect(() => {
    if (game.phase !== "math" || failed || game.stageCleared || game.mathFeedback === "correct") return;
    mathInputRef.current?.focus();
  }, [game.phase, game.mathIndex, game.mathFeedback, game.attempt, game.stageIndex, failed, game.stageCleared]);

  // 第 1 关：误点抖动反馈结束后清除，便于后续再次触发抖动动画。
  useEffect(() => {
    if (game.processFeedback !== "wrong") return;
    const timer = setTimeout(() => {
      setGame((prev) => clearHackProcessFeedback(prev));
    }, PROCESS_WRONG_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [game.processFeedback, game.processWrongNonce]);

  // 第 2 关：显示阶段逐字符高亮（flashMs 亮 / gapMs 间隔），全部显示完进入输入阶段。
  const seqKey = game.phase === "sequence" ? currentHackSequence(game).join("") : "";
  useEffect(() => {
    if (game.phase !== "sequence" || failed || game.stageCleared || game.sequencePhase !== "display") {
      setLitIndex(-1);
      return;
    }
    if (!stage || stage.id !== "sequence") return;
    const sequenceStage = stage;
    const sequence = game.sequenceRounds[game.sequenceRoundIndex] ?? [];
    if (sequence.length === 0) {
      setGame((prev) => finishHackSequenceDisplay(prev));
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let index = 0;
    const showNext = (): void => {
      if (cancelled) return;
      if (index >= sequence.length) {
        setLitIndex(-1);
        setGame((prev) => finishHackSequenceDisplay(prev));
        return;
      }
      setLitIndex(index);
      timer = setTimeout(() => {
        if (cancelled) return;
        setLitIndex(-1);
        index += 1;
        timer = setTimeout(showNext, sequenceStage.gapMs);
      }, sequenceStage.flashMs);
    };
    showNext();
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [game.phase, game.sequencePhase, game.sequenceRoundIndex, game.stageIndex, game.attempt, game.stageCleared, seqKey, failed, stage, game.sequenceRounds]);

  // 第 2 关：输入阶段支持键盘输入（仅 alphabet 内字符）。
  useEffect(() => {
    if (game.phase !== "sequence" || failed || game.stageCleared || game.sequencePhase !== "input") return;
    if (!stage || stage.id !== "sequence") return;
    const sequenceStage = stage;
    const alphabet = Array.from(sequenceStage.alphabet);
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key.length !== 1) return;
      const key = event.key;
      if (!alphabet.some((ch) => ch.toUpperCase() === key.toUpperCase())) return;
      if (typeof event.preventDefault === "function") event.preventDefault();
      setGame((prev) => inputHackSequenceChar(prev, key, sequenceStage));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [game.phase, game.sequencePhase, game.stageIndex, game.attempt, failed, game.stageCleared, stage]);

  // 全部通过：显示 successText 约 1s → 写 flag（immediate）→ 关闭本覆盖层并衔接原挂载进度。
  useEffect(() => {
    if (game.phase !== "success" || finishedRef.current) return;
    const timer = setTimeout(() => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      finishHackIntrusion();
    }, SUCCESS_DELAY_MS);
    return () => clearTimeout(timer);
  }, [game.phase]);

  if (!config.enabled || !hackIntrusion) return null;

  const handleStart = (): void => {
    setGame((prev) => startHackIntrusion(prev, config));
  };

  const handleRetry = (): void => {
    setGame((prev) => retryHackStage(prev, config));
  };

  const handleExit = (): void => {
    closeHackIntrusion();
  };

  const handleSubmitMath = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (game.phase !== "math" || failed || game.stageCleared) return;
    if (!stage || stage.id !== "math") return;
    if (game.mathInput.trim().length === 0) return;
    const mathStage = stage;
    setGame((prev) => submitHackMathAnswer(prev, mathStage));
  };

  const handleSkipMath = (): void => {
    if (game.phase !== "math" || failed || game.stageCleared || game.mathFeedback === "correct") return;
    if (!stage || stage.id !== "math") return;
    const mathStage = stage;
    setGame((prev) => skipHackMathQuestion(prev, mathStage));
  };

  const renderHeader = (): ReactElement => (
    <div className="xp-hacker-head">
      <span className="xp-hacker-title">{config.title}</span>
      <span className="xp-hacker-target">目标：{config.targetLabel}</span>
    </div>
  );

  const renderIntro = (): ReactElement => (
    <div className="xp-hacker-screen">
      <h2 className="xp-hacker-h2">{config.title}</h2>
      <p className="xp-hacker-line">目标：{config.fileId}（{config.targetLabel}）</p>
      <p className="xp-hacker-line xp-hacker-dim">目标机被冻结保护占用，临时会话尚未建立。</p>
      <p className="xp-hacker-line xp-hacker-dim">
        入侵流程：{config.stages.map((item) => item.title).join(" → ")}。每关限时，失败可无限重试。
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

  const renderFailure = (currentStage: ResolvedHackStage): ReactElement => (
    <div className="xp-hacker-screen">
      <h2 className="xp-hacker-h2 xp-hacker-error-title">连接中断</h2>
      <p className="xp-hacker-error" role="alert">
        {currentStage.failText}
      </p>
      <div className="xp-hacker-actions">
        <button type="button" className="xp-btn xp-btn-primary" onClick={handleRetry}>
          {currentStage.retryLabel}
        </button>
        <button type="button" className="xp-btn" onClick={handleExit}>
          退出
        </button>
      </div>
    </div>
  );

  const renderProcess = (processStage: ResolvedProcessStage): ReactElement => (
    <div className="xp-hacker-stage xp-hack-process">
      <div className="xp-hack-proc-grid" role="group" aria-label="进程列表">
        {game.processes.map((item) => {
          const wrong = game.processFeedback === "wrong" && game.processWrongId === item.id;
          const className = [
            "xp-hack-proc",
            item.anomaly && !item.terminated ? "is-anomaly" : "",
            item.terminated ? "is-terminated" : "",
            wrong ? "is-wrong" : "",
          ]
            .filter(Boolean)
            .join(" ");
          return (
            <button
              key={item.id}
              type="button"
              className={className}
              disabled={item.terminated || game.stageCleared || failed}
              onClick={() => setGame((prev) => clickHackProcess(prev, item.id, processStage))}
              aria-label={`进程 ${item.name} PID ${item.pid}${item.terminated ? " 已终止" : ""}`}
            >
              <span className="xp-hack-proc-name">{item.name}</span>
              <span className="xp-hack-proc-meta">PID {item.pid}</span>
              <span className="xp-hack-proc-status">{item.terminated ? "已终止" : "RUNNING"}</span>
            </button>
          );
        })}
      </div>
      <div className="xp-hacker-feedback" aria-live="polite">
        {game.stageCleared
          ? "异常进程已全部终止。"
          : game.processFeedback === "wrong"
            ? `误点正常进程，扣 ${processStage.wrongPenaltySec} 秒。`
            : game.processFeedback === "terminated"
              ? "已终止异常进程。"
              : ""}
      </div>
    </div>
  );

  const renderSequence = (sequenceStage: ResolvedSequenceStage): ReactElement => {
    const totalRounds = game.sequenceRounds.length;
    const round = game.sequenceRounds[game.sequenceRoundIndex] ?? [];
    const isDisplay = game.sequencePhase === "display";
    const alphabet = Array.from(sequenceStage.alphabet);
    const showRoundClear = game.sequenceFeedback === "round-clear" && isDisplay;
    return (
      <div
        className={`xp-hacker-stage xp-hack-seq ${
          game.sequenceFeedback === "wrong" && isDisplay ? "is-wrong" : ""
        }`}
      >
        <div className="xp-hack-seq-meta">
          <span className="xp-hack-seq-round">
            第 {Math.min(game.sequenceRoundIndex + 1, totalRounds)}/{totalRounds} 轮
          </span>
          <span className="xp-hack-seq-phase">
            {game.stageCleared ? "序列重建完成" : isDisplay ? "观察序列…" : "输入序列"}
          </span>
        </div>
        <div className="xp-hack-seq-slots" role="group" aria-label="信号序列">
          {round.map((char, index) => {
            const lit = isDisplay && litIndex === index;
            const entered = !isDisplay && index < game.sequenceInput.length;
            return (
              <span
                key={index}
                className={`xp-hack-seq-slot ${lit ? "is-lit" : ""} ${entered ? "is-entered" : ""}`}
              >
                {lit || entered ? char : "·"}
              </span>
            );
          })}
        </div>
        <div className="xp-hack-seq-progress">
          已输入 {game.sequenceInput.length}/{round.length}
        </div>
        <div className="xp-hack-keypad" role="group" aria-label="十六进制键盘">
          {alphabet.map((char) => (
            <button
              key={char}
              type="button"
              className="xp-hack-key"
              disabled={isDisplay || failed || game.stageCleared}
              onClick={() => setGame((prev) => inputHackSequenceChar(prev, char, sequenceStage))}
            >
              {char}
            </button>
          ))}
        </div>
        <div className="xp-hacker-math-actions">
          <button
            type="button"
            className="xp-btn xp-btn-small"
            disabled={isDisplay || failed || game.stageCleared}
            onClick={() => setGame((prev) => replayHackSequence(prev))}
          >
            重播本轮
          </button>
        </div>
        <div className="xp-hacker-feedback" aria-live="polite">
          {game.stageCleared
            ? "会话序列已重建。"
            : game.sequenceFeedback === "wrong"
              ? `序列错误，扣 ${sequenceStage.wrongPenaltySec} 秒，重新播放本轮序列。`
              : showRoundClear
                ? "本轮正确。"
                : ""}
        </div>
      </div>
    );
  };

  const renderMath = (mathStage: ResolvedMathStage): ReactElement => {
    const question = game.mathQuestions[game.mathIndex];
    const total = game.mathQuestions.length > 0 ? game.mathQuestions.length : mathStage.questionCount;
    if (!question) return <div className="xp-hacker-stage" />;
    const isCorrect = game.mathFeedback === "correct";
    const isLast = game.mathIndex + 1 >= total;
    const limitMs = hackStageTimeLimitMs(mathStage);
    const ratio = Math.max(0, Math.min(100, (game.timeLeftMs / limitMs) * 100));
    const typeLabel = MATH_TYPE_LABELS[question.type] ?? question.type;
    return (
      <div
        className={`xp-hacker-stage xp-hacker-math ${
          game.mathFeedback === "wrong" ? "is-wrong" : isCorrect ? "is-correct" : ""
        }`}
      >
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
            onChange={(event) => setGame((prev) => setHackMathInput(prev, event.target.value))}
            placeholder={question.answerFormat === "hex" ? "输入答案（十六进制）" : "输入答案（数字）"}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            disabled={isCorrect || game.stageCleared}
            aria-label="密钥答案"
          />
          <button
            type="submit"
            className="xp-btn xp-btn-primary"
            disabled={isCorrect || game.stageCleared || game.mathInput.trim().length === 0}
          >
            提交
          </button>
        </form>
        <div className="xp-hacker-math-actions">
          <button
            type="button"
            className="xp-btn xp-btn-small"
            onClick={handleSkipMath}
            disabled={isCorrect || game.stageCleared}
          >
            {mathStage.skipLabel}
          </button>
        </div>
        <div className="xp-hacker-feedback" aria-live="polite">
          {game.stageCleared
            ? "密钥正确。会话通道已打开。"
            : isCorrect
              ? isLast
                ? "密钥正确。正在打开通道…"
                : "密钥正确。"
              : game.mathFeedback === "wrong"
                ? mathStage.wrongText
                : ""}
        </div>
      </div>
    );
  };

  const renderSuccess = (): ReactElement => (
    <div className="xp-hacker-screen xp-hack-success">
      <h2 className="xp-hacker-h2 xp-hacker-success">{config.successText}</h2>
      <p className="xp-hacker-line xp-hacker-dim">握手完成。</p>
    </div>
  );

  const renderBody = (): ReactElement => {
    if (game.phase === "success") return renderSuccess();
    if (game.phase === "intro") return renderIntro();
    if (!stage) return renderSuccess();
    if (failed) return renderFailure(stage);
    if (stage.id === "process") return renderProcess(stage);
    if (stage.id === "sequence") return renderSequence(stage);
    return renderMath(stage);
  };

  const secondsLeft = hackSecondsLeft(game.timeLeftMs);
  const urgent = secondsLeft <= 10;

  return (
    <div
      className="xp-hacker-overlay xp-hack-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={config.title}
    >
      <div className="xp-hacker-panel xp-hack-panel">
        <div className="xp-hacker-bar">
          {renderHeader()}
          {showTimer && (
            <span className={`xp-hacker-timer ${urgent ? "is-urgent" : ""}`} aria-live="off">
              剩余 {secondsLeft}s
            </span>
          )}
          {game.phase !== "success" && (
            <div className="xp-hacker-topbtns">
              <button type="button" className="xp-btn xp-btn-small" onClick={handleExit}>
                退出
              </button>
            </div>
          )}
        </div>
        {stage && game.phase !== "intro" && game.phase !== "success" && (
          <div className="xp-hacker-guide">
            <span className="xp-hack-stage-title">{stage.title}</span>
            {!failed && <span className="xp-hack-stage-guide"> {stage.guideText}</span>}
          </div>
        )}
        <div className="xp-hacker-body">{renderBody()}</div>
      </div>
    </div>
  );
}
