/**
 * M3 测试辅助：临时 SQLite + 真实 content + 完整依赖装配的 HTTP 测试上下文。
 * 仅测试使用；使用低开销 scrypt 参数（N=1024）加速注册/登录测试。
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DatabaseSync } from "node:sqlite";
import { createApp } from "../../src/app.js";
import { openDatabase } from "../../src/db/database.js";
import type { RateLimitOptions } from "../../src/middleware/rateLimit.js";
import {
  createAccountService,
  type AccountService,
  type ScryptParams,
} from "../../src/services/accountService.js";
import { createClueMailLogService } from "../../src/services/clueMailService.js";
import { loadContentStore, type ContentStore } from "../../src/services/contentService.js";
import {
  createLeaderboardService,
  type LeaderboardService,
} from "../../src/services/leaderboardService.js";
import {
  createMailService,
  parseSmtpConfig,
  type MailService,
} from "../../src/services/mailService.js";
import { createPasswordResetService } from "../../src/services/passwordResetService.js";
import { createPlayerService, type PlayerService } from "../../src/services/playerService.js";
import {
  createSettlementService,
  type SettlementService,
} from "../../src/services/settlementService.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
export const CONTENT_DIR = path.resolve(TEST_DIR, "../../../content");
const silentLogger = { warn: () => undefined, error: () => undefined };

/** 测试加速用低开销 scrypt 参数（仅测试） */
export const FAST_SCRYPT_PARAMS: ScryptParams = { N: 1024, r: 8, p: 1 };

export interface RequestOptions {
  token?: string;
  body?: unknown;
  rawBody?: string;
  /** 额外请求头（如 X-Forwarded-For；测试限流用） */
  headers?: Record<string, string>;
}

export interface TestResponse {
  status: number;
  text: string;
  body: unknown;
  /** 响应头（fetch Headers；如 Retry-After / RateLimit-*） */
  headers: Headers;
}

export interface M3Context {
  baseUrl: string;
  db: DatabaseSync;
  dbPath: string;
  tmpDir: string;
  server: Server;
  contentStore: ContentStore;
  playerService: PlayerService;
  accountService: AccountService;
  leaderboardService: LeaderboardService;
  settlementService: SettlementService;
  request(method: string, urlPath: string, options?: RequestOptions): Promise<TestResponse>;
  close(): Promise<void>;
}

export interface M3ContextOptions {
  scryptParams?: ScryptParams;
  /**
   * 限流配置：缺省禁用（既有测试会从同一 IP 连发多次 register/login/clue-email/agent 请求）。
   * 专门测试限流时传入 `{ disabled: false }` 或自定义 rules/now/trustProxy/limiter。
   */
  rateLimit?: RateLimitOptions;
  /** 可注入邮件服务（限流测试中用于验证 clue-email 超限不进入发信逻辑） */
  mailService?: MailService;
  /** 可注入时钟（毫秒），用于测试验证码冷却/过期 */
  now?: () => number;
}

export async function createM3Context(
  options: M3ContextOptions = {},
): Promise<M3Context> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "m3-backend-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const db = openDatabase(dbPath);
  const contentStore = loadContentStore(CONTENT_DIR, silentLogger);
  const playerService = createPlayerService(db);
  const clueMailLogService = createClueMailLogService(db);
  const mailService =
    options.mailService ??
    createMailService(parseSmtpConfig({}), {
      async sendMail() {
        throw new Error("tests must not send real mail");
      },
    });
  const accountService = createAccountService(db, playerService, {
    scryptParams: options.scryptParams ?? FAST_SCRYPT_PARAMS,
  });
  const passwordResetService = createPasswordResetService(db, playerService, mailService, {
    scryptParams: options.scryptParams ?? FAST_SCRYPT_PARAMS,
    now: options.now,
  });
  const leaderboardService = createLeaderboardService(db);
  const settlementService = createSettlementService({
    playerService,
    contentStore,
    accountService,
    leaderboardService,
  });
  const app = createApp({
    contentDir: CONTENT_DIR,
    contentStore,
    playerService,
    clueMailLogService,
    mailService,
    accountService,
    passwordResetService,
    leaderboardService,
    settlementService,
    rateLimit: options.rateLimit ?? { disabled: true },
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  const request = async (
    method: string,
    urlPath: string,
    opts: RequestOptions = {},
  ): Promise<TestResponse> => {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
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
    return { status: response.status, text, body: parsed, headers: response.headers };
  };

  return {
    baseUrl,
    db,
    dbPath,
    tmpDir,
    server,
    contentStore,
    playerService,
    accountService,
    leaderboardService,
    settlementService,
    request,
    async close(): Promise<void> {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      try {
        db.close();
      } catch {
        // 忽略
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    },
  };
}

export function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected object");
  }
  return value as Record<string, unknown>;
}

export function errorCode(body: unknown): unknown {
  return asObject(asObject(body).error).code;
}

export function errorMessage(body: unknown): unknown {
  return asObject(asObject(body).error).message;
}
