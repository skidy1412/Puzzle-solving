import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PLAYER_STORAGE_KEY,
  clearStoredPlayer,
  readStoredPlayer,
  writeStoredPlayer,
} from "./playerStorage";

function installStorage(initial: Record<string, string> = {}): Map<string, string> {
  const map = new Map<string, string>(Object.entries(initial));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
    },
  });
  return map;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("playerStorage（本地凭证读写）", () => {
  it("写入并读取 { playerId, token, username }，用户名 trim", () => {
    const map = installStorage();
    writeStoredPlayer({ playerId: "p1", token: "t1", username: "  Alice  " });
    expect(JSON.parse(map.get(PLAYER_STORAGE_KEY)!)).toEqual({
      playerId: "p1",
      token: "t1",
      username: "Alice",
    });
    expect(readStoredPlayer()).toEqual({ playerId: "p1", token: "t1", username: "Alice" });
  });

  it("兼容旧记录：仅有 playerId/token、无 username 仍视为已登录", () => {
    installStorage({
      [PLAYER_STORAGE_KEY]: JSON.stringify({ playerId: "old-1", token: "old-token" }),
    });
    const player = readStoredPlayer();
    expect(player).toEqual({ playerId: "old-1", token: "old-token" });
    expect(player?.username).toBeUndefined();
  });

  it("旧记录 username 非字符串/空白时忽略该字段", () => {
    installStorage({
      [PLAYER_STORAGE_KEY]: JSON.stringify({ playerId: "p1", token: "t1", username: 123 }),
    });
    expect(readStoredPlayer()).toEqual({ playerId: "p1", token: "t1" });

    installStorage({
      [PLAYER_STORAGE_KEY]: JSON.stringify({ playerId: "p1", token: "t1", username: "   " }),
    });
    expect(readStoredPlayer()).toEqual({ playerId: "p1", token: "t1" });
  });

  it("缺失/损坏/缺字段/空字段返回 null", () => {
    installStorage();
    expect(readStoredPlayer()).toBeNull();

    installStorage({ [PLAYER_STORAGE_KEY]: "{not-json" });
    expect(readStoredPlayer()).toBeNull();

    installStorage({ [PLAYER_STORAGE_KEY]: JSON.stringify({ playerId: "p1" }) });
    expect(readStoredPlayer()).toBeNull();

    installStorage({ [PLAYER_STORAGE_KEY]: JSON.stringify({ token: "t1" }) });
    expect(readStoredPlayer()).toBeNull();

    installStorage({ [PLAYER_STORAGE_KEY]: JSON.stringify({ playerId: "", token: "t1" }) });
    expect(readStoredPlayer()).toBeNull();

    installStorage({ [PLAYER_STORAGE_KEY]: JSON.stringify(["p1", "t1"]) });
    expect(readStoredPlayer()).toBeNull();
  });

  it("写入时只保留凭证字段，不保存密码等额外属性", () => {
    const map = installStorage();
    writeStoredPlayer({
      playerId: "p1",
      token: "t1",
      username: "Alice",
      password: "super-secret-password",
    } as unknown as { playerId: string; token: string; username?: string });
    const raw = map.get(PLAYER_STORAGE_KEY)!;
    expect(raw).not.toContain("super-secret-password");
    expect(raw).not.toContain("password");
    expect(JSON.parse(raw)).toEqual({ playerId: "p1", token: "t1", username: "Alice" });
  });

  it("clearStoredPlayer 清除本地凭证", () => {
    const map = installStorage();
    writeStoredPlayer({ playerId: "p1", token: "t1" });
    expect(map.has(PLAYER_STORAGE_KEY)).toBe(true);
    clearStoredPlayer();
    expect(map.has(PLAYER_STORAGE_KEY)).toBe(false);
    expect(readStoredPlayer()).toBeNull();
  });

  it("无 window / localStorage 不可用时安全降级", () => {
    vi.stubGlobal("window", undefined);
    expect(readStoredPlayer()).toBeNull();
    expect(() => writeStoredPlayer({ playerId: "p1", token: "t1" })).not.toThrow();
    expect(() => clearStoredPlayer()).not.toThrow();
  });
});
