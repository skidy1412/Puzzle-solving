/**
 * 第二章黑猫“沉默”机制（ARCHITECTURE §10.4 / 第二章周工的秘密 §14.8）。
 * - 仅第二章、且本会话尚未问过时：玩家自由输入规范化后（去空白/标点/符号）等于“周一是谁”
 *   → 完全不回复：不追加助手消息、不弹气泡、不进入 loading、不调用 LLM/规则/口令校验、
 *   不计 wrongAttempts、不写任何 chapter flags；
 * - 是否已问记录在 sessionStorage（key: ch2:silence-asked，resetAgentSession 清空）；
 *   sessionStorage 不可用时退回模块内内存标记；
 * - 仅首次沉默，之后再问按普通对话/提示/口令逻辑处理；
 * - 调用方必须把本判断放在口令校验之前（首次在 2026 场景问也不算错）。
 */
import { isChapter02Progress } from "./chapter02";
import type { AgentProgress } from "./types";

export const CH2_SILENCE_ASKED_STORAGE_KEY = "ch2:silence-asked";
/** 触发沉默的规范化后短语（不是谜题答案，仅为第二章剧情触发词）。 */
export const CH2_SILENCE_PHRASE = "周一是谁";

/** 常见中英文标点、空白与语气符号（NFKC 归一后去除）。 */
const STRIP_PATTERN =
  /[\s\u3000\u00a0，。、．,.；;：:？！?!…~～·—\-_'"“”‘’「」『』（）()【】\[\]《》<>〈〉{}|/\\@#$%^&*+=`]/g;

/** 规范化自由输入：NFKC（全角转半角）→ 去空白与中英文标点/符号 → 小写。 */
export function normalizeSilenceInput(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let text = raw;
  try {
    text = text.normalize("NFKC");
  } catch {
    // 极旧环境不支持 normalize 时按原文本处理
  }
  return text.replace(STRIP_PATTERN, "").toLowerCase();
}

/** 输入规范化后是否等于沉默触发词（“周一是谁”“周一是谁？”“周一 是谁？”等均命中）。 */
export function isSilencePhrase(raw: unknown): boolean {
  return normalizeSilenceInput(raw) === CH2_SILENCE_PHRASE;
}

function getSessionStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/** sessionStorage 不可用时的内存兜底（resetAgentSession 会清空）。 */
let memoryAsked = false;

export function wasCh2SilenceAsked(storage: Storage | null = getSessionStorage()): boolean {
  if (!storage) return memoryAsked;
  try {
    return storage.getItem(CH2_SILENCE_ASKED_STORAGE_KEY) !== null;
  } catch {
    return memoryAsked;
  }
}

export function markCh2SilenceAsked(storage: Storage | null = getSessionStorage()): void {
  memoryAsked = true;
  if (!storage) return;
  try {
    storage.setItem(CH2_SILENCE_ASKED_STORAGE_KEY, "1");
  } catch {
    // sessionStorage 不可用时仅依赖内存标记
  }
}

export function clearCh2SilenceAsked(storage: Storage | null = getSessionStorage()): void {
  memoryAsked = false;
  if (!storage) return;
  try {
    storage.removeItem(CH2_SILENCE_ASKED_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export interface SilenceStoreDeps {
  wasAsked: () => boolean;
  markAsked: () => void;
}

/** 默认依赖：sessionStorage（不可用时内存兜底）。 */
export const silenceSessionDeps: SilenceStoreDeps = {
  wasAsked: () => wasCh2SilenceAsked(),
  markAsked: () => markCh2SilenceAsked(),
};

export interface SilenceDecision {
  /**
   * true 表示本次自由输入应完全沉默：调用方不追加助手消息、不弹气泡、不进入“正在输入”、
   * 不调用 LLM/规则/口令校验、不写 flag、不计错，只记录“已问过”。
   */
  silent: boolean;
}

/**
 * 判断本次自由输入是否触发第二章黑猫沉默（仅首次）。
 * 返回 { silent: true } 时已把“已问”写入会话存储（副作用仅为会话级去重，不触碰玩家存档）。
 */
export function resolveSilenceFreeInput(
  rawInput: string,
  progress: AgentProgress,
  deps: SilenceStoreDeps = silenceSessionDeps,
): SilenceDecision {
  if (!progress || !isChapter02Progress(progress)) return { silent: false };
  if (!isSilencePhrase(rawInput)) return { silent: false };
  let asked = false;
  try {
    asked = deps.wasAsked() === true;
  } catch {
    asked = false;
  }
  if (asked) return { silent: false };
  try {
    deps.markAsked();
  } catch {
    // 记录失败也保持沉默（不回复）
  }
  return { silent: true };
}
