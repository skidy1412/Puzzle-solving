import type { DdosConfig, Flags } from "../api/types";

/**
 * 全屏 DDoS 攻击附带的纯逻辑：攻击生效判定、倒计时配置解析、摩斯信号灯节奏。
 * 摩斯码字符串与谜题 ID 均从 content.websites[0].ddos 读取，前端不硬编码。
 */

export const DEFAULT_DDOS_TIME_LIMIT_SEC = 60;

export const MORSE_DOT_MS = 180;
export const MORSE_DASH_MS = 520;
export const MORSE_SYMBOL_GAP_MS = 160;
export const MORSE_LETTER_GAP_MS = 520;
export const MORSE_CYCLE_PAUSE_MS = 1100;

/** 攻击是否处于生效中：已触发且尚未停止。 */
export function isDdosAttackActive(flags: Flags | undefined | null): boolean {
  return flags?.ddosTriggered === true && flags.ddosStopped !== true;
}

/** 倒计时是否已归零（归零即视为一次超时：攻击加剧、重置倒计时，并计入 wrongAttempts）。 */
export function isDdosTimeoutReached(secondsLeft: number): boolean {
  return Number.isFinite(secondsLeft) && secondsLeft <= 0;
}

export interface UserActivationLike {
  isActive?: boolean;
  hasBeenActive?: boolean;
}

export interface FullscreenAttemptContext {
  /** 当前是否已有全屏元素（document.fullscreenElement） */
  fullscreenElement?: unknown;
  /** 浏览器 UserActivation 状态（navigator.userActivation；不支持时为 undefined） */
  activation?: UserActivationLike | null;
  /** 元素是否支持 requestFullscreen */
  canRequestFullscreen?: boolean;
}

/**
 * 浏览器是否正处于用户手势激活窗口：仅在 isActive === true 时允许发起全屏请求；
 * API 不可用（undefined/null）或非激活态一律视为不可用。
 */
export function isUserActivationActive(activation: UserActivationLike | null | undefined): boolean {
  return activation?.isActive === true;
}

/**
 * 是否应调用 requestFullscreen：已在全屏、不支持 API、或没有用户手势激活时直接跳过，
 * 避免刷新恢复攻击覆盖层等非手势场景被浏览器拒绝并打印 console warning。
 */
export function shouldAttemptFullscreen(context: FullscreenAttemptContext): boolean {
  if (context.fullscreenElement) return false;
  if (context.canRequestFullscreen === false) return false;
  return isUserActivationActive(context.activation);
}

export function resolveDdosTimeLimitSec(ddos: DdosConfig | undefined | null): number {
  const value = ddos?.timeLimitSec;
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return Math.max(1, Math.ceil(value));
  }
  return DEFAULT_DDOS_TIME_LIMIT_SEC;
}

export function resolveDdosMorse(ddos: DdosConfig | undefined | null): string {
  const value = ddos?.morse;
  return typeof value === "string" ? value.trim() : "";
}

export function resolveDdosPuzzleId(ddos: DdosConfig | undefined | null): string {
  const value = ddos?.puzzleId;
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : "pz-ddos-stop";
}

export interface MorseLetter {
  /** 原始字符串按空白分词后的 token 序号（用于高亮定位）。 */
  tokenIndex: number;
  /** 仅保留 "." 与 "-" 的有效字符。 */
  chars: Array<"." | "-">;
}

/** 把摩斯码字符串按空白拆成字母组，每组只保留点与划。 */
export function parseMorseLetters(morse: string): MorseLetter[] {
  const trimmed = morse.trim();
  if (!trimmed) return [];
  const letters: MorseLetter[] = [];
  trimmed.split(/\s+/).forEach((token, tokenIndex) => {
    const chars = token
      .split("")
      .filter((ch): ch is "." | "-" => ch === "." || ch === "-");
    if (chars.length > 0) letters.push({ tokenIndex, chars });
  });
  return letters;
}

export interface MorseSignalStep {
  kind: "on" | "off";
  durationMs: number;
  tokenIndex: number | null;
  charIndex: number | null;
}

/** 生成信号灯循环播放的节奏序列（短闪=点、长闪=划，字母之间停顿更长）。 */
export function buildMorseSignalSteps(morse: string): MorseSignalStep[] {
  const letters = parseMorseLetters(morse);
  const steps: MorseSignalStep[] = [];
  letters.forEach((letter, letterIndex) => {
    letter.chars.forEach((char, charIndex) => {
      steps.push({
        kind: "on",
        durationMs: char === "-" ? MORSE_DASH_MS : MORSE_DOT_MS,
        tokenIndex: letter.tokenIndex,
        charIndex,
      });
      if (charIndex < letter.chars.length - 1) {
        steps.push({ kind: "off", durationMs: MORSE_SYMBOL_GAP_MS, tokenIndex: null, charIndex: null });
      }
    });
    if (letterIndex < letters.length - 1) {
      steps.push({ kind: "off", durationMs: MORSE_LETTER_GAP_MS, tokenIndex: null, charIndex: null });
    }
  });
  return steps;
}
