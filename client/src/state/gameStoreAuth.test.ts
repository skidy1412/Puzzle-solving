import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, ChapterSummary, PlayerState } from "../api/types";
import {
  ApiError,
  confirmPasswordReset,
  createPlayer,
  getChapterContent,
  getChapters,
  getPlayerState,
  loginAccount,
  putPlayerState,
  registerAccount,
} from "../api/client";
import { resolveDisplayUsername } from "../lib/auth";
import { useGameStore } from "./gameStore";
import { PLAYER_STORAGE_KEY } from "./playerStorage";
import { useUiStore } from "./uiStore";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    registerAccount: vi.fn(),
    loginAccount: vi.fn(),
    confirmPasswordReset: vi.fn(),
    createPlayer: vi.fn(),
    getChapters: vi.fn(),
    getChapterContent: vi.fn(),
    getPlayerState: vi.fn(),
    putPlayerState: vi.fn(),
  };
});

const mockedRegister = vi.mocked(registerAccount);
const mockedLogin = vi.mocked(loginAccount);
const mockedConfirmReset = vi.mocked(confirmPasswordReset);
const mockedCreatePlayer = vi.mocked(createPlayer);
const mockedGetChapters = vi.mocked(getChapters);
const mockedGetContent = vi.mocked(getChapterContent);
const mockedGetState = vi.mocked(getPlayerState);
const mockedPutState = vi.mocked(putPlayerState);

const chapters: ChapterSummary[] = [
  { id: "chapter-01", title: "第一章：测试", description: "", order: 1 },
];

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-01",
  title: "第一章：测试",
  boot: { lines: [{ text: "BIOS" }] },
  accounts: [
    {
      id: "guest",
      displayName: "访客",
      avatar: "guest",
      isGuest: true,
      loginPuzzleId: null,
      desktop: { wallpaper: "classic-blue", icons: [] },
    },
  ],
  files: [],
  puzzles: [],
  database: { name: "demo_db", databases: ["demo_db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
};

function makeSavedState(partial: Partial<PlayerState> = {}): PlayerState {
  return {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-01": {
        unlockedAccounts: ["guest"],
        solvedPuzzles: [],
        currentAccountId: "guest",
        readEmails: [],
        flags: { biosSeen: true },
        notes: "",
        stats: { wrongAttempts: 1, hintsUsed: 2, activeTimeMs: 5000 },
      },
    },
    ...partial,
  };
}

let storage: Map<string, string>;

function installStorage(initial: Record<string, string> = {}): void {
  storage = new Map<string, string>(Object.entries(initial));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    },
  });
}

function storedJson(): unknown {
  const raw = storage.get(PLAYER_STORAGE_KEY);
  return raw ? JSON.parse(raw) : null;
}

function resetStore(): void {
  useGameStore.setState({
    phase: "loading",
    bootReturnTo: "login",
    chapters: [],
    content: null,
    state: null,
    chapterId: "",
    player: null,
    errorMessage: null,
    saveStatus: "idle",
  });
  useUiStore.setState({ windows: [], activeWindowId: null });
}

beforeEach(() => {
  installStorage();
  resetStore();
  mockedRegister.mockReset();
  mockedLogin.mockReset();
  mockedConfirmReset.mockReset();
  mockedCreatePlayer.mockReset();
  mockedGetChapters.mockReset().mockResolvedValue({ chapters });
  mockedGetContent.mockReset().mockResolvedValue(content);
  mockedGetState.mockReset().mockResolvedValue({ state: null, updatedAt: "" });
  mockedPutState.mockReset().mockResolvedValue({ updatedAt: "2026-12-20T00:00:00.000Z" });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("bootstrap 认证分流（契约 9.1.3）", () => {
  it("无本地凭证：进入 auth 界面，不自动创建匿名玩家、不加载存档", async () => {
    await useGameStore.getState().bootstrap();

    const s = useGameStore.getState();
    expect(s.phase).toBe("auth");
    expect(s.chapters).toHaveLength(1);
    expect(s.state).toBeNull();
    expect(s.player).toBeNull();
    expect(s.errorMessage).toBeNull();
    expect(mockedCreatePlayer).not.toHaveBeenCalled();
    expect(mockedGetState).not.toHaveBeenCalled();
    expect(storedJson()).toBeNull();
  });

  it("旧匿名凭证（仅 playerId/token，无 username）：仍视为已登录直接进入，显示名为匿名玩家", async () => {
    installStorage({
      [PLAYER_STORAGE_KEY]: JSON.stringify({ playerId: "old-1", token: "old-token" }),
    });
    mockedGetState.mockResolvedValue({ state: null, updatedAt: "" });

    await useGameStore.getState().bootstrap();

    const s = useGameStore.getState();
    expect(s.phase).toBe("boot");
    expect(s.player).toEqual({ playerId: "old-1", token: "old-token" });
    expect(s.player?.username).toBeUndefined();
    expect(resolveDisplayUsername(s.player?.username)).toBe("匿名玩家");
    expect(mockedGetState).toHaveBeenCalledWith("old-1", "old-token");
    expect(mockedCreatePlayer).not.toHaveBeenCalled();
    // 旧记录原样保留（不补写 username 前不覆盖）
    expect(storedJson()).toEqual({ playerId: "old-1", token: "old-token" });
  });

  it("带 username 的凭证：直接恢复存档并保留用户名", async () => {
    installStorage({
      [PLAYER_STORAGE_KEY]: JSON.stringify({ playerId: "p1", token: "t1", username: "Alice" }),
    });
    mockedGetState.mockResolvedValue({ state: makeSavedState(), updatedAt: "" });

    await useGameStore.getState().bootstrap();

    const s = useGameStore.getState();
    expect(s.phase).toBe("desktop");
    expect(s.player).toEqual({ playerId: "p1", token: "t1", username: "Alice" });
    expect(mockedCreatePlayer).not.toHaveBeenCalled();
  });

  it("本地凭证失效（401/404）：清除本地凭证并回到 auth，不自动创建匿名玩家", async () => {
    installStorage({
      [PLAYER_STORAGE_KEY]: JSON.stringify({ playerId: "ghost", token: "bad-token", username: "Ghost" }),
    });
    mockedGetState.mockRejectedValueOnce(new ApiError("未授权", 401, "UNAUTHORIZED"));

    await useGameStore.getState().bootstrap();

    const s = useGameStore.getState();
    expect(s.phase).toBe("auth");
    expect(s.player).toBeNull();
    expect(s.state).toBeNull();
    expect(storage.has(PLAYER_STORAGE_KEY)).toBe(false);
    expect(mockedCreatePlayer).not.toHaveBeenCalled();
  });

  it("章节列表接口失败：进入 error 界面（可由重试重新 bootstrap）", async () => {
    mockedGetChapters.mockRejectedValueOnce(new ApiError("无法连接服务器", 0, "NETWORK_ERROR"));
    await useGameStore.getState().bootstrap();
    expect(useGameStore.getState().phase).toBe("error");
  });
});

describe("注册 / 登录（registerAccount / loginAccount）", () => {
  it("注册成功：trim 用户名提交、写本地凭证（不含密码）、继续 bootstrap 进入 boot", async () => {
    await useGameStore.getState().bootstrap();
    expect(useGameStore.getState().phase).toBe("auth");

    mockedRegister.mockResolvedValueOnce({ playerId: "new-1", token: "tok-1", username: "新玩家" });
    const result = await useGameStore.getState().registerAccount("  新玩家  ", "secret123");

    expect(result).toEqual({ ok: true });
    expect(mockedRegister).toHaveBeenCalledWith("新玩家", "secret123");
    expect(storedJson()).toEqual({ playerId: "new-1", token: "tok-1", username: "新玩家" });
    expect(JSON.stringify([...storage.values()])).not.toContain("secret123");
    expect(JSON.stringify(useGameStore.getState())).not.toContain("secret123");

    const s = useGameStore.getState();
    expect(s.player).toEqual({ playerId: "new-1", token: "tok-1", username: "新玩家" });
    expect(s.phase).toBe("boot");
    expect(s.state?.chapters["chapter-01"]).toBeDefined();
    expect(mockedGetState).toHaveBeenCalledWith("new-1", "tok-1");
    expect(mockedCreatePlayer).not.toHaveBeenCalled();
  });

  it("注册失败 USERNAME_TAKEN：提示“用户名已被使用”，不写本地凭证，停留在 auth", async () => {
    await useGameStore.getState().bootstrap();
    mockedRegister.mockRejectedValueOnce(new ApiError("用户名已被使用", 409, "USERNAME_TAKEN"));

    const result = await useGameStore.getState().registerAccount("Alice", "secret123");

    expect(result).toEqual({ ok: false, error: "用户名已被使用" });
    expect(storage.has(PLAYER_STORAGE_KEY)).toBe(false);
    expect(useGameStore.getState().phase).toBe("auth");
    expect(useGameStore.getState().player).toBeNull();
  });

  it("登录失败 INVALID_CREDENTIALS：统一提示“用户名或密码错误”，不泄露账号是否存在", async () => {
    await useGameStore.getState().bootstrap();
    mockedLogin.mockRejectedValueOnce(new ApiError("用户名或密码错误", 401, "INVALID_CREDENTIALS"));

    const result = await useGameStore.getState().loginAccount("Alice", "wrongpass");

    expect(result).toEqual({ ok: false, error: "用户名或密码错误" });
    expect(mockedLogin).toHaveBeenCalledWith("Alice", "wrongpass");
    expect(storage.has(PLAYER_STORAGE_KEY)).toBe(false);
    expect(useGameStore.getState().phase).toBe("auth");
  });

  it("注册/登录 429 限流：提示“请求过于频繁，请稍后再试”，不写本地凭证，停留在 auth", async () => {
    await useGameStore.getState().bootstrap();
    mockedRegister.mockRejectedValueOnce(new ApiError("请求过于频繁，请稍后再试", 429, "RATE_LIMITED"));
    const reg = await useGameStore.getState().registerAccount("Alice", "secret123");
    expect(reg).toEqual({ ok: false, error: "请求过于频繁，请稍后再试" });
    expect(storage.has(PLAYER_STORAGE_KEY)).toBe(false);
    expect(useGameStore.getState().phase).toBe("auth");

    mockedLogin.mockRejectedValueOnce(new ApiError("请求过于频繁，请稍后再试", 429, "RATE_LIMITED"));
    const login = await useGameStore.getState().loginAccount("Alice", "secret123");
    expect(login).toEqual({ ok: false, error: "请求过于频繁，请稍后再试" });
    expect(storage.has(PLAYER_STORAGE_KEY)).toBe(false);
    expect(useGameStore.getState().phase).toBe("auth");
  });

  it("网络错误：提示可重试文案，不写本地凭证，可再次提交成功", async () => {
    await useGameStore.getState().bootstrap();
    mockedLogin.mockRejectedValueOnce(new ApiError("无法连接服务器", 0, "NETWORK_ERROR"));

    const failed = await useGameStore.getState().loginAccount("Alice", "secret123");
    expect(failed.ok).toBe(false);
    expect(failed.error).toBe("无法连接服务器，请检查网络后重试");
    expect(storage.has(PLAYER_STORAGE_KEY)).toBe(false);
    expect(useGameStore.getState().phase).toBe("auth");

    mockedLogin.mockResolvedValueOnce({ playerId: "p9", token: "t9", username: "Alice" });
    mockedGetState.mockResolvedValueOnce({ state: makeSavedState(), updatedAt: "" });
    const ok = await useGameStore.getState().loginAccount("Alice", "secret123");
    expect(ok).toEqual({ ok: true });
    expect(useGameStore.getState().phase).toBe("desktop");
    expect(storedJson()).toEqual({ playerId: "p9", token: "t9", username: "Alice" });
  });

  it("登录成功：恢复云端存档（含 currentAccountId 时直接回到桌面）", async () => {
    await useGameStore.getState().bootstrap();
    mockedLogin.mockResolvedValueOnce({ playerId: "p9", token: "t9", username: "Alice" });
    mockedGetState.mockResolvedValueOnce({ state: makeSavedState(), updatedAt: "" });

    const result = await useGameStore.getState().loginAccount("Alice", "secret123");

    expect(result).toEqual({ ok: true });
    const s = useGameStore.getState();
    expect(s.phase).toBe("desktop");
    expect(s.player).toEqual({ playerId: "p9", token: "t9", username: "Alice" });
    expect(s.state?.chapters["chapter-01"]?.flags.biosSeen).toBe(true);
    expect(s.state?.chapters["chapter-01"]?.stats).toEqual({
      wrongAttempts: 1,
      hintsUsed: 2,
      activeTimeMs: 5000,
    });
    expect(mockedCreatePlayer).not.toHaveBeenCalled();
  });
});

describe("switchAccount（切换账号 / 退出登录）", () => {
  it("先保存当前进度，再清除本地凭证/活动状态/会话窗口，保留 chapters 并回到 auth", async () => {
    installStorage({
      [PLAYER_STORAGE_KEY]: JSON.stringify({ playerId: "p1", token: "t1", username: "Alice" }),
    });
    const saved = makeSavedState();
    useGameStore.setState({
      phase: "desktop",
      chapters,
      content,
      state: saved,
      chapterId: "chapter-01",
      player: { playerId: "p1", token: "t1", username: "Alice" },
      bootReturnTo: "login",
      errorMessage: null,
      saveStatus: "idle",
    });
    useUiStore.getState().openAppWindow({ app: "notepad", title: "记事本", icon: "notepad" });

    await useGameStore.getState().switchAccount();

    expect(mockedPutState).toHaveBeenCalled();
    expect(mockedPutState.mock.calls[0]![0]).toBe("p1");
    expect(mockedPutState.mock.calls[0]![1]).toBe("t1");
    expect(mockedPutState.mock.calls[0]![2].chapters["chapter-01"]?.flags.biosSeen).toBe(true);

    const s = useGameStore.getState();
    expect(s.phase).toBe("auth");
    expect(s.player).toBeNull();
    expect(s.state).toBeNull();
    expect(s.content).toBeNull();
    expect(s.chapterId).toBe("");
    expect(s.chapters).toEqual(chapters);
    expect(storage.has(PLAYER_STORAGE_KEY)).toBe(false);
    expect(useUiStore.getState().windows).toHaveLength(0);
    expect(mockedCreatePlayer).not.toHaveBeenCalled();
  });
});

describe("T-459 §23 注册选填邮箱与邮箱验证码重置密码", () => {
  it("注册带邮箱：trim 后传给后端，成功仍自动登录；邮箱不写入本地存储/state", async () => {
    await useGameStore.getState().bootstrap();
    expect(useGameStore.getState().phase).toBe("auth");

    mockedRegister.mockResolvedValueOnce({ playerId: "new-2", token: "tok-2", username: "Alice" });
    const email = "alice@example.com";
    const result = await useGameStore.getState().registerAccount("  Alice  ", "secret123", `  ${email}  `);

    expect(result).toEqual({ ok: true });
    expect(mockedRegister).toHaveBeenCalledWith("Alice", "secret123", email);
    expect(storedJson()).toEqual({ playerId: "new-2", token: "tok-2", username: "Alice" });
    expect(JSON.stringify([...storage.values()])).not.toContain(email);
    expect(JSON.stringify([...storage.values()])).not.toContain("secret123");
    expect(JSON.stringify(useGameStore.getState())).not.toContain(email);
    expect(JSON.stringify(useGameStore.getState())).not.toContain("secret123");
    expect(useGameStore.getState().phase).toBe("boot");
    expect(useGameStore.getState().player).toEqual({ playerId: "new-2", token: "tok-2", username: "Alice" });
  });

  it("注册未填/空白邮箱：不带邮箱参数调用后端（兼容旧行为）", async () => {
    await useGameStore.getState().bootstrap();
    mockedRegister.mockResolvedValue({ playerId: "new-3", token: "tok-3", username: "Bob" });
    await useGameStore.getState().registerAccount("Bob", "secret123");
    await useGameStore.getState().registerAccount("Bob", "secret123", "");
    await useGameStore.getState().registerAccount("Bob", "secret123", "   ");
    expect(mockedRegister).toHaveBeenCalledTimes(3);
    for (const call of mockedRegister.mock.calls) {
      expect(call).toEqual(["Bob", "secret123"]);
    }
  });

  it("注册邮箱格式非法：前端校验拦截，提示“邮箱格式不正确”，不调接口、不写凭证", async () => {
    await useGameStore.getState().bootstrap();
    const result = await useGameStore.getState().registerAccount("Alice", "secret123", "bad-email");
    expect(result).toEqual({ ok: false, error: "邮箱格式不正确" });
    expect(mockedRegister).not.toHaveBeenCalled();
    expect(storage.has(PLAYER_STORAGE_KEY)).toBe(false);
    expect(useGameStore.getState().phase).toBe("auth");
  });

  it("重置密码确认成功：用返回的新 token 自动登录并恢复存档；不写密码/验证码/邮箱", async () => {
    await useGameStore.getState().bootstrap();
    mockedConfirmReset.mockResolvedValueOnce({
      playerId: "p1",
      token: "new-token",
      username: "Alice",
    });
    mockedGetState.mockResolvedValueOnce({ state: makeSavedState(), updatedAt: "" });

    const result = await useGameStore.getState().confirmPasswordReset("  Alice  ", "123456", "newpass1");

    expect(result).toEqual({ ok: true });
    expect(mockedConfirmReset).toHaveBeenCalledWith("Alice", "123456", "newpass1");
    expect(storedJson()).toEqual({ playerId: "p1", token: "new-token", username: "Alice" });
    expect(JSON.stringify([...storage.values()])).not.toContain("newpass1");
    expect(JSON.stringify([...storage.values()])).not.toContain("123456");
    expect(JSON.stringify(useGameStore.getState())).not.toContain("newpass1");
    expect(JSON.stringify(useGameStore.getState())).not.toContain("123456");

    const s = useGameStore.getState();
    expect(s.phase).toBe("desktop");
    expect(s.player).toEqual({ playerId: "p1", token: "new-token", username: "Alice" });
    expect(mockedGetState).toHaveBeenCalledWith("p1", "new-token");
  });

  it("重置密码确认成功（新玩家无存档）：进入 boot 并保存初始 state", async () => {
    await useGameStore.getState().bootstrap();
    mockedConfirmReset.mockResolvedValueOnce({ playerId: "p2", token: "t2", username: "Bob" });
    mockedGetState.mockResolvedValueOnce({ state: null, updatedAt: "" });

    const result = await useGameStore.getState().confirmPasswordReset("Bob", "654321", "newpass2");
    expect(result).toEqual({ ok: true });
    expect(useGameStore.getState().phase).toBe("boot");
    expect(storedJson()).toEqual({ playerId: "p2", token: "t2", username: "Bob" });
  });

  it("重置密码失败 INVALID_CODE：提示“验证码错误或已过期”，不写凭证、停留在 auth", async () => {
    await useGameStore.getState().bootstrap();
    mockedConfirmReset.mockRejectedValueOnce(new ApiError("验证码错误或已过期", 400, "INVALID_CODE"));

    const result = await useGameStore.getState().confirmPasswordReset("Alice", "000000", "newpass1");

    expect(result).toEqual({ ok: false, error: "验证码错误或已过期" });
    expect(storage.has(PLAYER_STORAGE_KEY)).toBe(false);
    expect(useGameStore.getState().phase).toBe("auth");
    expect(useGameStore.getState().player).toBeNull();
  });

  it("重置密码失败：INVALID_PASSWORD / 429 / 网络错误映射为中文文案且不写凭证", async () => {
    await useGameStore.getState().bootstrap();

    mockedConfirmReset.mockRejectedValueOnce(new ApiError("密码长度需为 6-64 个字符", 400, "INVALID_PASSWORD"));
    await expect(
      useGameStore.getState().confirmPasswordReset("Alice", "123456", "123"),
    ).resolves.toEqual({ ok: false, error: "密码长度需为 6–64 个字符" });

    mockedConfirmReset.mockRejectedValueOnce(new ApiError("请求过于频繁", 429, "RATE_LIMITED"));
    await expect(
      useGameStore.getState().confirmPasswordReset("Alice", "123456", "newpass1"),
    ).resolves.toEqual({ ok: false, error: "请求过于频繁，请稍后再试" });

    mockedConfirmReset.mockRejectedValueOnce(new ApiError("offline", 0, "NETWORK_ERROR"));
    await expect(
      useGameStore.getState().confirmPasswordReset("Alice", "123456", "newpass1"),
    ).resolves.toEqual({ ok: false, error: "无法连接服务器，请检查网络后重试" });

    expect(storage.has(PLAYER_STORAGE_KEY)).toBe(false);
    expect(useGameStore.getState().phase).toBe("auth");
  });
});
