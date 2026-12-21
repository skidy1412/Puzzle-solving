import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  confirmPasswordReset,
  getAccountEmail,
  getLeaderboards,
  loginAccount,
  registerAccount,
  requestPasswordReset,
  resolveWalkthrough,
  sendClueEmail,
  submitSettlement,
  updateAccountEmail,
} from "./client";
import type { WalkthroughRequest, WalkthroughResponse } from "./types";

function mockFetchOk(payload: unknown): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(payload),
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("sendClueEmail（M2：请求体 { email, chapterId? }）", () => {
  it("传入 chapterId 时请求体包含 email 与 chapterId，并带 Bearer token", async () => {
    const fetchMock = mockFetchOk({ sent: true });
    const res = await sendClueEmail("player-1", "token-1", "demo@example.com", "chapter-02");
    expect(res).toEqual({ sent: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/players/player-1/clue-email");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer token-1");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({ email: "demo@example.com", chapterId: "chapter-02" });
  });

  it("缺省 chapterId 时请求体仅含 email（兼容第一章现有调用）", async () => {
    const fetchMock = mockFetchOk({ sent: true });
    await sendClueEmail("player-2", "token-2", "demo@example.com");
    const [, init] = fetchMock.mock.calls[0]!;
    expect(JSON.parse(init.body)).toEqual({ email: "demo@example.com" });

    await sendClueEmail("player-2", "token-2", "demo@example.com", "   ");
    const [, init2] = fetchMock.mock.calls[1]!;
    expect(JSON.parse(init2.body)).toEqual({ email: "demo@example.com" });
  });

  it("playerId 进行 URL 编码", async () => {
    const fetchMock = mockFetchOk({ sent: true });
    await sendClueEmail("p/1", "t", "demo@example.com", "chapter-01");
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/players/p%2F1/clue-email");
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body)).toEqual({
      email: "demo@example.com",
      chapterId: "chapter-01",
    });
  });
});

describe("M3 API 客户端（契约 9.5 / 9.1.2 / 9.4.2）", () => {
  it("registerAccount：POST /api/accounts/register，body { username, password }，无 Authorization", async () => {
    const fetchMock = mockFetchOk({ playerId: "p1", token: "t1", username: "Alice" });
    const res = await registerAccount("Alice", "secret123");
    expect(res).toEqual({ playerId: "p1", token: "t1", username: "Alice" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/accounts/register");
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(init.headers.Authorization).toBeUndefined();
    expect(JSON.parse(init.body)).toEqual({ username: "Alice", password: "secret123" });
  });

  it("loginAccount：POST /api/accounts/login，body { username, password }", async () => {
    const fetchMock = mockFetchOk({ playerId: "p2", token: "t2", username: "Bob" });
    const res = await loginAccount("Bob", "password1");
    expect(res).toEqual({ playerId: "p2", token: "t2", username: "Bob" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/accounts/login");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ username: "Bob", password: "password1" });
  });

  it("submitSettlement：POST /api/players/:playerId/settlement，Bearer 鉴权，body {}，playerId URL 编码", async () => {
    const payload = { settlement: { username: "Alice" }, leaderboards: { time: [], achievement: [], mistakes: [] } };
    const fetchMock = mockFetchOk(payload);
    const res = await submitSettlement("p/1", "token-1");
    expect(res).toEqual(payload);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/players/p%2F1/settlement");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer token-1");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({});
  });

  it("getLeaderboards：GET /api/leaderboards，无鉴权、无请求体", async () => {
    const payload = {
      leaderboards: {
        time: [{ rank: 1, username: "Alice", totalTimeMs: 1000, wrongAttempts: 0, hintsUsed: 0, achievementScore: 100, title: "零失误" }],
        achievement: [],
        mistakes: [],
      },
    };
    const fetchMock = mockFetchOk(payload);
    const res = await getLeaderboards();
    expect(res).toEqual(payload);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/leaderboards");
    expect(init.method).toBe("GET");
    expect(init.body).toBeUndefined();
    expect(init.headers.Authorization).toBeUndefined();
  });

  it("账号错误响应：保留 HTTP 状态与错误码（USERNAME_TAKEN / INVALID_CREDENTIALS），可被页面映射为中文提示", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 409,
        text: async () => JSON.stringify({ error: { code: "USERNAME_TAKEN", message: "用户名已被使用" } }),
      }),
    );
    await expect(registerAccount("Alice", "secret123")).rejects.toMatchObject({
      name: "ApiError",
      status: 409,
      code: "USERNAME_TAKEN",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        text: async () => JSON.stringify({ error: { code: "INVALID_CREDENTIALS", message: "用户名或密码错误" } }),
      }),
    );
    await expect(loginAccount("Alice", "wrongpass")).rejects.toMatchObject({
      status: 401,
      code: "INVALID_CREDENTIALS",
    });
  });

  it("网络不可达：registerAccount 抛出 NETWORK_ERROR（status 0）", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(loginAccount("Alice", "secret123")).rejects.toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
  });
});

describe("resolveWalkthrough（§21.1 煤球暗号攻略 POST /api/agent/walkthrough）", () => {
  const sampleRequest: WalkthroughRequest = {
    chapterId: "chapter-01",
    code: "暗号样例",
    progress: {
      solvedPuzzles: ["pz-demo"],
      flags: { demoFlag: true, count: 2, hintLevels: { "hint-a": 1 }, tags: ["x", "y"] },
    },
  };

  const sampleResponse: WalkthroughResponse = {
    matched: true,
    chapterId: "chapter-01",
    complete: false,
    segment: {
      id: "wt-demo",
      title: "示例环节",
      where: "示例位置",
      answer: "demo-answer",
      explanation: ["第一条解析", "第二条解析"],
    },
    total: 10,
    remaining: 7,
  };

  it("POST /api/agent/walkthrough：body 序列化请求、不传 token、透传 signal", async () => {
    const fetchMock = mockFetchOk(sampleResponse);
    const controller = new AbortController();
    const res = await resolveWalkthrough(sampleRequest, controller.signal);

    expect(res).toEqual(sampleResponse);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/agent/walkthrough");
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(init.headers.Authorization).toBeUndefined();
    expect(init.signal).toBe(controller.signal);
    expect(JSON.parse(init.body)).toEqual(sampleRequest);
  });

  it("全部完成响应（complete=true, segment=null）原样返回", async () => {
    const doneResponse: WalkthroughResponse = {
      matched: true,
      chapterId: "chapter-02",
      complete: true,
      segment: null,
      total: 12,
      remaining: 0,
    };
    mockFetchOk(doneResponse);
    await expect(
      resolveWalkthrough({ chapterId: "chapter-02", code: "暗号样例", progress: { solvedPuzzles: [], flags: {} } }),
    ).resolves.toEqual(doneResponse);
  });

  it("403 INVALID_CODE：抛出 ApiError 并保留 code/status/message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        text: async () => JSON.stringify({ error: { code: "INVALID_CODE", message: "暗号不对。再想想，喵。" } }),
      }),
    );
    let error: unknown;
    try {
      await resolveWalkthrough(sampleRequest);
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      name: "ApiError",
      status: 403,
      code: "INVALID_CODE",
      message: "暗号不对。再想想，喵。",
    });
  });

  it("429 RATE_LIMITED：抛出 ApiError（status 429 / code RATE_LIMITED）", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: async () => JSON.stringify({ error: { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试" } }),
      }),
    );
    await expect(resolveWalkthrough(sampleRequest)).rejects.toMatchObject({
      name: "ApiError",
      status: 429,
      code: "RATE_LIMITED",
      message: "请求过于频繁，请稍后再试",
    });
  });

  it("网络不可达：抛出 ApiError NETWORK_ERROR（status 0）", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(resolveWalkthrough(sampleRequest)).rejects.toMatchObject({
      name: "ApiError",
      status: 0,
      code: "NETWORK_ERROR",
    });
  });
});

describe("T-459 §23.2 邮箱找回密码 / 账号邮箱接口", () => {
  function mockFetchError(status: number, body: unknown): void {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status,
        text: async () => JSON.stringify(body),
      }),
    );
  }

  it("registerAccount 带 email：请求体包含 trim 后的 email，无 Authorization", async () => {
    const fetchMock = mockFetchOk({ playerId: "p1", token: "t1", username: "Alice" });
    await registerAccount("Alice", "secret123", "  alice@example.com  ");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/accounts/register");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBeUndefined();
    expect(JSON.parse(init.body)).toEqual({
      username: "Alice",
      password: "secret123",
      email: "alice@example.com",
    });
  });

  it("registerAccount 空/空白 email：请求体不携带 email 字段（兼容旧调用）", async () => {
    const fetchMock = mockFetchOk({ playerId: "p1", token: "t1", username: "Alice" });
    await registerAccount("Alice", "secret123", "");
    await registerAccount("Alice", "secret123", "   ");
    await registerAccount("Alice", "secret123");
    for (const call of fetchMock.mock.calls) {
      expect(JSON.parse(call[1].body)).toEqual({ username: "Alice", password: "secret123" });
    }
  });

  it("requestPasswordReset：POST /api/accounts/password-reset/request，body { username, email }，无 Authorization", async () => {
    const fetchMock = mockFetchOk({ ok: true, message: "如果账号信息匹配，验证码已发送到绑定邮箱" });
    const res = await requestPasswordReset("Alice", "alice@example.com");
    expect(res).toEqual({ ok: true, message: "如果账号信息匹配，验证码已发送到绑定邮箱" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/accounts/password-reset/request");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBeUndefined();
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({ username: "Alice", email: "alice@example.com" });
  });

  it("requestPasswordReset 错误：503 MAIL_NOT_CONFIGURED / 502 MAIL_SEND_FAILED / 429 RATE_LIMITED / 400 INVALID_EMAIL 保留 status 与 code", async () => {
    const cases: Array<[number, string]> = [
      [503, "MAIL_NOT_CONFIGURED"],
      [502, "MAIL_SEND_FAILED"],
      [429, "RATE_LIMITED"],
      [400, "INVALID_EMAIL"],
    ];
    for (const [status, code] of cases) {
      mockFetchError(status, { error: { code, message: "错误" } });
      await expect(requestPasswordReset("Alice", "alice@example.com")).rejects.toMatchObject({
        name: "ApiError",
        status,
        code,
      });
    }
  });

  it("confirmPasswordReset：POST /api/accounts/password-reset/confirm，body { username, code, newPassword }，返回新凭证", async () => {
    const fetchMock = mockFetchOk({ playerId: "p1", token: "new-token", username: "Alice" });
    const res = await confirmPasswordReset("Alice", "123456", "newpass1");
    expect(res).toEqual({ playerId: "p1", token: "new-token", username: "Alice" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/accounts/password-reset/confirm");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBeUndefined();
    expect(JSON.parse(init.body)).toEqual({ username: "Alice", code: "123456", newPassword: "newpass1" });
  });

  it("confirmPasswordReset 错误：400 INVALID_CODE / 400 INVALID_PASSWORD / 429 映射为 ApiError", async () => {
    mockFetchError(400, { error: { code: "INVALID_CODE", message: "验证码错误或已过期" } });
    await expect(confirmPasswordReset("Alice", "000000", "newpass1")).rejects.toMatchObject({
      status: 400,
      code: "INVALID_CODE",
    });
    mockFetchError(400, { error: { code: "INVALID_PASSWORD", message: "密码长度需为 6-64 个字符" } });
    await expect(confirmPasswordReset("Alice", "123456", "123")).rejects.toMatchObject({
      status: 400,
      code: "INVALID_PASSWORD",
    });
    mockFetchError(429, { error: { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试" } });
    await expect(confirmPasswordReset("Alice", "123456", "newpass1")).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
    });
  });

  it("getAccountEmail：GET /api/accounts/:playerId/email，Bearer 鉴权，playerId URL 编码；返回 email 可为 null", async () => {
    const fetchMock = mockFetchOk({ username: "Alice", email: null });
    const res = await getAccountEmail("p/1", "token-1");
    expect(res).toEqual({ username: "Alice", email: null });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/accounts/p%2F1/email");
    expect(init.method).toBe("GET");
    expect(init.headers.Authorization).toBe("Bearer token-1");
    expect(init.body).toBeUndefined();

    // 带邮箱返回
    mockFetchOk({ username: "Alice", email: "alice@example.com" });
    await expect(getAccountEmail("p1", "token-1")).resolves.toEqual({
      username: "Alice",
      email: "alice@example.com",
    });
  });

  it("getAccountEmail 错误：401 UNAUTHORIZED / 404 ACCOUNT_NOT_FOUND", async () => {
    mockFetchError(401, { error: { code: "UNAUTHORIZED", message: "身份凭证无效" } });
    await expect(getAccountEmail("p1", "bad")).rejects.toMatchObject({ status: 401, code: "UNAUTHORIZED" });

    mockFetchError(404, { error: { code: "ACCOUNT_NOT_FOUND", message: "账号不存在" } });
    await expect(getAccountEmail("anon", "tok")).rejects.toMatchObject({
      status: 404,
      code: "ACCOUNT_NOT_FOUND",
    });
  });

  it("updateAccountEmail：PUT /api/accounts/:playerId/email，Bearer 鉴权，body { email }", async () => {
    const fetchMock = mockFetchOk({ ok: true, email: "alice@example.com" });
    const res = await updateAccountEmail("p/1", "token-1", "alice@example.com");
    expect(res).toEqual({ ok: true, email: "alice@example.com" });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/accounts/p%2F1/email");
    expect(init.method).toBe("PUT");
    expect(init.headers.Authorization).toBe("Bearer token-1");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({ email: "alice@example.com" });
  });

  it("updateAccountEmail 错误：400 INVALID_EMAIL / 401 UNAUTHORIZED / 429 RATE_LIMITED", async () => {
    mockFetchError(400, { error: { code: "INVALID_EMAIL", message: "邮箱格式不正确" } });
    await expect(updateAccountEmail("p1", "t1", "bad")).rejects.toMatchObject({
      status: 400,
      code: "INVALID_EMAIL",
    });
    mockFetchError(401, { error: { code: "UNAUTHORIZED", message: "缺少或无效的身份凭证" } });
    await expect(updateAccountEmail("p1", "", "alice@example.com")).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
    });
    mockFetchError(429, { error: { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试" } });
    await expect(updateAccountEmail("p1", "t1", "alice@example.com")).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
    });
  });

  it("网络不可达：新接口抛出 NETWORK_ERROR（status 0）", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await expect(requestPasswordReset("Alice", "alice@example.com")).rejects.toMatchObject({
      status: 0,
      code: "NETWORK_ERROR",
    });
    await expect(getAccountEmail("p1", "t1")).rejects.toMatchObject({ status: 0, code: "NETWORK_ERROR" });
  });
});
