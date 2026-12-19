import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { validatePuzzle } from "../api/client";
import type { ChapterContent, Flags, PlayerState, Website } from "../api/types";
import { clearCodehubSessionMarker, useBrowserSession } from "./browserSession";
import { useGameStore } from "./gameStore";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, validatePuzzle: vi.fn() };
});

const mockedValidatePuzzle = vi.mocked(validatePuzzle);
const realValidate = useGameStore.getState().validate;

const website: Website = {
  domain: "http://codehub.internal",
  title: "CodeHub 内网代码托管",
  accounts: [
    { username: "alpha", role: "admin", puzzleId: "pz-site-admin-login", displayName: "管理员" },
    { username: "beta", role: "zhou", puzzleId: "pz-site-zhou-login", displayName: "周一" },
  ],
  projects: [],
  zhouProjects: [
    { id: "under-attack-project", name: "演示项目", underAttack: true },
    { id: "calm-project", name: "普通项目" },
  ],
  capture: { fileName: "capture.txt", content: "log" },
  zhouEmailInfo: { email: "zhouyi@dev-local.internal" },
};

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-01",
  title: "测试章节",
  boot: { lines: [] },
  accounts: [],
  files: [],
  puzzles: [],
  database: { name: "demo_db", databases: ["demo_db"], tables: [] },
  emails: [],
  websites: [website],
  hints: [],
};

const sessionStore = new Map<string, string>();
const fakeWindow = {
  sessionStorage: {
    getItem: (key: string): string | null => sessionStore.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      sessionStore.set(key, String(value));
    },
    removeItem: (key: string): void => {
      sessionStore.delete(key);
    },
    clear: (): void => {
      sessionStore.clear();
    },
  },
};

function setupStore(flags: Flags) {
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-01": {
        unlockedAccounts: ["guest", "owner"],
        solvedPuzzles: [],
        currentAccountId: "owner",
        readEmails: [],
        flags,
        notes: "",
        stats: { wrongAttempts: 0, hintsUsed: 0 },
      },
    },
  };
  useGameStore.setState({
    content,
    state,
    chapterId: "chapter-01",
    player: null,
    validate: async (puzzleId, input) => ({
      ok:
        (puzzleId === "pz-site-admin-login" && input === "alpha:admin-pass") ||
        (puzzleId === "pz-site-zhou-login" && input === "beta:zhou-pass"),
    }),
  });
}

function currentFlags(): Flags {
  const { state, chapterId } = useGameStore.getState();
  return state?.chapters[chapterId]?.flags ?? {};
}

/** 模拟刷新页面：store 重新初始化（sessionStorage 保留）。 */
function simulateRefresh(flags: Flags): void {
  useBrowserSession.setState({ initialized: false });
  useBrowserSession.getState().init(flags);
}

const baseFlags: Flags = { siteDomainUnlocked: true, siteAdminLoggedIn: true };

beforeEach(() => {
  sessionStore.clear();
  (globalThis as unknown as { window?: unknown }).window = fakeWindow;
  mockedValidatePuzzle.mockReset();
  mockedValidatePuzzle.mockResolvedValue({ success: false });
  useBrowserSession.getState().reset();
  setupStore({ ...baseFlags });
});

afterAll(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

describe("browser session 退出后刷新保持退出状态", () => {
  it("未退出时刷新按历史 flags 恢复已登录视角", () => {
    useBrowserSession.getState().init(currentFlags());
    expect(useBrowserSession.getState().page.type).toBe("codehub-admin");

    simulateRefresh(currentFlags());
    expect(useBrowserSession.getState().page.type).toBe("codehub-admin");
    expect(useBrowserSession.getState().role).toBe("admin");
  });

  it("退出登录后刷新停留在 CodeHub 登录页，历史 flags 保留", () => {
    useBrowserSession.getState().init(currentFlags());
    useBrowserSession.getState().logoutSite();
    expect(useBrowserSession.getState().page.type).toBe("codehub-login");
    expect(useBrowserSession.getState().role).toBeNull();
    expect(currentFlags().siteAdminLoggedIn).toBe(true);

    simulateRefresh(currentFlags());
    expect(useBrowserSession.getState().page.type).toBe("codehub-login");
    expect(useBrowserSession.getState().role).toBeNull();
    expect(useBrowserSession.getState().addressInput).toBe("http://codehub.internal");
    expect(currentFlags().siteAdminLoggedIn).toBe(true);
  });

  it("退出后重新登录成功会更新当前会话角色，刷新恢复为该角色", async () => {
    useBrowserSession.getState().init(currentFlags());
    useBrowserSession.getState().logoutSite();
    simulateRefresh(currentFlags());

    useBrowserSession.getState().setUsernameInput("beta");
    useBrowserSession.getState().setPasswordInput("zhou-pass");
    await useBrowserSession.getState().submitLogin();
    expect(useBrowserSession.getState().page.type).toBe("codehub-zhou");
    expect(currentFlags()).toMatchObject({ siteAdminLoggedIn: true, siteZhouLoggedIn: true });

    simulateRefresh(currentFlags());
    expect(useBrowserSession.getState().page.type).toBe("codehub-zhou");
    expect(useBrowserSession.getState().role).toBe("zhou");

    useBrowserSession.getState().logoutSite();
    simulateRefresh(currentFlags());
    expect(useBrowserSession.getState().page.type).toBe("codehub-login");
  });

  it("清空会话标记（重置进度）后按历史 flags 恢复，回到初始行为", () => {
    useBrowserSession.getState().init(currentFlags());
    useBrowserSession.getState().logoutSite();
    simulateRefresh(currentFlags());
    expect(useBrowserSession.getState().page.type).toBe("codehub-login");

    clearCodehubSessionMarker();
    simulateRefresh(currentFlags());
    expect(useBrowserSession.getState().page.type).toBe("codehub-admin");
  });
});

describe("browser session 全屏 DDoS 攻击触发与停止后页面", () => {
  const zhouFlags: Flags = { siteDomainUnlocked: true, siteZhouLoggedIn: true };

  beforeEach(() => {
    sessionStore.clear();
    useBrowserSession.getState().reset();
    setupStore({ ...zhouFlags });
    useBrowserSession.getState().init(currentFlags());
  });

  it("周一账号打开受攻击项目：立即写 ddosTriggered 并进入攻击状态", () => {
    expect(useBrowserSession.getState().role).toBe("zhou");
    useBrowserSession.getState().openProject("under-attack-project");
    expect(currentFlags().ddosTriggered).toBe(true);
    expect(currentFlags().ddosStopped).toBeUndefined();
    expect(useBrowserSession.getState().page).toEqual({
      type: "ddos-stopped",
      projectId: "under-attack-project",
    });
  });

  it("普通项目不触发攻击", () => {
    useBrowserSession.getState().openProject("calm-project");
    expect(currentFlags().ddosTriggered).toBeUndefined();
    expect(useBrowserSession.getState().page).toEqual({
      type: "codehub-zhou",
      projectId: "calm-project",
    });
  });

  it("已停止攻击后再次打开：不再触发攻击，显示攻击已停止的项目页", () => {
    setupStore({ ...zhouFlags, ddosTriggered: true, ddosStopped: true });
    useBrowserSession.getState().init(currentFlags());
    useBrowserSession.getState().openProject("under-attack-project");
    expect(useBrowserSession.getState().page).toEqual({
      type: "ddos-stopped",
      projectId: "under-attack-project",
    });
  });

  it("刷新后恢复攻击并停止：showStoppedProject 直接回到项目页", () => {
    setupStore({ ...zhouFlags, ddosTriggered: true, ddosStopped: true });
    useBrowserSession.setState({ initialized: false });
    useBrowserSession.getState().showStoppedProject("under-attack-project");
    const session = useBrowserSession.getState();
    expect(session.initialized).toBe(true);
    expect(session.role).toBe("zhou");
    expect(session.page).toEqual({ type: "ddos-stopped", projectId: "under-attack-project" });
    expect(session.addressInput).toBe("http://codehub.internal");
  });
});

function stats(): { wrongAttempts: number; hintsUsed: number } {
  const { state, chapterId } = useGameStore.getState();
  return state?.chapters[chapterId]?.stats ?? { wrongAttempts: 0, hintsUsed: 0 };
}

describe("browser session 登录失败计入 wrongAttempts", () => {
  beforeEach(() => {
    useBrowserSession.getState().init(currentFlags());
    useBrowserSession.getState().logoutSite();
  });

  it("用户名不在 accounts 中（非空用户名+密码）时 +1，且不发起 validate", async () => {
    useBrowserSession.getState().setUsernameInput("gamma");
    useBrowserSession.getState().setPasswordInput("some-pass");
    await useBrowserSession.getState().submitLogin();
    expect(useBrowserSession.getState().loginError).toBe("wrong");
    expect(stats().wrongAttempts).toBe(1);
    expect(mockedValidatePuzzle).not.toHaveBeenCalled();
  });

  it("空用户名、空密码或纯空白不计数", async () => {
    useBrowserSession.getState().setUsernameInput("");
    useBrowserSession.getState().setPasswordInput("some-pass");
    await useBrowserSession.getState().submitLogin();

    useBrowserSession.getState().setUsernameInput("gamma");
    useBrowserSession.getState().setPasswordInput("");
    await useBrowserSession.getState().submitLogin();

    useBrowserSession.getState().setUsernameInput("gamma");
    useBrowserSession.getState().setPasswordInput("   ");
    await useBrowserSession.getState().submitLogin();

    useBrowserSession.getState().setUsernameInput("   ");
    useBrowserSession.getState().setPasswordInput("some-pass");
    await useBrowserSession.getState().submitLogin();

    expect(stats().wrongAttempts).toBe(0);
  });

  it("用户名匹配但密码错误：走 validate 失败只计 1 次，不双计", async () => {
    // 恢复真实的 gameStore.validate，仅 mock 底层 validatePuzzle 返回失败
    useGameStore.setState({ validate: realValidate });
    useBrowserSession.getState().setUsernameInput("alpha");
    useBrowserSession.getState().setPasswordInput("wrong-pass");
    await useBrowserSession.getState().submitLogin();
    expect(useBrowserSession.getState().loginError).toBe("wrong");
    expect(mockedValidatePuzzle).toHaveBeenCalledTimes(1);
    expect(stats().wrongAttempts).toBe(1);
  });

  it("已知用户名 + 空白密码不计数、不发 validate", async () => {
    useGameStore.setState({ validate: realValidate });
    useBrowserSession.getState().setUsernameInput("alpha");
    useBrowserSession.getState().setPasswordInput("   ");
    await useBrowserSession.getState().submitLogin();
    expect(useBrowserSession.getState().loginError).toBe("wrong");
    expect(mockedValidatePuzzle).not.toHaveBeenCalled();
    expect(stats().wrongAttempts).toBe(0);
  });

  it("未知用户名 + 空白密码不计数、不发 validate", async () => {
    useGameStore.setState({ validate: realValidate });
    useBrowserSession.getState().setUsernameInput("gamma");
    useBrowserSession.getState().setPasswordInput("   ");
    await useBrowserSession.getState().submitLogin();
    expect(useBrowserSession.getState().loginError).toBe("wrong");
    expect(mockedValidatePuzzle).not.toHaveBeenCalled();
    expect(stats().wrongAttempts).toBe(0);
  });

  it("用户名与密码正确时登录成功且不计数", async () => {
    useGameStore.setState({ validate: realValidate });
    mockedValidatePuzzle.mockResolvedValueOnce({ success: true });
    useBrowserSession.getState().setUsernameInput("alpha");
    useBrowserSession.getState().setPasswordInput("admin-pass");
    await useBrowserSession.getState().submitLogin();
    expect(useBrowserSession.getState().loginError).toBeNull();
    expect(useBrowserSession.getState().page.type).toBe("codehub-admin");
    expect(mockedValidatePuzzle).toHaveBeenCalledWith("chapter-01", "pz-site-admin-login", "alpha:admin-pass");
    expect(stats().wrongAttempts).toBe(0);
  });
});
