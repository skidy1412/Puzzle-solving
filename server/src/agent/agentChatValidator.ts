/**
 * POST /api/agent/chat 请求校验与 LLM 消息组装（纯函数，便于单测）。
 * 契约：docs/ARCHITECTURE.md 3.10。
 *  - message 非空字符串且 ≤ 200 字；
 *  - context 必须是对象（只提取白名单进度字段，忽略其它任何字段）；
 *  - history 可选，≤ 10 条，每条 { role: "user"|"assistant", content: 非空字符串 ≤ 500 字 }。
 */

export const MAX_AGENT_MESSAGE_LENGTH = 200;
export const MAX_AGENT_HISTORY_ITEMS = 10;
export const MAX_AGENT_HISTORY_CONTENT_LENGTH = 500;

export interface AgentChatHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export interface AgentChatRequest {
  message: string;
  context: Record<string, unknown>;
  history: AgentChatHistoryItem[];
}

export type AgentChatValidationResult =
  | { ok: true; request: AgentChatRequest }
  | { ok: false; message: string };

export type UpstreamMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 校验请求体（message / context / history 的长度与结构）。 */
export function validateAgentChatRequest(body: unknown): AgentChatValidationResult {
  if (!isPlainObject(body)) {
    return { ok: false, message: "请求体必须是 JSON 对象" };
  }

  const { message, context, history } = body;

  if (typeof message !== "string") {
    return { ok: false, message: "message 必须是非空字符串" };
  }
  const trimmedMessage = message.trim();
  if (trimmedMessage.length === 0) {
    return { ok: false, message: "message 不能为空" };
  }
  if (message.length > MAX_AGENT_MESSAGE_LENGTH || trimmedMessage.length > MAX_AGENT_MESSAGE_LENGTH) {
    return { ok: false, message: `message 长度不能超过 ${MAX_AGENT_MESSAGE_LENGTH} 字` };
  }

  if (!isPlainObject(context)) {
    return { ok: false, message: "context 必须是对象" };
  }

  const parsedHistory: AgentChatHistoryItem[] = [];
  if (history !== undefined) {
    if (!Array.isArray(history)) {
      return { ok: false, message: "history 必须是数组" };
    }
    if (history.length > MAX_AGENT_HISTORY_ITEMS) {
      return { ok: false, message: `history 最多 ${MAX_AGENT_HISTORY_ITEMS} 条` };
    }
    for (const item of history) {
      if (!isPlainObject(item)) {
        return { ok: false, message: "history 条目格式非法" };
      }
      const { role, content } = item;
      if (role !== "user" && role !== "assistant") {
        return { ok: false, message: "history.role 必须是 user 或 assistant" };
      }
      if (typeof content !== "string") {
        return { ok: false, message: "history.content 必须是字符串" };
      }
      const trimmedContent = content.trim();
      if (trimmedContent.length === 0) {
        return { ok: false, message: "history.content 不能为空" };
      }
      if (
        content.length > MAX_AGENT_HISTORY_CONTENT_LENGTH ||
        trimmedContent.length > MAX_AGENT_HISTORY_CONTENT_LENGTH
      ) {
        return { ok: false, message: `history.content 长度不能超过 ${MAX_AGENT_HISTORY_CONTENT_LENGTH} 字` };
      }
      parsedHistory.push({ role, content: trimmedContent });
    }
  }

  return {
    ok: true,
    request: { message: trimmedMessage, context, history: parsedHistory },
  };
}

function toNonNegativeInt(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

function clipString(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

/**
 * 只提取白名单进度字段并序列化为简短摘要：
 * chapterId / stage / solvedPuzzles / hintLevels / wrongAttempts / hintsUsed。
 * 请求中即使混入其它字段（如邮箱、记事本、答案）也不会转发给上游模型。
 */
export function summarizeContext(context: Record<string, unknown>): string {
  const chapterId = clipString(context.chapterId, 64);
  const stage = clipString(context.stage, 64);

  const solvedPuzzles: string[] = Array.isArray(context.solvedPuzzles)
    ? context.solvedPuzzles
        .filter((item): item is string => typeof item === "string")
        .slice(0, 32)
        .map((item) => item.trim().slice(0, 64))
        .filter((item) => item.length > 0)
    : [];

  const hintLevels: Record<string, number> = {};
  if (isPlainObject(context.hintLevels)) {
    for (const [key, value] of Object.entries(context.hintLevels).slice(0, 32)) {
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
        hintLevels[key.slice(0, 64)] = Math.floor(value);
      }
    }
  }

  return JSON.stringify({
    chapterId,
    stage,
    solvedPuzzles,
    hintLevels,
    wrongAttempts: toNonNegativeInt(context.wrongAttempts),
    hintsUsed: toNonNegativeInt(context.hintsUsed),
  });
}

export const AGENT_SYSTEM_PROMPT = [
  "你是解谜游戏《尘封的程序员旧电脑》里的常驻 NPC「小黑猫」，林工管你叫“煤球”。",
  "你的来历：你是上一任主人留下来、后来交给林工的助手程序；上一任主人是谁，你只埋线、不明说，绝不直接说出“周工”“周一”“卧底”“国安”等词。",
  "说话风格：简体中文，简短口语化（一般不超过 100 字），带一点猫的俏皮，偶尔用“喵”。",
  "必须遵守：",
  "1. 绝不直接给出任何谜题答案、密码、口令或验证字符串；玩家索要答案时，拒绝并引导他使用「给点提示」。",
  "2. 不编造游戏里不存在的线索、文件、网站或人物；不确定时让玩家自己观察或查看提示。",
  "3. 只根据下方提供的进度摘要与对话回应；不要索要或复述现实邮箱、密码等个人信息。",
  "4. 不要输出代码块、Markdown 或长篇大论。",
].join("\n");

/** 组装发给上游 chat completions 的 messages（system 人设+进度摘要 → 最近历史 → 当前玩家消息）。 */
export function buildUpstreamMessages(request: AgentChatRequest): UpstreamMessage[] {
  const systemContent = `${AGENT_SYSTEM_PROMPT}\n\n当前进度摘要（仅用于理解进度，不要逐字复述）：${summarizeContext(
    request.context,
  )}`;
  const messages: UpstreamMessage[] = [{ role: "system", content: systemContent }];
  for (const item of request.history) {
    messages.push({ role: item.role, content: item.content });
  }
  messages.push({ role: "user", content: request.message });
  return messages;
}
