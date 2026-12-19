/**
 * 线索邮件发送记录（防重复）持久化。
 * 表结构：clue_mail_log(player_id TEXT PRIMARY KEY, sent_at TEXT NOT NULL)。
 * 仅存玩家 id 与发送时间，不存邮箱。
 */
import type { DatabaseSync } from "node:sqlite";

export interface ClueMailLogService {
  hasSent(playerId: string): boolean;
  /** 原子占位：成功插入返回 true；已存在记录（含并发冲突）返回 false */
  tryReserve(playerId: string, sentAt?: string): boolean;
  /** 发送失败时释放占位，允许重试 */
  release(playerId: string): void;
}

export function createClueMailLogService(db: DatabaseSync): ClueMailLogService {
  const selectSent = db.prepare("SELECT 1 AS found FROM clue_mail_log WHERE player_id = ?");
  const insertIgnore = db.prepare("INSERT OR IGNORE INTO clue_mail_log (player_id, sent_at) VALUES (?, ?)");
  const deleteByPlayer = db.prepare("DELETE FROM clue_mail_log WHERE player_id = ?");

  return {
    hasSent(playerId: string): boolean {
      return selectSent.get(playerId) !== undefined;
    },

    tryReserve(playerId: string, sentAt: string = new Date().toISOString()): boolean {
      const result = insertIgnore.run(playerId, sentAt);
      return Number(result.changes) === 1;
    },

    release(playerId: string): void {
      deleteByPlayer.run(playerId);
    },
  };
}
