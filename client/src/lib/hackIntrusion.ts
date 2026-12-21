import type { HackConsoleConfig, HackConsoleStageConfig } from "../api/types";
import { scaleTimeLimitForTouch } from "./mobile";
import {
  HACKER_MATH_ALL_TYPES,
  checkMathAnswer,
  generateHackerMathBatch,
  generateHackerMathQuestion,
  type HackerMathQuestion,
  type HackerMathType,
} from "./hackerMath";

/**
 * 第二章 → 第三章「入侵程序」小游戏纯逻辑（T-434，契约 §16）：
 * 三关按 content.chapter-02.hackConsole.stages 顺序执行：
 *   ① 进程清理（随机进程/异常，点异常终止，误点正常扣时）→
 *   ② 恢复会话（序列记忆：逐轮变长，输错扣时并重播本轮）→
 *   ③ 密钥破解（复用 hackerMath 含 modinv，每题独立倒计时，答错/换题扣时）。
 * 全程纯前端模拟：不发起任何真实网络请求、不执行任何真实命令、不写任何 flag、不计 wrongAttempts；
 * 失败/超时可无限重试（重新随机本关内容并重置本关计时），全部通过由 UI 写 flag 并衔接原挂载进度。
 * 所有随机内容可通过注入 rng 确定性复现，便于测试；数学题答案由算法运行时计算，不在源码中硬编码。
 */

// ---------- 默认值（与 §16.1 一致） ----------

export const DEFAULT_HACK_FILE_ID = "chen_ws.img";
export const DEFAULT_HACK_TITLE = "入侵程序 · CHEN-WS";
export const DEFAULT_HACK_TARGET_LABEL = "陈浩的工位机（2003-11-14 16:40 冻结）";
export const DEFAULT_HACK_SUCCESS_TEXT = "会话已建立。正在挂载 chen_ws.img …";
export const DEFAULT_HACK_FLAG = "hackCompleted";

export const DEFAULT_HACK_PROCESS_TITLE = "[1/3] 进程清理";
export const DEFAULT_HACK_PROCESS_GUIDE =
  "目标机被冻结保护占用。在倒计时内点掉所有闪烁的异常进程，避开正常进程（误点扣 3 秒）。";
export const DEFAULT_HACK_PROCESS_TIME_LIMIT_SEC = 20;
export const DEFAULT_HACK_PROCESS_FAIL_TEXT = "清理超时。重新试一次？";
export const DEFAULT_HACK_RETRY_LABEL = "重试";
export const DEFAULT_HACK_PROCESS_COUNT = 9;
export const DEFAULT_HACK_ANOMALY_COUNT = 3;
export const DEFAULT_HACK_PROCESS_WRONG_PENALTY_SEC = 3;
export const DEFAULT_HACK_PROCESS_NAMES: readonly string[] = [
  "kernel_tick",
  "iomega_svc",
  "outlook_agent",
  "audit_guard",
  "frozen_guard",
  "win_logon",
  "print_spooler",
  "disk_index",
  "clock_daemon",
  "vss_helper",
  "net_mount",
  "shell_ui",
];

export const DEFAULT_HACK_SEQUENCE_TITLE = "[2/3] 恢复会话";
export const DEFAULT_HACK_SEQUENCE_GUIDE = "按闪烁顺序依次点出十六进制信号，重建会话序列。";
export const DEFAULT_HACK_SEQUENCE_TIME_LIMIT_SEC = 30;
export const DEFAULT_HACK_SEQUENCE_FAIL_TEXT = "会话序列错乱。重新来一次？";
export const DEFAULT_HACK_SEQUENCE_ROUNDS = 3;
export const DEFAULT_HACK_SEQUENCE_START_LENGTH = 4;
export const DEFAULT_HACK_SEQUENCE_LENGTH_INCREMENT = 1;
export const DEFAULT_HACK_SEQUENCE_FLASH_MS = 550;
export const DEFAULT_HACK_SEQUENCE_GAP_MS = 180;
export const DEFAULT_HACK_SEQUENCE_WRONG_PENALTY_SEC = 3;
export const DEFAULT_HACK_ALPHABET = "0123456789ABCDEF";

export const DEFAULT_HACK_MATH_TITLE = "[3/3] 密钥破解";
export const DEFAULT_HACK_MATH_GUIDE = "通道还差最后一步：算出下面的密钥。";
export const DEFAULT_HACK_MATH_TIME_LIMIT_SEC = 45;
export const DEFAULT_HACK_MATH_FAIL_TEXT = "密钥破解超时。重新来一次？";
export const DEFAULT_HACK_MATH_QUESTION_COUNT = 2;
export const DEFAULT_HACK_MATH_WRONG_PENALTY_SEC = 5;
export const DEFAULT_HACK_MATH_WRONG_TEXT = "密钥不对，再算一次。";
export const DEFAULT_HACK_MATH_TYPES: readonly HackerMathType[] = [
  "xor",
  "congruence",
  "checksum",
  "radix",
  "modinv",
];
export const HACK_MATH_MAX_QUESTIONS = 10;

// ---------- 解析后的配置类型 ----------

export interface ResolvedProcessStage {
  id: "process";
  title: string;
  guideText: string;
  timeLimitSec: number;
  failText: string;
  retryLabel: string;
  processCount: number;
  anomalyCount: number;
  wrongPenaltySec: number;
  processNames: string[];
}

export interface ResolvedSequenceStage {
  id: "sequence";
  title: string;
  guideText: string;
  timeLimitSec: number;
  failText: string;
  retryLabel: string;
  rounds: number;
  startLength: number;
  lengthIncrement: number;
  flashMs: number;
  gapMs: number;
  wrongPenaltySec: number;
  alphabet: string;
}

export interface ResolvedMathStage {
  id: "math";
  title: string;
  guideText: string;
  timeLimitSec: number;
  failText: string;
  retryLabel: string;
  questionCount: number;
  wrongPenaltySec: number;
  wrongText: string;
  skipLabel: string;
  types: HackerMathType[];
}

export type ResolvedHackStage = ResolvedProcessStage | ResolvedSequenceStage | ResolvedMathStage;

export interface ResolvedHackConsoleConfig {
  enabled: boolean;
  fileId: string;
  title: string;
  targetLabel: string;
  successText: string;
  flag: string;
  stages: ResolvedHackStage[];
}

// ---------- 配置解析（缺省字段回落默认值） ----------

function nonEmptyString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}

function positiveNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function nonNegativeNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function positiveInt(value: unknown, fallback: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 1) return fallback;
  return Math.max(1, Math.min(max, Math.floor(value)));
}

function nonNegativeInt(value: unknown, fallback: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return fallback;
  return Math.max(0, Math.min(max, Math.floor(value)));
}

function resolveProcessNames(value: unknown): string[] {
  if (Array.isArray(value)) {
    const seen = new Set<string>();
    for (const item of value) {
      if (typeof item !== "string") continue;
      const trimmed = item.trim();
      if (trimmed.length > 0) seen.add(trimmed);
    }
    if (seen.size > 0) return [...seen];
  }
  return [...DEFAULT_HACK_PROCESS_NAMES];
}

function resolveAlphabet(value: unknown): string {
  if (typeof value === "string") {
    const seen = new Set<string>();
    let out = "";
    for (const ch of Array.from(value)) {
      if (/\s/.test(ch)) continue;
      const upper = ch.toUpperCase();
      if (seen.has(upper)) continue;
      seen.add(upper);
      out += ch;
    }
    if (out.length > 0) return out;
  }
  return DEFAULT_HACK_ALPHABET;
}

function resolveMathTypes(value: unknown): HackerMathType[] {
  if (Array.isArray(value)) {
    const seen = new Set<HackerMathType>();
    for (const item of value) {
      if (typeof item === "string" && HACKER_MATH_ALL_TYPES.includes(item as HackerMathType)) {
        seen.add(item as HackerMathType);
      }
    }
    if (seen.size > 0) return [...seen];
  }
  return [...DEFAULT_HACK_MATH_TYPES];
}

function resolveProcessStage(raw: Extract<HackConsoleStageConfig, { id: "process" }>): ResolvedProcessStage {
  const processNames = resolveProcessNames(raw.processNames);
  const processCount = Math.min(processNames.length, positiveInt(raw.processCount, DEFAULT_HACK_PROCESS_COUNT, 64));
  const anomalyCount = Math.min(processCount, positiveInt(raw.anomalyCount, DEFAULT_HACK_ANOMALY_COUNT, 64));
  return {
    id: "process",
    title: nonEmptyString(raw.title, DEFAULT_HACK_PROCESS_TITLE),
    guideText: nonEmptyString(raw.guideText, DEFAULT_HACK_PROCESS_GUIDE),
    timeLimitSec: positiveNumber(raw.timeLimitSec, DEFAULT_HACK_PROCESS_TIME_LIMIT_SEC),
    failText: nonEmptyString(raw.failText, DEFAULT_HACK_PROCESS_FAIL_TEXT),
    retryLabel: nonEmptyString(raw.retryLabel, DEFAULT_HACK_RETRY_LABEL),
    processCount,
    anomalyCount,
    wrongPenaltySec: nonNegativeNumber(raw.wrongPenaltySec, DEFAULT_HACK_PROCESS_WRONG_PENALTY_SEC),
    processNames,
  };
}

function resolveSequenceStage(raw: Extract<HackConsoleStageConfig, { id: "sequence" }>): ResolvedSequenceStage {
  return {
    id: "sequence",
    title: nonEmptyString(raw.title, DEFAULT_HACK_SEQUENCE_TITLE),
    guideText: nonEmptyString(raw.guideText, DEFAULT_HACK_SEQUENCE_GUIDE),
    timeLimitSec: positiveNumber(raw.timeLimitSec, DEFAULT_HACK_SEQUENCE_TIME_LIMIT_SEC),
    failText: nonEmptyString(raw.failText, DEFAULT_HACK_SEQUENCE_FAIL_TEXT),
    retryLabel: nonEmptyString(raw.retryLabel, DEFAULT_HACK_RETRY_LABEL),
    rounds: positiveInt(raw.rounds, DEFAULT_HACK_SEQUENCE_ROUNDS, 20),
    startLength: positiveInt(raw.startLength, DEFAULT_HACK_SEQUENCE_START_LENGTH, 32),
    lengthIncrement: nonNegativeInt(raw.lengthIncrement, DEFAULT_HACK_SEQUENCE_LENGTH_INCREMENT, 16),
    flashMs: Math.max(50, Math.round(positiveNumber(raw.flashMs, DEFAULT_HACK_SEQUENCE_FLASH_MS))),
    gapMs: Math.max(0, Math.round(nonNegativeNumber(raw.gapMs, DEFAULT_HACK_SEQUENCE_GAP_MS))),
    wrongPenaltySec: nonNegativeNumber(raw.wrongPenaltySec, DEFAULT_HACK_SEQUENCE_WRONG_PENALTY_SEC),
    alphabet: resolveAlphabet(raw.alphabet),
  };
}

function resolveMathStage(raw: Extract<HackConsoleStageConfig, { id: "math" }>): ResolvedMathStage {
  const wrongPenaltySec = nonNegativeNumber(raw.wrongPenaltySec, DEFAULT_HACK_MATH_WRONG_PENALTY_SEC);
  return {
    id: "math",
    title: nonEmptyString(raw.title, DEFAULT_HACK_MATH_TITLE),
    guideText: nonEmptyString(raw.guideText, DEFAULT_HACK_MATH_GUIDE),
    timeLimitSec: positiveNumber(raw.timeLimitSec, DEFAULT_HACK_MATH_TIME_LIMIT_SEC),
    failText: nonEmptyString(raw.failText, DEFAULT_HACK_MATH_FAIL_TEXT),
    retryLabel: nonEmptyString(raw.retryLabel, DEFAULT_HACK_RETRY_LABEL),
    questionCount: positiveInt(raw.questionCount, DEFAULT_HACK_MATH_QUESTION_COUNT, HACK_MATH_MAX_QUESTIONS),
    wrongPenaltySec,
    wrongText: nonEmptyString(raw.wrongText, DEFAULT_HACK_MATH_WRONG_TEXT),
    skipLabel: nonEmptyString(raw.skipLabel, `换一题（-${wrongPenaltySec} 秒）`),
    types: resolveMathTypes(raw.types),
  };
}

function resolveStages(raw: HackConsoleConfig["stages"] | undefined): ResolvedHackStage[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const stages: ResolvedHackStage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const id = (item as { id?: unknown }).id;
    if (id !== "process" && id !== "sequence" && id !== "math") continue;
    if (seen.has(id)) continue;
    seen.add(id);
    if (id === "process") stages.push(resolveProcessStage(item as Extract<HackConsoleStageConfig, { id: "process" }>));
    else if (id === "sequence")
      stages.push(resolveSequenceStage(item as Extract<HackConsoleStageConfig, { id: "sequence" }>));
    else stages.push(resolveMathStage(item as Extract<HackConsoleStageConfig, { id: "math" }>));
  }
  return stages;
}

/**
 * 解析「入侵程序」配置：全部字段可缺省（内置 §16.1 默认值）；
 * 仅当 `enabled === true` 且配置了至少一个可识别的 stage 时启用（否则退回原挂载进度）。
 */
export function resolveHackConsoleConfig(raw: HackConsoleConfig | null | undefined): ResolvedHackConsoleConfig {
  const stages = resolveStages(raw?.stages);
  return {
    enabled: raw?.enabled === true && stages.length > 0,
    fileId: nonEmptyString(raw?.fileId, DEFAULT_HACK_FILE_ID),
    title: nonEmptyString(raw?.title, DEFAULT_HACK_TITLE),
    targetLabel: nonEmptyString(raw?.targetLabel, DEFAULT_HACK_TARGET_LABEL),
    successText: nonEmptyString(raw?.successText, DEFAULT_HACK_SUCCESS_TEXT),
    flag: nonEmptyString(raw?.flag, DEFAULT_HACK_FLAG),
    stages,
  };
}

// ---------- 时间辅助 ----------

export function hackStageTimeLimitMs(stage: ResolvedHackStage): number {
  return Math.max(1000, Math.round(stage.timeLimitSec * 1000));
}

/**
 * T-456 / §22.2：触屏设备上给每个关卡应用 1.5 倍有效限时（初始化、开始、重试、下一关、换题、
 * 进度条比例与显示文案全部经由该配置读取）；扣时惩罚保持不变；非触屏原样返回同一配置对象。
 */
export function applyTouchTimeLimitToHackConfig(
  config: ResolvedHackConsoleConfig,
  touch: boolean,
): ResolvedHackConsoleConfig {
  if (touch !== true) return config;
  return {
    ...config,
    stages: config.stages.map((stage) => ({
      ...stage,
      timeLimitSec: scaleTimeLimitForTouch(stage.timeLimitSec, true),
    })),
  };
}

export function hackPenaltyMs(wrongPenaltySec: number): number {
  return Math.max(0, Math.round((Number.isFinite(wrongPenaltySec) ? wrongPenaltySec : 0) * 1000));
}

export function hackSecondsLeft(timeLeftMs: number): number {
  if (!Number.isFinite(timeLeftMs) || timeLeftMs <= 0) return 0;
  return Math.ceil(timeLeftMs / 1000);
}

// ---------- 随机辅助（可注入 rng，便于测试） ----------

function randomInt(rng: () => number, maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  const raw = typeof rng === "function" ? rng() : Math.random();
  const clamped = Number.isFinite(raw) ? Math.min(0.999999, Math.max(0, raw)) : 0;
  return Math.floor(clamped * maxExclusive);
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = randomInt(rng, i + 1);
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

// ---------- 状态类型 ----------

export type HackStageId = "process" | "sequence" | "math";
export type HackIntrusionPhase = "intro" | HackStageId | "success";
export type HackFailure = "process-timeout" | "sequence-timeout" | "math-timeout";
export type HackProcessFeedback = "none" | "terminated" | "wrong";
export type HackSequencePhase = "display" | "input";
export type HackSequenceFeedback = "none" | "wrong" | "round-clear" | "correct";
export type HackMathFeedback = "none" | "wrong" | "correct";

export interface HackProcessItem {
  id: string;
  pid: number;
  name: string;
  anomaly: boolean;
  terminated: boolean;
}

export interface HackIntrusionState {
  phase: HackIntrusionPhase;
  /** 当前阶段在 config.stages 中的下标（失败/重试时保持不变）。 */
  stageIndex: number;
  /** 当前阶段全部目标已完成，等待短暂反馈后进入下一阶段（由 UI 调 advanceHackStage）。 */
  stageCleared: boolean;
  /** 当前关卡倒计时（数学关为当前题目剩余时间）。 */
  timeLeftMs: number;
  /** 重试次数（仅本地展示/重置，不写入任何存档）。 */
  attempt: number;
  failure: HackFailure | null;
  // ---- 第 1 关：进程清理 ----
  processes: HackProcessItem[];
  processFeedback: HackProcessFeedback;
  processWrongId: string | null;
  processWrongNonce: number;
  // ---- 第 2 关：恢复会话 ----
  sequenceRounds: string[][];
  sequenceRoundIndex: number;
  sequencePhase: HackSequencePhase;
  sequenceInput: string[];
  sequenceFeedback: HackSequenceFeedback;
  // ---- 第 3 关：密钥破解 ----
  mathQuestions: HackerMathQuestion[];
  mathIndex: number;
  mathInput: string;
  mathFeedback: HackMathFeedback;
}

const FAILURE_BY_STAGE: Record<HackStageId, HackFailure> = {
  process: "process-timeout",
  sequence: "sequence-timeout",
  math: "math-timeout",
};

export function isHackStageActive(phase: HackIntrusionPhase): phase is HackStageId {
  return phase === "process" || phase === "sequence" || phase === "math";
}

export function activeHackStage(
  state: HackIntrusionState,
  config: ResolvedHackConsoleConfig,
): ResolvedHackStage | null {
  if (!isHackStageActive(state.phase)) return null;
  return config.stages[state.stageIndex] ?? null;
}

// ---------- 第 1 关：进程生成 / 点击 ----------

export function generateHackProcesses(
  stage: ResolvedProcessStage,
  rng: () => number = Math.random,
): HackProcessItem[] {
  const count = Math.max(1, Math.min(stage.processCount, stage.processNames.length));
  const names = shuffle(stage.processNames, rng).slice(0, count);
  const anomalyCount = Math.max(1, Math.min(stage.anomalyCount, names.length));
  const anomalySlots = new Set(
    shuffle(
      names.map((_, index) => index),
      rng,
    ).slice(0, anomalyCount),
  );
  const usedPids = new Set<number>();
  return names.map((name, index) => {
    let pid = 1000 + randomInt(rng, 9000);
    for (let tries = 0; tries < 20 && usedPids.has(pid); tries += 1) {
      pid = 1000 + randomInt(rng, 9000);
    }
    usedPids.add(pid);
    return {
      id: `proc-${index}-${pid}`,
      pid,
      name,
      anomaly: anomalySlots.has(index),
      terminated: false,
    };
  });
}

/** 点击进程：异常 → 标记已终止（全部异常终止 → stageCleared）；正常 → 扣时（扣到 0 失败）。 */
export function clickHackProcess(
  state: HackIntrusionState,
  itemId: string,
  stage: ResolvedProcessStage,
): HackIntrusionState {
  if (state.phase !== "process" || state.failure || state.stageCleared) return state;
  const index = state.processes.findIndex((item) => item.id === itemId);
  if (index < 0) return state;
  const item = state.processes[index] as HackProcessItem;
  if (item.terminated) return state;

  if (item.anomaly) {
    const processes = state.processes.map((proc, i) => (i === index ? { ...proc, terminated: true } : proc));
    const anomalies = processes.filter((proc) => proc.anomaly);
    const allCleared = anomalies.length > 0 && anomalies.every((proc) => proc.terminated);
    return {
      ...state,
      processes,
      processFeedback: "terminated",
      processWrongId: null,
      stageCleared: allCleared,
    };
  }

  const timeLeftMs = Math.max(0, state.timeLeftMs - hackPenaltyMs(stage.wrongPenaltySec));
  const next: HackIntrusionState = {
    ...state,
    timeLeftMs,
    processFeedback: "wrong",
    processWrongId: item.id,
    processWrongNonce: state.processWrongNonce + 1,
  };
  if (timeLeftMs <= 0) {
    return { ...next, timeLeftMs: 0, failure: "process-timeout" };
  }
  return next;
}

/** 清除“误点”反馈（UI 动画结束后调用）。 */
export function clearHackProcessFeedback(state: HackIntrusionState): HackIntrusionState {
  if (state.processFeedback !== "wrong") return state;
  return { ...state, processFeedback: "none", processWrongId: null };
}

// ---------- 第 2 关：序列生成 / 回忆状态机 ----------

export function generateHackSequenceRound(
  alphabet: string,
  length: number,
  rng: () => number = Math.random,
): string[] {
  const chars = Array.from(alphabet);
  const out: string[] = [];
  for (let i = 0; i < length; i += 1) {
    out.push(chars[randomInt(rng, chars.length)] ?? "0");
  }
  return out;
}

export function generateHackSequenceRounds(
  stage: ResolvedSequenceStage,
  rng: () => number = Math.random,
): string[][] {
  const rounds: string[][] = [];
  for (let r = 0; r < stage.rounds; r += 1) {
    const length = Math.max(1, stage.startLength + r * stage.lengthIncrement);
    rounds.push(generateHackSequenceRound(stage.alphabet, length, rng));
  }
  return rounds;
}

/** 当前轮次的序列字符。 */
export function currentHackSequence(state: HackIntrusionState): string[] {
  return state.sequenceRounds[state.sequenceRoundIndex] ?? [];
}

/** 显示阶段播放完毕：进入输入阶段（清空已输入与错误提示）。 */
export function finishHackSequenceDisplay(state: HackIntrusionState): HackIntrusionState {
  if (state.phase !== "sequence" || state.failure || state.stageCleared || state.sequencePhase !== "display") {
    return state;
  }
  return { ...state, sequencePhase: "input", sequenceInput: [], sequenceFeedback: "none" };
}

/** 手动重播本轮（不换题、不重置总倒计时、不扣时）；清空已输入并回到显示阶段。 */
export function replayHackSequence(state: HackIntrusionState): HackIntrusionState {
  if (state.phase !== "sequence" || state.failure || state.stageCleared) return state;
  if (state.sequencePhase === "display") return state;
  return { ...state, sequencePhase: "display", sequenceInput: [], sequenceFeedback: "none" };
}

/**
 * 输入一个序列字符（仅输入阶段有效；不在 alphabet 内的字符忽略）：
 * 匹配 → 记录进度；整轮匹配 → 下一轮（或全部完成 → stageCleared）；
 * 不匹配 → 扣 wrongPenaltySec（扣到 0 失败）、清空输入并回到显示阶段重播本轮（不换题）。
 */
export function inputHackSequenceChar(
  state: HackIntrusionState,
  rawChar: string,
  stage: ResolvedSequenceStage,
): HackIntrusionState {
  if (state.phase !== "sequence" || state.failure || state.stageCleared) return state;
  if (state.sequencePhase !== "input") return state;
  if (typeof rawChar !== "string") return state;
  const char = rawChar.trim();
  if (char.length !== 1) return state;
  const alphabet = Array.from(stage.alphabet);
  const matched = alphabet.find((item) => item.toUpperCase() === char.toUpperCase());
  if (!matched) return state;
  const sequence = currentHackSequence(state);
  const expected = sequence[state.sequenceInput.length];
  if (expected === undefined) return state;

  if (matched.toUpperCase() !== expected.toUpperCase()) {
    const timeLeftMs = Math.max(0, state.timeLeftMs - hackPenaltyMs(stage.wrongPenaltySec));
    const next: HackIntrusionState = {
      ...state,
      timeLeftMs,
      sequenceInput: [],
      sequencePhase: "display",
      sequenceFeedback: "wrong",
    };
    if (timeLeftMs <= 0) return { ...next, timeLeftMs: 0, failure: "sequence-timeout" };
    return next;
  }

  const sequenceInput = [...state.sequenceInput, matched];
  if (sequenceInput.length < sequence.length) {
    return { ...state, sequenceInput, sequenceFeedback: "none" };
  }
  const isLastRound = state.sequenceRoundIndex + 1 >= state.sequenceRounds.length;
  if (isLastRound) {
    return { ...state, sequenceInput, sequenceFeedback: "correct", stageCleared: true };
  }
  return {
    ...state,
    sequenceRoundIndex: state.sequenceRoundIndex + 1,
    sequencePhase: "display",
    sequenceInput: [],
    sequenceFeedback: "round-clear",
  };
}

// ---------- 第 3 关：密钥破解（复用 hackerMath） ----------

export function setHackMathInput(state: HackIntrusionState, value: string): HackIntrusionState {
  if (state.phase !== "math" || state.failure || state.stageCleared || state.mathFeedback === "correct") return state;
  if (state.mathInput === value) return state;
  return {
    ...state,
    mathInput: value,
    mathFeedback: state.mathFeedback === "wrong" ? "none" : state.mathFeedback,
  };
}

/**
 * 提交当前题答案（空输入不处理）：
 * 答对 → mathFeedback="correct"（等待 advanceHackMathQuestion 进入下一题或完成本关）；
 * 答错 → 显示错误反馈并扣 wrongPenaltySec（扣到 0 即 math-timeout 失败），可继续修改重试。
 */
export function submitHackMathAnswer(state: HackIntrusionState, stage: ResolvedMathStage): HackIntrusionState {
  if (state.phase !== "math" || state.failure || state.stageCleared || state.mathFeedback === "correct") return state;
  const question = state.mathQuestions[state.mathIndex];
  if (!question) return state;
  if (state.mathInput.trim().length === 0) return state;
  if (checkMathAnswer(question, state.mathInput)) {
    return { ...state, mathFeedback: "correct", mathInput: "" };
  }
  const timeLeftMs = Math.max(0, state.timeLeftMs - hackPenaltyMs(stage.wrongPenaltySec));
  const next: HackIntrusionState = { ...state, timeLeftMs, mathFeedback: "wrong" };
  if (timeLeftMs <= 0) return { ...next, timeLeftMs: 0, failure: "math-timeout" };
  return next;
}

/**
 * 答对后的短暂反馈结束：还有下一题 → 切题并重置本题倒计时（满时间）；最后一题 → stageCleared。
 */
export function advanceHackMathQuestion(state: HackIntrusionState, stage: ResolvedMathStage): HackIntrusionState {
  if (state.phase !== "math" || state.failure || state.stageCleared || state.mathFeedback !== "correct") {
    return state;
  }
  if (state.mathIndex + 1 >= state.mathQuestions.length) {
    return { ...state, stageCleared: true };
  }
  return {
    ...state,
    mathIndex: state.mathIndex + 1,
    timeLeftMs: hackStageTimeLimitMs(stage),
    mathInput: "",
    mathFeedback: "none",
  };
}

/**
 * 换一题：扣除 wrongPenaltySec（扣到 0 即 math-timeout 失败）；不重置剩余时间；
 * 替换为同题型的新题（尽量与旧题不同）；答对反馈期间不可用。
 */
export function skipHackMathQuestion(
  state: HackIntrusionState,
  stage: ResolvedMathStage,
  rng: () => number = Math.random,
): HackIntrusionState {
  if (state.phase !== "math" || state.failure || state.stageCleared || state.mathFeedback === "correct") {
    return state;
  }
  const current = state.mathQuestions[state.mathIndex];
  if (!current) return state;
  const timeLeftMs = Math.max(0, state.timeLeftMs - hackPenaltyMs(stage.wrongPenaltySec));
  if (timeLeftMs <= 0) {
    return { ...state, timeLeftMs: 0, mathInput: "", mathFeedback: "none", failure: "math-timeout" };
  }
  let replacement = generateHackerMathQuestion(current.type, rng);
  for (let tries = 0; tries < 8 && replacement.prompt === current.prompt; tries += 1) {
    replacement = generateHackerMathQuestion(current.type, rng);
  }
  return {
    ...state,
    mathQuestions: state.mathQuestions.map((question, index) =>
      index === state.mathIndex ? replacement : question,
    ),
    timeLeftMs,
    mathInput: "",
    mathFeedback: "none",
  };
}

// ---------- 总流程状态机 ----------

function emptyStageFields() {
  return {
    processes: [] as HackProcessItem[],
    processFeedback: "none" as HackProcessFeedback,
    processWrongId: null as string | null,
    processWrongNonce: 0,
    sequenceRounds: [] as string[][],
    sequenceRoundIndex: 0,
    sequencePhase: "display" as HackSequencePhase,
    sequenceInput: [] as string[],
    sequenceFeedback: "none" as HackSequenceFeedback,
    mathQuestions: [] as HackerMathQuestion[],
    mathIndex: 0,
    mathInput: "",
    mathFeedback: "none" as HackMathFeedback,
  };
}

function beginHackStage(
  state: HackIntrusionState,
  stageIndex: number,
  config: ResolvedHackConsoleConfig,
  rng: () => number,
  attempt: number,
): HackIntrusionState {
  const stage = config.stages[stageIndex];
  if (!stage) {
    return {
      ...state,
      ...emptyStageFields(),
      phase: "success",
      stageIndex,
      stageCleared: false,
      timeLeftMs: 0,
      attempt,
      failure: null,
    };
  }
  const base: HackIntrusionState = {
    ...state,
    ...emptyStageFields(),
    phase: stage.id,
    stageIndex,
    stageCleared: false,
    timeLeftMs: hackStageTimeLimitMs(stage),
    attempt,
    failure: null,
  };
  if (stage.id === "process") {
    return { ...base, processes: generateHackProcesses(stage, rng) };
  }
  if (stage.id === "sequence") {
    return { ...base, sequenceRounds: generateHackSequenceRounds(stage, rng) };
  }
  return {
    ...base,
    mathQuestions: generateHackerMathBatch(stage.types, stage.questionCount, rng),
  };
}

/** 创建初始状态（intro 阶段，等待玩家点击【开始】）。 */
export function createHackIntrusion(config: ResolvedHackConsoleConfig): HackIntrusionState {
  const first = config.stages[0];
  return {
    phase: "intro",
    stageIndex: 0,
    stageCleared: false,
    timeLeftMs: first ? hackStageTimeLimitMs(first) : 0,
    attempt: 0,
    failure: null,
    ...emptyStageFields(),
  };
}

/** 点击【开始】：进入第一个阶段（随机生成内容并开始计时）。 */
export function startHackIntrusion(
  state: HackIntrusionState,
  config: ResolvedHackConsoleConfig,
  rng: () => number = Math.random,
): HackIntrusionState {
  if (state.phase !== "intro") return state;
  return beginHackStage(state, 0, config, rng, 0);
}

/** 倒计时推进：仅激活阶段、未失败、未完成本关时扣减；归零即失败（可重试）。 */
export function tickHackIntrusion(state: HackIntrusionState, deltaMs: number): HackIntrusionState {
  if (!isHackStageActive(state.phase) || state.failure || state.stageCleared) return state;
  // 数学题答对后的短暂“密钥正确”反馈期间冻结计时。
  if (state.phase === "math" && state.mathFeedback === "correct") return state;
  const delta = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0;
  if (delta === 0) return state;
  const timeLeftMs = Math.max(0, state.timeLeftMs - delta);
  if (timeLeftMs > 0) return { ...state, timeLeftMs };
  return {
    ...state,
    timeLeftMs: 0,
    stageCleared: false,
    failure: FAILURE_BY_STAGE[state.phase],
  };
}

/**
 * 本关完成（stageCleared）的短暂反馈结束：进入下一阶段（同一 attempt），
 * 若已是最后阶段 → phase="success"（由 UI 显示 successText 后写 flag 并衔接挂载）。
 */
export function advanceHackStage(
  state: HackIntrusionState,
  config: ResolvedHackConsoleConfig,
  rng: () => number = Math.random,
): HackIntrusionState {
  if (!state.stageCleared || state.failure) return state;
  const nextIndex = state.stageIndex + 1;
  if (nextIndex >= config.stages.length) {
    return {
      ...state,
      phase: "success",
      stageCleared: false,
      timeLeftMs: 0,
      failure: null,
      sequenceInput: [],
    };
  }
  return beginHackStage(state, nextIndex, config, rng, state.attempt);
}

/** 失败/超时后重试本关：重新随机本关内容并重置本关计时（attempt+1；不写 flag、不计 wrongAttempts）。 */
export function retryHackStage(
  state: HackIntrusionState,
  config: ResolvedHackConsoleConfig,
  rng: () => number = Math.random,
): HackIntrusionState {
  if (!state.failure) return state;
  return beginHackStage(state, state.stageIndex, config, rng, state.attempt + 1);
}

/** 当前失败界面文案取当前关卡配置的 failText；无失败返回 null。 */
export function hackFailureText(
  state: HackIntrusionState,
  config: ResolvedHackConsoleConfig,
): string | null {
  if (!state.failure) return null;
  return config.stages[state.stageIndex]?.failText ?? "连接中断。重新来一次？";
}
