import type { ChapterContent, CleanupConfig, Flags, GameFile } from "../api/types";
import { getRealSceneId, resolveActiveScene } from "./scenes";

/**
 * M2 v0.3（10.3）：章末清理倒计时纯状态机与辅助函数。
 * - 触发条件：cleanup 配置存在、flags[triggerFlag] === true、flags[flag] !== true、当前不在 2026 场景；
 * - 状态：idle → running → success（全部文件已收集）/ timeout（超时）→（重试）running；
 * - 进度条上限为 stopPercent；计时全部以时间戳计算，不依赖组件生命周期；
 * - 成功/超时写入的 flags 由本模块纯函数给出，副作用由调用方（CleanupWindow / store）执行。
 * 本模块不包含任何答案或提示文案（文案全部来自章节内容）。
 */

export type CleanupPhase = "idle" | "running" | "success" | "timeout";

export interface CleanupRoundState {
  phase: CleanupPhase;
  /** 本轮开始时间戳（ms） */
  startedAt: number;
  /** 已收集的文件 id（按收集顺序） */
  collected: string[];
}

export const IDLE_CLEANUP: CleanupRoundState = { phase: "idle", startedAt: 0, collected: [] };

/** 成功提示停留时长（毫秒）：显示 successText/stoppedText 后关闭浮窗。 */
export const CLEANUP_SUCCESS_HOLD_MS = 900;
/** 运行文案轮播间隔（毫秒）。 */
export const CLEANUP_LINE_ROTATE_MS = 1800;
/** 进度刷新间隔（毫秒）。 */
export const CLEANUP_TICK_MS = 100;

/** 清理倒计时总时长（毫秒）；非法配置按 30 秒兜底。 */
export function cleanupDurationMs(config: CleanupConfig): number {
  const sec = config.durationSec;
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0) return 30_000;
  return Math.round(sec * 1000);
}

/** 进度条停止百分比（缺省/非法按 100）。 */
export function cleanupStopPercent(config: CleanupConfig): number {
  const value = config.stopPercent;
  if (typeof value !== "number" || !Number.isFinite(value)) return 100;
  return Math.min(100, Math.max(0, value));
}

/** 超时计错次数（缺省/非法按 1）。 */
export function cleanupWrongOnTimeout(config: CleanupConfig): number {
  const value = config.wrongOnTimeout;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 1;
  return Math.floor(value);
}

/** 需收集的文件 id 列表（去重、过滤空串、保持配置顺序）。 */
export function requiredCleanupFileIds(config: CleanupConfig | null | undefined): string[] {
  if (!config || !Array.isArray(config.requiredFileIds)) return [];
  const result: string[] = [];
  for (const id of config.requiredFileIds) {
    if (typeof id === "string" && id.length > 0 && !result.includes(id)) result.push(id);
  }
  return result;
}

/** 当前是否处于允许清理倒计时的场景（即非 2026 场景；无场景的章节视为允许）。 */
export function isCleanupSceneActive(
  content: Pick<ChapterContent, "scenes" | "glitch" | "passphrase"> | null | undefined,
  flags: Flags | undefined | null,
): boolean {
  if (!content) return false;
  const scene = resolveActiveScene(content as ChapterContent, flags);
  if (!scene) return true;
  const realSceneId = getRealSceneId(content as ChapterContent);
  return realSceneId === null || scene.id !== realSceneId;
}

/**
 * 是否应开启一轮新的清理倒计时（twistSeen 已写且 filesRescued 未 true，且当前在非 2026 场景）。
 * BUG-312-03（旧通关存档）：已发线索邮件（clueEmailSent=true）的旧存档视为已完成，不再自动启动清理倒计时
 * （与黑猫 ch2-complete 口径一致）。
 */
export function canTriggerCleanup(
  content: Pick<ChapterContent, "cleanup" | "scenes" | "glitch" | "passphrase"> | null | undefined,
  flags: Flags | undefined | null,
): boolean {
  const config = content?.cleanup;
  if (!config) return false;
  const trigger = config.triggerFlag;
  const flag = config.flag;
  if (typeof trigger !== "string" || trigger.trim().length === 0) return false;
  if (typeof flag !== "string" || flag.trim().length === 0) return false;
  if (!isCleanupSceneActive(content, flags)) return false;
  if (flags?.[trigger] !== true) return false;
  if (flags?.[flag] === true) return false;
  // BUG-312-03：旧通关存档（clueEmailSent=true 且未经历清理倒计时，即 filesRescued 未 true）跳过清理
  if (flags?.clueEmailSent === true) return false;
  return true;
}

export function startCleanupRound(now: number): CleanupRoundState {
  return { phase: "running", startedAt: now, collected: [] };
}

export function isCleanupCollected(state: CleanupRoundState, fileId: string): boolean {
  return state.collected.includes(fileId);
}

export function areAllCleanupFilesCollected(config: CleanupConfig, state: CleanupRoundState): boolean {
  const required = requiredCleanupFileIds(config);
  if (required.length === 0) return false;
  return required.every((id) => state.collected.includes(id));
}

/** 收集一个文件：仅 running 阶段、requiredFileIds 内、未收集过时生效；全部收集后进入 success。 */
export function collectCleanupFile(
  state: CleanupRoundState,
  config: CleanupConfig,
  fileId: string,
): CleanupRoundState {
  if (state.phase !== "running") return state;
  if (!requiredCleanupFileIds(config).includes(fileId)) return state;
  if (state.collected.includes(fileId)) return state;
  const collected = [...state.collected, fileId];
  const done = areAllCleanupFilesCollected(config, { ...state, collected });
  return { ...state, collected, phase: done ? "success" : "running" };
}

/** 一轮拖放判定：仅清理进行中、拖到 targetIconId、且拖的是 requiredFileIds 之一时返回 "collect"。 */
export function evaluateCleanupDrop(
  config: CleanupConfig | null | undefined,
  state: CleanupRoundState,
  sourceId: string | null | undefined,
  targetId: string | null | undefined,
): "collect" | "none" {
  if (!config || !sourceId || !targetId) return "none";
  if (state.phase !== "running") return "none";
  if (targetId !== config.targetIconId) return "none";
  if (!requiredCleanupFileIds(config).includes(sourceId)) return "none";
  if (state.collected.includes(sourceId)) return "none";
  return "collect";
}

export function cleanupElapsedMs(state: CleanupRoundState, now: number): number {
  if (state.phase === "idle") return 0;
  const elapsed = now - state.startedAt;
  return Number.isFinite(elapsed) && elapsed > 0 ? elapsed : 0;
}

/** 本轮是否已超时（仅 running 阶段有效）。 */
export function isCleanupTimedOut(config: CleanupConfig, state: CleanupRoundState, now: number): boolean {
  if (state.phase !== "running") return false;
  return cleanupElapsedMs(state, now) >= cleanupDurationMs(config);
}

/** 进度百分比：running 时按 elapsed / duration 线性递增至 stopPercent；success/timeout 停在 stopPercent。 */
export function cleanupProgressPercent(config: CleanupConfig, state: CleanupRoundState, now: number): number {
  const stop = cleanupStopPercent(config);
  if (state.phase === "idle") return 0;
  if (state.phase === "success" || state.phase === "timeout") return stop;
  const duration = cleanupDurationMs(config);
  if (duration <= 0) return stop;
  const ratio = Math.min(1, cleanupElapsedMs(state, now) / duration);
  return stop * ratio;
}

/** 当前轮播的运行文案（按 elapsed 轮换；无配置返回空串）。 */
export function runningCleanupLine(config: CleanupConfig | null | undefined, elapsedMs: number): string {
  if (!config || !Array.isArray(config.runningLines)) return "";
  const lines = config.runningLines.filter((line): line is string => typeof line === "string" && line.trim().length > 0);
  if (lines.length === 0) return "";
  const index = Math.floor(Math.max(0, elapsedMs) / CLEANUP_LINE_ROTATE_MS) % lines.length;
  return lines[index] ?? "";
}

export function timeoutCleanupRound(state: CleanupRoundState): CleanupRoundState {
  if (state.phase !== "running") return state;
  return { ...state, phase: "timeout" };
}

/** 成功时写入的 flags（立即保存）：filesRescued=true、cleanupFailed=false。 */
export function cleanupSuccessFlags(config: CleanupConfig): Record<string, unknown> {
  return { [config.flag]: true, cleanupFailed: false };
}

/** 超时次数累计（flag cleanupFailed 为 true 但无计数时按 1 计）。 */
export function cleanupFailCount(flags: Flags | undefined | null): number {
  if (flags?.cleanupFailed !== true) return 0;
  const raw = flags.cleanupFailCount;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 1) return Math.min(1000, Math.floor(raw));
  return 1;
}

/** 超时时写入的 flags（立即保存）：cleanupFailed=true 并累计 cleanupFailCount。 */
export function cleanupTimeoutFlags(flagsBefore: Flags | undefined | null): Record<string, unknown> {
  return { cleanupFailed: true, cleanupFailCount: cleanupFailCount(flagsBefore) + 1 };
}

// ---------- clean.log 追加展示 ----------

/** 清理日志文件名（由内容识别；契约 10.2）。 */
export const CLEAN_LOG_NAME = "clean.log";

export function isCleanLogFile(file: Pick<GameFile, "id" | "name"> | null | undefined): boolean {
  if (!file) return false;
  if (file.id === CLEAN_LOG_NAME) return true;
  return typeof file.name === "string" && file.name.trim().toLowerCase() === CLEAN_LOG_NAME;
}

/**
 * clean.log 展示内容：flags.cleanupFailed === true 时在正文末尾追加 failCleanLogLine；
 * 多次超时按 cleanupFailCount 追加多行。不修改原文件对象/content（刷新后由 flags 重新计算）。
 */
export function buildCleanLogDisplayContent(
  file: Pick<GameFile, "id" | "name" | "content">,
  flags: Flags | undefined | null,
  config: CleanupConfig | null | undefined,
): string {
  const base = typeof file.content === "string" ? file.content : "";
  if (!isCleanLogFile(file)) return base;
  const line = config?.failCleanLogLine;
  if (typeof line !== "string" || line.trim().length === 0) return base;
  const times = cleanupFailCount(flags);
  if (times <= 0) return base;
  const normalized = base.replace(/\r\n?/g, "\n");
  const prefix = normalized.length === 0 ? "" : normalized.endsWith("\n") ? normalized : `${normalized}\n`;
  return `${prefix}${Array.from({ length: times }, () => line).join("\n")}`;
}
