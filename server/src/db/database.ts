/**
 * SQLite 初始化与访问（Node 内置 node:sqlite DatabaseSync）。
 * 数据库文件默认：server/data/game.db（自动创建目录与表；可用 DB_PATH 覆盖，便于测试）。
 *
 * M2（2026-12-20）：clue_mail_log 主键由 (player_id) 迁移为 (player_id, chapter_id)，
 * 旧库启动时自动迁移（旧记录映射到 chapter-01），迁移幂等且不丢数据。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

/** 旧版 clue_mail_log 记录迁移后归属的章节 */
export const LEGACY_CLUE_MAIL_CHAPTER_ID = "chapter-01";

/** 解析数据库文件路径：默认相对 server 包根目录（src/db 或 dist/db 的上两级） */
export function resolveDbPath(): string {
  const envPath = process.env.DB_PATH;
  if (typeof envPath === "string" && envPath.trim().length > 0) {
    return path.resolve(envPath.trim());
  }
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(moduleDir, "../../data/game.db");
}

interface TableInfoRow {
  cid?: unknown;
  name?: unknown;
  pk?: unknown;
  [key: string]: unknown;
}

function isCurrentClueMailLogSchema(columns: TableInfoRow[]): boolean {
  const names = columns.map((column) => (typeof column.name === "string" ? column.name : ""));
  if (names.length !== 3) return false;
  if (!names.includes("player_id") || !names.includes("chapter_id") || !names.includes("sent_at")) {
    return false;
  }
  const pkColumns = columns
    .filter((column) => typeof column.pk === "number" && column.pk > 0)
    .sort((a, b) => Number(a.pk) - Number(b.pk))
    .map((column) => String(column.name));
  return pkColumns.length === 2 && pkColumns[0] === "player_id" && pkColumns[1] === "chapter_id";
}

/**
 * 确保 clue_mail_log 为 (player_id, chapter_id) 复合主键结构。
 * - 已是新结构：直接返回（幂等）。
 * - 旧结构（仅 player_id/sent_at）：在事务中重建表，保留全部旧记录并映射 chapter_id='chapter-01'，
 *   随后删除旧表并把新表重命名为 clue_mail_log；失败时回滚，旧数据不受影响。
 */
function migrateClueMailLog(db: DatabaseSync): void {
  const columns = db.prepare("PRAGMA table_info(clue_mail_log)").all() as unknown as TableInfoRow[];
  if (columns.length === 0 || isCurrentClueMailLogSchema(columns)) return;

  const hasChapterId = columns.some((column) => column.name === "chapter_id");
  const chapterExpr = hasChapterId
    ? `COALESCE(NULLIF(TRIM(CAST(chapter_id AS TEXT)), ''), '${LEGACY_CLUE_MAIL_CHAPTER_ID}')`
    : `'${LEGACY_CLUE_MAIL_CHAPTER_ID}'`;

  // 迁移期间关闭外键检查（避免旧表中潜在孤儿行导致数据丢失；新表仍保留外键定义）
  db.exec("PRAGMA foreign_keys = OFF;");
  db.exec("BEGIN IMMEDIATE;");
  try {
    db.exec("DROP TABLE IF EXISTS clue_mail_log_migrating;");
    db.exec(`
      CREATE TABLE clue_mail_log_migrating (
        player_id TEXT NOT NULL,
        chapter_id TEXT NOT NULL,
        sent_at TEXT NOT NULL,
        PRIMARY KEY (player_id, chapter_id),
        FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
      );
    `);
    db.exec(`
      INSERT OR IGNORE INTO clue_mail_log_migrating (player_id, chapter_id, sent_at)
      SELECT player_id, ${chapterExpr}, sent_at FROM clue_mail_log;
    `);
    db.exec("DROP TABLE clue_mail_log;");
    db.exec("ALTER TABLE clue_mail_log_migrating RENAME TO clue_mail_log;");
    db.exec("COMMIT;");
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // 忽略回滚异常，抛出原始错误
    }
    throw error;
  } finally {
    db.exec("PRAGMA foreign_keys = ON;");
  }
}

/**
 * 确保 accounts 表存在 email / email_lower 两列（§23.1）。
 * 旧库通过 PRAGMA table_info 检查缺列后幂等 ALTER TABLE 补齐；旧账号 email 为 NULL 保持兼容。
 */
function migrateAccountsEmailColumns(db: DatabaseSync): void {
  const columns = db.prepare("PRAGMA table_info(accounts)").all() as unknown as TableInfoRow[];
  if (columns.length === 0) return;
  const names = new Set(
    columns.map((column) => (typeof column.name === "string" ? column.name : "")),
  );
  if (!names.has("email")) {
    db.exec("ALTER TABLE accounts ADD COLUMN email TEXT;");
  }
  if (!names.has("email_lower")) {
    db.exec("ALTER TABLE accounts ADD COLUMN email_lower TEXT;");
  }
}

/** 打开数据库并确保目录与表存在（含 clue_mail_log 结构迁移、accounts 邮箱列迁移） */
export function openDatabase(dbPath: string = resolveDbPath()): DatabaseSync {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS players (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS saves (
      player_id TEXT PRIMARY KEY,
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS clue_mail_log (
      player_id TEXT NOT NULL,
      chapter_id TEXT NOT NULL,
      sent_at TEXT NOT NULL,
      PRIMARY KEY (player_id, chapter_id),
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
    );

    -- M3：账号（用户名 + scrypt 密码哈希；旧匿名玩家无 accounts 行，保持兼容）
    -- §23：email / email_lower 可空（旧库由 migrateAccountsEmailColumns 幂等补列）
    CREATE TABLE IF NOT EXISTS accounts (
      player_id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      username_lower TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      created_at TEXT NOT NULL,
      email TEXT,
      email_lower TEXT,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
    );

    -- §23：密码重置验证码（每账号至多一条；仅存随机盐 + SHA-256 哈希，不存明文）
    CREATE TABLE IF NOT EXISTS password_reset_codes (
      username_lower TEXT PRIMARY KEY,
      code_salt TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    -- M3：通关排行榜（每玩家一行，重复提交覆盖更新）
    CREATE TABLE IF NOT EXISTS leaderboard (
      player_id TEXT PRIMARY KEY,
      username TEXT NOT NULL,
      total_time_ms INTEGER NOT NULL,
      wrong_attempts INTEGER NOT NULL,
      hints_used INTEGER NOT NULL,
      achievement_score INTEGER NOT NULL,
      title TEXT NOT NULL,
      chapters_json TEXT NOT NULL DEFAULT '[]',
      finalized_at TEXT NOT NULL,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
    );
  `);
  migrateClueMailLog(db);
  migrateAccountsEmailColumns(db);
  return db;
}
