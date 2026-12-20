import type { ChapterContent, Flags, GameFile, JumpPcConfig, ReturnProgramConfig } from "../api/types";
import { getRealSceneId } from "./scenes";

/**
 * M2（8.3.7）：跳转电脑 + 回程程序 + 双向往返 纯逻辑。
 * 配置全部来自 content.jumpPc（fileId / infoLines / returnProgram / reenter）。
 */

/** 回程程序的 programId 契约值。 */
export const RETURN_PROGRAM_ID = "return-exe";
/** 回程进度窗口标题（文案草案 6.7）。 */
export const RETURN_WINDOW_TITLE = "回程程序";
/** returnProgram.durationMs 缺省值（毫秒）。 */
export const DEFAULT_RETURN_DURATION_MS = 2000;
/** 从周工场景再次前往 2026 的短过渡时长（毫秒）。 */
export const REENTER_DURATION_MS = 900;

export type JumpPcAction = "info" | "return";

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * 双击 2026 场景的“跳转电脑”：
 * - 尚未获得回程程序（flags[returnProgram.flag] !== true）→ 显示说明窗口（不写 flag、不报错、不计错）；
 * - 已获得回程程序 → 等同双击回程.exe（执行回程）。
 */
export function getJumpPcAction(jumpPc: JumpPcConfig | null | undefined, flags: Flags | undefined | null): JumpPcAction {
  return canRunReturnProgram(jumpPc, flags) ? "return" : "info";
}

/** 回程程序 flag 是否已满足（严格等于 true）。 */
export function canRunReturnProgram(jumpPc: Pick<JumpPcConfig, "returnProgram"> | null | undefined, flags: Flags | undefined | null): boolean {
  const program = jumpPc?.returnProgram;
  if (!program) return false;
  const flag = trimmed(program.flag);
  return flag.length > 0 && flags?.[flag] === true;
}

/** 该文件是否为回程程序（programId === "return-exe" 或匹配 returnProgram.fileId）。 */
export function isReturnProgramFile(
  content: Pick<ChapterContent, "jumpPc"> | null | undefined,
  file: Pick<GameFile, "id" | "type" | "programId"> | null | undefined,
): boolean {
  if (!file || file.type !== "program") return false;
  const rp = content?.jumpPc?.returnProgram;
  const fileId = trimmed(rp?.fileId);
  if (fileId && file.id === fileId) return true;
  const programId = trimmed(file.programId);
  return programId === RETURN_PROGRAM_ID;
}

/** 回程进度时长（毫秒；非法/缺失时回退缺省 2000ms）。 */
export function getReturnDurationMs(program: ReturnProgramConfig | null | undefined): number {
  const raw = program?.durationMs;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return raw;
  return DEFAULT_RETURN_DURATION_MS;
}

/** 进度窗口依次显示的文案行（仅字符串项）。 */
export function getReturnProgressLines(program: ReturnProgramConfig | null | undefined): string[] {
  if (!Array.isArray(program?.progressLines)) return [];
  return program.progressLines.filter((line): line is string => typeof line === "string" && line.trim().length > 0);
}

/**
 * 进度文案逐行出现的时间点（毫秒）：第一行为 0，其余均匀分布在时长内。
 * 例：2 行 + 2000ms → [0, 1000]。
 */
export function getReturnLineSchedule(lineCount: number, durationMs: number): number[] {
  const count = Number.isFinite(lineCount) ? Math.max(0, Math.floor(lineCount)) : 0;
  if (count === 0) return [];
  const total = Number.isFinite(durationMs) && durationMs > 0 ? durationMs : 0;
  if (total === 0) return Array.from({ length: count }, () => 0);
  const step = total / count;
  return Array.from({ length: count }, (_, index) => Math.round(step * index));
}

/** 截至 elapsedMs 已显示的进度文案行数。 */
export function visibleReturnLineCount(schedule: readonly number[], elapsedMs: number): number {
  let shown = 0;
  for (const at of schedule) {
    if (elapsedMs >= at) shown += 1;
  }
  return shown;
}

/** 进度百分比（0..100 整数）。 */
export function getReturnProgressPercent(elapsedMs: number, durationMs: number): number {
  if (!(durationMs > 0)) return 100;
  const raw = Math.round((elapsedMs / durationMs) * 100);
  return Math.max(0, Math.min(100, raw));
}

/**
 * 回程完成时写入的 flags（立即保存）：
 * - flags[returnedFlag] = true；
 * - activeScene = returnProgram.toScene；
 * - on2026 与 activeScene 同步（目标场景为“现实场景”时才为 true，否则 false）。
 */
export function returnCompletionFlags(
  content: Pick<ChapterContent, "glitch" | "passphrase"> | null | undefined,
  program: ReturnProgramConfig | null | undefined,
): Record<string, unknown> {
  const flags: Record<string, unknown> = {};
  if (!program) return flags;
  const returnedFlag = trimmed(program.returnedFlag);
  if (returnedFlag) flags[returnedFlag] = true;
  const toScene = trimmed(program.toScene);
  if (toScene) flags.activeScene = toScene;
  const realSceneId = getRealSceneId(content as ChapterContent | null | undefined);
  flags.on2026 = toScene.length > 0 && realSceneId !== null && toScene === realSceneId;
  return flags;
}

/**
 * 从周工场景再次前往 2026 时写入的 flags（立即保存）：
 * - activeScene = reenter.toScene；on2026 同步为 true（目标即现实场景）；
 * - 不修改 returnedToZhou 等既有 flags。
 */
export function reenterCompletionFlags(
  content: Pick<ChapterContent, "glitch" | "passphrase"> | null | undefined,
  toScene: string,
): Record<string, unknown> {
  const target = trimmed(toScene);
  const realSceneId = getRealSceneId(content as ChapterContent | null | undefined);
  const on2026 = realSceneId !== null ? target === realSceneId : true;
  return { activeScene: target, on2026 };
}

/** 周工场景“跳转电脑”再次前往的目标场景 id（缺失返回 null）。 */
export function resolveReenterTargetScene(content: Pick<ChapterContent, "jumpPc"> | null | undefined): string | null {
  const toScene = trimmed(content?.jumpPc?.reenter?.toScene);
  return toScene.length > 0 ? toScene : null;
}

/** 周工场景“跳转电脑”再次前往的提示文本（缺失返回空字符串）。 */
export function resolveReenterText(content: Pick<ChapterContent, "jumpPc"> | null | undefined): string {
  return trimmed(content?.jumpPc?.reenter?.text);
}

/** “跳转电脑”说明窗口四行文案。 */
export function getJumpPcInfoLines(jumpPc: JumpPcConfig | null | undefined): string[] {
  if (!Array.isArray(jumpPc?.infoLines)) return [];
  return jumpPc.infoLines.filter((line): line is string => typeof line === "string");
}

/** “跳转电脑”说明窗口标题。 */
export function getJumpPcTitle(jumpPc: JumpPcConfig | null | undefined): string {
  return trimmed(jumpPc?.title) || "跳转电脑";
}

/** “跳转电脑”说明窗口关闭按钮文案。 */
export function getJumpPcCloseLabel(jumpPc: JumpPcConfig | null | undefined): string {
  return trimmed(jumpPc?.closeLabel) || "关闭";
}
