import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getLeaderboards,
  loginAccount,
  registerAccount,
  sendClueEmail,
  submitSettlement,
} from "./client";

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
