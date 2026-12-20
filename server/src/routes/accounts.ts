/**
 * 账号路由（契约：docs/ARCHITECTURE.md §9.1.2）。
 * - POST /api/accounts/register
 * - POST /api/accounts/login
 * 任何响应均不包含密码、哈希、盐。
 */
import { Router } from "express";
import { sendError } from "../http.js";
import type { AccountErrorCode, AccountService } from "../services/accountService.js";

const ERROR_STATUS: Record<AccountErrorCode, number> = {
  INVALID_REQUEST: 400,
  INVALID_USERNAME: 400,
  INVALID_PASSWORD: 400,
  USERNAME_TAKEN: 409,
  INVALID_CREDENTIALS: 401,
};

export function createAccountsRouter(accountService: AccountService): Router {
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

  return router;
}
