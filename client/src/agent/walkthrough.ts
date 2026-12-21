/**
 * 煤球暗号「今天是周一」攻略查询（ARCHITECTURE §21.1 / §21.4）。
 * - 暗号触发：归一化（NFKC + trim）后包含“暗号/暗语”，或去除空白（含全角空格）后的 compact 文本匹配
 *   /今天是周[一二三四五六日天]/、或含“今天是周一”。不单独因“口令”二字触发（避免与第二章 2026 口令对话冲突）。
 * - 调用 POST /api/agent/walkthrough（resolveWalkthrough），只发送 chapterId / code / progress 白名单
 *   （solvedPuzzles 与 flags），不发送 notes/邮箱等任何其他数据。
 * - 成功且返回 segment：按 API 返回字段展示 title/where/answer/explanation，并调用注入的
 *   recordHintUsed() 计一次提示（每次成功返回 segment 都 +1）；complete=true 不计数。
 * - 403 INVALID_CODE / 429 RATE_LIMITED / 网络或其他错误：只回煤球口吻提示，不计数、不写任何状态、
 *   不抛错、不回落普通意图/LLM/口令。
 * - 本模块不包含任何谜题答案明文；文案只引用 API 返回的 segment 字段。
 */
import { resolveWalkthrough } from "../api/client";
import type {
  WalkthroughRequest,
  WalkthroughResponse,
  WalkthroughSegment,
} from "../api/types";
import type { AgentProgress } from "./types";

/** 暗号输入识别：归一化（并去除空白）后含“暗号/暗语”或匹配“今天是周X”。 */
export const WALKTHROUGH_CODE_PATTERN = /今天是周[一二三四五六日天]/;
export const WALKTHROUGH_CODE_WORDS: readonly string[] = ["暗号", "暗语"];

/** 煤球口吻回复（不含任何答案信息）。 */
export const WALKTHROUGH_INVALID_CODE_TEXT = "不对哦，喵。暗号不是这个……再想想？";
export const WALKTHROUGH_RATE_LIMITED_TEXT = "你问得有点急，喵。缓一小会儿再问我吧。";
export const WALKTHROUGH_ERROR_TEXT = "唔……我这边连不上了，喵。等一下再试试吧。";
export const WALKTHROUGH_COMPLETE_TEXT = "这一章的环节你都走完啦，喵。没有剩下的攻略要交给你了。";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** NFKC + trim（不抛错）。 */
export function normalizeWalkthroughInput(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let text = raw;
  try {
    text = text.normalize("NFKC");
  } catch {
    // 极旧环境不支持 normalize 时按原文本处理
  }
  return text.trim();
}

/**
 * 判断自由输入是否应视为暗号请求（§21.4）。
 * 命中后调用方必须排在第二章“沉默（周一是谁）”之后、2026 口令校验之前，并直接走攻略接口。
 */
export function isWalkthroughCodeAttempt(raw: string): boolean {
  const text = normalizeWalkthroughInput(raw);
  if (text.length === 0) return false;
  const compact = text.replace(/\s+/g, "");
  if (WALKTHROUGH_CODE_WORDS.some((word) => text.includes(word) || compact.includes(word))) return true;
  if (WALKTHROUGH_CODE_PATTERN.test(compact)) return true;
  if (compact.includes("今天是周一")) return true;
  return false;
}

/** 防御式读取 segment 字段（只接受 API 实际返回的非空内容）。 */
function readSegment(raw: unknown): WalkthroughSegment | null {
  if (!isRecord(raw)) return null;
  const title = nonEmptyString(raw.title);
  const where = nonEmptyString(raw.where);
  const answer = nonEmptyString(raw.answer);
  if (!title || !where || !answer) return null;
  const explanation = Array.isArray(raw.explanation)
    ? raw.explanation
        .map((item) => (typeof item === "string" ? item.trim() : ""))
        .filter((item) => item.length > 0)
    : [];
  const id = typeof raw.id === "string" ? raw.id : "";
  return { id, title, where, answer, explanation };
}

/** 格式化当前环节的答案与解析（煤球口吻，长句换行展示）。 */
export function formatWalkthroughSegment(segment: WalkthroughSegment): string {
  const lines: string[] = [
    "喵，这一环我给你摆出来——",
    `「${segment.title}」`,
    `该看哪：${segment.where}`,
    `答案：${segment.answer}`,
  ];
  if (segment.explanation.length > 0) {
    lines.push("为什么：");
    for (const item of segment.explanation) {
      lines.push(`· ${item}`);
    }
  }
  lines.push("这一条我记一次提示哦，喵。");
  return lines.join("\n");
}

export type WalkthroughDecisionKind = "segment" | "complete" | "invalid-code" | "rate-limited" | "error";

export interface WalkthroughDecision {
  /** true 表示已接管本次自由输入（不再走口令/规则/LLM）。 */
  handled: boolean;
  kind?: WalkthroughDecisionKind;
  messages: string[];
  /** 本次成功返回 segment 且调用了 recordHintUsed（仅用于展示/测试，不自行改存档）。 */
  hintCounted?: boolean;
}

export interface WalkthroughDeps {
  /** 默认调用 api/client.resolveWalkthrough；测试可注入替身或配合 fake fetch。 */
  resolve?: (payload: WalkthroughRequest, signal?: AbortSignal) => Promise<WalkthroughResponse>;
  /** 计入一次提示（组件传入 gameStore.recordHintUsed）。 */
  recordHintUsed?: () => boolean;
}

function errorStatus(error: unknown): number | null {
  if (isRecord(error)) {
    const status = error.status;
    if (typeof status === "number") return status;
  }
  return null;
}

function errorCode(error: unknown): string | null {
  if (isRecord(error)) {
    const code = error.code;
    if (typeof code === "string") return code;
  }
  return null;
}

/**
 * 处理自由输入中的暗号攻略请求。
 * 非暗号输入返回 { handled: false, messages: [] }，调用方继续原有流程。
 */
export async function resolveWalkthroughCode(
  rawInput: string,
  progress: AgentProgress,
  deps: WalkthroughDeps = {},
): Promise<WalkthroughDecision> {
  if (typeof rawInput !== "string" || !isWalkthroughCodeAttempt(rawInput)) {
    return { handled: false, messages: [] };
  }
  if (!progress || typeof progress !== "object") {
    return { handled: true, kind: "error", messages: [WALKTHROUGH_ERROR_TEXT] };
  }

  const request: WalkthroughRequest = {
    chapterId: progress.chapterId,
    code: rawInput,
    progress: {
      solvedPuzzles: Array.isArray(progress.solvedPuzzles) ? [...progress.solvedPuzzles] : [],
      flags: isRecord(progress.flags) ? { ...progress.flags } : {},
    },
  };

  const resolve = deps.resolve ?? resolveWalkthrough;
  let response: WalkthroughResponse;
  try {
    response = await resolve(request);
  } catch (error) {
    const status = errorStatus(error);
    const code = errorCode(error);
    if (code === "INVALID_CODE" || status === 403) {
      return { handled: true, kind: "invalid-code", messages: [WALKTHROUGH_INVALID_CODE_TEXT] };
    }
    if (code === "RATE_LIMITED" || status === 429) {
      return { handled: true, kind: "rate-limited", messages: [WALKTHROUGH_RATE_LIMITED_TEXT] };
    }
    return { handled: true, kind: "error", messages: [WALKTHROUGH_ERROR_TEXT] };
  }

  if (!isRecord(response) || response.matched !== true) {
    return { handled: true, kind: "error", messages: [WALKTHROUGH_ERROR_TEXT] };
  }
  if (response.complete === true) {
    return { handled: true, kind: "complete", messages: [WALKTHROUGH_COMPLETE_TEXT] };
  }

  const segment = readSegment(response.segment);
  if (!segment) {
    return { handled: true, kind: "error", messages: [WALKTHROUGH_ERROR_TEXT] };
  }

  let counted = false;
  if (deps.recordHintUsed) {
    try {
      counted = deps.recordHintUsed() === true;
    } catch {
      counted = false;
    }
  }
  return {
    handled: true,
    kind: "segment",
    messages: [formatWalkthroughSegment(segment)],
    hintCounted: counted,
  };
}
