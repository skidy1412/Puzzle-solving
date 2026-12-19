import type { DatabaseContent, DbTable } from "../api/types";
import { formatAsciiTable } from "./format";

/**
 * 纯前端 MySQL 只读查询模拟（不执行任何真实 SQL / 不访问网络 / 不修改数据）。
 * 数据来自章节内容 data.database。
 */

export type SqlOutcomeKind = "ok" | "error" | "exit" | "help" | "empty";

export interface SqlOutcome {
  kind: SqlOutcomeKind;
  output: string[];
  /** 仅当 USE 成功时返回新的当前库；未变更时为 undefined。 */
  nextDb?: string | null;
}

export const MYSQL_WELCOME_BANNER = [
  "Welcome to the MySQL monitor.  Server version: 4.0.16",
  "Your MySQL connection id is 7",
  "",
  "Type 'help' for help.",
  "",
].join("\n");

export const MYSQL_HELP_LINES: string[] = [
  "可用命令（只读账号，关键字不区分大小写，语句末尾分号可省略）：",
  "  SHOW DATABASES;",
  "  USE <数据库名>;",
  "  SHOW TABLES;",
  "  DESCRIBE <表名>;   （或 DESC <表名>;）",
  "  SELECT * FROM <表名>;",
  "  SELECT 列1, 列2 FROM <表名>;",
  "  exit / quit        退出 MySQL",
  "  help               显示本帮助",
];

const WRITE_COMMANDS = [
  "INSERT",
  "UPDATE",
  "DELETE",
  "DROP",
  "ALTER",
  "CREATE",
  "TRUNCATE",
  "REPLACE",
  "GRANT",
  "REVOKE",
  "RENAME",
];

function syntaxError(near: string): SqlOutcome {
  const snippet = near.length > 40 ? near.slice(0, 40) + "..." : near;
  return {
    kind: "error",
    output: [
      `ERROR 1064 (42000): You have an error in your SQL syntax; check the manual that corresponds to your MySQL server version for the right syntax to use near '${snippet}' at line 1`,
    ],
  };
}

function noDatabaseSelected(): SqlOutcome {
  return { kind: "error", output: ["ERROR 1046 (3D000): No database selected"] };
}

function tableNotFound(dbName: string, tableName: string): SqlOutcome {
  return {
    kind: "error",
    output: [`ERROR 1146 (42S02): Table '${dbName}.${tableName}' doesn't exist`],
  };
}

function stripIdent(raw: string): string {
  let s = raw.trim();
  if (s.startsWith("`") && s.endsWith("`") && s.length >= 2) s = s.slice(1, -1);
  return s.trim();
}

function findTable(db: DatabaseContent, currentDb: string | null, tableName: string): DbTable | null {
  if (currentDb !== db.name) return null;
  const lower = tableName.toLowerCase();
  return db.tables.find((t) => t.name.toLowerCase() === lower) ?? null;
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function okTable(headers: string[], rows: string[][]): SqlOutcome {
  return { kind: "ok", output: formatAsciiTable(headers, rows) };
}

export function executeSql(
  rawInput: string,
  db: DatabaseContent | null | undefined,
  currentDb: string | null,
): SqlOutcome {
  const raw = rawInput.trim();
  if (!raw) return { kind: "empty", output: [] };

  // 去掉末尾分号（可省略，也可多个）
  const statement = raw.replace(/;+\s*$/, "").trim();
  if (!statement) return { kind: "empty", output: [] };

  const lower = statement.toLowerCase();

  if (lower === "exit" || lower === "quit") {
    return { kind: "exit", output: [] };
  }
  if (lower === "help" || lower === "\\h") {
    return { kind: "help", output: MYSQL_HELP_LINES };
  }

  // 写操作拒绝（只读账号）
  const writeMatch = /^([a-z]+)\b/i.exec(statement);
  if (writeMatch && writeMatch[1]) {
    const cmd = writeMatch[1].toUpperCase();
    if (WRITE_COMMANDS.includes(cmd)) {
      return {
        kind: "error",
        output: [
          `ERROR 1142 (42000): ${cmd} command denied to user 'root'@'localhost' (read-only account)`,
        ],
      };
    }
  }

  if (!db) {
    return { kind: "error", output: ["ERROR 2003: 数据库内容不可用"] };
  }

  // SHOW DATABASES
  if (/^show\s+databases$/i.test(statement)) {
    return okTable(
      ["Database"],
      db.databases.map((name) => [name]),
    );
  }

  // USE <db>
  const useMatch = /^use\s+(\S+)$/i.exec(statement);
  if (useMatch && useMatch[1]) {
    const requested = stripIdent(useMatch[1]);
    const canonical =
      db.databases.find((name) => name === requested) ??
      db.databases.find((name) => name.toLowerCase() === requested.toLowerCase());
    if (!canonical) {
      return {
        kind: "error",
        output: [`ERROR 1049 (42000): Unknown database '${requested}'`],
      };
    }
    return { kind: "ok", output: ["Database changed"], nextDb: canonical };
  }

  // SHOW TABLES
  if (/^show\s+tables$/i.test(statement)) {
    if (!currentDb) return noDatabaseSelected();
    const tables = currentDb === db.name ? db.tables.map((t) => [t.name]) : [];
    if (tables.length === 0) {
      return { kind: "ok", output: ["Empty set"] };
    }
    return okTable([`Tables_in_${currentDb}`], tables);
  }

  // DESCRIBE / DESC <table>
  const descMatch = /^(?:describe|desc)\s+(\S+)$/i.exec(statement);
  if (descMatch && descMatch[1]) {
    if (!currentDb) return noDatabaseSelected();
    const tableName = stripIdent(descMatch[1]);
    const table = findTable(db, currentDb, tableName);
    if (!table) return tableNotFound(currentDb, tableName);
    return okTable(
      ["Field", "Type"],
      table.columns.map((col) => [col.name, col.type]),
    );
  }

  // SELECT <columns> FROM <table>
  if (/^select\b/i.test(statement)) {
    const selectMatch = /^select\s+(.+?)\s+from\s+(\S+)$/i.exec(statement);
    if (!selectMatch || !selectMatch[1] || !selectMatch[2]) {
      return syntaxError(statement);
    }
    if (!currentDb) return noDatabaseSelected();
    const tableName = stripIdent(selectMatch[2]);
    const table = findTable(db, currentDb, tableName);
    if (!table) return tableNotFound(currentDb, tableName);

    const colsRaw = selectMatch[1].trim();
    let selectedColumns: { key: string; header: string }[] = [];
    if (colsRaw === "*") {
      selectedColumns = table.columns.map((col) => ({ key: col.name, header: col.name }));
    } else {
      const requested = colsRaw.split(",").map((part) => stripIdent(part));
      if (requested.some((name) => name.length === 0)) return syntaxError(statement);
      for (const name of requested) {
        const lowerName = name.toLowerCase();
        const column = table.columns.find((col) => col.name.toLowerCase() === lowerName);
        if (!column) {
          return {
            kind: "error",
            output: [`ERROR 1054 (42S22): Unknown column '${name}' in 'field list'`],
          };
        }
        selectedColumns.push({ key: column.name, header: column.name });
      }
    }

    const rows = table.rows.map((row) =>
      selectedColumns.map((col) => formatCell(row[col.key])),
    );
    return okTable(
      selectedColumns.map((col) => col.header),
      rows,
    );
  }

  return syntaxError(statement);
}
