import { Router, type Request, type Response } from "express";
import { AgentNotConfiguredError, type AgentChatService } from "../agent/agentChatService.js";
import { validateAgentChatRequest } from "../agent/agentChatValidator.js";
import { sendError } from "../http.js";

/**
 * POST /api/agent/chat（契约 3.10）：
 *  - 未配置 LLM_API_KEY → 503 LLM_NOT_CONFIGURED
 *  - 请求体非法/超长 → 400 INVALID_REQUEST
 *  - 成功 → 200 { reply, source: "llm" }
 *  - 上游失败/超时/响应非法 → 502 LLM_FAILED
 * 不需要玩家鉴权（纯对话代理，不读写玩家存档）；不记录玩家消息或密钥。
 */

const NOT_CONFIGURED_MESSAGE = "小黑猫的在线对话尚未配置，请使用本地规则";
const FAILED_MESSAGE = "小黑猫暂时走神了，请稍后再试";

async function handleChat(service: AgentChatService, req: Request, res: Response): Promise<void> {
  try {
    if (!service.isConfigured()) {
      sendError(res, 503, "LLM_NOT_CONFIGURED", NOT_CONFIGURED_MESSAGE);
      return;
    }
    const parsed = validateAgentChatRequest(req.body);
    if (!parsed.ok) {
      sendError(res, 400, "INVALID_REQUEST", parsed.message);
      return;
    }
    const reply = await service.chat(parsed.request);
    res.status(200).json({ reply, source: "llm" });
  } catch (error) {
    if (error instanceof AgentNotConfiguredError) {
      sendError(res, 503, "LLM_NOT_CONFIGURED", NOT_CONFIGURED_MESSAGE);
      return;
    }
    // 上游失败/超时/响应非法：不泄露 API Key、上游响应细节或玩家消息
    if (!res.headersSent) {
      sendError(res, 502, "LLM_FAILED", FAILED_MESSAGE);
    }
  }
}

export function createAgentRouter(agentService: AgentChatService): Router {
  const router = Router();
  router.post("/chat", (req, res) => {
    void handleChat(agentService, req, res);
  });
  return router;
}
