import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/db/database.js";
import {
  DEFAULT_SCRYPT_PARAMS,
  hashPassword,
  resolveScryptParams,
  verifyPassword,
} from "../src/services/accountService.js";
import {
  asObject,
  createM3Context,
  errorCode,
  errorMessage,
  type M3Context,
} from "./helpers/m3Context.js";

const contexts: M3Context[] = [];

afterEach(async () => {
  while (contexts.length > 0) {
    const ctx = contexts.pop();
    if (ctx) await ctx.close();
  }
});

async function setup(): Promise<M3Context> {
  const ctx = await createM3Context();
  contexts.push(ctx);
  return ctx;
}

interface Registered {
  playerId: string;
  token: string;
  username: string;
}

async function register(
  ctx: M3Context,
  username: unknown,
  password: unknown,
): Promise<Registered> {
  const res = await ctx.request("POST", "/api/accounts/register", { body: { username, password } });
  expect(res.status).toBe(201);
  const body = asObject(res.body);
  return {
    playerId: String(body.playerId),
    token: String(body.token),
    username: String(body.username),
  };
}

function countRows(ctx: M3Context, table: string): number {
  const row = ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
  return Number(row.n);
}

describe("scrypt 哈希工具", () => {
  it("默认参数为安全参数 N=16384, r=8, p=1", () => {
    expect(DEFAULT_SCRYPT_PARAMS).toEqual({ N: 16384, r: 8, p: 1 });
    expect(resolveScryptParams({})).toEqual(DEFAULT_SCRYPT_PARAMS);
  });

  it("支持 env 注入 scrypt 参数；非法值回退默认", () => {
    expect(resolveScryptParams({ SCRYPT_N: "1024", SCRYPT_R: "8", SCRYPT_P: "1" })).toEqual({
      N: 1024,
      r: 8,
      p: 1,
    });
    expect(resolveScryptParams({ SCRYPT_N: "1000" })).toEqual(DEFAULT_SCRYPT_PARAMS);
    expect(resolveScryptParams({ SCRYPT_N: "abc", SCRYPT_R: "-1", SCRYPT_P: "0" })).toEqual(
      DEFAULT_SCRYPT_PARAMS,
    );
  });

  it("哈希为 64 字节十六进制、盐为 16 字节十六进制，同一密码两次哈希不同且可校验", () => {
    const params = { N: 1024, r: 8, p: 1 };
    const a = hashPassword("secret123", params);
    const b = hashPassword("secret123", params);
    expect(a.passwordHash).toMatch(/^[0-9a-f]{128}$/);
    expect(a.passwordSalt).toMatch(/^[0-9a-f]{32}$/);
    expect(a.passwordHash).not.toBe(b.passwordHash);
    expect(a.passwordSalt).not.toBe(b.passwordSalt);
    expect(a.passwordHash).not.toContain("secret123");
    expect(verifyPassword("secret123", a.passwordSalt, a.passwordHash, params)).toBe(true);
    expect(verifyPassword("secret124", a.passwordSalt, a.passwordHash, params)).toBe(false);
    expect(verifyPassword("secret123", "zz", a.passwordHash, params)).toBe(false);
    expect(verifyPassword("secret123", a.passwordSalt, "abcd", params)).toBe(false);
  });

  it("默认参数（N=16384）下可正常哈希与校验", () => {
    const { passwordHash, passwordSalt } = hashPassword("another-secret");
    expect(passwordHash).toMatch(/^[0-9a-f]{128}$/);
    expect(verifyPassword("another-secret", passwordSalt, passwordHash)).toBe(true);
    expect(verifyPassword("wrong-secret", passwordSalt, passwordHash)).toBe(false);
  });
});

describe("POST /api/accounts/register", () => {
  it("注册成功返回 201 { playerId, token, username }，创建 player + account", async () => {
    const ctx = await setup();
    const res = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "Alice_01", password: "secret123" },
    });
    expect(res.status).toBe(201);
    const body = asObject(res.body);
    expect(Object.keys(body).sort()).toEqual(["playerId", "token", "username"]);
    expect(body.username).toBe("Alice_01");
    expect(typeof body.playerId).toBe("string");
    expect(String(body.token)).toMatch(/^[0-9a-f]{64}$/);

    // 不包含密码/哈希/盐
    expect(res.text).not.toContain("secret123");
    const accountRow = ctx.db
      .prepare("SELECT player_id, username, username_lower, password_hash, password_salt FROM accounts")
      .get() as Record<string, unknown>;
    expect(accountRow.player_id).toBe(body.playerId);
    expect(accountRow.username).toBe("Alice_01");
    expect(accountRow.username_lower).toBe("alice_01");
    expect(String(accountRow.password_hash)).toMatch(/^[0-9a-f]{128}$/);
    expect(String(accountRow.password_salt)).toMatch(/^[0-9a-f]{32}$/);
    expect(res.text).not.toContain(String(accountRow.password_hash));
    expect(res.text).not.toContain(String(accountRow.password_salt));

    // DB 中不存在明文密码
    const rawFile = fs.readFileSync(ctx.dbPath);
    expect(rawFile.includes(Buffer.from("secret123", "utf8"))).toBe(false);
    expect(countRows(ctx, "players")).toBe(1);
    expect(countRows(ctx, "accounts")).toBe(1);

    // 账号可正常读取自己的存档（沿用 Bearer token 体系）
    const stateRes = await ctx.request("GET", `/api/players/${String(body.playerId)}/state`, {
      token: String(body.token),
    });
    expect(stateRes.status).toBe(200);
    expect(asObject(stateRes.body).state).toBeNull();
  });

  it("注册时 username 先 trim 再校验并保存", async () => {
    const ctx = await setup();
    const res = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "  bob_2  ", password: "secret123" },
    });
    expect(res.status).toBe(201);
    expect(asObject(res.body).username).toBe("bob_2");
    const row = ctx.db.prepare("SELECT username, username_lower FROM accounts").get() as Record<
      string,
      unknown
    >;
    expect(row.username).toBe("bob_2");
    expect(row.username_lower).toBe("bob_2");
  });

  it("用户名边界：1/2/20/21、中文、下划线、空白、非法字符", async () => {
    const ctx = await setup();
    const invalid = [
      "",
      "a",
      "a".repeat(21),
      "a b",
      "ab!",
      "a-b",
      "a.b",
      "玩家 1",
      "😀😀",
      "ab\tc",
      "a\nb",
      "   ",
    ];
    for (const username of invalid) {
      const res = await ctx.request("POST", "/api/accounts/register", {
        body: { username, password: "secret123" },
      });
      expect(res.status, `username=${JSON.stringify(username)}`).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_USERNAME");
    }
    // 2 个字符、20 个字符、中文、下划线 合法
    const valid = ["ab", "a".repeat(20), "周工", "玩家_01", "_x_", "123456"];
    for (const username of valid) {
      const res = await ctx.request("POST", "/api/accounts/register", {
        body: { username, password: "secret123" },
      });
      expect(res.status, `username=${username}`).toBe(201);
      expect(asObject(res.body).username).toBe(username);
    }
    expect(countRows(ctx, "accounts")).toBe(valid.length);
  });

  it("密码边界：5/6/64/65", async () => {
    const ctx = await setup();
    const tooShort = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "user_a", password: "12345" },
    });
    expect(tooShort.status).toBe(400);
    expect(errorCode(tooShort.body)).toBe("INVALID_PASSWORD");

    const min = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "user_b", password: "123456" },
    });
    expect(min.status).toBe(201);

    const max = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "user_c", password: "p".repeat(64) },
    });
    expect(max.status).toBe(201);

    const tooLong = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "user_d", password: "p".repeat(65) },
    });
    expect(tooLong.status).toBe(400);
    expect(errorCode(tooLong.body)).toBe("INVALID_PASSWORD");
    expect(countRows(ctx, "accounts")).toBe(2);
  });

  it("缺字段/类型错误 → 400 INVALID_REQUEST；非法 JSON → 400 INVALID_REQUEST", async () => {
    const ctx = await setup();
    const badBodies: unknown[] = [
      {},
      { username: "abc" },
      { password: "secret123" },
      { username: 123, password: "secret123" },
      { username: "abc", password: 123456 },
      { username: null, password: "secret123" },
      { username: "abc", password: null },
      [],
      "abc",
    ];
    for (const body of badBodies) {
      const res = await ctx.request("POST", "/api/accounts/register", { body });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_REQUEST");
    }
    // 无请求体
    const noBody = await ctx.request("POST", "/api/accounts/register");
    expect(noBody.status).toBe(400);
    expect(errorCode(noBody.body)).toBe("INVALID_REQUEST");

    const malformed = await ctx.request("POST", "/api/accounts/register", {
      rawBody: "{not json",
    });
    expect(malformed.status).toBe(400);
    expect(errorCode(malformed.body)).toBe("INVALID_REQUEST");
    expect(countRows(ctx, "players")).toBe(0);
  });

  it("校验顺序：类型 → 用户名 → 密码；用户名非法时不因密码短返回 INVALID_PASSWORD", async () => {
    const ctx = await setup();
    const res = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "!", password: "1" },
    });
    expect(res.status).toBe(400);
    expect(errorCode(res.body)).toBe("INVALID_USERNAME");
  });

  it("重名（相同大小写/不同大小写）→ 409 USERNAME_TAKEN，不创建孤儿 player", async () => {
    const ctx = await setup();
    await register(ctx, "Alice", "secret123");
    expect(countRows(ctx, "players")).toBe(1);

    const same = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "Alice", password: "other999" },
    });
    expect(same.status).toBe(409);
    expect(errorCode(same.body)).toBe("USERNAME_TAKEN");

    const diffCase = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "aLiCe", password: "other999" },
    });
    expect(diffCase.status).toBe(409);
    expect(errorCode(diffCase.body)).toBe("USERNAME_TAKEN");

    // 中文重名
    await register(ctx, "周工", "secret123");
    const cnDup = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "周工", password: "secret123" },
    });
    expect(cnDup.status).toBe(409);
    expect(errorCode(cnDup.body)).toBe("USERNAME_TAKEN");

    // 没有产生孤儿 player
    expect(countRows(ctx, "players")).toBe(2);
    expect(countRows(ctx, "accounts")).toBe(2);
  });
});

describe("POST /api/accounts/login", () => {
  it("登录成功返回既有 playerId/token/username（不区分大小写登录）", async () => {
    const ctx = await setup();
    const created = await register(ctx, "Alice_01", "secret123");

    const res = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "alice_01", password: "secret123" },
    });
    expect(res.status).toBe(200);
    const body = asObject(res.body);
    expect(body).toEqual({
      playerId: created.playerId,
      token: created.token,
      username: "Alice_01",
    });
    expect(res.text).not.toContain("secret123");

    // 前后空白也可登录（trim）
    const trimmed = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "  ALICE_01  ", password: "secret123" },
    });
    expect(trimmed.status).toBe(200);
    expect(asObject(trimmed.body).playerId).toBe(created.playerId);
  });

  it("用户不存在与密码错误统一 401 INVALID_CREDENTIALS，且 message 相同", async () => {
    const ctx = await setup();
    await register(ctx, "Alice", "secret123");

    const wrongPw = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "Alice", password: "wrong999" },
    });
    const noUser = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "NoSuchUser", password: "secret123" },
    });
    const emptyUser = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "", password: "secret123" },
    });
    for (const res of [wrongPw, noUser, emptyUser]) {
      expect(res.status).toBe(401);
      expect(errorCode(res.body)).toBe("INVALID_CREDENTIALS");
    }
    expect(errorMessage(wrongPw.body)).toBe(errorMessage(noUser.body));
    expect(errorMessage(wrongPw.body)).toBe(errorMessage(emptyUser.body));
    expect(wrongPw.text).not.toContain("secret123");
    expect(wrongPw.text).not.toContain("wrong999");
  });

  it("缺字段/类型错误 → 400 INVALID_REQUEST；非法 JSON → 400 INVALID_REQUEST", async () => {
    const ctx = await setup();
    const badBodies: unknown[] = [
      {},
      { username: "abc" },
      { password: "secret123" },
      { username: 1, password: "secret123" },
      { username: "abc", password: 123456 },
      { username: ["a"], password: "secret123" },
    ];
    for (const body of badBodies) {
      const res = await ctx.request("POST", "/api/accounts/login", { body });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_REQUEST");
    }
    const malformed = await ctx.request("POST", "/api/accounts/login", { rawBody: "not-json" });
    expect(malformed.status).toBe(400);
    expect(errorCode(malformed.body)).toBe("INVALID_REQUEST");
  });

  it("旧匿名玩家仍可创建并读写存档（兼容）", async () => {
    const ctx = await setup();
    const created = await ctx.request("POST", "/api/players");
    expect(created.status).toBe(201);
    const { playerId, token } = asObject(created.body) as { playerId: string; token: string };
    const stateRes = await ctx.request("GET", `/api/players/${playerId}/state`, { token });
    expect(stateRes.status).toBe(200);
    expect(asObject(stateRes.body).state).toBeNull();
    const put = await ctx.request("PUT", `/api/players/${playerId}/state`, {
      token,
      body: { state: { schemaVersion: 1, chapters: {} } },
    });
    expect(put.status).toBe(200);
    // 匿名玩家没有 accounts 行
    const row = ctx.db.prepare("SELECT COUNT(*) AS n FROM accounts WHERE player_id = ?").get(playerId) as {
      n: number;
    };
    expect(Number(row.n)).toBe(0);
  });
});

describe("旧库兼容", () => {
  it("旧库（仅 players/saves/旧 clue_mail_log）打开后自动建 M3 新表且旧数据不丢", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "m3-legacy-db-"));
    const dbPath = path.join(tmpDir, "legacy.db");
    try {
      // 构造旧版数据库（M1 schema）
      const legacy = openDatabase(dbPath);
      legacy.exec("DROP TABLE accounts; DROP TABLE leaderboard;");
      legacy.close();
      // 放入旧数据后重新打开
      const db1 = openDatabase(dbPath);
      const now = "2026-12-19T00:00:00.000Z";
      db1.prepare("INSERT INTO players (id, token, created_at) VALUES (?, ?, ?)").run("p1", "t1", now);
      db1
        .prepare("INSERT INTO saves (player_id, state_json, updated_at) VALUES (?, ?, ?)")
        .run("p1", JSON.stringify({ schemaVersion: 1, chapters: {} }), now);
      db1
        .prepare("INSERT INTO clue_mail_log (player_id, chapter_id, sent_at) VALUES (?, ?, ?)")
        .run("p1", "chapter-01", now);
      db1.close();

      const db2 = openDatabase(dbPath);
      const tables = (
        db2.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
          name: string;
        }>
      ).map((row) => row.name);
      expect(tables).toContain("accounts");
      expect(tables).toContain("leaderboard");
      expect(tables).toContain("clue_mail_log");
      expect((db2.prepare("SELECT COUNT(*) AS n FROM players").get() as { n: number }).n).toBe(1);
      expect((db2.prepare("SELECT COUNT(*) AS n FROM saves").get() as { n: number }).n).toBe(1);
      expect((db2.prepare("SELECT COUNT(*) AS n FROM clue_mail_log").get() as { n: number }).n).toBe(1);
      // 幂等：再次打开不报错
      db2.close();
      openDatabase(dbPath).close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
