/**
 * 可选 LLM 后端代理调用（POST /api/agent/chat，契约 3.10）。
 * 规则：
 *  - 只发送最小上下文（context 字段白名单）与本会话最近几条对话；
 *  - 文本中的邮箱样式内容会被隐藏，绝不外传现实邮箱；
 *  - 503 / 502 / 网络失败 / 超时 / 非法响应一律返回 null（静默降级到本地规则），不抛错、不写 console。
 */
import { buildLlmContext } from "./progress";
import type { AgentChatPayload, AgentProgress, ChatTurn } from "./types";

export const AGENT_CHAT_ENDPOINT = "/api/agent/chat";
export const AGENT_LLM_TIMEOUT_MS = 13_000;
export const AGENT_HISTORY_LIMIT = 6;
export const AGENT_HISTORY_ITEM_MAX = 500;
export const AGENT_MESSAGE_MAX = 200;

const EMAIL_PATTERN = /[^\s@]+@[^\s@]+\.[^\s@]+/g;

/** 截断并隐藏邮箱样式文本（防御性：避免玩家在自由输入里贴出现实邮箱被外发）。 */
export function sanitizeOutgoingText(raw: string, maxLength: number): string {
  const withoutEmail = raw.replace(EMAIL_PATTERN, "（邮箱已隐藏）");
  const trimmed = withoutEmail.trim();
  if (trimmed.length <= maxLength) return trimmed;
  return trimmed.slice(0, maxLength);
}

/**
 * 组装请求体：context 仅含契约允许的 6 个非敏感字段（由 buildLlmContext 白名单构造），
 * history 仅取最近 6 条对话、每条 ≤500 字；message ≤200 字。
 */
export function buildAgentChatPayload(
  message: string,
  progress: AgentProgress,
  history: ChatTurn[],
): AgentChatPayload | null {
  const safeMessage = sanitizeOutgoingText(message, AGENT_MESSAGE_MAX);
  if (safeMessage.length === 0) return null;
  const safeHistory: ChatTurn[] = history
    .slice(-AGENT_HISTORY_LIMIT)
    .map((turn) => ({
      role: turn.role,
      content: sanitizeOutgoingText(turn.content, AGENT_HISTORY_ITEM_MAX),
    }))
    .filter((turn) => (turn.role === "user" || turn.role === "assistant") && turn.content.length > 0);
  return {
    message: safeMessage,
    context: buildLlmContext(progress),
    history: safeHistory,
  };
}

/**
 * 请求在线回复；任何失败都返回 null（调用方静默使用本地规则回复）。
 * @param fetchImpl 可注入 fetch（测试用）
 * @param timeoutMs 超时时间（默认 13s，略大于后端 12s 上游超时）
 */
export async function requestAgentLlmReply(
  payload: AgentChatPayload,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = AGENT_LLM_TIMEOUT_MS,
): Promise<string | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const timeoutPromise = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      try {
        controller.abort();
      } catch {
        // ignore
      }
      resolve(null);
    }, timeoutMs);
  });

  const requestPromise = (async (): Promise<string | null> => {
    try {
      const response = await fetchImpl(AGENT_CHAT_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      if (!response.ok) return null;
      let data: unknown;
      try {
        data = await response.json();
      } catch {
        return null;
      }
      if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
      const reply = (data as Record<string, unknown>).reply;
      if (typeof reply !== "string") return null;
      const trimmed = reply.trim();
      return trimmed.length > 0 ? trimmed : null;
    } catch {
      return null;
    }
  })();

  try {
    return await Promise.race([requestPromise, timeoutPromise]);
  } catch {
    return null;
  } finally {
    if (timer !== null) clearTimeout(timer);
    try {
      controller.abort();
    } catch {
      // ignore
    }
  }
}
