import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/db/database.js";
import { createClueMailLogService } from "../src/services/clueMailService.js";
import {
  hasKeyInfoFound,
  parseClueEmailRequest,
} from "../src/services/clueMailValidator.js";
import { loadContentStore } from "../src/services/contentService.js";
import {
  createMailService,
  parseSmtpConfig,
  type MailService,
  type MailTransporter,
  type OutgoingMail,
} from "../src/services/mailService.js";
import { createPlayerService } from "../src/services/playerService.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = path.resolve(TEST_DIR, "../../content");
const silentLogger = { warn: () => undefined, error: () => undefined };
const FAKE_PASS = "fake-auth-code-for-tests";

class MockTransporter implements MailTransporter {
  calls = 0;
  messages: OutgoingMail[] = [];
  failures: Error[] = [];
  gate: Promise<void> | null = null;

  async sendMail(message: OutgoingMail): Promise<unknown> {
    this.calls += 1;
    if (this.gate) await this.gate;
    const failure = this.failures.shift();
    if (failure) throw failure;
    this.messages.push(message);
    return { messageId: "mock-message-id" };
  }
}

interface RequestOptions {
  token?: string;
  body?: unknown;
  rawBody?: string;
  omitAuthHeader?: boolean;
}

interface TestResponse {
  status: number;
  text: string;
  body: unknown;
}

interface TestContext {
  baseUrl: string;
  db: DatabaseSync;
  dbPath: string;
  transporter: MockTransporter;
  server: Server;
  request(method: string, urlPath: string, options?: RequestOptions): Promise<TestResponse>;
}

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    if (!cleanup) continue;
    try {
      await cleanup();
    } catch {
      // 忽略清理异常
    }
  }
  vi.restoreAllMocks();
});

async function createTestContext(options: {
  mailServiceFactory?: (transporter: MockTransporter) => MailService;
} = {}): Promise<TestContext> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "clue-email-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const db = openDatabase(dbPath);
  const contentStore = loadContentStore(CONTENT_DIR, silentLogger);
  const playerService = createPlayerService(db);
  const clueMailLogService = createClueMailLogService(db);
  const transporter = new MockTransporter();
  const defaultConfig = parseSmtpConfig({ SMTP_USER: "creator@test.local", SMTP_PASS: FAKE_PASS });
  const mailService = options.mailServiceFactory
    ? options.mailServiceFactory(transporter)
    : createMailService(defaultConfig, transporter);
  const app = createApp({
    contentDir: CONTENT_DIR,
    contentStore,
    playerService,
    clueMailLogService,
    mailService,
    // 本文件聚焦邮件业务逻辑，同一 IP 会连发多次 clue-email：禁用应用级限流
    rateLimit: { disabled: true },
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  cleanups.push(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const request = async (
    method: string,
    urlPath: string,
    opts: RequestOptions = {},
  ): Promise<TestResponse> => {
    const headers: Record<string, string> = {};
    if (opts.token !== undefined) headers.Authorization = `Bearer ${opts.token}`;
    let body: string | undefined;
    if (opts.rawBody !== undefined) {
      headers["Content-Type"] = "application/json";
      body = opts.rawBody;
    } else if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.body);
    }
    const response = await fetch(`${baseUrl}${urlPath}`, { method, headers, body });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = null;
    }
    return { status: response.status, text, body: parsed };
  };

  return { baseUrl, db, dbPath, transporter, server, request };
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected object");
  }
  return value as Record<string, unknown>;
}

function errorCode(body: unknown): unknown {
  return asObject(asObject(body).error).code;
}

function errorMessage(body: unknown): unknown {
  return asObject(asObject(body).error).message;
}

function makeState(keyInfoFound: boolean): Record<string, unknown> {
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
        flags: { keyInfoFound },
        notes: "",
        stats: { wrongAttempts: 0, hintsUsed: 0 },
      },
    },
  };
}

async function createPlayer(
  ctx: TestContext,
  options: { keyInfoFound?: boolean; saveState?: boolean } = {},
): Promise<{ playerId: string; token: string }> {
  const created = await ctx.request("POST", "/api/players");
  expect(created.status).toBe(201);
  const createdBody = asObject(created.body);
  const playerId = String(createdBody.playerId);
  const token = String(createdBody.token);
  if (options.saveState !== false) {
    const state = makeState(options.keyInfoFound === true);
    const saved = await ctx.request("PUT", `/api/players/${playerId}/state`, {
      token,
      body: { state },
    });
    expect(saved.status).toBe(200);
  }
  return { playerId, token };
}

function clueMailLogRows(
  db: DatabaseSync,
): Array<{ player_id: string; chapter_id: string; sent_at: string }> {
  return db
    .prepare("SELECT player_id, chapter_id, sent_at FROM clue_mail_log")
    .all() as unknown as Array<{
    player_id: string;
    chapter_id: string;
    sent_at: string;
  }>;
}

describe("clueMailValidator 纯函数", () => {
  it("邮箱校验：trim、必填、长度上限 254、基本格式；chapterId 缺省 chapter-01", () => {
    expect(parseClueEmailRequest({ email: "  player@example.com  " })).toEqual({
      ok: true,
      email: "player@example.com",
      chapterId: "chapter-01",
    });
    expect(parseClueEmailRequest({ email: "a@b.c" })).toEqual({
      ok: true,
      email: "a@b.c",
      chapterId: "chapter-01",
    });
    const localAtLimit = "a".repeat(248) + "@b.com";
    expect(localAtLimit.length).toBe(254);
    expect(parseClueEmailRequest({ email: localAtLimit })).toEqual({
      ok: true,
      email: localAtLimit,
      chapterId: "chapter-01",
    });
    expect(parseClueEmailRequest({ email: "a".repeat(249) + "@b.com" })).toEqual({ ok: false });

    const invalidBodies: unknown[] = [
      null,
      undefined,
      "player@example.com",
      [],
      {},
      { email: 123 },
      { email: null },
      { email: ["player@example.com"] },
      { email: "" },
      { email: "   " },
      { email: "no-at-sign" },
      { email: "a@b" },
      { email: "a b@example.com" },
      { email: "a@@b.com" },
    ];
    for (const body of invalidBodies) {
      expect(parseClueEmailRequest(body), JSON.stringify(body)).toEqual({ ok: false });
    }
  });

  it("chapterId 解析：缺省 chapter-01、合法值保留、非字符串/空白/非法字符返回 null（→404）", () => {
    expect(parseClueEmailRequest({ email: "a@b.c", chapterId: "chapter-02" })).toEqual({
      ok: true,
      email: "a@b.c",
      chapterId: "chapter-02",
    });
    expect(parseClueEmailRequest({ email: "a@b.c", chapterId: "  chapter-02  " })).toEqual({
      ok: true,
      email: "a@b.c",
      chapterId: "chapter-02",
    });
    // 缺少章节不合法：由路由返回 404 CHAPTER_NOT_FOUND（不是 400）
    for (const chapterId of [null, 123, "", "   ", "chapter/02", "chapter 02", "chapter-02/../x", {}, []]) {
      const result = parseClueEmailRequest({ email: "a@b.c", chapterId });
      expect(result, JSON.stringify(chapterId)).toEqual({ ok: true, email: "a@b.c", chapterId: null });
    }
  });

  it("hasKeyInfoFound 仅认可 chapters['chapter-01'].flags.keyInfoFound === true", () => {
    expect(hasKeyInfoFound(null)).toBe(false);
    expect(hasKeyInfoFound({})).toBe(false);
    expect(hasKeyInfoFound(makeState(true))).toBe(true);
    expect(hasKeyInfoFound(makeState(false))).toBe(false);
    expect(
      hasKeyInfoFound({
        chapters: { "chapter-01": { flags: { keyInfoFound: "true" } } },
      }),
    ).toBe(false);
    expect(hasKeyInfoFound({ chapters: { "chapter-02": { flags: { keyInfoFound: true } } } })).toBe(false);
    expect(hasKeyInfoFound({ chapters: { "chapter-01": { flags: null } } })).toBe(false);
  });
});

describe("parseSmtpConfig 环境变量解析", () => {
  it("缺少 SMTP_USER 或 SMTP_PASS 视为未配置", () => {
    expect(parseSmtpConfig({})).toBeNull();
    expect(parseSmtpConfig({ SMTP_USER: "creator@qq.com" })).toBeNull();
    expect(parseSmtpConfig({ SMTP_PASS: "auth-code" })).toBeNull();
    expect(parseSmtpConfig({ SMTP_USER: "   ", SMTP_PASS: "auth-code" })).toBeNull();
    expect(parseSmtpConfig({ SMTP_USER: "creator@qq.com", SMTP_PASS: "  " })).toBeNull();
  });

  it("默认值：smtp.qq.com / 465 / secure=true / from=SMTP_USER", () => {
    const config = parseSmtpConfig({ SMTP_USER: "creator@qq.com", SMTP_PASS: "auth-code" });
    expect(config).toEqual({
      host: "smtp.qq.com",
      port: 465,
      secure: true,
      user: "creator@qq.com",
      pass: "auth-code",
      from: "creator@qq.com",
    });
  });

  it("支持自定义 host/port/secure/from", () => {
    const config = parseSmtpConfig({
      SMTP_HOST: "smtp.example.com",
      SMTP_PORT: "587",
      SMTP_SECURE: "false",
      SMTP_USER: "creator@example.com",
      SMTP_PASS: "auth-code",
      MAIL_FROM: "noreply@example.com",
    });
    expect(config).toEqual({
      host: "smtp.example.com",
      port: 587,
      secure: false,
      user: "creator@example.com",
      pass: "auth-code",
      from: "noreply@example.com",
    });
  });

  it("非法端口回退默认值", () => {
    const config = parseSmtpConfig({
      SMTP_PORT: "not-a-port",
      SMTP_USER: "creator@qq.com",
      SMTP_PASS: "auth-code",
    });
    expect(config?.port).toBe(465);
  });
});

describe("POST /api/players/:playerId/clue-email", () => {
  it("成功发送：使用 clueEmail 的 subject/text，写入 clue_mail_log，响应/DB 不含邮箱", async () => {
    const ctx = await createTestContext();
    const chapter = loadContentStore(CONTENT_DIR, silentLogger).getChapter("chapter-01")!;
    expect(chapter.clueEmail).toBeDefined();
    const { playerId, token } = await createPlayer(ctx, { keyInfoFound: true });
    const email = "Puzzle.Player@Example.com";

    const res = await ctx.request("POST", `/api/players/${playerId}/clue-email`, {
      token,
      body: { email: `  ${email}  ` },
    });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ sent: true });
    expect(res.text).not.toContain(email);
    expect(res.text.toLowerCase()).not.toContain(email.toLowerCase());

    // 发送内容来自 chapter.json 的 clueEmail，收件人为 trim 后的邮箱
    expect(ctx.transporter.calls).toBe(1);
    expect(ctx.transporter.messages).toHaveLength(1);
    expect(ctx.transporter.messages[0]).toEqual({
      from: "creator@test.local",
      to: email,
      subject: chapter.clueEmail!.subject,
      text: chapter.clueEmail!.text,
    });
    expect(ctx.transporter.messages[0].subject).toBe("来自旧电脑的后续线索");
    expect(ctx.transporter.messages[0].text).toContain("http://codehub.internal");

    // 数据库：clue_mail_log 为 player_id/chapter_id/sent_at 三列，不存邮箱
    const columns = (ctx.db.prepare("PRAGMA table_info(clue_mail_log)").all() as unknown as Array<{
      name: string;
    }>).map((column) => column.name);
    expect(columns).toEqual(["player_id", "chapter_id", "sent_at"]);
    const rows = clueMailLogRows(ctx.db);
    expect(rows).toHaveLength(1);
    expect(rows[0].player_id).toBe(playerId);
    expect(rows[0].chapter_id).toBe("chapter-01");
    expect(rows[0].sent_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);

    // 原始数据库文件与存档中均不出现邮箱
    const rawDb = fs.readFileSync(ctx.dbPath);
    expect(rawDb.includes(email)).toBe(false);
    expect(rawDb.includes(email.toLowerCase())).toBe(false);
    const stateRes = await ctx.request("GET", `/api/players/${playerId}/state`, { token });
    expect(stateRes.text).not.toContain(email);
    expect(stateRes.text.toLowerCase()).not.toContain(email.toLowerCase());
  });

  it("重复发送返回 409 CLUE_ALREADY_SENT，且不会再次调用发送", async () => {
    const ctx = await createTestContext();
    const { playerId, token } = await createPlayer(ctx, { keyInfoFound: true });

    const first = await ctx.request("POST", `/api/players/${playerId}/clue-email`, {
      token,
      body: { email: "first@example.com" },
    });
    expect(first.status).toBe(200);
    expect(ctx.transporter.calls).toBe(1);

    const second = await ctx.request("POST", `/api/players/${playerId}/clue-email`, {
      token,
      body: { email: "second@example.com" },
    });
    expect(second.status).toBe(409);
    expect(errorCode(second.body)).toBe("CLUE_ALREADY_SENT");
    expect(second.text).not.toContain("second@example.com");
    expect(second.text).not.toContain("first@example.com");
    expect(ctx.transporter.calls).toBe(1);
    expect(clueMailLogRows(ctx.db)).toHaveLength(1);
  });

  it("并发提交：只有一个请求成功发送，另一个返回 409", async () => {
    const ctx = await createTestContext();
    const { playerId, token } = await createPlayer(ctx, { keyInfoFound: true });
    let releaseGate: () => void = () => undefined;
    ctx.transporter.gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });

    const p1 = ctx.request("POST", `/api/players/${playerId}/clue-email`, {
      token,
      body: { email: "concurrent-a@example.com" },
    });
    const p2 = ctx.request("POST", `/api/players/${playerId}/clue-email`, {
      token,
      body: { email: "concurrent-b@example.com" },
    });
    while (ctx.transporter.calls < 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    releaseGate();
    const [r1, r2] = await Promise.all([p1, p2]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);
    expect(ctx.transporter.calls).toBe(1);
    expect(ctx.transporter.messages).toHaveLength(1);
    expect(clueMailLogRows(ctx.db)).toHaveLength(1);
  });

  it("邮箱格式非法/请求体非法返回 400 INVALID_EMAIL", async () => {
    const ctx = await createTestContext();
    const { playerId, token } = await createPlayer(ctx, { keyInfoFound: true });
    const url = `/api/players/${playerId}/clue-email`;

    const invalidBodies: unknown[] = [
      {},
      { email: 123 },
      { email: null },
      { email: "" },
      { email: "   " },
      { email: "no-at-sign" },
      { email: "a@b" },
      { email: "a b@example.com" },
      { email: "a@@b.com" },
      { email: ["player@example.com"] },
      { email: `${"a".repeat(249)}@b.com` },
      [],
    ];
    for (const body of invalidBodies) {
      const res = await ctx.request("POST", url, { token, body });
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_EMAIL");
      expect(res.text).not.toContain("player@example.com");
      expect(res.text).not.toContain("a".repeat(249));
    }

    const malformed = await ctx.request("POST", url, { token, rawBody: "{ not json" });
    expect(malformed.status).toBe(400);
    expect(errorCode(malformed.body)).toBe("INVALID_EMAIL");

    const noBody = await ctx.request("POST", url, { token });
    expect(noBody.status).toBe(400);
    expect(errorCode(noBody.body)).toBe("INVALID_EMAIL");

    expect(ctx.transporter.calls).toBe(0);
    expect(clueMailLogRows(ctx.db)).toHaveLength(0);
  });

  it("未鉴权 401、玩家不存在 404", async () => {
    const ctx = await createTestContext();
    const { playerId, token } = await createPlayer(ctx, { keyInfoFound: true });
    const url = `/api/players/${playerId}/clue-email`;

    const missingAuth = await ctx.request("POST", url, { body: { email: "player@example.com" } });
    expect(missingAuth.status).toBe(401);
    expect(errorCode(missingAuth.body)).toBe("UNAUTHORIZED");

    const wrongToken = await ctx.request("POST", url, {
      token: `${token}-wrong`,
      body: { email: "player@example.com" },
    });
    expect(wrongToken.status).toBe(401);
    expect(errorCode(wrongToken.body)).toBe("UNAUTHORIZED");

    const notFound = await ctx.request("POST", "/api/players/no-such-player/clue-email", {
      token,
      body: { email: "player@example.com" },
    });
    expect(notFound.status).toBe(404);
    expect(errorCode(notFound.body)).toBe("PLAYER_NOT_FOUND");

    expect(ctx.transporter.calls).toBe(0);
    expect(clueMailLogRows(ctx.db)).toHaveLength(0);
  });

  it("未找到关键信息（未存档 / keyInfoFound=false / flags 缺失）返回 403 KEY_INFO_NOT_FOUND", async () => {
    const ctx = await createTestContext();

    // 未存档（state 为 null）
    const noState = await createPlayer(ctx, { saveState: false });
    const resNoState = await ctx.request(
      "POST",
      `/api/players/${noState.playerId}/clue-email`,
      { token: noState.token, body: { email: "player@example.com" } },
    );
    expect(resNoState.status).toBe(403);
    expect(errorCode(resNoState.body)).toBe("KEY_INFO_NOT_FOUND");

    // keyInfoFound = false
    const notFound = await createPlayer(ctx, { keyInfoFound: false });
    const resFalse = await ctx.request(
      "POST",
      `/api/players/${notFound.playerId}/clue-email`,
      { token: notFound.token, body: { email: "player@example.com" } },
    );
    expect(resFalse.status).toBe(403);
    expect(errorCode(resFalse.body)).toBe("KEY_INFO_NOT_FOUND");

    // 存档结构缺失 flags
    const noFlags = await createPlayer(ctx, { saveState: false });
    const saved = await ctx.request("PUT", `/api/players/${noFlags.playerId}/state`, {
      token: noFlags.token,
      body: { state: { schemaVersion: 1, chapters: { "chapter-01": { unlockedAccounts: ["guest"] } } } },
    });
    expect(saved.status).toBe(200);
    const resNoFlags = await ctx.request(
      "POST",
      `/api/players/${noFlags.playerId}/clue-email`,
      { token: noFlags.token, body: { email: "player@example.com" } },
    );
    expect(resNoFlags.status).toBe(403);
    expect(errorCode(resNoFlags.body)).toBe("KEY_INFO_NOT_FOUND");

    expect(ctx.transporter.calls).toBe(0);
    expect(clueMailLogRows(ctx.db)).toHaveLength(0);
  });

  it("SMTP 未配置返回 503 MAIL_NOT_CONFIGURED，不占用记录，配置后重试可成功", async () => {
    const config = parseSmtpConfig({ SMTP_USER: "creator@test.local", SMTP_PASS: FAKE_PASS });
    expect(config).not.toBeNull();
    let active: MailService | null = null;
    let configuredService: MailService | null = null;
    const ctx = await createTestContext({
      mailServiceFactory: (transporter) => {
        configuredService = createMailService(config, transporter);
        active = createMailService(null, transporter);
        return {
          isConfigured: () => (active ? active.isConfigured() : false),
          sendClueEmail: (to, content) => {
            if (!active) throw new Error("mail service not initialized");
            return active.sendClueEmail(to, content);
          },
          sendPasswordResetCode: (to, content) => {
            if (!active) throw new Error("mail service not initialized");
            return active.sendPasswordResetCode(to, content);
          },
        };
      },
    });
    const { playerId, token } = await createPlayer(ctx, { keyInfoFound: true });
    const url = `/api/players/${playerId}/clue-email`;

    const first = await ctx.request("POST", url, { token, body: { email: "player@example.com" } });
    expect(first.status).toBe(503);
    expect(errorCode(first.body)).toBe("MAIL_NOT_CONFIGURED");
    expect(first.text).not.toContain("player@example.com");
    expect(ctx.transporter.calls).toBe(0);
    expect(clueMailLogRows(ctx.db)).toHaveLength(0);

    // 配置 SMTP 后同一玩家可重试成功
    active = configuredService;
    const second = await ctx.request("POST", url, { token, body: { email: "player@example.com" } });
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ sent: true });
    expect(ctx.transporter.calls).toBe(1);
    expect(clueMailLogRows(ctx.db)).toHaveLength(1);
  });

  it("SMTP 发送失败返回 502 MAIL_SEND_FAILED（不含原始错误/邮箱/凭据），占位行被删除可重试成功", async () => {
    const ctx = await createTestContext();
    const { playerId, token } = await createPlayer(ctx, { keyInfoFound: true });
    const email = "retry.player@example.com";
    const url = `/api/players/${playerId}/clue-email`;

    ctx.transporter.failures.push(
      new Error(`535 auth failed for ${email} with pass ${FAKE_PASS} at smtp.qq.com`),
    );

    const failed = await ctx.request("POST", url, { token, body: { email } });
    expect(failed.status).toBe(502);
    expect(errorCode(failed.body)).toBe("MAIL_SEND_FAILED");
    expect(failed.text).not.toContain("535");
    expect(failed.text).not.toContain("smtp.qq.com");
    expect(failed.text).not.toContain(email);
    expect(failed.text).not.toContain(FAKE_PASS);
    expect(ctx.transporter.calls).toBe(1);
    expect(clueMailLogRows(ctx.db)).toHaveLength(0);

    const retried = await ctx.request("POST", url, { token, body: { email } });
    expect(retried.status).toBe(200);
    expect(retried.body).toEqual({ sent: true });
    expect(ctx.transporter.calls).toBe(2);
    expect(ctx.transporter.messages).toHaveLength(1);
    expect(clueMailLogRows(ctx.db)).toHaveLength(1);
    expect(clueMailLogRows(ctx.db)[0].player_id).toBe(playerId);
  });

  it("隐私：响应、DB、存档与 console 日志中均不出现玩家邮箱、凭据或邮件正文", async () => {
    const spies = [
      vi.spyOn(console, "log").mockImplementation(() => undefined),
      vi.spyOn(console, "info").mockImplementation(() => undefined),
      vi.spyOn(console, "warn").mockImplementation(() => undefined),
      vi.spyOn(console, "error").mockImplementation(() => undefined),
      vi.spyOn(console, "debug").mockImplementation(() => undefined),
    ];
    const ctx = await createTestContext();
    const { playerId, token } = await createPlayer(ctx, { keyInfoFound: true });
    const email = "privacy.check.unique@example.com";
    const url = `/api/players/${playerId}/clue-email`;

    // 先制造一次 502（原始错误里带邮箱与授权码），再成功发送
    ctx.transporter.failures.push(new Error(`SMTP error recipient=${email} pass=${FAKE_PASS}`));
    const failed = await ctx.request("POST", url, { token, body: { email } });
    expect(failed.status).toBe(502);
    const ok = await ctx.request("POST", url, { token, body: { email } });
    expect(ok.status).toBe(200);

    const logged = spies
      .flatMap((spy) => spy.mock.calls)
      .map((args) =>
        args
          .map((arg) => (typeof arg === "string" ? arg : arg instanceof Error ? arg.message : JSON.stringify(arg)))
          .join(" "),
      )
      .join("\n");
    const dbContent = clueMailLogRows(ctx.db);
    const rawDb = fs.readFileSync(ctx.dbPath).toString("latin1");
    const stateRow = ctx.db.prepare("SELECT state_json FROM saves WHERE player_id = ?").get(playerId) as
      | { state_json: string }
      | undefined;

    for (const haystack of [
      logged,
      JSON.stringify(dbContent),
      rawDb,
      JSON.stringify(failed.body),
      failed.text,
      JSON.stringify(ok.body),
      ok.text,
      stateRow?.state_json ?? "",
    ]) {
      expect(haystack).not.toContain(email);
      expect(haystack).not.toContain(email.toLowerCase());
      expect(haystack).not.toContain(FAKE_PASS);
      expect(haystack).not.toContain("来自旧电脑的后续线索");
      expect(haystack).not.toContain("codehub.internal");
    }
  });

  it("GET /api/chapters/chapter-01/content 原样下发 clueEmail，且仍不泄露任何答案", async () => {
    const ctx = await createTestContext();
    const chapter = loadContentStore(CONTENT_DIR, silentLogger).getChapter("chapter-01")!;
    const res = await ctx.request("GET", "/api/chapters/chapter-01/content");
    expect(res.status).toBe(200);
    const content = asObject(res.body);
    expect(content.clueEmail).toEqual(chapter.clueEmail);
    expect(content.clueEmail).toEqual({
      subject: "来自旧电脑的后续线索",
      text: "你好，\n恭喜完成第一章《尘封的程序员旧电脑》。\n\n接下来的线索，还藏在你来过的地方：\nhttp://codehub.internal\n\n登录进去，看看里面有什么新东西。\n——解谜游戏创作者",
    });
    expect(res.text).not.toContain("\"answer\"");
    const forbidden = [
      "0713hello-world",
      "0713hello world",
      "0215",
      "root:admin",
      "sys_2003lin",
      "贝克街221B",
      "admin:hy_admin",
      "zhouyi:oldtrafford",
      "matchday99",
      "STOP",
    ];
    for (const secret of forbidden) {
      expect(res.text, `content 不应包含 ${secret}`).not.toContain(secret);
    }
  });
});
