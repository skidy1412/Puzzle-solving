/**
 * 玩家与进度存档持久化。
 * 表结构：players(id, token, created_at)、saves(player_id, state_json, updated_at)。
 */
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { PlayerRecord } from "../types.js";

export interface PlayerStateResult {
  state: Record<string, unknown> | null;
  updatedAt: string;
}

export interface PlayerService {
  createPlayer(): { playerId: string; token: string };
  findById(playerId: string): PlayerRecord | null;
  getState(playerId: string): PlayerStateResult;
  saveState(playerId: string, state: Record<string, unknown>): { updatedAt: string };
  /** 轮换 token（旧 token 立即失效）；玩家不存在返回 null */
  rotateToken(playerId: string): string | null;
}

interface PlayerRow {
  id: string;
  token: string;
  created_at: string;
  [key: string]: unknown;
}

export function createPlayerService(db: DatabaseSync): PlayerService {
  const insertPlayer = db.prepare("INSERT INTO players (id, token, created_at) VALUES (?, ?, ?)");
  const selectPlayer = db.prepare("SELECT id, token, created_at FROM players WHERE id = ?");
  const updateToken = db.prepare("UPDATE players SET token = ? WHERE id = ?");
  const selectSave = db.prepare("SELECT state_json, updated_at FROM saves WHERE player_id = ?");
  // 整体覆盖写入，天然幂等：重复提交同一 state 不会产生重复行
  const upsertSave = db.prepare(`
    INSERT INTO saves (player_id, state_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(player_id) DO UPDATE SET
      state_json = excluded.state_json,
      updated_at = excluded.updated_at
  `);

  function findById(playerId: string): PlayerRecord | null {
    const row = selectPlayer.get(playerId) as PlayerRow | undefined;
    if (!row) return null;
    return { id: row.id, token: row.token, createdAt: row.created_at };
  }

  return {
    createPlayer(): { playerId: string; token: string } {
      const playerId = randomUUID();
      // 32 字节随机数 → 64 位十六进制字符串（满足 ≥32 位十六进制）
      const token = randomBytes(32).toString("hex");
      const now = new Date().toISOString();
      insertPlayer.run(playerId, token, now);
      return { playerId, token };
    },

    findById,

    getState(playerId: string): PlayerStateResult {
      const row = selectSave.get(playerId) as { state_json: string; updated_at: string } | undefined;
      if (row) {
        try {
          const parsed: unknown = JSON.parse(row.state_json);
          if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
            return { state: parsed as Record<string, unknown>, updatedAt: row.updated_at };
          }
        } catch {
          // 损坏的存档按“未存档”处理，避免阻塞玩家
        }
        return { state: null, updatedAt: row.updated_at };
      }
      const player = findById(playerId);
      // 未存档过时 state 为 null；updatedAt 返回玩家创建时间（保持 ISO 字符串类型）
      return { state: null, updatedAt: player ? player.createdAt : new Date().toISOString() };
    },

    saveState(playerId: string, state: Record<string, unknown>): { updatedAt: string } {
      const updatedAt = new Date().toISOString();
      upsertSave.run(playerId, JSON.stringify(state), updatedAt);
      return { updatedAt };
    },

    rotateToken(playerId: string): string | null {
      const token = randomBytes(32).toString("hex");
      const result = updateToken.run(token, playerId);
      return Number(result.changes) > 0 ? token : null;
    },
  };
}

/** 恒定时间比较 token，避免长度/前缀时序差异 */
export function tokensEqual(expected: string, actual: string): boolean {
  const expectedDigest = createHash("sha256").update(expected, "utf8").digest();
  const actualDigest = createHash("sha256").update(actual, "utf8").digest();
  return timingSafeEqual(expectedDigest, actualDigest);
}
