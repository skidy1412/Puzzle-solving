/**
 * Express 应用装配：中间件、API 路由、/content-assets 静态素材、生产模式 SPA 托管与统一错误处理。
 */
import fs from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { createAgentChatService, type AgentChatService } from "./agent/agentChatService.js";
import { sendError } from "./http.js";
import { createAgentRouter } from "./routes/agent.js";
import { createChaptersRouter } from "./routes/chapters.js";
import { createHealthRouter } from "./routes/health.js";
import { createPlayersRouter } from "./routes/players.js";
import type { ClueMailLogService } from "./services/clueMailService.js";
import type { ContentStore } from "./services/contentService.js";
import type { MailService } from "./services/mailService.js";
import type { PlayerService } from "./services/playerService.js";

export interface AppOptions {
  contentDir: string;
  contentStore: ContentStore;
  playerService: PlayerService;
  clueMailLogService: ClueMailLogService;
  mailService: MailService;
  /** 小黑猫 NPC 在线对话服务（可选；缺省视为未配置 → /api/agent/chat 返回 503） */
  agentService?: AgentChatService;
  /** 生产模式前端构建目录（含 index.html）；不存在则为 null，仅提供 API 与素材 */
  clientDistDir?: string | null;
}

const CHAPTER_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

function createContentAssetsMiddleware(contentDir: string): RequestHandler {
  const chaptersRoot = path.resolve(contentDir, "chapters");
  const handlers = new Map<string, RequestHandler>();

  function handlerFor(chapterId: string): RequestHandler | null {
    if (!CHAPTER_ID_PATTERN.test(chapterId)) return null;
    const cached = handlers.get(chapterId);
    if (cached) return cached;
    const assetsDir = path.resolve(chaptersRoot, chapterId, "assets");
    // 防目录穿越（chapterId 已由正则限制，双重确认仍在 chapters 根目录内）
    if (!assetsDir.startsWith(chaptersRoot + path.sep)) return null;
    const handler = express.static(assetsDir, {
      index: false,
      redirect: false,
      dotfiles: "ignore",
      fallthrough: true,
    });
    handlers.set(chapterId, handler);
    return handler;
  }

  return (req: Request, res: Response, next: NextFunction) => {
    const chapterId = req.params.chapterId ?? "";
    const handler = handlerFor(chapterId);
    if (!handler) {
      sendError(res, 404, "NOT_FOUND", "素材不存在");
      return;
    }
    handler(req, res, (err?: unknown) => {
      if (err) {
        next(err);
        return;
      }
      if (res.headersSent) return;
      // 素材不存在：返回 404，不回退到 SPA index.html
      sendError(res, 404, "NOT_FOUND", "素材不存在");
    });
  };
}

function isStateRoute(req: Request): boolean {
  return req.method === "PUT" && /^\/api\/players\/[^/]+\/state\/?$/.test(req.path);
}

function isClueEmailRoute(req: Request): boolean {
  return req.method === "POST" && /^\/api\/players\/[^/]+\/clue-email\/?$/.test(req.path);
}

function isAgentChatRoute(req: Request): boolean {
  return req.method === "POST" && /^\/api\/agent\/chat\/?$/.test(req.path);
}

export function createApp(options: AppOptions): express.Express {
  const app = express();
  app.disable("x-powered-by");

  // 请求体解析：512kb 足以容纳 ≤256KB 的 state（外加 JSON 包装）
  app.use(express.json({ limit: "512kb" }));

  // ---- API ----
  app.use("/api/health", createHealthRouter());
  app.use(
    "/api/players",
    createPlayersRouter(
      options.playerService,
      options.contentStore,
      options.clueMailLogService,
      options.mailService,
    ),
  );
  app.use("/api/chapters", createChaptersRouter(options.contentStore));
  const agentService = options.agentService ?? createAgentChatService(null);
  app.use("/api/agent", createAgentRouter(agentService));
  app.use("/api", (_req, res) => {
    sendError(res, 404, "NOT_FOUND", "接口不存在");
  });

  // ---- 静态素材：/content-assets/:chapterId/* → content/chapters/<chapterId>/assets/ ----
  app.use("/content-assets/:chapterId", createContentAssetsMiddleware(options.contentDir));

  // ---- 生产模式：托管 client/dist 并做 SPA fallback ----
  const clientDistDir = options.clientDistDir ?? null;
  const indexHtmlPath = clientDistDir ? path.join(clientDistDir, "index.html") : null;
  if (clientDistDir && indexHtmlPath && fs.existsSync(indexHtmlPath)) {
    app.use(express.static(clientDistDir, { index: false }));
    app.get("*", (req, res, next) => {
      const isReservedPath = (prefix: string): boolean =>
        req.path === prefix || req.path.startsWith(`${prefix}/`);
      if (isReservedPath("/api") || isReservedPath("/content-assets")) {
        next();
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  // ---- 兜底 404 ----
  app.use((_req, res) => {
    sendError(res, 404, "NOT_FOUND", "资源不存在");
  });

  // ---- 统一错误处理中间件（不向客户端返回堆栈；不记录请求体/答案） ----
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    const errorInfo =
      typeof err === "object" && err !== null
        ? (err as { type?: unknown; status?: unknown; statusCode?: unknown; message?: unknown })
        : {};
    const type = typeof errorInfo.type === "string" ? errorInfo.type : "";

    if (type === "entity.too.large") {
      if (isStateRoute(req)) {
        sendError(res, 400, "INVALID_STATE", "state 序列化后超过 256KB 限制");
      } else if (isAgentChatRoute(req)) {
        sendError(res, 400, "INVALID_REQUEST", "请求体过大");
      } else {
        sendError(res, 413, "PAYLOAD_TOO_LARGE", "请求体过大");
      }
      return;
    }

    if (type === "entity.parse.failed" || err instanceof SyntaxError) {
      if (isStateRoute(req)) {
        sendError(res, 400, "INVALID_STATE", "请求体不是合法的 JSON 对象");
      } else if (isClueEmailRoute(req)) {
        sendError(res, 400, "INVALID_EMAIL", "邮箱格式不正确");
      } else if (isAgentChatRoute(req)) {
        sendError(res, 400, "INVALID_REQUEST", "请求体不是合法的 JSON");
      } else {
        sendError(res, 400, "INVALID_JSON", "请求体不是合法的 JSON");
      }
      return;
    }

    if (err instanceof URIError) {
      sendError(res, 400, "INVALID_REQUEST", "请求格式错误");
      return;
    }

    console.error(
      `[server] 未处理错误 (${req.method} ${req.path}):`,
      err instanceof Error ? err.message : "unknown",
    );
    sendError(res, 500, "INTERNAL_ERROR", "服务器内部错误");
  });

  return app;
}
