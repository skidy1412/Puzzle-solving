import { afterEach, describe, expect, it, vi } from "vitest";
import { sendClueEmail } from "./client";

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
