/**
 * 排行榜服务（契约：docs/ARCHITECTURE.md §9.4）。
 * 表结构：leaderboard(player_id PK, username, total_time_ms, wrong_attempts, hints_used,
 *                     achievement_score, title, chapters_json, finalized_at)。
 * 隐私：排行榜只存/只返回用户名与成绩统计，不返回 playerId/token/邮箱/密码哈希/存档原文。
 */
import type { DatabaseSync } from "node:sqlite";

export const LEADERBOARD_LIMIT = 50;

export type LeaderboardKind = "time" | "achievement" | "mistakes";

export interface PublicLeaderboardRow {
  rank: number;
  username: string;
  totalTimeMs: number;
  wrongAttempts: number;
  hintsUsed: number;
  achievementScore: number;
  title: string;
}

export interface LeaderboardRow extends PublicLeaderboardRow {
  isMe: boolean;
}

export interface LeaderboardLists<T> {
  time: T[];
  achievement: T[];
  mistakes: T[];
}

export interface LeaderboardEntryInput {
  playerId: string;
  username: string;
  totalTimeMs: number;
  wrongAttempts: number;
  hintsUsed: number;
  achievementScore: number;
  title: string;
  chaptersJson: string;
  finalizedAt: string;
}

export interface LeaderboardService {
  upsert(entry: LeaderboardEntryInput): void;
  /** 三榜 Top 50；不返回 isMe */
  getPublicLeaderboards(): LeaderboardLists<PublicLeaderboardRow>;
  /** 三榜 Top 50；按当前 playerId 标记 isMe */
  getLeaderboardsFor(viewerPlayerId: string): LeaderboardLists<LeaderboardRow>;
}

interface RawLeaderboardRow {
  player_id: string;
  username: string;
  total_time_ms: number;
  wrong_attempts: number;
  hints_used: number;
  achievement_score: number;
  title: string;
  [key: string]: unknown;
}

/**
 * 三榜排序（均按契约 9.4.2；末尾追加 player_id ASC 仅用于完全并列时的稳定排序）：
 * - time:        total_time_ms ASC, wrong_attempts ASC, hints_used ASC, finalized_at ASC
 * - achievement: achievement_score DESC, total_time_ms ASC, wrong_attempts ASC, finalized_at ASC
 * - mistakes:    wrong_attempts ASC, hints_used ASC, total_time_ms ASC, finalized_at ASC
 */
const QUERIES: Record<LeaderboardKind, string> = {
  time: `
    SELECT player_id, username, total_time_ms, wrong_attempts, hints_used, achievement_score, title
    FROM leaderboard
    ORDER BY total_time_ms ASC, wrong_attempts ASC, hints_used ASC, finalized_at ASC, player_id ASC
    LIMIT ${LEADERBOARD_LIMIT}
  `,
  achievement: `
    SELECT player_id, username, total_time_ms, wrong_attempts, hints_used, achievement_score, title
    FROM leaderboard
    ORDER BY achievement_score DESC, total_time_ms ASC, wrong_attempts ASC, finalized_at ASC, player_id ASC
    LIMIT ${LEADERBOARD_LIMIT}
  `,
  mistakes: `
    SELECT player_id, username, total_time_ms, wrong_attempts, hints_used, achievement_score, title
    FROM leaderboard
    ORDER BY wrong_attempts ASC, hints_used ASC, total_time_ms ASC, finalized_at ASC, player_id ASC
    LIMIT ${LEADERBOARD_LIMIT}
  `,
};

const KINDS: readonly LeaderboardKind[] = ["time", "achievement", "mistakes"];

export function createLeaderboardService(db: DatabaseSync): LeaderboardService {
  const upsertStmt = db.prepare(`
    INSERT INTO leaderboard (
      player_id, username, total_time_ms, wrong_attempts, hints_used,
      achievement_score, title, chapters_json, finalized_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(player_id) DO UPDATE SET
      username = excluded.username,
      total_time_ms = excluded.total_time_ms,
      wrong_attempts = excluded.wrong_attempts,
      hints_used = excluded.hints_used,
      achievement_score = excluded.achievement_score,
      title = excluded.title,
      chapters_json = excluded.chapters_json,
      finalized_at = excluded.finalized_at
  `);

  const selectStmts: Record<LeaderboardKind, ReturnType<DatabaseSync["prepare"]>> = {
    time: db.prepare(QUERIES.time),
    achievement: db.prepare(QUERIES.achievement),
    mistakes: db.prepare(QUERIES.mistakes),
  };

  function publicRow(row: RawLeaderboardRow, rank: number): PublicLeaderboardRow {
    return {
      rank,
      username: row.username,
      totalTimeMs: row.total_time_ms,
      wrongAttempts: row.wrong_attempts,
      hintsUsed: row.hints_used,
      achievementScore: row.achievement_score,
      title: row.title,
    };
  }

  function queryLists<T>(
    build: (row: RawLeaderboardRow, rank: number) => T,
  ): LeaderboardLists<T> {
    const result = {} as LeaderboardLists<T>;
    for (const kind of KINDS) {
      const rows = selectStmts[kind].all() as unknown as RawLeaderboardRow[];
      result[kind] = rows.map((row, index) => build(row, index + 1));
    }
    return result;
  }

  return {
    upsert(entry: LeaderboardEntryInput): void {
      upsertStmt.run(
        entry.playerId,
        entry.username,
        entry.totalTimeMs,
        entry.wrongAttempts,
        entry.hintsUsed,
        entry.achievementScore,
        entry.title,
        entry.chaptersJson,
        entry.finalizedAt,
      );
    },

    getPublicLeaderboards(): LeaderboardLists<PublicLeaderboardRow> {
      return queryLists((row, rank) => publicRow(row, rank));
    },

    getLeaderboardsFor(viewerPlayerId: string): LeaderboardLists<LeaderboardRow> {
      return queryLists((row, rank) => ({
        ...publicRow(row, rank),
        isMe: row.player_id === viewerPlayerId,
      }));
    },
  };
}
