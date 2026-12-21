/**
 * 账号路由（契约：docs/ARCHITECTURE.md §9.1.2、§23.2）。
 * - POST /api/accounts/register
 * - POST /api/accounts/login
 * - POST /api/accounts/password-reset/request
 * - POST /api/accounts/password-reset/confirm
 * - GET  /api/accounts/:playerId/email（Bearer 鉴权）
 * - PUT  /api/accounts/:playerId/email（Bearer 鉴权）
 * 任何响应均不包含密码、哈希、盐、验证码明文；日志不打印邮箱/验证码。
 */
import { Router, type Request, type Response } from "express";
import { sendError } from "../http.js";
import type { AccountErrorCode, AccountService } from "../services/accountService.js";
import type { PasswordResetService } from "../services/passwordResetService.js";
import { tokensEqual, type PlayerService } from "../services/playerService.js";
import type { PlayerRecord } from "../types.js";

const ERROR_STATUS: Record<AccountErrorCode, number> = {
  INVALID_REQUEST: 400,
  INVALID_USERNAME: 400,
  INVALID_PASSWORD: 400,
  INVALID_EMAIL: 400,
  USERNAME_TAKEN: 409,
  INVALID_CREDENTIALS: 401,
};

/**
 * Bearer Token 鉴权（语义同 routes/players.ts）：
 * - 缺少/格式错误 Authorization → 401 UNAUTHORIZED
 * - 玩家不存在 → 404 PLAYER_NOT_FOUND
 * - token 不匹配 → 401 UNAUTHORIZED
 */
function authenticate(req: Request, res: Response, playerService: PlayerService): PlayerRecord | null {
  const header = req.header("authorization");
  const match = typeof header === "string" ? /^Bearer\s+(\S+)$/i.exec(header.trim()) : null;
  if (!match) {
    sendError(res, 401, "UNAUTHORIZED", "缺少或无效的身份凭证");
    return null;
  }
  const playerId = req.params.playerId ?? "";
  const player = playerService.findById(playerId);
  if (!player) {
    sendError(res, 404, "PLAYER_NOT_FOUND", "玩家不存在");
    return null;
  }
  if (!tokensEqual(player.token, match[1])) {
    sendError(res, 401, "UNAUTHORIZED", "身份凭证无效");
    return null;
  }
  return player;
}

export function createAccountsRouter(
  accountService: AccountService,
  playerService: PlayerService,
  passwordResetService?: PasswordResetService,
): Router {
  const router = Router();

  // POST /api/accounts/register → 201 { playerId, token, username }
  router.post("/register", (req, res) => {
    const result = accountService.register(req.body);
    if (!result.ok) {
      sendError(res, ERROR_STATUS[result.code], result.code, result.message);
      return;
    }
    res.status(201).json(result.session);
  });

  // POST /api/accounts/login → 200 { playerId, token, username }
  router.post("/login", (req, res) => {
    const result = accountService.login(req.body);
    if (!result.ok) {
      sendError(res, ERROR_STATUS[result.code], result.code, result.message);
      return;
    }
    res.status(200).json(result.session);
  });

  if (passwordResetService) {
    // POST /api/accounts/password-reset/request → 200 { ok: true, message }（通用文案）
    router.post("/password-reset/request", (req, res, next) => {
      passwordResetService
        .requestReset(req.body)
        .then((result) => {
          if (!result.ok) {
            sendError(res, result.status, result.code, result.message);
            return;
          }
          res.status(200).json({ ok: true, message: result.message });
        })
        .catch(next);
    });

    // POST /api/accounts/password-reset/confirm → 200 { playerId, token, username }
    router.post("/password-reset/confirm", (req, res) => {
      const result = passwordResetService.confirmReset(req.body);
      if (!result.ok) {
        sendError(res, result.status, result.code, result.message);
        return;
      }
      res.status(200).json(result.session);
    });
  }

  // GET /api/accounts/:playerId/email（仅本人 Bearer）→ 200 { username, email: string | null }
  router.get("/:playerId/email", (req, res) => {
    const player = authenticate(req, res, playerService);
    if (!player) return;
    const info = accountService.getEmail(player.id);
    if (!info) {
      sendError(res, 404, "ACCOUNT_NOT_FOUND", "账号不存在");
      return;
    }
    res.status(200).json(info);
  });

  // PUT /api/accounts/:playerId/email（仅本人 Bearer）→ 200 { ok: true, email }
  router.put("/:playerId/email", (req, res) => {
    const player = authenticate(req, res, playerService);
    if (!player) return;
    const result = accountService.updateEmail(player.id, req.body);
    if (result === null) {
      sendError(res, 404, "ACCOUNT_NOT_FOUND", "账号不存在");
      return;
    }
    if (!result.ok) {
      sendError(res, 400, result.code, result.message);
      return;
    }
    res.status(200).json({ ok: true, email: result.email });
  });

  return router;
}
