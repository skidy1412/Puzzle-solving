import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createRateLimitOptionsFromEnv,
  createRateLimiter,
  DEFAULT_RATE_LIMIT_RULES,
  parseEnvBoolean,
  parseRateLimitEnv,
  RATE_LIMITED_CODE,
  RATE_LIMITED_MESSAGE,
  resolveRateLimitBucket,
  type RateLimiter,
  type RateLimitOptions,
} from "../src/middleware/rateLimit.js";
import {
  createMailService,
  parseSmtpConfig,
  type MailService,
  type MailTransporter,
} from "../src/services/mailService.js";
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

async function setup(
  rateLimit?: RateLimitOptions,
  mailService?: MailService,
): Promise<M3Context> {
  const ctx = await createM3Context({ rateLimit, mailService });
  contexts.push(ctx);
  return ctx;
}

interface Clock {
  now: () => number;
  advance(ms: number): void;
  setTo(value: number): void;
}

function makeClock(start = 1_000_000): Clock {
  let value = start;
  return {
    now: () => value,
    advance(ms: number): void {
      value += ms;
    },
    setTo(next: number): void {
      value = next;
    },
  };
}

const REGISTER_INVALID_BODY = { username: "!", password: "secret123" };
const REGISTER_VALID_BODY = { username: "Alice_01", password: "secret123" };

const AGENT_VALID_BODY = {
  message: "你好呀，小黑猫",
  context: {
    chapterId: "chapter-01",
    stage: "guest-start",
    solvedPuzzles: [],
    hintLevels: {},
    wrongAttempts: 0,
    hintsUsed: 0,
  },
  history: [
    { role: "user", content: "在吗" },
    { role: "assistant", content: "喵，我在。" },
  ],
};

function makeState(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.8, muted: false },
    chapters: {
      "chapter-01": {
        unlockedAccounts: ["guest", "owner"],
        solvedPuzzles: [],
        currentAccountId: "owner",
        readEmails: [],
        flags: { keyInfoFound: true },
        notes: "",
        stats: { wrongAttempts: 0, hintsUsed: 0 },
      },
    },
  };
}

async function createKeyInfoPlayer(ctx: M3Context): Promise<{ playerId: string; token: string }> {
  const created = await ctx.request("POST", "/api/players");
  expect(created.status).toBe(201);
  const body = asObject(created.body);
  const playerId = String(body.playerId);
  const token = String(body.token);
  const saved = await ctx.request("PUT", `/api/players/${playerId}/state`, {
    token,
    body: { state: makeState() },
  });
  expect(saved.status).toBe(200);
  return { playerId, token };
}

function createMockMailService(): { mailService: MailService; calls: () => number } {
  let calls = 0;
  const transporter: MailTransporter = {
    async sendMail() {
      calls += 1;
      return { messageId: "mock-message-id" };
    },
  };
  const config = parseSmtpConfig({ SMTP_USER: "creator@test.local", SMTP_PASS: "fake-auth-code" });
  const mailService = createMailService(config, transporter);
  return { mailService, calls: () => calls };
}

function countRows(ctx: M3Context, table: string): number {
  const row = ctx.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number };
  return Number(row.n);
}

function expectRateLimited(
  res: { status: number; body: unknown; headers: Headers },
  expectedLimit: number,
): number {
  expect(res.status).toBe(429);
  expect(res.body).toEqual({
    error: { code: RATE_LIMITED_CODE, message: RATE_LIMITED_MESSAGE },
  });
  expect(res.headers.get("content-type")).toContain("application/json");
  expect(res.headers.get("ratelimit-limit")).toBe(String(expectedLimit));
  expect(res.headers.get("ratelimit-remaining")).toBe("0");
  expect(res.headers.get("ratelimit-reset")).toMatch(/^\d+$/);
  const retryAfterHeader = res.headers.get("retry-after");
  expect(retryAfterHeader).toMatch(/^\d+$/);
  const retryAfter = Number(retryAfterHeader);
  expect(Number.isInteger(retryAfter)).toBe(true);
  expect(retryAfter).toBeGreaterThanOrEqual(1);
  return retryAfter;
}

describe("限流纯逻辑：规则 / 路由匹配 / env 解析 / 滑动窗口", () => {
  it("默认规则与规格一致：注册 5/10min、登录 10/10min、重置请求 5/10min、重置确认 10/10min、clue-email 3/10min、agent chat/walkthrough 20/min", () => {
    expect(DEFAULT_RATE_LIMIT_RULES).toEqual({
      "accounts:register": { limit: 5, windowMs: 10 * 60 * 1000 },
      "accounts:login": { limit: 10, windowMs: 10 * 60 * 1000 },
      "accounts:password-reset-request": { limit: 5, windowMs: 10 * 60 * 1000 },
      "accounts:password-reset-confirm": { limit: 10, windowMs: 10 * 60 * 1000 },
      "players:clue-email": { limit: 3, windowMs: 10 * 60 * 1000 },
      "agent:chat": { limit: 20, windowMs: 60 * 1000 },
      "agent:walkthrough": { limit: 20, windowMs: 60 * 1000 },
    });
  });

  it("resolveRateLimitBucket 仅匹配受限 POST 路由（忽略大小写与单个末尾斜杠）", () => {
    expect(resolveRateLimitBucket("POST", "/api/accounts/register")).toBe("accounts:register");
    expect(resolveRateLimitBucket("POST", "/api/accounts/register/")).toBe("accounts:register");
    expect(resolveRateLimitBucket("post", "/API/Accounts/Register")).toBe("accounts:register");
    expect(resolveRateLimitBucket("POST", "/api/accounts/login")).toBe("accounts:login");
    expect(resolveRateLimitBucket("POST", "/api/accounts/login/")).toBe("accounts:login");
    expect(resolveRateLimitBucket("POST", "/api/accounts/password-reset/request")).toBe(
      "accounts:password-reset-request",
    );
    expect(resolveRateLimitBucket("POST", "/api/accounts/password-reset/request/")).toBe(
      "accounts:password-reset-request",
    );
    expect(resolveRateLimitBucket("POST", "/api/accounts/password-reset/confirm")).toBe(
      "accounts:password-reset-confirm",
    );
    expect(resolveRateLimitBucket("POST", "/api/accounts/password-reset/confirm/")).toBe(
      "accounts:password-reset-confirm",
    );
    expect(resolveRateLimitBucket("POST", "/api/players/p-1/clue-email")).toBe("players:clue-email");
    expect(resolveRateLimitBucket("POST", "/api/players/p-1/clue-email/")).toBe(
      "players:clue-email",
    );
    expect(resolveRateLimitBucket("POST", "/api/agent/chat")).toBe("agent:chat");
    expect(resolveRateLimitBucket("POST", "/api/agent/chat/")).toBe("agent:chat");
    expect(resolveRateLimitBucket("POST", "/api/agent/walkthrough")).toBe("agent:walkthrough");
    expect(resolveRateLimitBucket("POST", "/api/agent/walkthrough/")).toBe("agent:walkthrough");

    // 非受限方法/路由
    expect(resolveRateLimitBucket("GET", "/api/accounts/login")).toBeNull();
    expect(resolveRateLimitBucket("GET", "/api/accounts/p-1/email")).toBeNull();
    expect(resolveRateLimitBucket("PUT", "/api/accounts/p-1/email")).toBeNull();
    expect(resolveRateLimitBucket("GET", "/api/accounts/password-reset/request")).toBeNull();
    expect(resolveRateLimitBucket("GET", "/api/agent/walkthrough")).toBeNull();
    expect(resolveRateLimitBucket("PUT", "/api/players/p-1/state")).toBeNull();
    expect(resolveRateLimitBucket("POST", "/api/players")).toBeNull();
    expect(resolveRateLimitBucket("POST", "/api/players/p-1/settlement")).toBeNull();
    expect(resolveRateLimitBucket("POST", "/api/players/p-1/clue-email/extra")).toBeNull();
    expect(resolveRateLimitBucket("POST", "/api/accounts/register/extra")).toBeNull();
    expect(resolveRateLimitBucket("POST", "/api/accounts/unknown")).toBeNull();
    expect(resolveRateLimitBucket("POST", "/api/accounts/password-reset/request/extra")).toBeNull();
    expect(resolveRateLimitBucket("POST", "/api/agent/chat/extra")).toBeNull();
    expect(resolveRateLimitBucket("POST", "/api/agent/walkthrough/extra")).toBeNull();
    expect(resolveRateLimitBucket("POST", "/api/health")).toBeNull();
  });

  it("parseEnvBoolean / parseRateLimitEnv 只把 1|true（不区分大小写）视为开启", () => {
    for (const value of ["1", "true", "TRUE", "True", " 1 ", "true "]) {
      expect(parseEnvBoolean(value), JSON.stringify(value)).toBe(true);
    }
    for (const value of [undefined, "", "0", "false", "FALSE", "yes", "on", "2", "truthy"]) {
      expect(parseEnvBoolean(value), JSON.stringify(value)).toBe(false);
    }
    expect(parseRateLimitEnv({})).toEqual({ disabled: false, trustProxy: false });
    expect(parseRateLimitEnv({ RATE_LIMIT_DISABLED: "1", TRUST_PROXY: "true" })).toEqual({
      disabled: true,
      trustProxy: true,
    });
    expect(createRateLimitOptionsFromEnv({ RATE_LIMIT_DISABLED: "TRUE", TRUST_PROXY: "1" })).toEqual({
      disabled: true,
      trustProxy: true,
    });
  });

  it("滑动窗口：按时间戳逐条过期（而非整窗重置），Retry-After/Reset 向上取整且 ≥1", () => {
    const clock = makeClock(0);
    const limiter = createRateLimiter({
      now: clock.now,
      rules: { "agent:chat": { limit: 2, windowMs: 1000 } },
    });

    // t=0 第 1 次
    let decision = limiter.check("agent:chat", "1.1.1.1");
    expect(decision).toMatchObject({ allowed: true, limit: 2, remaining: 1, retryAfterSeconds: 0 });
    expect(decision.resetSeconds).toBe(1);

    // t=600 第 2 次
    clock.advance(600);
    decision = limiter.check("agent:chat", "1.1.1.1");
    expect(decision).toMatchObject({ allowed: true, remaining: 0 });

    // t=900 超限：最早记录在 t=0，需等待 100ms → 向上取整 1 秒
    clock.advance(300);
    decision = limiter.check("agent:chat", "1.1.1.1");
    expect(decision).toMatchObject({
      allowed: false,
      limit: 2,
      remaining: 0,
      retryAfterSeconds: 1,
      resetSeconds: 1,
    });

    // t=1000：t=0 的记录过期，只保留 t=600 的一条 → 放行
    clock.advance(100);
    decision = limiter.check("agent:chat", "1.1.1.1");
    expect(decision).toMatchObject({ allowed: true, remaining: 0 });

    // t=1000 再次请求：窗口内已有 t=600 与 t=1000 两条 → 拒绝；最早 t=600 于 t=1600 过期
    decision = limiter.check("agent:chat", "1.1.1.1");
    expect(decision).toMatchObject({ allowed: false, retryAfterSeconds: 1 });

    // t=1600：t=600 过期 → 放行
    clock.advance(600);
    decision = limiter.check("agent:chat", "1.1.1.1");
    expect(decision.allowed).toBe(true);
  });

  it("不同桶之间互不计数；拒绝的请求不计入窗口（不会无限延长锁定）", () => {
    const clock = makeClock(0);
    const limiter = createRateLimiter({
      now: clock.now,
      rules: {
        "agent:chat": { limit: 1, windowMs: 1000 },
        "players:clue-email": { limit: 1, windowMs: 1000 },
      },
    });
    expect(limiter.check("agent:chat", "1.1.1.1").allowed).toBe(true);
    expect(limiter.check("agent:chat", "1.1.1.1").allowed).toBe(false);
    expect(limiter.check("players:clue-email", "1.1.1.1").allowed).toBe(true);
    expect(limiter.check("agent:chat", "2.2.2.2").allowed).toBe(true);

    // 在 t=900 再次被拒绝也不记录，t=1000 时 t=0 的记录准时过期
    clock.advance(900);
    const rejected = limiter.check("agent:chat", "1.1.1.1");
    expect(rejected.allowed).toBe(false);
    expect(rejected.retryAfterSeconds).toBe(1);
    clock.advance(100);
    expect(limiter.check("agent:chat", "1.1.1.1").allowed).toBe(true);
  });

  it("规则非法时回退默认值；reset() 清空全部计数", () => {
    const limiter = createRateLimiter({
      rules: { "agent:chat": { limit: 0, windowMs: -1 } },
    });
    for (let i = 0; i < 20; i += 1) {
      expect(limiter.check("agent:chat", "1.1.1.1").allowed).toBe(true);
    }
    expect(limiter.check("agent:chat", "1.1.1.1").allowed).toBe(false);
    limiter.reset();
    expect(limiter.size).toBe(0);
    expect(limiter.check("agent:chat", "1.1.1.1").allowed).toBe(true);
  });

  it("惰性清理：时钟推进超过窗口后旧桶被清除，Map 大小不会无限增长", () => {
    const clock = makeClock(1_000_000);
    const limiter = createRateLimiter({ now: clock.now, cleanupIntervalMs: 5_000 });
    expect(limiter.check("agent:chat", "10.0.0.1").allowed).toBe(true);
    expect(limiter.check("agent:chat", "10.0.0.2").allowed).toBe(true);
    expect(limiter.check("accounts:login", "10.0.0.1").allowed).toBe(true);
    expect(limiter.size).toBe(3);

    // 未超过清理间隔：不清理
    clock.advance(4_000);
    expect(limiter.check("agent:chat", "10.0.0.3").allowed).toBe(true);
    expect(limiter.size).toBe(4);

    // 推进 60 秒：agent:chat（窗口 60s）的旧桶全部过期，accounts:login（窗口 10 分钟）仍保留
    clock.advance(60_000);
    expect(limiter.check("agent:chat", "10.0.0.4").allowed).toBe(true);
    expect(limiter.size).toBe(2); // 仅剩 agent:chat(10.0.0.4) 与 accounts:login(10.0.0.1)

    // 再推进 10 分钟：全部过期，sweep 清空
    clock.advance(10 * 60 * 1000);
    expect(limiter.sweep()).toBe(2);
    expect(limiter.size).toBe(0);
  });

  it("maxEntries 上限：超限时先清理过期，再淘汰最久未访问的桶", () => {
    const clock = makeClock(0);
    const limiter = createRateLimiter({
      now: clock.now,
      cleanupIntervalMs: 60_000,
      maxEntries: 2,
    });
    expect(limiter.check("agent:chat", "a").allowed).toBe(true);
    expect(limiter.check("agent:chat", "b").allowed).toBe(true);
    expect(limiter.size).toBe(2);

    // 访问 a 使其变为最近使用，再插入 c：淘汰 b
    expect(limiter.check("agent:chat", "a").remaining).toBe(18);
    expect(limiter.check("agent:chat", "c").allowed).toBe(true);
    expect(limiter.size).toBe(2);

    // b 被淘汰后重新计数为全新桶（若仍保留则 remaining 会是 18）
    const bAgain = limiter.check("agent:chat", "b");
    expect(bAgain.allowed).toBe(true);
    expect(bAgain.remaining).toBe(19);
    expect(limiter.size).toBe(2);
  });
});

describe("POST /api/accounts/register 限流（5 次 / 10 分钟 / IP）", () => {
  it("校验失败也计数；第 6 次返回 429 + RATE_LIMITED + Retry-After，且不创建 player", async () => {
    const clock = makeClock();
    const ctx = await setup({ disabled: false, now: clock.now });

    // 前 5 次：非法用户名 → 400（每次响应带 RateLimit-* 头）
    for (let i = 0; i < 5; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/register", {
        body: REGISTER_INVALID_BODY,
      });
      expect(res.status).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_USERNAME");
      expect(res.headers.get("ratelimit-limit")).toBe("5");
      expect(res.headers.get("ratelimit-remaining")).toBe(String(4 - i));
      expect(res.headers.get("retry-after")).toBeNull();
    }

    // 第 6 次即使是合法请求也直接 429，不创建 player/account
    clock.advance(1_500);
    const limited = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_VALID_BODY,
    });
    const retryAfter = expectRateLimited(limited, 5);
    expect(retryAfter).toBe(599); // 600s - 1.5s = 598.5s → 向上取整 599
    expect(limited.text).not.toContain("Alice_01");
    expect(countRows(ctx, "players")).toBe(0);
    expect(countRows(ctx, "accounts")).toBe(0);

    // 窗口即将过期：Retry-After 最小为 1
    clock.setTo(1_000_000 + 599_500);
    const almost = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_VALID_BODY,
    });
    expect(expectRateLimited(almost, 5)).toBe(1);

    // 恰好 10 分钟后：窗口过期，恢复正常
    clock.setTo(1_000_000 + 600_000);
    const recovered = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_VALID_BODY,
    });
    expect(recovered.status).toBe(201);
    expect(countRows(ctx, "players")).toBe(1);
    expect(countRows(ctx, "accounts")).toBe(1);
  });

  it("重名 409 也计数；满额后新用户名注册返回 429 且不产生新账号", async () => {
    const ctx = await setup({ disabled: false });
    const first = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "Alice", password: "secret123" },
    });
    expect(first.status).toBe(201);

    for (let i = 0; i < 4; i += 1) {
      const dup = await ctx.request("POST", "/api/accounts/register", {
        body: { username: i % 2 === 0 ? "Alice" : "aLiCe", password: "other999" },
      });
      expect(dup.status).toBe(409);
      expect(errorCode(dup.body)).toBe("USERNAME_TAKEN");
    }

    const limited = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "Bob_02", password: "secret123" },
    });
    expectRateLimited(limited, 5);
    expect(countRows(ctx, "players")).toBe(1);
    expect(countRows(ctx, "accounts")).toBe(1);
  });
});

describe("POST /api/accounts/login 限流（10 次 / 10 分钟 / IP）", () => {
  it("401 失败也计数；第 11 次正确凭据也返回 429；窗口过期后恢复登录", async () => {
    const clock = makeClock();
    const ctx = await setup({ disabled: false, now: clock.now });
    const reg = await ctx.request("POST", "/api/accounts/register", {
      body: { username: "Alice", password: "secret123" },
    });
    expect(reg.status).toBe(201);

    for (let i = 0; i < 10; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/login", {
        body: { username: i % 2 === 0 ? "Alice" : "NoSuchUser", password: "wrong999" },
      });
      expect(res.status).toBe(401);
      expect(res.headers.get("ratelimit-limit")).toBe("10");
      expect(res.headers.get("ratelimit-remaining")).toBe(String(9 - i));
    }

    const limited = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "Alice", password: "secret123" },
    });
    const retryAfter = expectRateLimited(limited, 10);
    expect(retryAfter).toBe(600);
    expect(limited.text).not.toContain("secret123");
    expect(limited.text).not.toContain("Alice");

    clock.advance(600_000);
    const ok = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "Alice", password: "secret123" },
    });
    expect(ok.status).toBe(200);
    expect(asObject(ok.body).username).toBe("Alice");
  });
});

describe("POST /api/players/:playerId/clue-email 限流（3 次 / 10 分钟 / IP）", () => {
  it("超限请求在鉴权/校验/占位/发信前被拒绝；窗口过期后可正常发送", async () => {
    const clock = makeClock();
    const { mailService, calls } = createMockMailService();
    const ctx = await setup({ disabled: false, now: clock.now }, mailService);

    // 前 3 次是未鉴权请求（401）：仍在鉴权前按 IP 计数
    for (let i = 0; i < 3; i += 1) {
      const res = await ctx.request("POST", "/api/players/whoever/clue-email", {
        body: { email: "player@example.com" },
      });
      expect(res.status).toBe(401);
      expect(res.headers.get("ratelimit-limit")).toBe("3");
      expect(res.headers.get("ratelimit-remaining")).toBe(String(2 - i));
    }

    // 第 4 次是合法玩家 + 合法请求：仍返回 429，不占位、不写 clue_mail_log、不发信
    const { playerId, token } = await createKeyInfoPlayer(ctx);
    const limited = await ctx.request("POST", `/api/players/${playerId}/clue-email`, {
      token,
      body: { email: "player@example.com" },
    });
    expectRateLimited(limited, 3);
    expect(limited.text).not.toContain("player@example.com");
    expect(calls()).toBe(0);
    expect(countRows(ctx, "clue_mail_log")).toBe(0);

    // 窗口过期后恢复：正常发送 1 封
    clock.advance(600_000);
    const sent = await ctx.request("POST", `/api/players/${playerId}/clue-email`, {
      token,
      body: { email: "player@example.com" },
    });
    expect(sent.status).toBe(200);
    expect(sent.body).toEqual({ sent: true });
    expect(calls()).toBe(1);
    expect(countRows(ctx, "clue_mail_log")).toBe(1);
  });

  it("每 IP 共享桶：第 4 个请求即使来自未发过信的另一玩家也返回 429，不占位不发信", async () => {
    const { mailService, calls } = createMockMailService();
    const ctx = await setup({ disabled: false }, mailService);
    const alice = await createKeyInfoPlayer(ctx);
    const bob = await createKeyInfoPlayer(ctx);

    // 第 1 次：Alice 成功发送
    const first = await ctx.request("POST", `/api/players/${alice.playerId}/clue-email`, {
      token: alice.token,
      body: { email: "alice@example.com" },
    });
    expect(first.status).toBe(200);
    // 第 2、3 次：重复发送 409（仍计数，不影响每玩家每章一次逻辑）
    for (const email of ["alice2@example.com", "alice3@example.com"]) {
      const dup = await ctx.request("POST", `/api/players/${alice.playerId}/clue-email`, {
        token: alice.token,
        body: { email },
      });
      expect(dup.status).toBe(409);
      expect(errorCode(dup.body)).toBe("CLUE_ALREADY_SENT");
    }

    // 第 4 次：Bob 尚未发过信，但同 IP 桶已满 → 429，不占位（不写 clue_mail_log）
    const limited = await ctx.request("POST", `/api/players/${bob.playerId}/clue-email`, {
      token: bob.token,
      body: { email: "bob@example.com" },
    });
    expectRateLimited(limited, 3);
    expect(calls()).toBe(1);
    expect(countRows(ctx, "clue_mail_log")).toBe(1);
    const rows = ctx.db.prepare("SELECT player_id FROM clue_mail_log").all() as Array<{
      player_id: string;
    }>;
    expect(rows.map((row) => row.player_id)).toEqual([alice.playerId]);
  });
});

describe("POST /api/agent/chat 限流（20 次 / 分钟 / IP）", () => {
  it("未超限时保持 503 LLM_NOT_CONFIGURED；第 21 次返回 429 而非 503；60 秒后恢复", async () => {
    const clock = makeClock();
    const ctx = await setup({ disabled: false, now: clock.now });

    for (let i = 0; i < 20; i += 1) {
      const res = await ctx.request("POST", "/api/agent/chat", { body: AGENT_VALID_BODY });
      expect(res.status).toBe(503);
      expect(errorCode(res.body)).toBe("LLM_NOT_CONFIGURED");
      expect(res.headers.get("ratelimit-limit")).toBe("20");
      expect(res.headers.get("ratelimit-remaining")).toBe(String(19 - i));
    }

    // 第 21 次：限流在解析/转发前生效 → 429（不返回业务错误 503）
    const limited = await ctx.request("POST", "/api/agent/chat", { body: AGENT_VALID_BODY });
    const retryAfter = expectRateLimited(limited, 20);
    expect(retryAfter).toBe(60);
    expect(limited.text).not.toContain(AGENT_VALID_BODY.message);
    expect(errorCode(limited.body)).not.toBe("LLM_NOT_CONFIGURED");

    // 即使请求体非法/空，也被限流拦下（不进入业务校验）
    const limitedInvalid = await ctx.request("POST", "/api/agent/chat", { body: { message: "" } });
    expectRateLimited(limitedInvalid, 20);

    // 59 秒时仍被限流，Retry-After 为 1
    clock.advance(59_000);
    const almost = await ctx.request("POST", "/api/agent/chat", { body: AGENT_VALID_BODY });
    expect(expectRateLimited(almost, 20)).toBe(1);

    // 60 秒后恢复为既有行为 503
    clock.advance(1_000);
    const recovered = await ctx.request("POST", "/api/agent/chat", { body: AGENT_VALID_BODY });
    expect(recovered.status).toBe(503);
    expect(errorCode(recovered.body)).toBe("LLM_NOT_CONFIGURED");
  });
});

describe("仅受限 5 个路由生效：GET / 其他接口 / 静态素材 / 404 兜底不受影响", () => {
  it("耗尽 agent 桶后，其他接口行为不变", async () => {
    const ctx = await setup({ disabled: false });
    for (let i = 0; i < 20; i += 1) {
      const res = await ctx.request("POST", "/api/agent/chat", { body: AGENT_VALID_BODY });
      expect(res.status).toBe(503);
    }
    const limited = await ctx.request("POST", "/api/agent/chat", { body: AGENT_VALID_BODY });
    expectRateLimited(limited, 20);

    const health = await ctx.request("GET", "/api/health");
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: "ok" });
    expect(health.headers.get("ratelimit-limit")).toBeNull();

    const chapters = await ctx.request("GET", "/api/chapters");
    expect(chapters.status).toBe(200);
    const leaderboards = await ctx.request("GET", "/api/leaderboards");
    expect(leaderboards.status).toBe(200);

    // 匿名玩家创建 + 连续读写存档不受限
    const created = await ctx.request("POST", "/api/players");
    expect(created.status).toBe(201);
    const { playerId, token } = asObject(created.body) as { playerId: string; token: string };
    for (let i = 0; i < 6; i += 1) {
      const put = await ctx.request("PUT", `/api/players/${playerId}/state`, {
        token,
        body: { state: makeState() },
      });
      expect(put.status).toBe(200);
    }
    const getState = await ctx.request("GET", `/api/players/${playerId}/state`, { token });
    expect(getState.status).toBe(200);

    // 结算接口不在限流范围（匿名玩家返回业务错误 403 ACCOUNT_REQUIRED）
    const settlement = await ctx.request("POST", `/api/players/${playerId}/settlement`, {
      token,
    });
    expect(settlement.status).toBe(403);

    // /api/* 404 兜底不变
    const notFound = await ctx.request("POST", "/api/accounts/unknown", {
      body: { username: "Alice", password: "secret123" },
    });
    expect(notFound.status).toBe(404);
    expect(errorCode(notFound.body)).toBe("NOT_FOUND");
  });
});

describe("IP 桶隔离与 TRUST_PROXY", () => {
  it("默认不信任 X-Forwarded-For：每次伪造不同 XFF 仍按 socket IP 合并计数，无法绕过", async () => {
    const ctx = await setup({ disabled: false });
    for (let i = 0; i < 5; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/register", {
        body: REGISTER_INVALID_BODY,
        headers: { "X-Forwarded-For": `203.0.113.${i + 1}` },
      });
      expect(res.status).toBe(400);
    }
    const limited = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_INVALID_BODY,
      headers: { "X-Forwarded-For": "198.51.100.200" },
    });
    expectRateLimited(limited, 5);

    // 不带 XFF 的请求与带 XFF 的请求共用同一 socket IP 桶
    const plain = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_INVALID_BODY,
    });
    expectRateLimited(plain, 5);
  });

  it("TRUST_PROXY=1：不同 X-Forwarded-For 各自计数，同一 XFF 合并计数（1 跳取最右地址）", async () => {
    const ctx = await setup(createRateLimitOptionsFromEnv({ TRUST_PROXY: "1" }));
    const ipA = "203.0.113.10";
    const ipB = "203.0.113.20";

    // A：4 次
    for (let i = 0; i < 4; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/register", {
        body: REGISTER_INVALID_BODY,
        headers: { "X-Forwarded-For": ipA },
      });
      expect(res.status).toBe(400);
    }
    // B：1 次（与 A 互不影响）
    const bFirst = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_INVALID_BODY,
      headers: { "X-Forwarded-For": ipB },
    });
    expect(bFirst.status).toBe(400);
    expect(bFirst.headers.get("ratelimit-remaining")).toBe("4");

    // A 第 5 次：放行（A 与 B 合并计数前 A 共 5 次）
    const aFifth = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_INVALID_BODY,
      headers: { "X-Forwarded-For": ipA },
    });
    expect(aFifth.status).toBe(400);

    // A 第 6 次：429
    const aSixth = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_INVALID_BODY,
      headers: { "X-Forwarded-For": ipA },
    });
    expectRateLimited(aSixth, 5);

    // B 第 2 次：仍放行（不同 IP 桶隔离）
    const bSecond = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_INVALID_BODY,
      headers: { "X-Forwarded-For": ipB },
    });
    expect(bSecond.status).toBe(400);
    expect(bSecond.headers.get("ratelimit-remaining")).toBe("3");

    // 多级 XFF：信任 1 跳取最右地址（此处最右为 A）→ 与 A 同桶，429
    const chain = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_INVALID_BODY,
      headers: { "X-Forwarded-For": `198.51.100.1, ${ipA}` },
    });
    expectRateLimited(chain, 5);

    // 无 XFF 时回退到 socket IP（独立于 A/B 桶）
    for (let i = 0; i < 5; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/register", {
        body: REGISTER_INVALID_BODY,
      });
      expect(res.status).toBe(400);
    }
    const socketLimited = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_INVALID_BODY,
    });
    expectRateLimited(socketLimited, 5);
  });

  it("login 桶同样按 IP 隔离", async () => {
    const ctx = await setup({ disabled: false, trustProxy: true });
    for (let i = 0; i < 10; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/login", {
        body: { username: "Alice", password: "wrong999" },
        headers: { "X-Forwarded-For": "203.0.113.30" },
      });
      expect(res.status).toBe(401);
    }
    const limited = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "Alice", password: "wrong999" },
      headers: { "X-Forwarded-For": "203.0.113.30" },
    });
    expectRateLimited(limited, 10);

    const otherIp = await ctx.request("POST", "/api/accounts/login", {
      body: { username: "Alice", password: "wrong999" },
      headers: { "X-Forwarded-For": "203.0.113.31" },
    });
    expect(otherIp.status).toBe(401);
  });
});

describe("RATE_LIMIT_DISABLED 开关与测试辅助默认行为", () => {
  it("RATE_LIMIT_DISABLED=1 时关闭全部限流：超过阈值也放行，且不返回限流响应头", async () => {
    const ctx = await setup(createRateLimitOptionsFromEnv({ RATE_LIMIT_DISABLED: "1" }));
    for (let i = 0; i < 8; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/register", {
        body: REGISTER_INVALID_BODY,
      });
      expect(res.status).toBe(400);
      expect(res.headers.get("ratelimit-limit")).toBeNull();
      expect(res.headers.get("retry-after")).toBeNull();
    }
    const registered = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_VALID_BODY,
    });
    expect(registered.status).toBe(201);

    for (let i = 0; i < 25; i += 1) {
      const res = await ctx.request("POST", "/api/agent/chat", { body: AGENT_VALID_BODY });
      expect(res.status).toBe(503);
      expect(errorCode(res.body)).toBe("LLM_NOT_CONFIGURED");
    }

    // register/login 也不限（register 桶即使超 5 次也不 429）
    const dup = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_VALID_BODY,
    });
    expect(dup.status).toBe(409);
  });

  it("RATE_LIMIT_DISABLED=TRUE（不区分大小写）同样关闭限流", async () => {
    const ctx = await setup(createRateLimitOptionsFromEnv({ RATE_LIMIT_DISABLED: "TRUE" }));
    for (let i = 0; i < 6; i += 1) {
      const res = await ctx.request("POST", "/api/agent/chat", { body: AGENT_VALID_BODY });
      expect(res.status).toBe(503);
    }
    for (let i = 0; i < 6; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/login", {
        body: { username: "Nobody", password: "wrong999" },
      });
      expect(res.status).toBe(401);
    }
  });

  it("createM3Context 默认禁用限流（既有测试兼容）：超过阈值仍按原业务响应", async () => {
    const ctx = await createM3Context();
    contexts.push(ctx);
    for (let i = 0; i < 7; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/register", {
        body: REGISTER_INVALID_BODY,
      });
      expect(res.status).toBe(400);
    }
    for (let i = 0; i < 4; i += 1) {
      const res = await ctx.request("POST", "/api/agent/chat", { body: AGENT_VALID_BODY });
      expect(res.status).toBe(503);
    }
  });

  it("RATE_LIMIT_DISABLED 未设置/为 false 时默认开启", async () => {
    for (const env of [{}, { RATE_LIMIT_DISABLED: "0" }, { RATE_LIMIT_DISABLED: "false" }]) {
      const ctx = await setup(createRateLimitOptionsFromEnv(env));
      for (let i = 0; i < 20; i += 1) {
        const res = await ctx.request("POST", "/api/agent/chat", { body: { message: "" } });
        expect(res.status).toBe(503); // 未配置 LLM 时先返回 503（限流放行）
      }
      const res = await ctx.request("POST", "/api/agent/chat", { body: { message: "" } });
      expectRateLimited(res, 20);
    }
  });
});

describe("内存清理（应用级）与 429 日志脱敏", () => {
  it("时钟推进后旧 IP 桶被清理且该 IP 恢复；Map 大小保持有界", async () => {
    const clock = makeClock(5_000_000);
    const limiter: RateLimiter = createRateLimiter({
      now: clock.now,
      cleanupIntervalMs: 1_000,
    });
    const ctx = await setup({ limiter, trustProxy: true });

    const ipA = "203.0.113.50";
    const ipB = "203.0.113.60";
    for (let i = 0; i < 5; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/register", {
        body: REGISTER_INVALID_BODY,
        headers: { "X-Forwarded-For": ipA },
      });
      expect(res.status).toBe(400);
    }
    expect(limiter.size).toBe(1);
    const limited = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_INVALID_BODY,
      headers: { "X-Forwarded-For": ipA },
    });
    expectRateLimited(limited, 5);

    // 推进 10 分钟 + 1 秒：A 的记录已过期
    clock.advance(600_000 + 1_000);
    const bRes = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_INVALID_BODY,
      headers: { "X-Forwarded-For": ipB },
    });
    expect(bRes.status).toBe(400);
    // 过期桶已被清理：仅剩 B 的桶
    expect(limiter.size).toBe(1);

    // A 已恢复（不再是 429）
    const aAgain = await ctx.request("POST", "/api/accounts/register", {
      body: REGISTER_INVALID_BODY,
      headers: { "X-Forwarded-For": ipA },
    });
    expect(aAgain.status).toBe(400);
    expect(limiter.size).toBe(2);
  });

  it("429 日志只记录桶名与方法，不含请求体、邮箱、密码、用户名或 IP", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const clock = makeClock();
    const ctx = await setup({ disabled: false, now: clock.now });
    const secretPassword = "super-secret-password";
    // 非法用户名（含感叹号）→ 400 INVALID_USERNAME，且每次均计数
    const username = "Leaky!User";

    for (let i = 0; i < 5; i += 1) {
      const res = await ctx.request("POST", "/api/accounts/register", {
        body: { username, password: secretPassword },
        headers: { "X-Forwarded-For": "198.51.100.77" },
      });
      expect(res.status).toBe(400);
    }
    const limited = await ctx.request("POST", "/api/accounts/register", {
      body: { username, password: secretPassword },
      headers: { "X-Forwarded-For": "198.51.100.77" },
    });
    expectRateLimited(limited, 5);

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = String(warnSpy.mock.calls[0]?.[0] ?? "");
    expect(logged).toContain("accounts:register");
    expect(logged).toContain("RATE_LIMITED");
    expect(logged).not.toContain(secretPassword);
    expect(logged).not.toContain(username);
    expect(logged).not.toContain("198.51.100.77");
    expect(logged).not.toContain("127.0.0.1");
  });

  it("可注入 onLimit 回调：仅接收 bucket 与 method，不携带请求内容", async () => {
    const events: Array<{ bucket: string; method: string }> = [];
    const ctx = await setup({ disabled: false, onLimit: (event) => events.push(event) });
    for (let i = 0; i < 20; i += 1) {
      await ctx.request("POST", "/api/agent/chat", { body: AGENT_VALID_BODY });
    }
    const limited = await ctx.request("POST", "/api/agent/chat", { body: AGENT_VALID_BODY });
    expect(limited.status).toBe(429);
    expect(events).toEqual([{ bucket: "agent:chat", method: "POST" }]);
  });
});
