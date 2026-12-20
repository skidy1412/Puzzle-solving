/**
 * 小黑猫在线对话代理服务（OpenAI 兼容 chat completions，契约 3.10）。
 *  - 未配置（config === null）→ chat() 抛 AgentNotConfiguredError；
 *  - 上游非 2xx / 超时 / 网络失败 / 响应非法 → 统一抛 AgentUpstreamError（不携带上游细节）；
 *  - 不写日志、不记录 API Key 或玩家消息内容；
 *  - 12s 超时（AbortController + Promise.race，避免上游挂起阻塞请求）。
 */
import { buildUpstreamMessages, type AgentChatRequest } from "./agentChatValidator.js";
import type { LlmConfig } from "./llmConfig.js";

export class AgentNotConfiguredError extends Error {
  constructor() {
    super("LLM_NOT_CONFIGURED");
    this.name = "AgentNotConfiguredError";
  }
}

export class AgentUpstreamError extends Error {
  constructor() {
    super("LLM_FAILED");
    this.name = "AgentUpstreamError";
  }
}

export interface AgentChatService {
  /** LLM 是否已配置（LLM_API_KEY 非空） */
  isConfigured(): boolean;
  /** 生成黑猫回复；未配置抛 AgentNotConfiguredError，失败抛 AgentUpstreamError */
  chat(request: AgentChatRequest): Promise<string>;
}

export interface AgentChatServiceOptions {
  /** 可注入 fetch（测试用；默认全局 fetch） */
  fetchImpl?: typeof fetch;
  /** 上游超时毫秒数（测试可缩短；默认取 config.timeoutMs = 12s） */
  timeoutMs?: number;
}

/** 从 chat completions 响应中解析 choices[0].message.content（非法/空白返回 null）。 */
export function extractLlmReply(payload: unknown): string | null {
  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) return null;
  const choices = (payload as Record<string, unknown>).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first = choices[0];
  if (typeof first !== "object" || first === null) return null;
  const message = (first as Record<string, unknown>).message;
  if (typeof message !== "object" || message === null) return null;
  const content = (message as Record<string, unknown>).content;
  if (typeof content !== "string") return null;
  const trimmed = content.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function createAgentChatService(
  config: LlmConfig | null,
  options: AgentChatServiceOptions = {},
): AgentChatService {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? config?.timeoutMs ?? 12_000;

  return {
    isConfigured(): boolean {
      return config !== null;
    },

    async chat(request: AgentChatRequest): Promise<string> {
      if (!config) throw new AgentNotConfiguredError();

      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | null = null;

      // 内部请求：任何异常都折叠为 null（不抛出，避免超时竞速后产生未处理拒绝）
      const requestPromise = (async (): Promise<string | null> => {
        try {
          const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${config.apiKey}`,
            },
            body: JSON.stringify({
              model: config.model,
              messages: buildUpstreamMessages(request),
              temperature: 0.7,
              max_tokens: 220,
              stream: false,
            }),
            signal: controller.signal,
          });
          if (!response.ok) return null;
          let payload: unknown;
          try {
            payload = await response.json();
          } catch {
            return null;
          }
          return extractLlmReply(payload);
        } catch {
          return null;
        }
      })();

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

      try {
        const reply = await Promise.race([requestPromise, timeoutPromise]);
        if (reply === null) throw new AgentUpstreamError();
        return reply;
      } finally {
        if (timer !== null) clearTimeout(timer);
        try {
          controller.abort();
        } catch {
          // ignore
        }
      }
    },
  };
}
