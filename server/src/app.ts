/**
 * Express 应用装配：中间件、API 路由、/content-assets 静态素材、生产模式 SPA 托管与统一错误处理。
 */
import fs from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { createAgentChatService, type AgentChatService } from "./agent/agentChatService.js";
import { sendError } from "./http.js";
import {
  createRateLimitMiddleware,
  createRateLimiter,
  RateLimitExceededError,
  type RateLimitOptions,
} from "./middleware/rateLimit.js";
import { createAccountsRouter } from "./routes/accounts.js";
import { createAgentRouter } from "./routes/agent.js";
import { createChaptersRouter } from "./routes/chapters.js";
import { createHealthRouter } from "./routes/health.js";
import { createLeaderboardsRouter } from "./routes/leaderboards.js";
import { createPlayersRouter } from "./routes/players.js";
import type { AccountService } from "./services/accountService.js";
import type { ClueMailLogService } from "./services/clueMailService.js";
import type { ContentStore } from "./services/contentService.js";
import type { LeaderboardService } from "./services/leaderboardService.js";
import type { MailService } from "./services/mailService.js";
import type { PasswordResetService } from "./services/passwordResetService.js";
import type { PlayerService } from "./services/playerService.js";
import type { SettlementService } from "./services/settlementService.js";

export interface AppOptions {
  contentDir: string;
  contentStore: ContentStore;
  playerService: PlayerService;
  clueMailLogService: ClueMailLogService;
  mailService: MailService;
  /** M3 账号服务（可选：缺省时不挂载 /api/accounts，便于既有测试零改动） */
  accountService?: AccountService;
  /** §23 邮箱验证码找回密码服务（可选：缺省时不挂载密码重置接口） */
  passwordResetService?: PasswordResetService;
  /** M3 排行榜服务（可选：缺省时不挂载 /api/leaderboards） */
  leaderboardService?: LeaderboardService;
  /** M3 结算服务（可选：缺省时不挂载 POST /api/players/:playerId/settlement） */
  settlementService?: SettlementService;
  /** 小黑猫 NPC 在线对话服务（可选；缺省视为未配置 → /api/agent/chat 返回 503） */
  agentService?: AgentChatService;
  /** 生产模式前端构建目录（含 index.html）；不存在则为 null，仅提供 API 与素材 */
  clientDistDir?: string | null;
  /**
   * 应用级 IP 限流配置（可选；缺省为默认规则开启、不信任 X-Forwarded-For）。
   * 可通过 disabled / rules / now / trustProxy / limiter 注入（测试用）。
   */
  rateLimit?: RateLimitOptions;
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

function isAgentWalkthroughRoute(req: Request): boolean {
  return req.method === "POST" && /^\/api\/agent\/walkthrough\/?$/.test(req.path);
}

function isAccountRoute(req: Request): boolean {
  if (
    req.method === "POST" &&
    /^\/api\/accounts\/(register|login|password-reset\/request|password-reset\/confirm)\/?$/.test(
      req.path,
    )
  ) {
    return true;
  }
  return (req.method === "PUT" || req.method === "GET") && /^\/api\/accounts\/[^/]+\/email\/?$/.test(req.path);
}

function isSettlementRoute(req: Request): boolean {
  return req.method === "POST" && /^\/api\/players\/[^/]+\/settlement\/?$/.test(req.path);
}

export function createApp(options: AppOptions): express.Express {
  const app = express();
  app.disable("x-powered-by");

  // 应用级 IP 限流：仅对受限 POST 路由生效，挂在请求体解析与所有路由之前，
  // 被限流的请求不进入业务逻辑。TRUST_PROXY=1 时信任 1 跳反向代理的 X-Forwarded-For。
  const rateLimitOptions = options.rateLimit ?? {};
  if (rateLimitOptions.trustProxy === true) {
    app.set("trust proxy", 1);
  }
  const rateLimiter = rateLimitOptions.limiter ?? createRateLimiter(rateLimitOptions);
  app.use(
    createRateLimitMiddleware(rateLimiter, {
      enabled: rateLimitOptions.disabled !== true,
      onLimit: rateLimitOptions.onLimit,
    }),
  );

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
      options.settlementService,
    ),
  );
  if (options.accountService) {
    app.use(
      "/api/accounts",
      createAccountsRouter(
        options.accountService,
        options.playerService,
        options.passwordResetService,
      ),
    );
  }
  if (options.leaderboardService) {
    app.use("/api/leaderboards", createLeaderboardsRouter(options.leaderboardService));
  }
  app.use("/api/chapters", createChaptersRouter(options.contentStore));
  const agentService = options.agentService ?? createAgentChatService(null);
  app.use("/api/agent", createAgentRouter(agentService, options.contentStore));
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
    if (err instanceof RateLimitExceededError) {
      // 限流中间件已设置 Retry-After 与 RateLimit-* 头
      sendError(res, 429, err.code, err.message);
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
      } else if (isAgentChatRoute(req) || isAgentWalkthroughRoute(req)) {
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
      } else if (isAgentChatRoute(req) || isAgentWalkthroughRoute(req)) {
        sendError(res, 400, "INVALID_REQUEST", "请求体不是合法的 JSON");
      } else if (isAccountRoute(req) || isSettlementRoute(req)) {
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
