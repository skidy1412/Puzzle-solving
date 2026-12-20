import { describe, expect, it, vi } from "vitest";
import {
  AGENT_CHAT_ENDPOINT,
  AGENT_HISTORY_ITEM_MAX,
  AGENT_HISTORY_LIMIT,
  AGENT_MESSAGE_MAX,
  buildAgentChatPayload,
  requestAgentLlmReply,
  sanitizeOutgoingText,
} from "./llm";
import type { AgentChatPayload, AgentProgress, ChatTurn } from "./types";

const SENSITIVE_ANSWER = ["0713", "hello", "-world"].join("");

function makeProgress(patch: Partial<AgentProgress> = {}): AgentProgress {
  return {
    chapterId: "chapter-01",
    currentAccountId: "guest",
    unlockedAccounts: ["guest"],
    solvedPuzzles: [],
    readEmails: [],
    flags: {},
    hintLevels: {},
    wrongAttempts: 0,
    hintsUsed: 0,
    ...patch,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const SAMPLE_PAYLOAD: AgentChatPayload = {
  message: "你好呀",
  context: {
    chapterId: "chapter-01",
    stage: "guest-start",
    solvedPuzzles: [],
    hintLevels: {},
    wrongAttempts: 0,
    hintsUsed: 0,
  },
  history: [{ role: "user", content: "在吗" }],
};

describe("sanitizeOutgoingText", () => {
  it("隐藏邮箱样式文本并截断到指定长度", () => {
    expect(sanitizeOutgoingText("  联系我 player@example.com  ", 200)).toBe("联系我 （邮箱已隐藏）");
    expect(sanitizeOutgoingText("a".repeat(300), 200)).toHaveLength(200);
    expect(sanitizeOutgoingText("普通文本", 200)).toBe("普通文本");
  });
});

describe("buildAgentChatPayload（最小非敏感上下文）", () => {
  it("context 仅含 6 个白名单字段，不含邮箱/记事本/答案/其他 flags", () => {
    const progress = makeProgress({
      flags: {
        ownerUnlocked: true,
        sensitiveEmail: "player.real@example.com",
        note: "记事本原文",
        answer: SENSITIVE_ANSWER,
        hintLevels: { "hint-owner-password": 2 },
      },
      hintLevels: { "hint-owner-password": 2 },
      solvedPuzzles: ["pz-owner-password"],
      wrongAttempts: 2,
      hintsUsed: 1,
      readEmails: ["mail-secret"],
    });
    const payload = buildAgentChatPayload("你是谁", progress, []);
    expect(payload).not.toBeNull();
    expect(Object.keys(payload!.context).sort()).toEqual([
      "chapterId",
      "hintLevels",
      "hintsUsed",
      "solvedPuzzles",
      "stage",
      "wrongAttempts",
    ]);
    const json = JSON.stringify(payload).toLowerCase();
    expect(json).not.toContain("player.real@example.com");
    expect(json).not.toContain("记事本原文");
    expect(json).not.toContain(SENSITIVE_ANSWER);
    expect(json).not.toContain("mail-secret");
    expect(json).not.toContain("sensitiveemail");
  });

  it("history 只保留最近 6 条、每条 ≤500 字，并隐藏邮箱", () => {
    const history: ChatTurn[] = [];
    for (let i = 0; i < 10; i += 1) {
      history.push({ role: i % 2 === 0 ? "user" : "assistant", content: `第${i}条消息` });
    }
    history[9] = { role: "assistant", content: `${"喵".repeat(600)} 联系 player@example.com` };
    const payload = buildAgentChatPayload("  今天聊什么  ", makeProgress(), history);
    expect(payload).not.toBeNull();
    expect(payload!.message).toBe("今天聊什么");
    expect(payload!.history).toHaveLength(AGENT_HISTORY_LIMIT);
    expect(payload!.history[0]).toEqual({ role: "user", content: "第4条消息" });
    for (const item of payload!.history) {
      expect(item.content.length).toBeLessThanOrEqual(AGENT_HISTORY_ITEM_MAX);
      expect(item.content).not.toContain("player@example.com");
    }
  });

  it("message 中的邮箱被隐藏、超长截断；空白消息返回 null", () => {
    const payload = buildAgentChatPayload("我的邮箱是 me@example.com 请别外传", makeProgress(), []);
    expect(payload).not.toBeNull();
    expect(payload!.message).not.toContain("me@example.com");
    expect(payload!.message).toContain("邮箱已隐藏");

    const long = buildAgentChatPayload("猫".repeat(300), makeProgress(), []);
    expect(long!.message.length).toBeLessThanOrEqual(AGENT_MESSAGE_MAX);

    expect(buildAgentChatPayload("   ", makeProgress(), [])).toBeNull();
  });
});

describe("requestAgentLlmReply（失败静默降级）", () => {
  it("200 且 reply 非空：返回回复文本，向 /api/agent/chat 发送 payload", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ reply: "  喵，我在。 ", source: "llm" }));
    const reply = await requestAgentLlmReply(SAMPLE_PAYLOAD, fetchMock as unknown as typeof fetch);
    expect(reply).toBe("喵，我在。");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(AGENT_CHAT_ENDPOINT);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual(SAMPLE_PAYLOAD);
    expect((init.headers as Record<string, string>)["Content-Type"]).toBe("application/json");
  });

  it("503（未配置）静默返回 null", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: { code: "LLM_NOT_CONFIGURED", message: "未配置" } }, 503),
    );
    await expect(requestAgentLlmReply(SAMPLE_PAYLOAD, fetchMock as unknown as typeof fetch)).resolves.toBeNull();
  });

  it("502（上游失败）静默返回 null", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ error: { code: "LLM_FAILED" } }, 502));
    await expect(requestAgentLlmReply(SAMPLE_PAYLOAD, fetchMock as unknown as typeof fetch)).resolves.toBeNull();
  });

  it("200 但响应非法/空回复 返回 null", async () => {
    const cases: Array<() => Promise<Response>> = [
      async () => jsonResponse({ reply: "", source: "llm" }),
      async () => jsonResponse({ reply: 123, source: "llm" }),
      async () => jsonResponse({ source: "llm" }),
      async () => jsonResponse([1, 2, 3]),
      async () => new Response("not json", { status: 200 }),
      async () => jsonResponse(null),
    ];
    for (const makeResponse of cases) {
      const fetchMock = vi.fn(makeResponse);
      await expect(
        requestAgentLlmReply(SAMPLE_PAYLOAD, fetchMock as unknown as typeof fetch),
      ).resolves.toBeNull();
    }
  });

  it("网络失败（fetch 抛错）静默返回 null", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(requestAgentLlmReply(SAMPLE_PAYLOAD, fetchMock as unknown as typeof fetch)).resolves.toBeNull();
  });

  it("超时：中止请求并静默返回 null", async () => {
    let observedSignal: AbortSignal | undefined;
    const hangingFetch = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          observedSignal = init?.signal ?? undefined;
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
        }),
    );
    const started = Date.now();
    const reply = await requestAgentLlmReply(
      SAMPLE_PAYLOAD,
      hangingFetch as unknown as typeof fetch,
      25,
    );
    expect(reply).toBeNull();
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(observedSignal?.aborted).toBe(true);
  });

  it("所有失败路径均不写 console（不产生 error/警告噪音）", async () => {
    const spies = [
      vi.spyOn(console, "log").mockImplementation(() => undefined),
      vi.spyOn(console, "info").mockImplementation(() => undefined),
      vi.spyOn(console, "warn").mockImplementation(() => undefined),
      vi.spyOn(console, "error").mockImplementation(() => undefined),
      vi.spyOn(console, "debug").mockImplementation(() => undefined),
    ];
    try {
      const failing = vi.fn(async () => {
        throw new Error("network down");
      });
      await requestAgentLlmReply(SAMPLE_PAYLOAD, failing as unknown as typeof fetch);
      const notConfigured = vi.fn(async () => jsonResponse({ error: { code: "LLM_NOT_CONFIGURED" } }, 503));
      await requestAgentLlmReply(SAMPLE_PAYLOAD, notConfigured as unknown as typeof fetch);
      for (const spy of spies) {
        expect(spy).not.toHaveBeenCalled();
      }
    } finally {
      for (const spy of spies) spy.mockRestore();
    }
  });
});
