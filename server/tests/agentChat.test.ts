import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AgentNotConfiguredError,
  AgentUpstreamError,
  createAgentChatService,
  extractLlmReply,
} from "../src/agent/agentChatService.js";
import {
  AGENT_SYSTEM_PROMPT,
  buildUpstreamMessages,
  summarizeContext,
  validateAgentChatRequest,
} from "../src/agent/agentChatValidator.js";
import { DEFAULT_LLM_BASE_URL, DEFAULT_LLM_MODEL, LLM_TIMEOUT_MS, parseLlmConfig } from "../src/agent/llmConfig.js";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/db/database.js";
import { createClueMailLogService } from "../src/services/clueMailService.js";
import { loadContentStore } from "../src/services/contentService.js";
import { createMailService } from "../src/services/mailService.js";
import { createPlayerService } from "../src/services/playerService.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = path.resolve(TEST_DIR, "../../content");
const silentLogger = { warn: () => undefined, error: () => undefined };

const TEST_API_KEY = "sk-test-secret-key-should-never-leak";
const TEST_BASE_URL = "http://llm.mock.local/v1";
const TEST_MODEL = "test-model";

interface RequestOptions {
  body?: unknown;
  rawBody?: string;
  headers?: Record<string, string>;
}

interface TestResponse {
  status: number;
  text: string;
  body: unknown;
}

interface TestContext {
  baseUrl: string;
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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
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

function makeConfig(env: NodeJS.ProcessEnv = {}) {
  return parseLlmConfig({
    LLM_API_KEY: TEST_API_KEY,
    LLM_BASE_URL: TEST_BASE_URL,
    LLM_MODEL: TEST_MODEL,
    ...env,
  });
}

async function createTestContext(options: {
  configured?: boolean;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
} = {}): Promise<{ ctx: TestContext; db: DatabaseSync; dbPath: string; tmpDir: string }> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-chat-test-"));
  const dbPath = path.join(tmpDir, "test.db");
  const db = openDatabase(dbPath);
  const contentStore = loadContentStore(CONTENT_DIR, silentLogger);
  const playerService = createPlayerService(db);
  const clueMailLogService = createClueMailLogService(db);
  const mailService = createMailService(null);
  const config = options.configured === false ? null : makeConfig();
  const fetchImpl =
    options.fetchImpl ??
    (vi.fn(async () => {
      throw new Error("unexpected upstream fetch");
    }) as unknown as typeof fetch);
  const agentService = createAgentChatService(config, {
    fetchImpl,
    timeoutMs: options.timeoutMs ?? LLM_TIMEOUT_MS,
  });
  const app = createApp({
    contentDir: CONTENT_DIR,
    contentStore,
    playerService,
    clueMailLogService,
    mailService,
    agentService,
    // 本文件聚焦对话代理逻辑，同一 IP 会连发多次 agent/chat：禁用应用级限流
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
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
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

  return { ctx: { baseUrl, server, request }, db, dbPath, tmpDir };
}

const VALID_BODY = {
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

describe("parseLlmConfig（环境变量解析）", () => {
  it("缺少/空白 LLM_API_KEY 视为未配置", () => {
    expect(parseLlmConfig({})).toBeNull();
    expect(parseLlmConfig({ LLM_API_KEY: "" })).toBeNull();
    expect(parseLlmConfig({ LLM_API_KEY: "   " })).toBeNull();
    expect(parseLlmConfig({ LLM_BASE_URL: TEST_BASE_URL, LLM_MODEL: "m" })).toBeNull();
  });

  it("默认值：OpenAI 兼容地址、gpt-4o-mini、12s 超时", () => {
    expect(parseLlmConfig({ LLM_API_KEY: "  sk-abc  " })).toEqual({
      apiKey: "sk-abc",
      baseUrl: DEFAULT_LLM_BASE_URL,
      model: DEFAULT_LLM_MODEL,
      timeoutMs: LLM_TIMEOUT_MS,
    });
    expect(DEFAULT_LLM_BASE_URL).toBe("https://api.openai.com/v1");
    expect(DEFAULT_LLM_MODEL).toBe("gpt-4o-mini");
    expect(LLM_TIMEOUT_MS).toBe(12_000);
  });

  it("支持自定义 baseUrl/model，去掉末尾斜杠；非法 baseUrl 回退默认值", () => {
    expect(
      parseLlmConfig({
        LLM_API_KEY: "sk-abc",
        LLM_BASE_URL: " http://localhost:9999/v1/ ",
        LLM_MODEL: "  my-model ",
      }),
    ).toEqual({
      apiKey: "sk-abc",
      baseUrl: "http://localhost:9999/v1",
      model: "my-model",
      timeoutMs: LLM_TIMEOUT_MS,
    });
    expect(parseLlmConfig({ LLM_API_KEY: "sk-abc", LLM_BASE_URL: "not-a-url" })?.baseUrl).toBe(
      DEFAULT_LLM_BASE_URL,
    );
    expect(parseLlmConfig({ LLM_API_KEY: "sk-abc", LLM_MODEL: "   " })?.model).toBe(DEFAULT_LLM_MODEL);
  });
});

describe("validateAgentChatRequest（请求体校验）", () => {
  it("合法请求：history 可省略（默认 []）；200 字 message 与 10 条×500 字 history 边界可接受", () => {
    const minimal = validateAgentChatRequest({ message: "你好", context: {} });
    expect(minimal).toEqual({ ok: true, request: { message: "你好", context: {}, history: [] } });

    const trimmed = validateAgentChatRequest({
      message: "  你好  ",
      context: {},
      history: [{ role: "user", content: "  在吗  " }],
    });
    expect(trimmed.ok).toBe(true);
    if (trimmed.ok) {
      expect(trimmed.request.message).toBe("你好");
      expect(trimmed.request.history).toEqual([{ role: "user", content: "在吗" }]);
    }

    const boundary = validateAgentChatRequest({
      message: "喵".repeat(200),
      context: { chapterId: "chapter-01" },
      history: Array.from({ length: 10 }, (_, i) => ({
        role: i % 2 === 0 ? "user" : "assistant",
        content: "字".repeat(500),
      })),
    });
    expect(boundary.ok).toBe(true);
    if (boundary.ok) {
      expect(boundary.request.message).toHaveLength(200);
      expect(boundary.request.history).toHaveLength(10);
      expect(boundary.request.history[0]?.content).toHaveLength(500);
    }
  });

  it("非法请求体：非对象 / message 非法或超长 / context 非对象 / history 非法或超限", () => {
    const invalidBodies: unknown[] = [
      null,
      undefined,
      "hello",
      "你好",
      123,
      [],
      {},
      { message: 123, context: {} },
      { message: null, context: {} },
      { message: "", context: {} },
      { message: "   \t ", context: {} },
      { message: "喵".repeat(201), context: {} },
      { message: "你好" },
      { message: "你好", context: null },
      { message: "你好", context: [] },
      { message: "你好", context: "chapter-01" },
      { message: "你好", context: {}, history: "bad" },
      { message: "你好", context: {}, history: null },
      { message: "你好", context: {}, history: [null] },
      { message: "你好", context: {}, history: ["hi"] },
      { message: "你好", context: {}, history: [{ role: "system", content: "x" }] },
      { message: "你好", context: {}, history: [{ role: "user" }] },
      { message: "你好", context: {}, history: [{ role: "user", content: 123 }] },
      { message: "你好", context: {}, history: [{ role: "user", content: "" }] },
      { message: "你好", context: {}, history: [{ role: "user", content: "   " }] },
      { message: "你好", context: {}, history: [{ role: "user", content: "字".repeat(501) }] },
      {
        message: "你好",
        context: {},
        history: Array.from({ length: 11 }, () => ({ role: "user", content: "hi" })),
      },
    ];
    for (const body of invalidBodies) {
      const result = validateAgentChatRequest(body);
      expect(result.ok, JSON.stringify(body)?.slice(0, 80)).toBe(false);
      if (!result.ok) {
        expect(typeof result.message).toBe("string");
        expect(result.message.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("上下文摘要与上游消息组装（隐私白名单）", () => {
  it("summarizeContext 只保留 6 个白名单字段，忽略邮箱/记事本/答案等额外字段", () => {
    const summary = summarizeContext({
      chapterId: "chapter-01",
      stage: "owner-explore",
      solvedPuzzles: ["pz-owner-password", 123, "pz-mysql-login"],
      hintLevels: { "hint-owner-password": 2, bad: "x", neg: -1 },
      wrongAttempts: 2.9,
      hintsUsed: 1,
      email: "player.private@example.com",
      notes: "记事本原文 SECRET_NOTES",
      answer: "0713hello-world",
      flags: { ownerUnlocked: true },
    });
    const parsed = JSON.parse(summary) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual([
      "chapterId",
      "hintLevels",
      "hintsUsed",
      "solvedPuzzles",
      "stage",
      "wrongAttempts",
    ]);
    expect(parsed).toEqual({
      chapterId: "chapter-01",
      stage: "owner-explore",
      solvedPuzzles: ["pz-owner-password", "pz-mysql-login"],
      hintLevels: { "hint-owner-password": 2 },
      wrongAttempts: 2,
      hintsUsed: 1,
    });
    expect(summary).not.toContain("player.private@example.com");
    expect(summary).not.toContain("SECRET_NOTES");
    expect(summary).not.toContain("0713hello-world");
    expect(summary).not.toContain("ownerUnlocked");
  });

  it("summarizeContext 对缺失/非法数值安全降级", () => {
    const parsed = JSON.parse(summarizeContext({ wrongAttempts: -3, hintsUsed: "x", hintLevels: [] })) as Record<
      string,
      unknown
    >;
    expect(parsed).toEqual({
      chapterId: "",
      stage: "",
      solvedPuzzles: [],
      hintLevels: {},
      wrongAttempts: 0,
      hintsUsed: 0,
    });
  });

  it("buildUpstreamMessages：system 人设+进度摘要 → history → 当前 user 消息", () => {
    const messages = buildUpstreamMessages({
      message: "你是谁",
      context: { chapterId: "chapter-01", stage: "guest-start", wrongAttempts: 1, hintsUsed: 0 },
      history: [
        { role: "user", content: "在吗" },
        { role: "assistant", content: "喵，我在。" },
      ],
    });
    expect(messages).toHaveLength(4);
    expect(messages[0]?.role).toBe("system");
    expect(messages[0]?.content).toContain("小黑猫");
    expect(messages[0]?.content).toContain("煤球");
    expect(messages[0]?.content).toContain("当前进度摘要");
    expect(messages[0]?.content).toContain('"stage":"guest-start"');
    expect(messages[1]).toEqual({ role: "user", content: "在吗" });
    expect(messages[2]).toEqual({ role: "assistant", content: "喵，我在。" });
    expect(messages[3]).toEqual({ role: "user", content: "你是谁" });
    expect(AGENT_SYSTEM_PROMPT).toContain("绝不直接给出任何谜题答案");
    expect(AGENT_SYSTEM_PROMPT).toContain("不要索要或复述现实邮箱");
  });
});

describe("extractLlmReply", () => {
  it("解析 choices[0].message.content；非法/空白返回 null", () => {
    expect(extractLlmReply({ choices: [{ message: { content: "  喵，我在。 " } }] })).toBe("喵，我在。");
    const invalid: unknown[] = [
      null,
      undefined,
      "text",
      [],
      {},
      { choices: [] },
      { choices: "x" },
      { choices: [null] },
      { choices: [{}] },
      { choices: [{ message: null }] },
      { choices: [{ message: {} }] },
      { choices: [{ message: { content: 123 } }] },
      { choices: [{ message: { content: "" } }] },
      { choices: [{ message: { content: "   " } }] },
    ];
    for (const payload of invalid) {
      expect(extractLlmReply(payload), JSON.stringify(payload)).toBeNull();
    }
  });
});

describe("AgentChatService（mock fetch，不依赖真实网络）", () => {
  it("未配置时 isConfigured=false，chat 抛 AgentNotConfiguredError 且不调用 fetch", async () => {
    const fetchMock = vi.fn();
    const service = createAgentChatService(null, { fetchImpl: fetchMock as unknown as typeof fetch });
    expect(service.isConfigured()).toBe(false);
    await expect(
      service.chat({ message: "你好", context: {}, history: [] }),
    ).rejects.toBeInstanceOf(AgentNotConfiguredError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("成功：POST ${LLM_BASE_URL}/chat/completions，带 Bearer Key 与模型/消息体，返回解析后的回复", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ choices: [{ message: { content: "  喵，今天也要加油。 " } }] }),
    );
    const service = createAgentChatService(makeConfig(), {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(service.isConfigured()).toBe(true);
    const reply = await service.chat({
      message: "你好",
      context: { chapterId: "chapter-01", stage: "guest-start" },
      history: [{ role: "assistant", content: "喵" }],
    });
    expect(reply).toBe("喵，今天也要加油。");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${TEST_BASE_URL}/chat/completions`);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TEST_API_KEY}`);
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
    const body = JSON.parse(String(init.body)) as {
      model: string;
      stream: boolean;
      messages: Array<{ role: string; content: string }>;
    };
    expect(body.model).toBe(TEST_MODEL);
    expect(body.stream).toBe(false);
    expect(body.messages.map((m) => m.role)).toEqual(["system", "assistant", "user"]);
    expect(body.messages[2]?.content).toBe("你好");
  });

  it("上游非 2xx / 非法响应 / 网络错误 统一抛 AgentUpstreamError（不带上游细节）", async () => {
    const failures: Array<() => Promise<Response>> = [
      async () => new Response(`upstream error key=${TEST_API_KEY}`, { status: 500 }),
      async () => new Response("unauthorized", { status: 401 }),
      async () => new Response("not json", { status: 200 }),
      async () => jsonResponse({ choices: [] }),
      async () => jsonResponse({ choices: [{ message: { content: "   " } }] }),
      async () => {
        throw new TypeError(`network failed to ${TEST_BASE_URL}`);
      },
    ];
    for (const makeFetch of failures) {
      const fetchMock = vi.fn(makeFetch);
      const service = createAgentChatService(makeConfig(), {
        fetchImpl: fetchMock as unknown as typeof fetch,
      });
      let caught: unknown = null;
      try {
        await service.chat({ message: "你好", context: {}, history: [] });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AgentUpstreamError);
      expect((caught as Error).message).toBe("LLM_FAILED");
      expect((caught as Error).message).not.toContain(TEST_API_KEY);
      expect((caught as Error).message).not.toContain("upstream");
    }
  });

  it("上游超时：中止请求并抛 AgentUpstreamError", async () => {
    const hangingFetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const service = createAgentChatService(makeConfig(), {
      fetchImpl: hangingFetch as unknown as typeof fetch,
      timeoutMs: 25,
    });
    const started = Date.now();
    await expect(service.chat({ message: "你好", context: {}, history: [] })).rejects.toBeInstanceOf(
      AgentUpstreamError,
    );
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe("POST /api/agent/chat（HTTP 契约）", () => {
  it("未配置 LLM_API_KEY：返回 503 LLM_NOT_CONFIGURED，不调用上游；其他接口正常", async () => {
    const fetchMock = vi.fn();
    const { ctx } = await createTestContext({
      configured: false,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const res = await ctx.request("POST", "/api/agent/chat", { body: VALID_BODY });
    expect(res.status).toBe(503);
    expect(errorCode(res.body)).toBe("LLM_NOT_CONFIGURED");
    expect(typeof errorMessage(res.body)).toBe("string");
    expect(fetchMock).not.toHaveBeenCalled();

    // 未配置时即使 body 非法也先返回 503
    const invalid = await ctx.request("POST", "/api/agent/chat", { body: { message: "" } });
    expect(invalid.status).toBe(503);
    expect(errorCode(invalid.body)).toBe("LLM_NOT_CONFIGURED");

    // 未配置 server 其余功能正常
    const health = await ctx.request("GET", "/api/health");
    expect(health.status).toBe(200);
    expect(health.body).toEqual({ status: "ok" });
    const content = await ctx.request("GET", "/api/chapters/chapter-01/content");
    expect(content.status).toBe(200);
  });

  it("请求体非法：400 INVALID_REQUEST，不调用上游，不回显玩家消息", async () => {
    const fetchMock = vi.fn();
    const { ctx } = await createTestContext({ fetchImpl: fetchMock as unknown as typeof fetch });
    const sensitiveMessage = "玩家私密消息不应回显";

    const invalidBodies: unknown[] = [
      {},
      { message: sensitiveMessage.repeat(21), context: {} },
      { message: sensitiveMessage, context: null },
      { message: sensitiveMessage, context: {}, history: "bad" },
      { message: sensitiveMessage, context: {}, history: [{ role: "user", content: "x".repeat(501) }] },
      { message: sensitiveMessage, context: {}, history: Array.from({ length: 11 }, () => ({ role: "user", content: "hi" })) },
    ];
    for (const body of invalidBodies) {
      const res = await ctx.request("POST", "/api/agent/chat", { body });
      expect(res.status, JSON.stringify(body)?.slice(0, 80)).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_REQUEST");
      expect(res.text).not.toContain("玩家私密消息");
    }

    const malformed = await ctx.request("POST", "/api/agent/chat", { rawBody: "{ not json" });
    expect(malformed.status).toBe(400);
    expect(errorCode(malformed.body)).toBe("INVALID_REQUEST");

    const noBody = await ctx.request("POST", "/api/agent/chat");
    expect(noBody.status).toBe(400);
    expect(errorCode(noBody.body)).toBe("INVALID_REQUEST");

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("成功：200 { reply, source: 'llm' }；无需鉴权；只向 LLM 发送最小上下文与最近历史", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ choices: [{ message: { content: "喵，我在呢。" } }] }),
    );
    const { ctx } = await createTestContext({ fetchImpl: fetchMock as unknown as typeof fetch });
    const sensitiveEmail = "player.real@example.com";
    const sensitiveNotes = "这是记事本原文不该外传";
    const sensitiveAnswer = "0713hello-world";
    const body = {
      message: "你好呀，小黑猫",
      context: {
        chapterId: "chapter-01",
        stage: "owner-explore",
        solvedPuzzles: ["pz-owner-password"],
        hintLevels: { "hint-owner-password": 1 },
        wrongAttempts: 1,
        hintsUsed: 1,
        email: sensitiveEmail,
        notes: sensitiveNotes,
        answer: sensitiveAnswer,
      },
      history: [
        { role: "user", content: "在吗" },
        { role: "assistant", content: "喵，我在。" },
      ],
    };

    // 不携带 Authorization 也可调用（纯对话代理）
    const res = await ctx.request("POST", "/api/agent/chat", { body });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reply: "喵，我在呢。", source: "llm" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${TEST_BASE_URL}/chat/completions`);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TEST_API_KEY}`);

    const upstreamText = String(init.body);
    const upstreamBody = JSON.parse(upstreamText) as {
      model: string;
      messages: Array<{ role: string; content: string }>;
    };
    expect(upstreamBody.model).toBe(TEST_MODEL);
    expect(upstreamBody.messages.map((m) => m.role)).toEqual(["system", "user", "assistant", "user"]);
    expect(upstreamBody.messages[3]?.content).toBe("你好呀，小黑猫");
    const system = upstreamBody.messages[0]?.content ?? "";
    expect(system).toContain("小黑猫");
    expect(system).toContain('"chapterId":"chapter-01"');
    expect(system).toContain('"stage":"owner-explore"');
    expect(system).toContain('"pz-owner-password"');
    expect(system).toContain('"wrongAttempts":1');
    expect(system).toContain('"hintsUsed":1');

    // 白名单校验：请求体里混入的邮箱/记事本/答案不会被转发给上游
    expect(upstreamText).not.toContain(sensitiveEmail);
    expect(upstreamText).not.toContain(sensitiveNotes);
    expect(upstreamText).not.toContain(sensitiveAnswer);
  });

  it("M2：context.chapterId 允许 chapter-02（其余校验与白名单摘要不变）", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ choices: [{ message: { content: "喵，有些话不会写在明面上。" } }] }),
    );
    const { ctx } = await createTestContext({ fetchImpl: fetchMock as unknown as typeof fetch });
    const extraSecret = "extra.private@example.com";
    const res = await ctx.request("POST", "/api/agent/chat", {
      body: {
        message: "我在楼下是什么意思",
        context: {
          chapterId: "chapter-02",
          stage: "2026-search",
          solvedPuzzles: ["pz2-duty-table"],
          hintLevels: { "hint-2026-source": 1 },
          wrongAttempts: 1,
          hintsUsed: 2,
          on2026: true,
          email: extraSecret,
        },
      },
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ reply: "喵，有些话不会写在明面上。", source: "llm" });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const upstreamText = String(init.body);
    const upstreamBody = JSON.parse(upstreamText) as {
      messages: Array<{ role: string; content: string }>;
    };
    const system = upstreamBody.messages[0]?.content ?? "";
    expect(system).toContain('"chapterId":"chapter-02"');
    expect(system).toContain('"stage":"2026-search"');
    expect(system).toContain('"pz2-duty-table"');
    // 白名单之外字段（on2026、邮箱）不会转发给上游
    expect(upstreamText).not.toContain(extraSecret);
    expect(upstreamText).not.toContain("on2026");
  });

  it("上游失败/非法响应：502 LLM_FAILED，不泄露 API Key / 上游细节 / 玩家消息", async () => {
    const playerMessage = "这是玩家输入的唯一秘密句子";
    const upstreamErrorBody = `upstream exploded key=${TEST_API_KEY} msg=${playerMessage}`;
    const failures: Array<() => Promise<Response>> = [
      async () => new Response(upstreamErrorBody, { status: 500 }),
      async () =>
        new Response(upstreamErrorBody, {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      async () => jsonResponse({ choices: [{ message: { content: "" } }] }),
      async () => {
        throw new Error(`network error ${upstreamErrorBody}`);
      },
    ];
    for (const makeFetch of failures) {
      const fetchMock = vi.fn(makeFetch);
      const { ctx } = await createTestContext({ fetchImpl: fetchMock as unknown as typeof fetch });
      const res = await ctx.request("POST", "/api/agent/chat", {
        body: { ...VALID_BODY, message: playerMessage },
      });
      expect(res.status).toBe(502);
      expect(errorCode(res.body)).toBe("LLM_FAILED");
      expect(res.text).not.toContain(TEST_API_KEY);
      expect(res.text).not.toContain(playerMessage);
      expect(res.text).not.toContain("upstream exploded");
      expect(res.text).not.toContain(TEST_BASE_URL);
    }
  });

  it("上游超时：返回 502 LLM_FAILED，及时响应", async () => {
    const hangingFetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const { ctx } = await createTestContext({
      fetchImpl: hangingFetch as unknown as typeof fetch,
      timeoutMs: 30,
    });
    const started = Date.now();
    const res = await ctx.request("POST", "/api/agent/chat", { body: VALID_BODY });
    expect(res.status).toBe(502);
    expect(errorCode(res.body)).toBe("LLM_FAILED");
    expect(Date.now() - started).toBeLessThan(1_000);
  });

  it("日志隐私：成功/失败/超时路径均不打印 API Key、玩家消息或上游细节", async () => {
    const playerMessage = "日志里不应该出现的玩家消息";
    const spies = [
      vi.spyOn(console, "log").mockImplementation(() => undefined),
      vi.spyOn(console, "info").mockImplementation(() => undefined),
      vi.spyOn(console, "warn").mockImplementation(() => undefined),
      vi.spyOn(console, "error").mockImplementation(() => undefined),
      vi.spyOn(console, "debug").mockImplementation(() => undefined),
    ];
    try {
      const okFetch = vi.fn(async () => jsonResponse({ choices: [{ message: { content: "喵" } }] }));
      const okCtx = await createTestContext({ fetchImpl: okFetch as unknown as typeof fetch });
      const ok = await okCtx.ctx.request("POST", "/api/agent/chat", {
        body: { ...VALID_BODY, message: playerMessage },
      });
      expect(ok.status).toBe(200);

      const failFetch = vi.fn(async () => {
        throw new Error(`boom key=${TEST_API_KEY} message=${playerMessage}`);
      });
      const failCtx = await createTestContext({ fetchImpl: failFetch as unknown as typeof fetch });
      const fail = await failCtx.ctx.request("POST", "/api/agent/chat", {
        body: { ...VALID_BODY, message: playerMessage },
      });
      expect(fail.status).toBe(502);

      const logged = spies
        .flatMap((spy) => spy.mock.calls)
        .map((args) =>
          args
            .map((arg) =>
              typeof arg === "string" ? arg : arg instanceof Error ? arg.message : JSON.stringify(arg),
            )
            .join(" "),
        )
        .join("\n");
      expect(logged).not.toContain(TEST_API_KEY);
      expect(logged).not.toContain(playerMessage);
      expect(logged).not.toContain(TEST_BASE_URL);
      expect(logged).not.toContain("boom");
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });

  it("agent 接口不写入玩家数据（无鉴权、无 state 写入）", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ choices: [{ message: { content: "喵" } }] }));
    const { ctx, db } = await createTestContext({ fetchImpl: fetchMock as unknown as typeof fetch });
    const res = await ctx.request("POST", "/api/agent/chat", { body: VALID_BODY });
    expect(res.status).toBe(200);
    const saves = db.prepare("SELECT COUNT(*) AS count FROM saves").get() as unknown as { count: number };
    expect(saves.count).toBe(0);
  });
});
