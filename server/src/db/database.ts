/**
 * SQLite 初始化与访问（Node 内置 node:sqlite DatabaseSync）。
 * 数据库文件默认：server/data/game.db（自动创建目录与表；可用 DB_PATH 覆盖，便于测试）。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

/** 解析数据库文件路径：默认相对 server 包根目录（src/db 或 dist/db 的上两级） */
export function resolveDbPath(): string {
  const envPath = process.env.DB_PATH;
  if (typeof envPath === "string" && envPath.trim().length > 0) {
    return path.resolve(envPath.trim());
  }
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(moduleDir, "../../data/game.db");
}

/** 打开数据库并确保目录与表存在 */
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
      player_id TEXT PRIMARY KEY,
      sent_at TEXT NOT NULL,
      FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
    );
  `);
  return db;
}
