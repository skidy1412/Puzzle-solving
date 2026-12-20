import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, putPlayerState, sendClueEmail } from "../api/client";
import type { ChapterContent, Flags, PlayerState, Website } from "../api/types";
import { CLUE_EMAIL_ERROR_TEXT } from "../lib/mail";
import { useBrowserSession } from "./browserSession";
import { useGameStore } from "./gameStore";
import { useMailSession } from "./mailSession";
import { useUiStore } from "./uiStore";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    putPlayerState: vi.fn(),
    sendClueEmail: vi.fn(),
    validatePuzzle: vi.fn(),
  };
});

const mockedPutState = vi.mocked(putPlayerState);
const mockedSendClueEmail = vi.mocked(sendClueEmail);

const website: Website = {
  domain: "http://codehub.internal",
  title: "CodeHub 单元测试",
  accounts: [{ username: "shadow-user", role: "worker", puzzleId: "pz-fake-shadow", displayName: "影子" }],
  projects: [
    {
      id: "private-own",
      name: "private-own",
      description: "单元私有",
      collaborators: [],
      visibility: "private",
      owner: "shadow-user",
    },
    { id: "public-one", name: "public-one", description: "公开", collaborators: [] },
  ],
  zhouProjects: [],
};

const contentCh2: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-02",
  title: "第二章：单元测试",
  boot: { lines: [] },
  accounts: [{ id: "u1", displayName: "测试", avatar: "owner", isGuest: true, loginPuzzleId: null, autoLogin: true }],
  files: [],
  puzzles: [],
  database: { name: "unit_db", databases: ["unit_db"], tables: [] },
  emails: [
    {
      id: "m-inbox",
      mailbox: "user@unit.internal",
      folder: "inbox",
      from: "A <a@unit.internal>",
      to: "B <b@unit.internal>",
      fromLabel: "A",
      toLabel: "B",
      subject: "收件",
      body: "正文",
      time: "2003-10-20 23:48",
      condition: null,
    },
    {
      id: "m-sent",
      mailbox: "user@unit.internal",
      folder: "sent",
      from: "B <b@unit.internal>",
      to: "A <a@unit.internal>",
      fromLabel: "B",
      toLabel: "A",
      subject: "已发",
      body: "正文",
      time: "2003-10-16 09:05",
      condition: null,
    },
  ],
  websites: [website],
  hints: [],
  scenes: [
    {
      id: "s1",
      label: "旧机",
      taskbarLabel: "2003 · 旧机",
      wallpaper: "pitch-old",
      icons: ["mail"],
      clock: { mode: "fixed", text: "2003-10-24 03:10" },
    },
    {
      id: "s2",
      label: "新机",
      taskbarLabel: "2026 · 新机",
      wallpaper: "terminal-2026",
      icons: ["browser-2026"],
      clock: { mode: "real" },
    },
  ],
  mail: { mode: "open", title: "单元邮箱", accountLabel: "测试账户 <user@unit.internal>" },
  clueEmail: { subject: "后续", text: "正文", requiredFlag: "fakeMerged" },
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

function setupStore(flags: Flags, validate: (puzzleId: string, input: string) => Promise<{ ok: boolean; error?: "request" }>) {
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
        flags,
        notes: "",
        stats: { wrongAttempts: 0, hintsUsed: 0 },
      },
    },
  };
  useGameStore.setState({
    content: contentCh2,
    state,
    chapterId: "chapter-02",
    player: { playerId: "player-2", token: "tok-2" },
    validate,
  });
}

function currentChapter() {
  return useGameStore.getState().state?.chapters["chapter-02"];
}

function currentFlags(): Flags {
  return currentChapter()?.flags ?? {};
}

beforeEach(() => {
  sessionStore.clear();
  mockedPutState.mockReset();
  mockedPutState.mockResolvedValue({ updatedAt: "2003-10-24 03:10" });
  mockedSendClueEmail.mockReset();
  useMailSession.getState().reset();
  useBrowserSession.getState().reset();
  useUiStore.getState().closeAllWindows();
  setupStore({}, async () => ({ ok: true }));
});

afterAll(() => {
  if (realWindow === undefined) delete (globalThis as unknown as { window?: unknown }).window;
  else (globalThis as unknown as { window?: unknown }).window = realWindow;
});

describe("第二章邮箱 open 模式（M2 8.3.4）", () => {
  it("免登录直接进入邮箱；打开邮件写入已读；reset 清除 openMode", () => {
    useMailSession.getState().init({});
    const session = useMailSession.getState();
    expect(session.openMode).toBe(true);
    expect(session.initialized).toBe(true);
    expect(session.mailbox).toBeNull();
    expect(session.folder).toBe("inbox");

    session.openEmail("m-inbox");
    expect(currentChapter()?.readEmails).toContain("m-inbox");

    useMailSession.getState().reset();
    expect(useMailSession.getState().openMode).toBe(false);
    expect(useMailSession.getState().initialized).toBe(false);
  });

  it("章末线索邮件：带 chapter-02 调用 clue-email，写 mailFormFilled；409 复用错误码映射", async () => {
    (globalThis as unknown as { window?: unknown }).window = fakeWindow;
    useMailSession.getState().init({});
    mockedSendClueEmail.mockResolvedValue({ sent: true });

    const ok = await useMailSession.getState().submitRealEmail("player@example.com");
    expect(ok).toBe(true);
    expect(mockedSendClueEmail).toHaveBeenCalledWith("player-2", "tok-2", "player@example.com", "chapter-02");
    expect(currentFlags().mailFormFilled).toBe(true);
    expect(useMailSession.getState().realEmailSentTo).toBe("player@example.com");

    useMailSession.getState().dismissRealEmailModal();
    mockedSendClueEmail.mockRejectedValueOnce(new ApiError("已发送", 409, "CLUE_ALREADY_SENT"));
    const again = await useMailSession.getState().submitRealEmail("player@example.com");
    expect(again).toBe(false);
    expect(useMailSession.getState().realEmailError).toBe(CLUE_EMAIL_ERROR_TEXT.CLUE_ALREADY_SENT);
  });
});

describe("第二章内嵌 CodeHub 影子账号（M2 8.3.5）", () => {
  it("含 scenes 的章节无需域名解锁：起始页 → 地址栏进入登录页 → 任意角色登录进入仓库列表", async () => {
    (globalThis as unknown as { window?: unknown }).window = fakeWindow;
    useBrowserSession.getState().init(currentFlags());
    expect(useBrowserSession.getState().page).toEqual({ type: "start" });
    expect(useBrowserSession.getState().role).toBeNull();

    useBrowserSession.getState().navigate("codehub.internal");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-login" });
    expect(useBrowserSession.getState().addressInput).toBe("http://codehub.internal");

    useBrowserSession.getState().setUsernameInput("shadow-user");
    useBrowserSession.getState().setPasswordInput("fake-pass");
    await useBrowserSession.getState().submitLogin();
    const session = useBrowserSession.getState();
    expect(session.role).toBe("worker");
    expect(session.page).toEqual({ type: "codehub-user", projectId: null });
    // 影子账号不写第一章历史 flag
    expect(currentFlags().siteAdminLoggedIn).toBeUndefined();
    expect(currentFlags().siteZhouLoggedIn).toBeUndefined();
    expect(session.loginError).toBeNull();

    useBrowserSession.getState().openProject("private-own");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-user", projectId: "private-own" });

    // 会话内刷新：按 sessionStorage 标记恢复当前角色
    useBrowserSession.setState({ initialized: false });
    useBrowserSession.getState().init(currentFlags());
    expect(useBrowserSession.getState().role).toBe("worker");
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-user", projectId: null });
  });

  it("退出登录后刷新停留在登录页；密码错误走 validate 且不切换角色", async () => {
    (globalThis as unknown as { window?: unknown }).window = fakeWindow;
    let validatedInput = "";
    setupStore({}, async (puzzleId, input) => {
      validatedInput = `${puzzleId}|${input}`;
      return { ok: false };
    });
    useBrowserSession.getState().init(currentFlags());
    useBrowserSession.getState().navigate("http://codehub.internal");
    useBrowserSession.getState().setUsernameInput("shadow-user");
    useBrowserSession.getState().setPasswordInput("wrong-pass");
    await useBrowserSession.getState().submitLogin();
    expect(validatedInput).toBe("pz-fake-shadow|shadow-user:wrong-pass");
    expect(useBrowserSession.getState().loginError).toBe("wrong");
    expect(useBrowserSession.getState().role).toBeNull();

    setupStore({}, async () => ({ ok: true }));
    useBrowserSession.getState().setPasswordInput("fake-pass");
    await useBrowserSession.getState().submitLogin();
    expect(useBrowserSession.getState().role).toBe("worker");

    useBrowserSession.getState().logoutSite();
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-login" });
    useBrowserSession.setState({ initialized: false });
    useBrowserSession.getState().init(currentFlags());
    expect(useBrowserSession.getState().role).toBeNull();
    expect(useBrowserSession.getState().page).toEqual({ type: "codehub-login" });
  });
});

describe("uiStore 轻提示 / 故障转场状态（M2 8.3.3/8.3.8）", () => {
  it("closeAllWindows 会清理提示、压缩包/还原弹窗与故障覆盖层", () => {
    const store = useUiStore.getState();
    store.showNotice("测试提示");
    expect(useUiStore.getState().notice).toBe("测试提示");
    useUiStore.setState({ glitchActive: true, archivePrompt: null, encodingTool: null });
    useUiStore.getState().closeAllWindows();
    expect(useUiStore.getState().notice).toBeNull();
    expect(useUiStore.getState().glitchActive).toBe(false);
    expect(useUiStore.getState().archivePrompt).toBeNull();
    expect(useUiStore.getState().encodingTool).toBeNull();
  });
});
