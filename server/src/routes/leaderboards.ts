/**
 * 公开排行榜路由（契约：docs/ARCHITECTURE.md §9.4.2）。
 * - GET /api/leaderboards → 200 { leaderboards: { time, achievement, mistakes } }
 * 各榜 Top 50；不返回 isMe/playerId/token/邮箱。
 */
import { Router } from "express";
import type { LeaderboardService } from "../services/leaderboardService.js";

export function createLeaderboardsRouter(leaderboardService: LeaderboardService): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    res.json({ leaderboards: leaderboardService.getPublicLeaderboards() });
  });

  return router;
}
