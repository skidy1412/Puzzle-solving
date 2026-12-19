import { Router, type Request, type Response } from "express";
import { sendError } from "../http.js";
import { tokensEqual, type PlayerService } from "../services/playerService.js";
import { validateStatePayload } from "../services/stateValidator.js";
import type { PlayerRecord } from "../types.js";

/**
 * Bearer Token 鉴权。
 * - 缺少/格式错误的 Authorization → 401 UNAUTHORIZED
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

export function createPlayersRouter(playerService: PlayerService): Router {
  const router = Router();

  // POST /api/players
  router.post("/", (_req, res) => {
    const created = playerService.createPlayer();
    res.status(201).json(created);
  });

  // GET /api/players/:playerId/state
  router.get("/:playerId/state", (req, res) => {
    const player = authenticate(req, res, playerService);
    if (!player) return;
    res.json(playerService.getState(player.id));
  });

  // PUT /api/players/:playerId/state
  router.put("/:playerId/state", (req, res) => {
    const player = authenticate(req, res, playerService);
    if (!player) return;
    const result = validateStatePayload(req.body);
    if (!result.ok) {
      sendError(res, 400, "INVALID_STATE", result.reason);
      return;
    }
    res.json(playerService.saveState(player.id, result.state));
  });

  return router;
}
