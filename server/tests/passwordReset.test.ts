import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "../src/db/database.js";
import type { RateLimitOptions } from "../src/middleware/rateLimit.js";
import {
  createMailService,
  buildPasswordResetCodeMail,
  parseSmtpConfig,
  type MailTransporter,
  type OutgoingMail,
} from "../src/services/mailService.js";
import {
  generateResetCode,
  hashResetCode,
  PASSWORD_RESET_COOLDOWN_MS,
  PASSWORD_RESET_GENERIC_MESSAGE,
  PASSWORD_RESET_INVALID_CODE_MESSAGE,
  PASSWORD_RESET_MAX_ATTEMPTS,
  PASSWORD_RESET_TTL_MS,
  verifyResetCode,
} from "../src/services/passwordResetService.js";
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
  vi.restoreAllMocks();
});

class MockTransporter implements MailTransporter {
  calls = 0;
  messages: OutgoingMail[] = [];
  failNext = false;

  async sendMail(message: OutgoingMail): Promise<unknown> {
    this.calls += 1;
    if (this.failNext) {
      this.failNext = false;
      throw new Error("smtp down");
    }
    this.messages.push(message);
    return { messageId: "mock-message-id" };
  }
}

interface Clock {
  now: () => number;
  advance(ms: number): void;
}

function makeClock(start = 1_700_000_000_000): Clock {
  let value = start;
  return {
    now: () => value,
    advance(ms: number): void {
      value += ms;
    },
  };
}

function createMockMail(configured = true): { transporter: MockTransporter; mailService: ReturnType<typeof createMailService> } {
  const transporter = new MockTransporter();
  const config = configured
    ? parseSmtpConfig({ SMTP_USER: "bot@test.local", SMTP_PASS: "fake-auth-code" })
    : null;
  return { transporter, mailService: createMailService(config, transporter) };
}

async function setup(options: {
  configured?: boolean;
  clock?: Clock;
  rateLimit?: RateLimitOptions;
} = {}): Promise<{ ctx: M3Context; transporter: MockTransporter; clock: Clock }> {
  const clock = options.clock ?? makeClock();
  const { transporter, mailService } = createMockMail(options.configured ?? true);
  const ctx = await createM3Context({
    mailService,
    now: clock.now,
    rateLimit: options.rateLimit,
  });
  contexts.push(ctx);
  return { ctx, transporter, clock };
}

interface Registered {
  playerId: string;
  token: string;
  username: string;
}

async function register(
  ctx: M3Context,
  username: string,
  password: string,
  email?: unknown,
): Promise<Registered> {
  const body: Record<string, unknown> = { username, password };
  if (email !== undefined) body.email = email;
  const res = await ctx.request("POST", "/api/accounts/register", { body });
  expect(res.status).toBe(201);
  const parsed = asObject(res.body);
  return {
    playerId: String(parsed.playerId),
    token: String(parsed.token),
    username: String(parsed.username),
  };
}

function extractCode(mail: OutgoingMail): string {
  const match = /(?:^|\n)\s+(\d{6})\s*(?:\n|$)/.exec(mail.text);
  if (!match) throw new Error("verification code not found in mail text");
  return match[1];
}

function codeRow(ctx: M3Context, usernameLower: string): Record<string, unknown> | undefined {
  return ctx.db
    .prepare("SELECT * FROM password_reset_codes WHERE username_lower = ?")
    .get(usernameLower) as Record<string, unknown> | undefined;
}

describe("纯函数：验证码生成 / 哈希 / 邮件内容", () => {
  it("生成 6 位数字验证码；哈希为 sha256(salt+code) 且恒定时间校验", () => {
    for (let i = 0; i < 50; i += 1) {
      expect(generateResetCode()).toMatch(/^\d{6}$/);
    }
    const salt = "a".repeat(32);
    const code = "042917";
    const hash = hashResetCode(salt, code);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(verifyResetCode(salt, code, hash)).toBe(true);
    expect(verifyResetCode(salt, "042918", hash)).toBe(false);
    expect(verifyResetCode("b".repeat(32), code, hash)).toBe(false);
    expect(verifyResetCode(salt, code, "not-hex")).toBe(false);
    expect(verifyResetCode(salt, code, "")).toBe(false);
  });

  it("验证码邮件主题/正文为中文、含 6 位码/有效期/非本人忽略提示，不含收件邮箱与真实机构", () => {
    const mail = buildPasswordResetCodeMail({ username: "Alice", code: "123456", expiresMinutes: 10 });
    expect(mail.subject).toBe("密码找回验证码");
    expect(mail.text).toContain("Alice");
    expect(mail.text).toContain("123456");
    expect(mail.text).toContain("10 分钟");
    expect(mail.text).toContain("忽略");
    expect(mail.text).not.toContain("@");
    expect(mail.text).not.toMatch(/QQ|腾讯|宏远|宏业/i);
  });
});

describe("注册可选邮箱", () => {
  it("不带邮箱/空字符串/空白邮箱 → 201 响应不变，DB email 为 NULL", async () => {
    const { ctx } = await setup();
    const a = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "no_mail_1", password: "secret123" },
    });
    expect(a.status).toBe(201);
    expect(Object.keys(asObject(a.body)).sort()).toEqual(["playerId", "token", "username"]);
    expect(a.text).not.toContain("email");

    const b = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "no_mail_2", password: "secret123", email: "" },
    });
    expect(b.status).toBe(201);

    const c = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "no_mail_3", password: "secret123", email: "   " },
    });
    expect(c.status).toBe(201);

    for (const name of ["no_mail_1", "no_mail_2", "no_mail_3"]) {
      const row = ctx.db
        .prepare("SELECT email, email_lower FROM accounts WHERE username_lower = ?")
        .get(name) as { email: unknown; email_lower: unknown };
      expect(row.email).toBeNull();
      expect(row.email_lower).toBeNull();
    }
  });

  it("合法邮箱 trim 后保存原样与小写；响应不回显邮箱", async () => {
    const { ctx } = await setup();
    const res = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "Alice_01", password: "secret123", email: "  Alice@Example.COM  " },
    });
    expect(res.status).toBe(201);
    expect(res.text).not.toContain("Alice@Example.COM");
    expect(res.text).not.toContain("alice@example.com");
    const row = ctx.db
      .prepare("SELECT email, email_lower FROM accounts WHERE username_lower = ?")
      .get("alice_01") as { email: string; email_lower: string };
    expect(row.email).toBe("Alice@Example.COM");
    expect(row.email_lower).toBe("alice@example.com");
  });

  it("非法邮箱 → 400 INVALID_EMAIL，不创建 player/account", async () => {
    const { ctx } = await setup();
    const invalid: unknown[] = [
      "abc",
      "a@b",
      "a b@c.d",
      "@example.com",
      "a@example.",
      "a@.com",
      "a@exa mple.com",
      `${"a".repeat(250)}@example.com`,
      null,
      123,
      ["a@b.co"],
      { email: "a@b.co" },
    ];
    let index = 0;
    for (const email of invalid) {
      index += 1;
      const res = await ctx.request("POST", "/api/accounts/register", {
        body: { username: `bad_mail_${index}`, password: "secret123", email },
      });
      expect(res.status, JSON.stringify(email)).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_EMAIL");
      expect(errorMessage(res.body)).toBe("邮箱格式不正确");
    }
    const players = ctx.db.prepare("SELECT COUNT(*) AS n FROM players").get() as { n: number };
    const accounts = ctx.db.prepare("SELECT COUNT(*) AS n FROM accounts").get() as { n: number };
    expect(Number(players.n)).toBe(0);
    expect(Number(accounts.n)).toBe(0);
  });
});

describe("GET/PUT /api/accounts/:playerId/email", () => {
  it("鉴权语义同玩家接口：无凭证/格式错误 401、玩家不存在 404、token 不匹配 401", async () => {
    const { ctx } = await setup();
    const reg = await register(ctx, "Alice_01", "secret123", "alice@example.com");

    const noAuth = await ctx.request("GET", `/api/accounts/${reg.playerId}/email`);
    expect(noAuth.status).toBe(401);
    expect(errorCode(noAuth.body)).toBe("UNAUTHORIZED");
    const noAuthPut = await ctx.request("PUT", `/api/accounts/${reg.playerId}/email`, {
      body: { email: "new@example.com" },
    });
    expect(noAuthPut.status).toBe(401);
    expect(errorCode(noAuthPut.body)).toBe("UNAUTHORIZED");

    const missingPlayer = await ctx.request("GET", "/api/accounts/no-such-player/email", {
      token: reg.token,
    });
    expect(missingPlayer.status).toBe(404);
    expect(errorCode(missingPlayer.body)).toBe("PLAYER_NOT_FOUND");

    const wrongToken = await ctx.request("GET", `/api/accounts/${reg.playerId}/email`, {
      token: "0".repeat(64),
    });
    expect(wrongToken.status).toBe(401);
    expect(errorCode(wrongToken.body)).toBe("UNAUTHORIZED");
  });

  it("本人可读取（未绑定返回 null）并绑定/修改邮箱；匿名玩家 404 ACCOUNT_NOT_FOUND", async () => {
    const { ctx } = await setup();
    const reg = await register(ctx, "Alice_01", "secret123");

    const initial = await ctx.request("GET", `/api/accounts/${reg.playerId}/email`, {
      token: reg.token,
    });
    expect(initial.status).toBe(200);
    expect(initial.body).toEqual({ username: "Alice_01", email: null });

    const putBad = await ctx.request("PUT", `/api/accounts/${reg.playerId}/email`, {
      token: reg.token,
      body: { email: "not-an-email" },
    });
    expect(putBad.status).toBe(400);
    expect(errorCode(putBad.body)).toBe("INVALID_EMAIL");
    expect(putBad.text).not.toContain("not-an-email");

    const putMissing = await ctx.request("PUT", `/api/accounts/${reg.playerId}/email`, {
      token: reg.token,
      body: {},
    });
    expect(putMissing.status).toBe(400);
    expect(errorCode(putMissing.body)).toBe("INVALID_EMAIL");

    const put = await ctx.request("PUT", `/api/accounts/${reg.playerId}/email`, {
      token: reg.token,
      body: { email: "  Alice.New@Example.COM " },
    });
    expect(put.status).toBe(200);
    expect(put.body).toEqual({ ok: true, email: "Alice.New@Example.COM" });

    const fetched = await ctx.request("GET", `/api/accounts/${reg.playerId}/email`, {
      token: reg.token,
    });
    expect(fetched.status).toBe(200);
    expect(fetched.body).toEqual({ username: "Alice_01", email: "Alice.New@Example.COM" });

    const row = ctx.db
      .prepare("SELECT email, email_lower FROM accounts WHERE player_id = ?")
      .get(reg.playerId) as { email: string; email_lower: string };
    expect(row.email).toBe("Alice.New@Example.COM");
    expect(row.email_lower).toBe("alice.new@example.com");

    // 匿名玩家无 accounts 行
    const anon = await ctx.request("POST", "/api/players");
    const anonBody = asObject(anon.body);
    const anonGet = await ctx.request("GET", `/api/accounts/${String(anonBody.playerId)}/email`, {
      token: String(anonBody.token),
    });
    expect(anonGet.status).toBe(404);
    expect(errorCode(anonGet.body)).toBe("ACCOUNT_NOT_FOUND");
    const anonPut = await ctx.request("PUT", `/api/accounts/${String(anonBody.playerId)}/email`, {
      token: String(anonBody.token),
      body: { email: "anon@example.com" },
    });
    expect(anonPut.status).toBe(404);
    expect(errorCode(anonPut.body)).toBe("ACCOUNT_NOT_FOUND");
  });

  it("修改邮箱后旧验证码立即作废", async () => {
    const { ctx, transporter } = await setup();
    const reg = await register(ctx, "Alice_01", "secret123", "old@example.com");
    const reqRes = await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "old@example.com" },
    });
    expect(reqRes.status).toBe(200);
    const code = extractCode(transporter.messages[0]);

    const put = await ctx.request("PUT", `/api/accounts/${reg.playerId}/email`, {
      token: reg.token,
      body: { email: "new@example.com" },
    });
    expect(put.status).toBe(200);
    expect(codeRow(ctx, "alice_01")).toBeUndefined();

    const confirm = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "Alice_01", code, newPassword: "newsecret99" },
    });
    expect(confirm.status).toBe(400);
    expect(errorCode(confirm.body)).toBe("INVALID_CODE");

    // 旧邮箱无法再请求；新邮箱可正常找回
    const oldReq = await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "old@example.com" },
    });
    expect(oldReq.status).toBe(200);
    expect(oldReq.body).toEqual({ ok: true, message: PASSWORD_RESET_GENERIC_MESSAGE });
    expect(transporter.messages).toHaveLength(1);
  });
});

describe("POST /api/accounts/password-reset/request", () => {
  it("参数类型/邮箱格式校验：400 INVALID_REQUEST / INVALID_EMAIL", async () => {
    const { ctx, transporter } = await setup();
    const badTypes: unknown[] = [
      undefined,
      [],
      "str",
      {},
      { username: "Alice" },
      { email: "a@b.co" },
      { username: 123, email: "a@b.co" },
      { username: "Alice", email: 123 },
      { username: "   ", email: "a@b.co" },
    ];
    for (const body of badTypes) {
      const res = await ctx.request(
        "POST",
        "/api/accounts/password-reset/request",
        body === undefined ? {} : { body },
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_REQUEST");
    }
    for (const email of ["bad", "a@b", "a b@c.d", `${"a".repeat(250)}@example.com`]) {
      const res = await ctx.request("POST", "/api/accounts/password-reset/request", {
        body: { username: "Alice", email },
      });
      expect(res.status, email).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_EMAIL");
      expect(errorMessage(res.body)).toBe("邮箱格式不正确");
    }
    const malformed = await ctx.request("POST", "/api/accounts/password-reset/request", {
      rawBody: "{not-json",
    });
    expect(malformed.status).toBe(400);
    expect(errorCode(malformed.body)).toBe("INVALID_REQUEST");
    expect(transporter.calls).toBe(0);
  });

  it("SMTP 未配置 → 503 MAIL_NOT_CONFIGURED（不依赖账号是否存在），不发信", async () => {
    const { ctx, transporter } = await setup({ configured: false });
    await register(ctx, "Alice_01", "secret123", "alice@example.com");
    for (const username of ["Alice_01", "NoSuchUser"]) {
      const res = await ctx.request("POST", "/api/accounts/password-reset/request", {
        body: { username, email: "alice@example.com" },
      });
      expect(res.status).toBe(503);
      expect(errorCode(res.body)).toBe("MAIL_NOT_CONFIGURED");
    }
    expect(transporter.calls).toBe(0);
    expect(codeRow(ctx, "alice_01")).toBeUndefined();
  });

  it("未知账号/未绑定邮箱/邮箱不匹配 → 统一 200 通用文案，不发信不建记录", async () => {
    const { ctx, transporter } = await setup();
    await register(ctx, "WithMail", "secret123", "with@example.com");
    await register(ctx, "NoMail", "secret123");
    const cases: Array<{ username: string; email: string }> = [
      { username: "NoSuchUser", email: "with@example.com" },
      { username: "NoMail", email: "with@example.com" },
      { username: "WithMail", email: "other@example.com" },
    ];
    for (const body of cases) {
      const res = await ctx.request("POST", "/api/accounts/password-reset/request", { body });
      expect(res.status, JSON.stringify(body)).toBe(200);
      expect(res.body).toEqual({ ok: true, message: PASSWORD_RESET_GENERIC_MESSAGE });
      expect(res.text).not.toContain(body.email);
    }
    expect(transporter.calls).toBe(0);
    expect(codeRow(ctx, "withmail")).toBeUndefined();
    expect(codeRow(ctx, "nomail")).toBeUndefined();
  });

  it("匹配成功：发 6 位码邮件、只存盐+哈希、10 分钟有效；邮箱大小写不敏感；响应不含验证码/邮箱", async () => {
    const { ctx, transporter, clock } = await setup();
    await register(ctx, "Alice_01", "secret123", "Alice@Example.COM");
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "alice_01", email: "alice@example.com" },
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, message: PASSWORD_RESET_GENERIC_MESSAGE });
    expect(transporter.calls).toBe(1);
    expect(transporter.messages).toHaveLength(1);
    const mail = transporter.messages[0];
    expect(mail.to).toBe("Alice@Example.COM");
    expect(mail.subject).toBe("密码找回验证码");
    const code = extractCode(mail);
    expect(code).toMatch(/^\d{6}$/);
    expect(mail.text).toContain("Alice_01");
    expect(mail.text).toContain("10 分钟");
    expect(mail.text).toContain("忽略");
    expect(res.text).not.toContain(code);
    expect(res.text).not.toContain("alice@example.com");

    const row = codeRow(ctx, "alice_01");
    expect(row).toBeDefined();
    expect(row?.code_salt).toMatch(/^[0-9a-f]{32}$/);
    expect(row?.code_hash).toBe(hashResetCode(String(row?.code_salt), code));
    expect(row?.code_hash).not.toBe(code);
    expect(JSON.stringify(row)).not.toContain(code);
    expect(Number(row?.attempts)).toBe(0);
    expect(Number(row?.expires_at)).toBe(clock.now() + PASSWORD_RESET_TTL_MS);
    expect(Number(row?.created_at)).toBe(clock.now());

    // DB 文件中不存在验证码明文
    const raw = fs.readFileSync(ctx.dbPath);
    expect(raw.includes(Buffer.from(code, "utf8"))).toBe(false);

    // 日志未打印验证码/邮箱/正文
    const logs = [...logSpy.mock.calls, ...warnSpy.mock.calls, ...errSpy.mock.calls]
      .flat()
      .map((item) => String(item))
      .join("\n");
    expect(logs).not.toContain(code);
    expect(logs).not.toContain("alice@example.com");
    expect(logs).not.toContain("Alice@Example.COM");
  });

  it("同一账号 60 秒冷却内不重发、不覆盖旧验证码；满 60 秒后重发并覆盖旧码（attempts 重置）", async () => {
    const { ctx, transporter, clock } = await setup();
    await register(ctx, "Alice_01", "secret123", "alice@example.com");
    const first = await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "alice@example.com" },
    });
    expect(first.status).toBe(200);
    expect(transporter.calls).toBe(1);
    const row1 = codeRow(ctx, "alice_01");
    const code1 = extractCode(transporter.messages[0]);

    // 手动把旧记录 attempts 调成 2，便于验证冷却内不被重置
    ctx.db.prepare("UPDATE password_reset_codes SET attempts = 2 WHERE username_lower = ?").run("alice_01");

    clock.advance(PASSWORD_RESET_COOLDOWN_MS - 1);
    const second = await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "alice_01", email: "ALICE@example.com" },
    });
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ ok: true, message: PASSWORD_RESET_GENERIC_MESSAGE });
    expect(transporter.calls).toBe(1);
    const row2 = codeRow(ctx, "alice_01");
    expect(row2?.code_hash).toBe(row1?.code_hash);
    expect(row2?.code_salt).toBe(row1?.code_salt);
    expect(Number(row2?.created_at)).toBe(Number(row1?.created_at));
    expect(Number(row2?.attempts)).toBe(2);

    // 满 60 秒：重发并覆盖旧码
    clock.advance(1);
    const third = await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "alice@example.com" },
    });
    expect(third.status).toBe(200);
    expect(transporter.calls).toBe(2);
    const row3 = codeRow(ctx, "alice_01");
    expect(Number(row3?.created_at)).toBe(clock.now());
    expect(Number(row3?.expires_at)).toBe(clock.now() + PASSWORD_RESET_TTL_MS);
    expect(Number(row3?.attempts)).toBe(0);
    expect(row3?.code_salt).not.toBe(row1?.code_salt);
    expect(row3?.code_hash).not.toBe(row1?.code_hash);
    const code3 = extractCode(transporter.messages[1]);

    // 旧码失效，新码有效
    if (code3 !== code1) {
      const oldConfirm = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
        body: { username: "Alice_01", code: code1, newPassword: "newsecret99" },
      });
      expect(oldConfirm.status).toBe(400);
      expect(errorCode(oldConfirm.body)).toBe("INVALID_CODE");
    }
    const newConfirm = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "Alice_01", code: code3, newPassword: "newsecret99" },
    });
    expect(newConfirm.status).toBe(200);
  });

  it("发送失败 → 502 MAIL_SEND_FAILED，不保留未送达的验证码记录，可立即重试", async () => {
    const { ctx, transporter, clock } = await setup();
    await register(ctx, "Alice_01", "secret123", "alice@example.com");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    transporter.failNext = true;
    const failRes = await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "alice@example.com" },
    });
    expect(failRes.status).toBe(502);
    expect(errorCode(failRes.body)).toBe("MAIL_SEND_FAILED");
    expect(failRes.text).not.toContain("alice@example.com");
    expect(failRes.text).not.toContain("smtp down");
    expect(codeRow(ctx, "alice_01")).toBeUndefined();
    expect([...warnSpy.mock.calls, ...errSpy.mock.calls].flat().join("\n")).not.toContain(
      "alice@example.com",
    );

    // 发送失败后无冷却记录，可立即重试成功
    const retry = await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "alice@example.com" },
    });
    expect(retry.status).toBe(200);
    expect(transporter.messages).toHaveLength(1);
    const code = extractCode(transporter.messages[0]);
    clock.advance(1000);
    const confirm = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "Alice_01", code, newPassword: "newsecret99" },
    });
    expect(confirm.status).toBe(200);
  });

  it("限流：5 次 / 10 分钟 / IP；超限 429 且不进入业务（不发信、不建记录）；10 分钟后恢复", async () => {
    const clock = makeClock(1_700_000_000_000);
    const { ctx, transporter } = await setup({
      clock,
      rateLimit: { disabled: false, now: clock.now },
    });
    await register(ctx, "Alice_01", "secret123", "alice@example.com");
    for (let i = 0; i < 5; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/password-reset/request", {
        body: { username: "NoSuchUser", email: "alice@example.com" },
      });
      expect(res.status).toBe(200);
    }
    const limited = await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "alice@example.com" },
    });
    expect(limited.status).toBe(429);
    expect(errorCode(limited.body)).toBe("RATE_LIMITED");
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    expect(limited.headers.get("ratelimit-limit")).toBe("5");
    expect(transporter.calls).toBe(0);
    expect(codeRow(ctx, "alice_01")).toBeUndefined();

    // confirm 桶与 request 桶隔离
    const confirmInvalid = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "Alice_01", code: "000000", newPassword: "newsecret99" },
    });
    expect(confirmInvalid.status).toBe(400);
    expect(errorCode(confirmInvalid.body)).toBe("INVALID_CODE");

    clock.advance(10 * 60 * 1000);
    const recovered = await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "alice@example.com" },
    });
    expect(recovered.status).toBe(200);
    expect(transporter.calls).toBe(1);
  });
});

describe("POST /api/accounts/password-reset/confirm", () => {
  it("成功：返回新会话、旧 token 失效、旧密码 401、新密码可登录、验证码记录删除", async () => {
    const { ctx, transporter } = await setup();
    const reg = await register(ctx, "Alice_01", "secret123", "alice@example.com");
    await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "alice@example.com" },
    });
    const code = extractCode(transporter.messages[0]);
    const oldHash = (
      ctx.db.prepare("SELECT password_hash, password_salt FROM accounts WHERE player_id = ?").get(reg.playerId) as {
        password_hash: string;
        password_salt: string;
      }
    );
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);

    const res = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "alice_01", code, newPassword: "newsecret99" },
    });
    expect(res.status).toBe(200);
    const body = asObject(res.body);
    expect(Object.keys(body).sort()).toEqual(["playerId", "token", "username"]);
    expect(body.playerId).toBe(reg.playerId);
    expect(body.username).toBe("Alice_01");
    const newToken = String(body.token);
    expect(newToken).toMatch(/^[0-9a-f]{64}$/);
    expect(newToken).not.toBe(reg.token);
    expect(res.text).not.toContain(code);
    expect(res.text).not.toContain("newsecret99");
    expect(res.text).not.toContain("alice@example.com");

    // 旧 token 失效，新 token 可用
    const oldTokenState = await ctx.request("GET", `/api/players/${reg.playerId}/state`, {
      token: reg.token,
    });
    expect(oldTokenState.status).toBe(401);
    expect(errorCode(oldTokenState.body)).toBe("UNAUTHORIZED");
    const newTokenState = await ctx.request("GET", `/api/players/${reg.playerId}/state`, {
      token: newToken,
    });
    expect(newTokenState.status).toBe(200);

    // 旧密码失效，新密码可登录且返回新 token
    const oldLogin = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "Alice_01", password: "secret123" },
    });
    expect(oldLogin.status).toBe(401);
    expect(errorCode(oldLogin.body)).toBe("INVALID_CREDENTIALS");
    const newLogin = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "Alice_01", password: "newsecret99" },
    });
    expect(newLogin.status).toBe(200);
    expect(asObject(newLogin.body)).toEqual({
      playerId: reg.playerId,
      token: newToken,
      username: "Alice_01",
    });

    // 验证码记录删除，旧码不能重复使用
    expect(codeRow(ctx, "alice_01")).toBeUndefined();
    const reuse = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "Alice_01", code, newPassword: "another999" },
    });
    expect(reuse.status).toBe(400);
    expect(errorCode(reuse.body)).toBe("INVALID_CODE");

    // 新 scrypt 哈希 + 新盐；DB 不含明文新密码
    const newRow = ctx.db
      .prepare("SELECT password_hash, password_salt FROM accounts WHERE player_id = ?")
      .get(reg.playerId) as { password_hash: string; password_salt: string };
    expect(newRow.password_hash).toMatch(/^[0-9a-f]{128}$/);
    expect(newRow.password_salt).toMatch(/^[0-9a-f]{32}$/);
    expect(newRow.password_hash).not.toBe(oldHash.password_hash);
    expect(newRow.password_salt).not.toBe(oldHash.password_salt);
    const raw = fs.readFileSync(ctx.dbPath);
    expect(raw.includes(Buffer.from("newsecret99", "utf8"))).toBe(false);
    expect(raw.includes(Buffer.from("secret123", "utf8"))).toBe(false);

    const logs = [...warnSpy.mock.calls, ...errSpy.mock.calls, ...logSpy.mock.calls]
      .flat()
      .map((item) => String(item))
      .join("\n");
    expect(logs).not.toContain(code);
    expect(logs).not.toContain("newsecret99");
    expect(logs).not.toContain("alice@example.com");
  });

  it("参数校验：类型错误 400 INVALID_REQUEST；密码 5/6/64/65；用户名大小写不敏感", async () => {
    const { ctx, transporter } = await setup();
    await register(ctx, "Alice_01", "secret123", "alice@example.com");
    const badTypes: unknown[] = [
      undefined,
      [],
      "str",
      {},
      { username: "Alice_01", code: "123456" },
      { username: "Alice_01", newPassword: "newsecret99" },
      { code: "123456", newPassword: "newsecret99" },
      { username: 1, code: "123456", newPassword: "newsecret99" },
      { username: "Alice_01", code: 123456, newPassword: "newsecret99" },
      { username: "Alice_01", code: "123456", newPassword: 12345678 },
    ];
    for (const body of badTypes) {
      const res = await ctx.request(
        "POST",
        "/api/accounts/password-reset/confirm",
        body === undefined ? {} : { body },
      );
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_REQUEST");
    }
    for (const newPassword of ["12345", "p".repeat(65)]) {
      const res = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
        body: { username: "Alice_01", code: "123456", newPassword },
      });
      expect(res.status).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_PASSWORD");
    }
    const malformed = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      rawBody: "{bad",
    });
    expect(malformed.status).toBe(400);
    expect(errorCode(malformed.body)).toBe("INVALID_REQUEST");

    // 6/64 长度通过密码校验（验证码错误）
    for (const newPassword of ["123456", "p".repeat(64)]) {
      const res = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
        body: { username: "Alice_01", code: "123456", newPassword },
      });
      expect(res.status).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_CODE");
    }

    // 用户名大小写不敏感确认成功
    await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "alice@example.com" },
    });
    const code = extractCode(transporter.messages[0]);
    const ok = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "  ALICE_01 ", code, newPassword: "newsecret99" },
    });
    expect(ok.status).toBe(200);
  });

  it("错码/非 6 位：统一 400 INVALID_CODE；attempts 递增；4 次后正确码仍可用", async () => {
    const { ctx, transporter } = await setup();
    await register(ctx, "Alice_01", "secret123", "alice@example.com");
    await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "alice@example.com" },
    });
    const code = extractCode(transporter.messages[0]);
    const wrongCode = code === "000000" ? "000001" : "000000";

    const invalidCodes = [wrongCode, "12345", "abcdef", " 123456"];
    for (let i = 0; i < invalidCodes.length; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
        body: { username: "Alice_01", code: invalidCodes[i], newPassword: "newsecret99" },
      });
      expect(res.status, invalidCodes[i]).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_CODE");
      expect(errorMessage(res.body)).toBe(PASSWORD_RESET_INVALID_CODE_MESSAGE);
      expect(res.text).not.toContain(invalidCodes[i]);
      expect(Number(codeRow(ctx, "alice_01")?.attempts)).toBe(i + 1);
    }

    // 第 4 次失败后，正确验证码仍可通过
    const ok = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "Alice_01", code, newPassword: "newsecret99" },
    });
    expect(ok.status).toBe(200);
  });

  it("连续错 5 次后记录作废删除，此后正确验证码也返回 INVALID_CODE", async () => {
    const { ctx, transporter } = await setup();
    await register(ctx, "Alice_01", "secret123", "alice@example.com");
    await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "alice@example.com" },
    });
    const code = extractCode(transporter.messages[0]);
    const wrongCode = code === "000000" ? "000001" : "000000";
    for (let i = 0; i < PASSWORD_RESET_MAX_ATTEMPTS; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
        body: { username: "Alice_01", code: wrongCode, newPassword: "newsecret99" },
      });
      expect(res.status).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_CODE");
      if (i < PASSWORD_RESET_MAX_ATTEMPTS - 1) {
        expect(codeRow(ctx, "alice_01")).toBeDefined();
      }
    }
    expect(codeRow(ctx, "alice_01")).toBeUndefined();

    const afterLocked = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "Alice_01", code, newPassword: "newsecret99" },
    });
    expect(afterLocked.status).toBe(400);
    expect(errorCode(afterLocked.body)).toBe("INVALID_CODE");

    // 原密码仍然有效（密码未被修改）
    const login = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "Alice_01", password: "secret123" },
    });
    expect(login.status).toBe(200);
  });

  it("过期（>10 分钟）→ 400 INVALID_CODE，记录删除；10 分钟内最后一刻仍有效", async () => {
    const { ctx, transporter, clock } = await setup();
    await register(ctx, "ExpiredUser", "secret123", "expired@example.com");
    await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "ExpiredUser", email: "expired@example.com" },
    });
    const code1 = extractCode(transporter.messages[0]);

    clock.advance(PASSWORD_RESET_TTL_MS + 1);
    const expired = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "ExpiredUser", code: code1, newPassword: "newsecret99" },
    });
    expect(expired.status).toBe(400);
    expect(errorCode(expired.body)).toBe("INVALID_CODE");
    expect(errorMessage(expired.body)).toBe(PASSWORD_RESET_INVALID_CODE_MESSAGE);
    expect(codeRow(ctx, "expireduser")).toBeUndefined();
    expect(transporter.calls).toBe(1);

    // 重新请求新码，过期为 10 分钟整之前仍有效
    await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "ExpiredUser", email: "expired@example.com" },
    });
    expect(transporter.calls).toBe(2);
    const code2 = extractCode(transporter.messages[1]);
    clock.advance(PASSWORD_RESET_TTL_MS);
    const ok = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "ExpiredUser", code: code2, newPassword: "newsecret99" },
    });
    expect(ok.status).toBe(200);
  });

  it("未知账号/无验证码记录 → 400 INVALID_CODE；不会误改其他账号", async () => {
    const { ctx, transporter } = await setup();
    const reg = await register(ctx, "Alice_01", "secret123", "alice@example.com");
    await register(ctx, "Bob_02", "secret123", "bob@example.com");
    const none = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "NoSuchUser", code: "123456", newPassword: "newsecret99" },
    });
    expect(none.status).toBe(400);
    expect(errorCode(none.body)).toBe("INVALID_CODE");

    await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Bob_02", email: "bob@example.com" },
    });
    const bobCode = extractCode(transporter.messages[0]);
    const wrongUser = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "Alice_01", code: bobCode, newPassword: "newsecret99" },
    });
    expect(wrongUser.status).toBe(400);
    expect(errorCode(wrongUser.body)).toBe("INVALID_CODE");
    const aliceLogin = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "Alice_01", password: "secret123" },
    });
    expect(aliceLogin.status).toBe(200);
    expect(asObject(aliceLogin.body).playerId).toBe(reg.playerId);
  });

  it("限流：10 次 / 10 分钟 / IP；超限 429 且不处理正确验证码", async () => {
    const clock = makeClock(1_700_000_000_000);
    const { ctx, transporter } = await setup({
      clock,
      rateLimit: { disabled: false, now: clock.now },
    });
    await register(ctx, "Alice_01", "secret123", "alice@example.com");
    await ctx.request("POST", "/api/accounts/password-reset/request", {
      body: { username: "Alice_01", email: "alice@example.com" },
    });
    const code = extractCode(transporter.messages[0]);
    for (let i = 0; i < 10; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
        body: { username: "NoSuchUser", code: "000000", newPassword: "newsecret99" },
      });
      expect(res.status).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_CODE");
    }
    const limited = await ctx.request("POST", "/api/accounts/password-reset/confirm", {
      body: { username: "Alice_01", code, newPassword: "newsecret99" },
    });
    expect(limited.status).toBe(429);
    expect(errorCode(limited.body)).toBe("RATE_LIMITED");
    expect(limited.headers.get("ratelimit-limit")).toBe("10");
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);

    // 正确验证码未被消费，旧密码仍有效
    const login = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "Alice_01", password: "secret123" },
    });
    expect(login.status).toBe(200);
    expect(codeRow(ctx, "alice_01")).toBeDefined();
  });
});

describe("隐私：邮箱不出现在公开接口/存档中", () => {
  it("注册/登录/state/章节/排行榜响应均不包含账号邮箱；邮箱仅存 accounts 表", async () => {
    const { ctx } = await setup();
    const email = "private.player@example.com";
    const regRes = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "Alice_01", password: "secret123", email },
    });
    expect(regRes.status).toBe(201);
    expect(regRes.text).not.toContain(email);
    const reg = asObject(regRes.body);

    const loginRes = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "Alice_01", password: "secret123" },
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.text).not.toContain(email);

    const state = {
      schemaVersion: 1,
      currentChapterId: "chapter-01",
      chapters: { "chapter-01": { flags: { keyInfoFound: true }, stats: {} } },
    };
    const saveRes = await ctx.request("PUT", `/api/players/${String(reg.playerId)}/state`, {
      token: String(reg.token),
      body: { state },
    });
    expect(saveRes.status).toBe(200);
    expect(saveRes.text).not.toContain(email);

    const savedRow = ctx.db
      .prepare("SELECT state_json FROM saves WHERE player_id = ?")
      .get(String(reg.playerId)) as { state_json: string };
    expect(savedRow.state_json).not.toContain(email);

    for (const url of [
      `/api/players/${String(reg.playerId)}/state`,
      "/api/chapters",
      "/api/leaderboards",
    ]) {
      const res = await ctx.request("GET", url, { token: String(reg.token) });
      expect(res.status).toBe(200);
      expect(res.text, url).not.toContain(email);
    }
  });
});

describe("数据库迁移幂等", () => {
  it("旧 accounts 表（无 email 列/无 password_reset_codes）打开后自动补列建表，旧数据保留为 NULL，重复打开幂等", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "password-reset-migrate-"));
    const dbPath = path.join(tmpDir, "legacy.db");
    try {
      const db1 = openDatabase(dbPath);
      db1.exec(`
        PRAGMA foreign_keys = OFF;
        DROP TABLE accounts;
        CREATE TABLE accounts (
          player_id TEXT PRIMARY KEY,
          username TEXT NOT NULL,
          username_lower TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          password_salt TEXT NOT NULL,
          created_at TEXT NOT NULL,
          FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
        );
        DROP TABLE password_reset_codes;
        INSERT INTO players (id, token, created_at) VALUES ('p1', 't1', '2026-12-20T00:00:00.000Z');
        INSERT INTO accounts (player_id, username, username_lower, password_hash, password_salt, created_at)
          VALUES ('p1', 'OldUser', 'olduser', 'hash', 'salt', '2026-12-20T00:00:00.000Z');
        PRAGMA foreign_keys = ON;
      `);
      db1.close();

      const db2 = openDatabase(dbPath);
      const columnNames = (
        db2.prepare("PRAGMA table_info(accounts)").all() as Array<{ name: string }>
      ).map((row) => row.name);
      expect(columnNames).toContain("email");
      expect(columnNames).toContain("email_lower");
      const tables = (
        db2.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{
          name: string;
        }>
      ).map((row) => row.name);
      expect(tables).toContain("password_reset_codes");
      const row = db2
        .prepare("SELECT username, email, email_lower FROM accounts WHERE player_id = 'p1'")
        .get() as { username: string; email: unknown; email_lower: unknown };
      expect(row.username).toBe("OldUser");
      expect(row.email).toBeNull();
      expect(row.email_lower).toBeNull();
      db2.close();

      // 再次打开幂等、不报错
      const db3 = openDatabase(dbPath);
      const row2 = db3.prepare("SELECT email FROM accounts WHERE player_id = 'p1'").get() as {
        email: unknown;
      };
      expect(row2.email).toBeNull();
      db3.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
