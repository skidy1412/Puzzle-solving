import { describe, expect, it } from "vitest";
import type { DatabaseContent } from "../api/types";
import { executeSql } from "./mysqlEngine";

const db: DatabaseContent = {
  name: "demo_db",
  databases: ["information_schema", "mysql", "demo_db"],
  tables: [
    {
      name: "accounts",
      columns: [
        { name: "id", type: "int" },
        { name: "username", type: "varchar(32)" },
        { name: "note", type: "varchar(64)" },
      ],
      rows: [
        { id: 1, username: "alice", note: "系统管理员" },
        { id: 2, username: "bob", note: "普通用户" },
      ],
    },
  ],
};

describe("executeSql - 基础命令", () => {
  it("空输入不产生输出", () => {
    expect(executeSql("   ", db, null)).toMatchObject({ kind: "empty", output: [] });
    expect(executeSql(";", db, null)).toMatchObject({ kind: "empty" });
  });

  it("exit / quit 退出", () => {
    expect(executeSql("exit", db, "demo_db").kind).toBe("exit");
    expect(executeSql("QUIT;", db, "demo_db").kind).toBe("exit");
  });

  it("help 返回可用命令列表", () => {
    const res = executeSql("help", db, null);
    expect(res.kind).toBe("help");
    expect(res.output.join("\n")).toContain("SHOW DATABASES");
    expect(res.output.join("\n")).toContain("SELECT * FROM");
  });

  it("SHOW DATABASES 列出所有数据库", () => {
    const res = executeSql("show databases;", db, null);
    expect(res.kind).toBe("ok");
    const text = res.output.join("\n");
    expect(text).toContain("information_schema");
    expect(text).toContain("mysql");
    expect(text).toContain("demo_db");
    expect(res.output[0]).toMatch(/^\+-+\+$/);
  });
});

describe("executeSql - USE / SHOW TABLES / DESCRIBE", () => {
  it("USE 存在的数据库切换成功", () => {
    const res = executeSql("Use demo_db", db, null);
    expect(res.kind).toBe("ok");
    expect(res.output).toEqual(["Database changed"]);
    expect(res.nextDb).toBe("demo_db");
  });

  it("USE 不存在的数据库报 1049", () => {
    const res = executeSql("USE nope;", db, null);
    expect(res.kind).toBe("error");
    expect(res.output[0]).toBe("ERROR 1049 (42000): Unknown database 'nope'");
  });

  it("未选库时 SHOW TABLES 报 1046", () => {
    const res = executeSql("SHOW TABLES;", db, null);
    expect(res.kind).toBe("error");
    expect(res.output[0]).toBe("ERROR 1046 (3D000): No database selected");
  });

  it("选库后 SHOW TABLES 列出表", () => {
    const res = executeSql("SHOW TABLES", db, "demo_db");
    expect(res.kind).toBe("ok");
    expect(res.output.join("\n")).toContain("Tables_in_demo_db");
    expect(res.output.join("\n")).toContain("accounts");
  });

  it("DESCRIBE / DESC 输出列名与类型", () => {
    const res = executeSql("DESC accounts;", db, "demo_db");
    expect(res.kind).toBe("ok");
    const text = res.output.join("\n");
    expect(text).toContain("Field");
    expect(text).toContain("Type");
    expect(text).toContain("username");
    expect(text).toContain("varchar(32)");
  });

  it("DESCRIBE 不存在的表报 1146", () => {
    const res = executeSql("DESCRIBE missing;", db, "demo_db");
    expect(res.kind).toBe("error");
    expect(res.output[0]).toBe("ERROR 1146 (42S02): Table 'demo_db.missing' doesn't exist");
  });

  it("未选库时 DESCRIBE 报 1046", () => {
    const res = executeSql("DESC accounts;", db, null);
    expect(res.output[0]).toBe("ERROR 1046 (3D000): No database selected");
  });
});

describe("executeSql - SELECT", () => {
  it("SELECT * 输出全部列与行", () => {
    const res = executeSql("select * from accounts;", db, "demo_db");
    expect(res.kind).toBe("ok");
    const text = res.output.join("\n");
    expect(text).toContain("| id | username | note");
    expect(text).toContain("| 1  | alice");
    expect(text).toContain("| 2  | bob");
  });

  it("SELECT 指定列仅输出指定列（关键字大小写不敏感、分号可省略）", () => {
    const res = executeSql("SELECT username, id FROM ACCOUNTS", db, "demo_db");
    expect(res.kind).toBe("ok");
    const text = res.output.join("\n");
    expect(text).toContain("| username | id |");
    expect(text).toContain("alice");
    expect(text).not.toContain("note");
    expect(text).not.toContain("varchar");
  });

  it("SELECT 不存在的列报 1054", () => {
    const res = executeSql("SELECT nope FROM accounts;", db, "demo_db");
    expect(res.kind).toBe("error");
    expect(res.output[0]).toBe("ERROR 1054 (42S22): Unknown column 'nope' in 'field list'");
  });

  it("SELECT 不存在的表报 1146", () => {
    const res = executeSql("SELECT * FROM ghosts;", db, "demo_db");
    expect(res.output[0]).toBe("ERROR 1146 (42S02): Table 'demo_db.ghosts' doesn't exist");
  });

  it("未选库时 SELECT 报 1046", () => {
    const res = executeSql("SELECT * FROM accounts;", db, null);
    expect(res.output[0]).toBe("ERROR 1046 (3D000): No database selected");
  });

  it("语法错误报 1064", () => {
    const res = executeSql("SELECT FROM WHERE;", db, "demo_db");
    expect(res.kind).toBe("error");
    expect(res.output[0]).toContain("ERROR 1064 (42000)");
  });
});

describe("executeSql - 写操作拒绝", () => {
  it.each(["INSERT INTO accounts VALUES (3,'c','x')", "UPDATE accounts SET note='x'", "DELETE FROM accounts", "DROP TABLE accounts", "ALTER TABLE accounts ADD x int"])(
    "%s 被只读账号拒绝且数据不变",
    (sql) => {
      const before = JSON.stringify(db);
      const res = executeSql(sql, db, "demo_db");
      expect(res.kind).toBe("error");
      expect(res.output[0]).toMatch(/^ERROR 1142 \(42000\): [A-Z]+ command denied to user 'root'@'localhost' \(read-only account\)$/);
      expect(JSON.stringify(db)).toBe(before);
    },
  );

  it("写操作命令名以大写回显", () => {
    const res = executeSql("delete from accounts;", db, "demo_db");
    expect(res.output[0]).toContain("DELETE command denied");
  });
});
