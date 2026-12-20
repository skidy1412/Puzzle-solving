/**
 * 白猫组件（WhiteCat）的纯播放逻辑（无 DOM 依赖，便于单测）。
 *  - 逐字打字 + 句间停顿；
 *  - 点击/键盘推进：当前句未显示完 → 立即补全；已显示完 → 直接显示下一句完整内容；
 *  - 所有函数为纯函数，不修改入参。
 */

export type WhiteCatMode = "idle" | "twist" | "replay";

export const WHITE_CAT_TYPE_MS = 55;
export const WHITE_CAT_LINE_PAUSE_MS = 750;
export const WHITE_CAT_TICK_MS = 50;

export interface WhiteCatPlaybackState {
  /** 当前句下标 */
  lineIndex: number;
  /** 当前句已显示字数 */
  charIndex: number;
  /** 当前阶段（打字中/句间停顿）已累计的等待毫秒 */
  waitMs: number;
  done: boolean;
}

export interface WhiteCatTiming {
  typeMs?: number;
  linePauseMs?: number;
}

export interface WhiteCatVisibleLines {
  /** 已经完整显示的句子 */
  completed: string[];
  /** 当前正在显示（或已完整、尚未进入下一句）的句子文本 */
  current: string;
}

/** 规范化台词：去除非字符串、统一换行、去掉空行与首尾空白。 */
export function normalizeWhiteCatLines(lines: readonly unknown[] | null | undefined): string[] {
  if (!Array.isArray(lines)) return [];
  const result: string[] = [];
  for (const line of lines) {
    if (typeof line !== "string") continue;
    const trimmed = line.replace(/\r\n?/g, "\n").trim();
    if (trimmed.length > 0) result.push(trimmed);
  }
  return result;
}

export function startPlayback(lines: readonly string[]): WhiteCatPlaybackState {
  if (!Array.isArray(lines) || lines.length === 0) {
    return { lineIndex: 0, charIndex: 0, waitMs: 0, done: true };
  }
  return { lineIndex: 0, charIndex: 0, waitMs: 0, done: false };
}

/** 推进 deltaMs 毫秒（真实时间）：逐字显示、句间停顿 LINE_PAUSE_MS，最后一句显示完即 done。 */
export function tickPlayback(
  state: WhiteCatPlaybackState,
  lines: readonly string[],
  deltaMs: number,
  timing: WhiteCatTiming = {},
): WhiteCatPlaybackState {
  if (state.done) return state;
  if (!Array.isArray(lines) || lines.length === 0) {
    return { lineIndex: 0, charIndex: 0, waitMs: 0, done: true };
  }
  const typeMs = Math.max(1, timing.typeMs ?? WHITE_CAT_TYPE_MS);
  const linePauseMs = Math.max(0, timing.linePauseMs ?? WHITE_CAT_LINE_PAUSE_MS);
  let remaining = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0;
  let lineIndex = Math.min(Math.max(0, Math.floor(state.lineIndex)), lines.length - 1);
  let charIndex = Math.max(0, Math.floor(state.charIndex));
  let waitMs = Math.max(0, Number.isFinite(state.waitMs) ? state.waitMs : 0);
  let done = false;

  // 上限保护，避免极端的 deltaMs 导致长时间循环
  for (let guard = 0; guard < 100_000; guard += 1) {
    const line = lines[lineIndex] ?? "";
    const lineLength = line.length;
    if (charIndex > lineLength) charIndex = lineLength;

    if (charIndex < lineLength) {
      // 正在逐字显示当前句
      const need = Math.max(0, typeMs - waitMs);
      if (remaining >= need) {
        remaining -= need;
        charIndex += 1;
        waitMs = 0;
        if (charIndex >= lineLength && lineIndex === lines.length - 1) {
          done = true;
          break;
        }
      } else {
        waitMs += remaining;
        remaining = 0;
        break;
      }
    } else if (lineIndex < lines.length - 1) {
      // 当前句已完整：等待句间停顿后进入下一句
      const need = Math.max(0, linePauseMs - waitMs);
      if (remaining >= need) {
        remaining -= need;
        lineIndex += 1;
        charIndex = 0;
        waitMs = 0;
      } else {
        waitMs += remaining;
        remaining = 0;
        break;
      }
    } else {
      done = true;
      break;
    }
  }

  return { lineIndex, charIndex, waitMs, done };
}

/** 计算当前已显示/正在显示的文本。 */
export function visibleWhiteCatLines(
  state: WhiteCatPlaybackState,
  lines: readonly string[],
): WhiteCatVisibleLines {
  if (!Array.isArray(lines) || lines.length === 0) return { completed: [], current: "" };
  if (state.done) {
    return {
      completed: lines.slice(0, lines.length - 1),
      current: lines[lines.length - 1] ?? "",
    };
  }
  const lineIndex = Math.min(Math.max(0, Math.floor(state.lineIndex)), lines.length - 1);
  const completed = lines.slice(0, lineIndex);
  const line = lines[lineIndex] ?? "";
  const charCount = Math.min(Math.max(0, Math.floor(state.charIndex)), line.length);
  return { completed, current: line.slice(0, charCount) };
}

/**
 * 点击/回车推进：
 *  - 当前句还没显示完：立刻补全整句（最后一句则直接结束）；
 *  - 当前句已显示完：直接显示下一句完整内容（最后一句则结束）。
 */
export function advancePlaybackByClick(
  state: WhiteCatPlaybackState,
  lines: readonly string[],
): WhiteCatPlaybackState {
  if (state.done) return state;
  if (!Array.isArray(lines) || lines.length === 0) {
    return { lineIndex: 0, charIndex: 0, waitMs: 0, done: true };
  }
  const lineIndex = Math.min(Math.max(0, Math.floor(state.lineIndex)), lines.length - 1);
  const line = lines[lineIndex] ?? "";
  const charIndex = Math.min(Math.max(0, Math.floor(state.charIndex)), line.length);
  if (charIndex < line.length) {
    return {
      lineIndex,
      charIndex: line.length,
      waitMs: 0,
      done: lineIndex === lines.length - 1,
    };
  }
  if (lineIndex >= lines.length - 1) {
    return { lineIndex, charIndex: line.length, waitMs: 0, done: true };
  }
  const nextIndex = lineIndex + 1;
  const nextLine = lines[nextIndex] ?? "";
  return {
    lineIndex: nextIndex,
    charIndex: nextLine.length,
    waitMs: 0,
    done: nextIndex === lines.length - 1,
  };
}

/** 展示用：把模式映射为姿态（twist 站起，其余坐姿）。 */
export function isWhiteCatStanding(mode: WhiteCatMode): boolean {
  return mode === "twist";
}
