import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { putPlayerState, validatePuzzle } from "../api/client";
import type { ChapterContent, PlayerState, Website, WebsiteProject } from "../api/types";
import { getVisibleWebsiteProjects } from "../lib/browser";
import { useBrowserSession } from "./browserSession";
import { useGameStore } from "./gameStore";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    putPlayerState: vi.fn(),
    validatePuzzle: vi.fn(),
  };
});

const mockedPutState = vi.mocked(putPlayerState);

const website: Website = {
  domain: "http://codehub.internal",
  title: "CodeHub 单元测试",
  accounts: [{ username: "shadow-user", role: "worker", puzzleId: "pz-fake-shadow", displayName: "影子" }],
  projects: [
    {
      id: "audit-public",
      name: "audit-public",
      description: "只读公开项目",
      collaborators: [],
      visibility: "public",
      owner: "someone",
      files: [{ path: "README.md", content: "# audit" }],
      commits: [{ hash: "abc1234", author: "unit-author (0001)", message: "unit commit", time: "2001-01-01" }],
    },
    {
      id: "own-private",
      name: "own-private",
      description: "影子账号私有项目",
      collaborators: [],
      visibility: "private",
      owner: "shadow-user",
    },
  ],
  zhouProjects: [],
};

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-02",
  title: "第二章：单元测试",
  boot: { lines: [] },
  accounts: [{ id: "u1", displayName: "测试", avatar: "owner", isGuest: true, loginPuzzleId: null, autoLogin: true }],
  files: [],
  puzzles: [],
  database: { name: "db", databases: [], tables: [] },
  emails: [],
  websites: [website],
  hints: [],
  scenes: [
    { id: "past", label: "旧机", wallpaper: "pitch-old", icons: [], clock: { mode: "fixed", text: "2001-01-01 00:00" } },
    { id: "now", label: "新机", wallpaper: "terminal-2026", icons: [], clock: { mode: "real" } },
  ],
  glitch: { toScene: "now", flag: "glitched" },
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
const realWindow = (globalThis as unknown as { window?: unknown }).window;

function setupStore() {
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: "chapter-02",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-02": {
        unlockedAccounts: ["u1"],
        solvedPuzzles: [],
        currentAccountId: "u1",
        readEmails: [],
        flags: {},
        notes: "",
        stats: { wrongAttempts: 0, hintsUsed: 0 },
      },
    },
  };
  useGameStore.setState({
    content,
    state,
    chapterId: "chapter-02",
    player: { playerId: "player-1", token: "tok-1" },
  });
}

beforeEach(() => {
  (globalThis as unknown as { window?: unknown }).window = fakeWindow;
  sessionStore.clear();
  mockedPutState.mockReset();
  mockedPutState.mockResolvedValue({ updatedAt: "2001-01-01 00:00" });
  vi.mocked(validatePuzzle).mockReset();
  useBrowserSession.getState().reset();
  setupStore();
});

afterAll(() => {
  if (realWindow === undefined) delete (globalThis as unknown as { window?: unknown }).window;
  else (globalThis as unknown as { window?: unknown }).window = realWindow;
});

describe("CodeHub 公开项目（M2 v0.3 10.2）", () => {
  it("公开项目对未登录访客可见，私有项目不可见", () => {
    expect(getVisibleWebsiteProjects(website, null).map((item) => item.id)).toEqual(["audit-public"]);
    expect(getVisibleWebsiteProjects(website, "worker").map((item) => item.id)).toEqual(["audit-public", "own-private"]);
  });

  it("无需登录即可从登录页打开公开项目仓库页；私有项目未登录打不开", () => {
    useBrowserSession.getState().init({});
    expect(useBrowserSession.getState().page).toEqual({ type: "start" });

    useBrowserSession.getState().navigate(website.domain);
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-login" });
    expect(useBrowserSession.getState().role).toBeNull();

    useBrowserSession.getState().openProject("audit-public");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-user", projectId: "audit-public" });
    expect(useBrowserSession.getState().role).toBeNull();

    // 返回项目列表：未登录回到登录页（含公开项目入口）
    useBrowserSession.getState().backToProjects();
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-login" });

    // 私有项目未登录不可打开
    useBrowserSession.getState().openProject("own-private");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-login" });
  });

  it("影子账号登录后公开与自己的私有项目都可见，刷新后恢复登录态", async () => {
    vi.mocked(validatePuzzle).mockResolvedValueOnce({ success: true });
    useBrowserSession.getState().init({});
    useBrowserSession.getState().navigate(website.domain);
    useBrowserSession.getState().setUsernameInput("shadow-user");
    useBrowserSession.getState().setPasswordInput("fake-pass");
    await useBrowserSession.getState().submitLogin();
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-user", projectId: null });

    useBrowserSession.getState().openProject("audit-public");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-user", projectId: "audit-public" });

    useBrowserSession.setState({ initialized: false });
    useBrowserSession.getState().init({});
    expect(useBrowserSession.getState().role).toBe("worker");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-user", projectId: null });
  });
});

// ---------- BUG-306-01：第一章旧项目（未声明 visibility）不得对未登录访客泄露 ----------

const chapter1Projects: WebsiteProject[] = [
  {
    id: "sys-audit",
    name: "sys-audit 日志审计组件",
    description: "第一章项目",
    collaborators: [],
    files: [{ path: "README.md", content: "audit" }],
    commits: [{ hash: "abc1234", author: "unit (0001)", message: "unit", time: "2003-10-01" }],
  },
  {
    id: "logviewer",
    name: "logviewer",
    description: "第一章项目",
    collaborators: [],
    files: [{ path: "README.md", content: "logviewer" }],
  },
  {
    id: "web-toolkit",
    name: "web-toolkit",
    description: "第一章项目",
    collaborators: [],
    files: [{ path: "README.md", content: "toolkit" }],
  },
];

const chapter1Website: Website = {
  domain: "http://codehub.internal",
  title: "CodeHub 第一章",
  accounts: [
    { username: "admin", role: "admin", puzzleId: "pz-fake-admin", displayName: "管理员" },
    { username: "zhouyi", role: "zhou", puzzleId: "pz-fake-zhou", displayName: "周工" },
  ],
  projects: chapter1Projects,
  zhouProjects: [{ id: "football-live", name: "足球直播", underAttack: true }],
};

const chapter2Website: Website = {
  domain: "http://codehub.internal",
  title: "CodeHub 第二章",
  accounts: [{ username: "wk01", role: "wk", puzzleId: "pz-fake-wk", displayName: "影子账号" }],
  projects: [
    {
      id: "sys-audit",
      name: "sys-audit 日志审计组件",
      description: "公开项目",
      collaborators: [],
      visibility: "public",
      files: [{ path: "README.md", content: "audit" }],
    },
    {
      id: "wk-01",
      name: "wk-01",
      description: "影子账号私有项目",
      collaborators: [],
      visibility: "private",
      owner: "wk01",
      files: [{ path: "README.md", content: "wk" }],
    },
  ],
  zhouProjects: [],
};

function setupWebsiteStore(website: Website, chapterId: string, flags: Record<string, unknown>): void {
  const isChapter2 = chapterId === "chapter-02";
  const websiteContent: ChapterContent = {
    schemaVersion: 1,
    id: chapterId,
    title: chapterId,
    boot: { lines: [] },
    accounts: [{ id: "u1", displayName: "测试", avatar: "owner", isGuest: true, loginPuzzleId: null, autoLogin: true }],
    files: [],
    puzzles: [],
    database: { name: "db", databases: [], tables: [] },
    emails: [],
    websites: [website],
    hints: [],
    ...(isChapter2
      ? {
          scenes: [
            { id: "past", label: "旧机", wallpaper: "pitch-old", icons: [], clock: { mode: "fixed", text: "2001-01-01 00:00" } },
            { id: "now", label: "新机", wallpaper: "terminal-2026", icons: [], clock: { mode: "real" } },
          ],
          glitch: { toScene: "now", flag: "glitched" },
        }
      : {}),
  };
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: chapterId,
    settings: { volume: 0.5, muted: false },
    chapters: {
      [chapterId]: {
        unlockedAccounts: ["u1"],
        solvedPuzzles: [],
        currentAccountId: "u1",
        readEmails: [],
        flags,
        notes: "",
        stats: { wrongAttempts: 0, hintsUsed: 0 },
      },
    },
  };
  useGameStore.setState({ content: websiteContent, state, chapterId, player: { playerId: "p1", token: "t1" } });
}

describe("BUG-306-01：第一章 CodeHub 未登录不得泄露旧项目", () => {
  it("第一章未登录：公开项目列表为空，openProject 三个旧项目均被拒", () => {
    setupWebsiteStore(chapter1Website, "chapter-01", { siteDomainUnlocked: true });
    expect(getVisibleWebsiteProjects(chapter1Website, null)).toEqual([]);

    useBrowserSession.getState().init({ siteDomainUnlocked: true });
    expect(useBrowserSession.getState().role).toBeNull();
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-login" });

    for (const id of ["sys-audit", "logviewer", "web-toolkit"]) {
      useBrowserSession.getState().openProject(id);
      expect(useBrowserSession.getState().page).toEqual({ type: "codehub-login" });
    }
  });

  it("第一章 admin 登录后仍可见全部 3 个项目并可打开仓库", () => {
    setupWebsiteStore(chapter1Website, "chapter-01", { siteDomainUnlocked: true, siteAdminLoggedIn: true });
    useBrowserSession.getState().init({ siteDomainUnlocked: true, siteAdminLoggedIn: true });
    expect(useBrowserSession.getState().role).toBe("admin");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-admin", projectId: null });
    expect(getVisibleWebsiteProjects(chapter1Website, "admin").map((p) => p.id)).toEqual([
      "sys-audit",
      "logviewer",
      "web-toolkit",
    ]);

    useBrowserSession.getState().openProject("sys-audit");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-admin", projectId: "sys-audit" });
  });

  it("第一章 zhou 登录行为不变：进入周工项目列表并触发受攻击项目", () => {
    setupWebsiteStore(chapter1Website, "chapter-01", { siteDomainUnlocked: true, siteZhouLoggedIn: true });
    useBrowserSession.getState().init({ siteDomainUnlocked: true, siteZhouLoggedIn: true });
    expect(useBrowserSession.getState().role).toBe("zhou");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-zhou", projectId: null });

    useBrowserSession.getState().openProject("football-live");
    expect(useBrowserSession.getState().page).toEqual({ type: "ddos-stopped", projectId: "football-live" });
    expect(useGameStore.getState().state?.chapters["chapter-01"]?.flags.ddosTriggered).toBe(true);
  });

  it("第二章未登录：只见 sys-audit，不见 wk-01，wk-01 无法打开", () => {
    setupWebsiteStore(chapter2Website, "chapter-02", {});
    expect(getVisibleWebsiteProjects(chapter2Website, null).map((p) => p.id)).toEqual(["sys-audit"]);

    useBrowserSession.getState().init({});
    expect(useBrowserSession.getState().page).toEqual({ type: "start" });
    useBrowserSession.getState().navigate(chapter2Website.domain);
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-login" });

    useBrowserSession.getState().openProject("wk-01");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-login" });

    useBrowserSession.getState().openProject("sys-audit");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-user", projectId: "sys-audit" });
  });

  it("第二章 wk01 登录后可见 wk-01 与 sys-audit", async () => {
    setupWebsiteStore(chapter2Website, "chapter-02", {});
    vi.mocked(validatePuzzle).mockResolvedValueOnce({ success: true });
    useBrowserSession.getState().init({});
    useBrowserSession.getState().navigate(chapter2Website.domain);
    useBrowserSession.getState().setUsernameInput("wk01");
    useBrowserSession.getState().setPasswordInput("fake-pass");
    await useBrowserSession.getState().submitLogin();
    expect(useBrowserSession.getState().role).toBe("wk");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-user", projectId: null });
    expect(getVisibleWebsiteProjects(chapter2Website, "wk").map((p) => p.id)).toEqual(["sys-audit", "wk-01"]);

    useBrowserSession.getState().openProject("wk-01");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-user", projectId: "wk-01" });
  });
});
