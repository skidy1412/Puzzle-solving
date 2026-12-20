import type { ChapterContent, Flags, GlitchConfig } from "../api/types";

/**
 * M2（8.3.3）：故障转场纯逻辑（一次性；花屏/扫描线 → 蓝屏 → 切到 toScene）。
 */

/** 花屏/扫描线阶段时长（毫秒）。 */
export const GLITCH_NOISE_MS = 1000;
/** 蓝屏默认时长（毫秒，内容未配置 durationMs 时使用）。 */
export const GLITCH_DEFAULT_SCREEN_MS = 2600;

/**
 * 是否应触发故障转场：
 * - 配置不存在 → 否；
 * - 已触发过（flags[glitch.flag] 为 true）→ 否；
 * - 玩家已经处于 2026（on2026 或 activeScene === toScene）→ 否。
 */
export function shouldTriggerGlitch(
  glitch: GlitchConfig | null | undefined,
  flags: Flags | undefined | null,
): boolean {
  if (!glitch) return false;
  const flag = glitch.flag;
  if (typeof flag === "string" && flag.trim().length > 0 && flags?.[flag] === true) return false;
  if (flags?.on2026 === true) return false;
  const toScene = glitch.toScene;
  if (typeof toScene === "string" && toScene.trim().length > 0 && flags?.activeScene === toScene) return false;
  return true;
}

/**
 * 刷新恢复兜底：若触发故障的表格谜题已解出（solvedFlag 为 true 或已计入 solvedPuzzles），
 * 但故障尚未完成（glitch.flag 未 true 且不在目标场景），返回待播放的 glitch 配置。
 */
export function findPendingGlitch(
  content: ChapterContent | null | undefined,
  flags: Flags | undefined | null,
  solvedPuzzles?: readonly string[] | null,
): GlitchConfig | null {
  const glitch = content?.glitch;
  if (!glitch) return null;
  const host = (content?.files ?? []).find(
    (file) =>
      file.worksheet?.glitchTrigger === true &&
      (!glitch.triggerPuzzleId || file.worksheet.puzzleId === glitch.triggerPuzzleId),
  );
  const worksheet = host?.worksheet;
  if (!worksheet) return null;
  const solvedByFlag = worksheet.solvedFlag ? flags?.[worksheet.solvedFlag] === true : false;
  const solvedByList = Array.isArray(solvedPuzzles) && solvedPuzzles.includes(worksheet.puzzleId);
  if (!solvedByFlag && !solvedByList) return null;
  return shouldTriggerGlitch(glitch, flags) ? glitch : null;
}

/** 故障转场结束时写入的 flags（立即保存）：trigger flag + on2026 + activeScene=toScene。 */
export function glitchCompletionFlags(glitch: GlitchConfig): Record<string, unknown> {
  const flags: Record<string, unknown> = { on2026: true };
  const flag = glitch.flag;
  if (typeof flag === "string" && flag.trim().length > 0) flags[flag] = true;
  const toScene = glitch.toScene;
  if (typeof toScene === "string" && toScene.trim().length > 0) flags.activeScene = toScene;
  return flags;
}

export interface GlitchTimeline {
  noiseMs: number;
  screenMs: number;
  totalMs: number;
}

export function getGlitchTimeline(glitch: GlitchConfig): GlitchTimeline {
  const noiseMs = GLITCH_NOISE_MS;
  const raw = glitch.durationMs;
  const screenMs = typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? raw : GLITCH_DEFAULT_SCREEN_MS;
  return { noiseMs, screenMs, totalMs: noiseMs + screenMs };
}

/** 蓝屏文字逐行出现的时间点（毫秒，从蓝屏开始计）；保证所有行在蓝屏结束前出现。 */
export function glitchLineRevealSchedule(lineCount: number, screenMs: number): number[] {
  if (lineCount <= 0) return [];
  const step = Math.min(220, Math.max(0, screenMs / (lineCount + 1)));
  return Array.from({ length: lineCount }, (_, index) => Math.round(step * (index + 1)));
}
