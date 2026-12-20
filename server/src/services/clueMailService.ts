/**
 * 线索邮件发送记录（防重复）持久化。
 * 表结构：clue_mail_log(player_id TEXT, chapter_id TEXT, sent_at TEXT NOT NULL,
 *                       PRIMARY KEY(player_id, chapter_id))。
 * 仅存玩家 id、章节 id 与发送时间，不存邮箱。
 * 每玩家每章最多成功发送一次（M2：按 chapter_id 维度）。
 */
import type { DatabaseSync } from "node:sqlite";

export interface ClueMailLogService {
  hasSent(playerId: string, chapterId: string): boolean;
  /** 原子占位：成功插入返回 true；该玩家该章节已存在记录（含并发冲突）返回 false */
  tryReserve(playerId: string, chapterId: string, sentAt?: string): boolean;
  /** 发送失败时释放该玩家该章节的占位，允许重试 */
  release(playerId: string, chapterId: string): void;
}

export function createClueMailLogService(db: DatabaseSync): ClueMailLogService {
  const selectSent = db.prepare(
    "SELECT 1 AS found FROM clue_mail_log WHERE player_id = ? AND chapter_id = ?",
  );
  const insertIgnore = db.prepare(
    "INSERT OR IGNORE INTO clue_mail_log (player_id, chapter_id, sent_at) VALUES (?, ?, ?)",
  );
  const deleteByPlayerChapter = db.prepare(
    "DELETE FROM clue_mail_log WHERE player_id = ? AND chapter_id = ?",
  );

  return {
    hasSent(playerId: string, chapterId: string): boolean {
      return selectSent.get(playerId, chapterId) !== undefined;
    },

    tryReserve(
      playerId: string,
      chapterId: string,
      sentAt: string = new Date().toISOString(),
    ): boolean {
      const result = insertIgnore.run(playerId, chapterId, sentAt);
      return Number(result.changes) === 1;
    },

    release(playerId: string, chapterId: string): void {
      deleteByPlayerChapter.run(playerId, chapterId);
    },
  };
}
