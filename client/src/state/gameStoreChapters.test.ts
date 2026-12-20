import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Account, ChapterContent, ChapterState, ChapterSummary, PlayerState } from "../api/types";
import {
  createPlayer,
  getChapterContent,
  getChapters,
  getPlayerState,
  putPlayerState,
  validatePuzzle,
} from "../api/client";
import { useBrowserSession } from "./browserSession";
import { useGameStore } from "./gameStore";
import { emptyChapterState } from "./initState";
import { useMailSession } from "./mailSession";
import { useTerminalSession } from "./terminalSession";
import { useUiStore } from "./uiStore";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    validatePuzzle: vi.fn(),
    putPlayerState: vi.fn(),
    getChapters: vi.fn(),
    getChapterContent: vi.fn(),
    getPlayerState: vi.fn(),
    createPlayer: vi.fn(),
  };
});

const mockedPut = vi.mocked(putPlayerState);
const mockedGetChapters = vi.mocked(getChapters);
const mockedGetContent = vi.mocked(getChapterContent);
const mockedGetState = vi.mocked(getPlayerState);
const mockedCreatePlayer = vi.mocked(createPlayer);
const mockedValidate = vi.mocked(validatePuzzle);

const chapters: ChapterSummary[] = [
  { id: "chapter-01", title: "第一章：测试", description: "", order: 1 },
  { id: "chapter-02", title: "第二章：测试", description: "", order: 2 },
];

function makeAccount(partial: Partial<Account> & { id: string }): Account {
  return {
    displayName: partial.id,
    avatar: "guest",
    isGuest: true,
    loginPuzzleId: null,
    desktop: { wallpaper: "classic-blue", icons: [] },
    ...partial,
  };
}

const contentCh1: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-01",
  title: "第一章：测试",
  boot: { lines: [{ text: "BIOS CH1" }] },
  accounts: [
    makeAccount({ id: "guest", isGuest: true }),
    makeAccount({ id: "owner", isGuest: false, loginPuzzleId: "pz-owner-demo" }),
  ],
  files: [],
  puzzles: [],
  database: { name: "demo_db", databases: ["demo_db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
};

const contentCh2: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-02",
  title: "第二章：测试",
  boot: { lines: [{ text: "BIOS CH2" }] },
  accounts: [makeAccount({ id: "demo-user", isGuest: true, autoLogin: true })],
  files: [],
  puzzles: [],
  database: { name: "demo_db2", databases: ["demo_db2"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
};

function makeChapterState(partial: Partial<ChapterState> = {}): ChapterState {
  return {
    unlockedAccounts: ["guest"],
    solvedPuzzles: [],
    currentAccountId: null,
    readEmails: [],
    flags: {},
    notes: "",
    stats: { wrongAttempts: 0, hintsUsed: 0 },
    ...partial,
  };
}

function makeState(partial: Partial<PlayerState> = {}): PlayerState {
  return {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: { "chapter-01": makeChapterState() },
    ...partial,
  };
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
  useUiStore.setState({
    windows: [],
    activeWindowId: null,
    lockPrompt: null,
    adPopupOpen: false,
    propertiesFile: null,
    hackerConsoleOpen: false,
  });
  useTerminalSession.getState().reset();
  useMailSession.getState().reset();
  useBrowserSession.getState().reset();
}

function setStoreCh1(state: PlayerState, phase: "boot" | "login" | "desktop" = "desktop"): void {
  useGameStore.setState({
    chapters,
    content: contentCh1,
    state,
    chapterId: "chapter-01",
    player: { playerId: "p1", token: "t1" },
    phase,
    bootReturnTo: "login",
    errorMessage: null,
    saveStatus: "idle",
  });
}

function lastPutState(): PlayerState {
  const calls = mockedPut.mock.calls;
  return calls[calls.length - 1]![2];
}

beforeEach(() => {
  mockedPut.mockReset().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
  mockedGetChapters.mockReset().mockResolvedValue({ chapters });
  mockedGetContent.mockReset().mockImplementation(async (id: string) => {
    if (id === "chapter-02") return contentCh2;
    return contentCh1;
  });
  mockedGetState.mockReset().mockResolvedValue({ state: null, updatedAt: "" });
  mockedCreatePlayer.mockReset().mockResolvedValue({ playerId: "p1", token: "t1" });
  mockedValidate.mockReset().mockResolvedValue({ success: true });
  resetStore();
});

describe("bootstrap 多章节加载（契约 8.1）", () => {
  it("按 state.currentChapterId 加载对应章节内容并恢复到桌面（currentAccountId 合法）", async () => {
    const saved = makeState({
      currentChapterId: "chapter-02",
      chapters: {
        "chapter-02": makeChapterState({
          unlockedAccounts: ["demo-user"],
          currentAccountId: "demo-user",
          flags: { biosSeen: true },
        }),
      },
    });
    mockedGetState.mockResolvedValue({ state: saved, updatedAt: "" });

    await useGameStore.getState().bootstrap();

    expect(mockedGetContent).toHaveBeenCalledWith("chapter-02");
    const s = useGameStore.getState();
    expect(s.chapterId).toBe("chapter-02");
    expect(s.content?.id).toBe("chapter-02");
    expect(s.state?.currentChapterId).toBe("chapter-02");
    expect(s.phase).toBe("desktop");
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it("currentChapterId 非法或缺失时回退 chapter-01", async () => {
    const saved = makeState({ currentChapterId: "chapter-99", chapters: {} });
    mockedGetState.mockResolvedValue({ state: saved, updatedAt: "" });

    await useGameStore.getState().bootstrap();

    expect(mockedGetContent).toHaveBeenCalledWith("chapter-01");
    const s = useGameStore.getState();
    expect(s.chapterId).toBe("chapter-01");
    expect(s.state?.currentChapterId).toBe("chapter-01");
    expect(s.phase).toBe("boot");
    expect(s.state?.chapters["chapter-01"]).toBeDefined();
  });

  it("新玩家：按 order 取首个章节（chapter-01）并初始化、立即保存", async () => {
    mockedGetChapters.mockResolvedValue({ chapters: [chapters[1]!, chapters[0]!] });
    mockedGetState.mockResolvedValue({ state: null, updatedAt: "" });

    await useGameStore.getState().bootstrap();

    expect(mockedGetContent).toHaveBeenCalledWith("chapter-01");
    const s = useGameStore.getState();
    expect(s.chapterId).toBe("chapter-01");
    expect(s.phase).toBe("boot");
    expect(s.state?.chapters["chapter-01"]?.unlockedAccounts).toEqual(["guest"]);
    expect(mockedPut).toHaveBeenCalledTimes(1);
    expect(lastPutState().currentChapterId).toBe("chapter-01");
  });
});

describe("switchChapter 与 ensureChapterState", () => {
  it("未解锁章节禁止切换；chapter-01 永远可切", async () => {
    setStoreCh1(makeState());
    const ok = await useGameStore.getState().switchChapter("chapter-02");
    expect(ok).toBe(false);
    expect(mockedGetContent).not.toHaveBeenCalled();
    expect(useGameStore.getState().chapterId).toBe("chapter-01");

    // 当前章节再切自身：直接成功且不重复请求
    expect(await useGameStore.getState().switchChapter("chapter-01")).toBe(true);
    expect(mockedGetContent).not.toHaveBeenCalled();

    // 未知章节
    expect(await useGameStore.getState().switchChapter("chapter-99")).toBe(false);
  });

  it("ensureChapterState 为已知章节创建空 state 并立即保存；未知章节返回 null", () => {
    setStoreCh1(makeState());
    expect(useGameStore.getState().ensureChapterState("chapter-99")).toBeNull();
    expect(useGameStore.getState().state?.chapters["chapter-99"]).toBeUndefined();

    const created = useGameStore.getState().ensureChapterState("chapter-02");
    expect(created).toEqual(emptyChapterState());
    expect(useGameStore.getState().state?.chapters["chapter-02"]).toEqual(emptyChapterState());
    expect(mockedPut).toHaveBeenCalledTimes(1);
    expect(Object.keys(lastPutState().chapters)).toContain("chapter-02");

    // 已存在则原样返回，不重复保存
    const existing = useGameStore.getState().ensureChapterState("chapter-02");
    expect(existing).toBe(useGameStore.getState().state?.chapters["chapter-02"]);
    expect(mockedPut).toHaveBeenCalledTimes(1);
  });

  it("ensure 后切换章节：加载目标内容、写 currentChapterId、播 boot、立即保存、清理会话与窗口", async () => {
    setStoreCh1(makeState({ chapters: { "chapter-01": makeChapterState({ flags: { biosSeen: true } }) } }));
    useGameStore.getState().ensureChapterState("chapter-02");
    mockedPut.mockClear();

    // 制造跨章会话态与窗口
    useUiStore.getState().openAppWindow({ app: "notepad", title: "记事本", icon: "notepad" });
    useTerminalSession.setState({ initialized: true });
    useMailSession.setState({ initialized: true });
    useBrowserSession.setState({ initialized: true });
    expect(useUiStore.getState().windows).toHaveLength(1);

    const ok = await useGameStore.getState().switchChapter("chapter-02");
    expect(ok).toBe(true);
    expect(mockedGetContent).toHaveBeenCalledWith("chapter-02");
    const s = useGameStore.getState();
    expect(s.chapterId).toBe("chapter-02");
    expect(s.content?.id).toBe("chapter-02");
    expect(s.state?.currentChapterId).toBe("chapter-02");
    expect(s.state?.chapters["chapter-02"]).toBeDefined();
    expect(s.state?.chapters["chapter-01"]?.flags).toEqual({ biosSeen: true });
    expect(s.phase).toBe("boot");
    expect(s.bootReturnTo).toBe("login");
    expect(mockedPut).toHaveBeenCalledTimes(1);
    expect(lastPutState().currentChapterId).toBe("chapter-02");

    // 跨章会话态与窗口已清理
    expect(useUiStore.getState().windows).toHaveLength(0);
    expect(useTerminalSession.getState().initialized).toBe(false);
    expect(useMailSession.getState().initialized).toBe(false);
    expect(useBrowserSession.getState().initialized).toBe(false);
  });

  it("切回 chapter-01 保留原有章节进度", async () => {
    setStoreCh1(makeState({ chapters: { "chapter-01": makeChapterState({ notes: "保留" }) } }));
    useGameStore.getState().ensureChapterState("chapter-02");
    mockedGetContent.mockImplementation(async (id: string) => (id === "chapter-02" ? contentCh2 : contentCh1));
    expect(await useGameStore.getState().switchChapter("chapter-02")).toBe(true);

    expect(await useGameStore.getState().switchChapter("chapter-01")).toBe(true);
    const s = useGameStore.getState();
    expect(s.chapterId).toBe("chapter-01");
    expect(s.content?.id).toBe("chapter-01");
    expect(s.state?.chapters["chapter-01"]?.notes).toBe("保留");
    expect(s.state?.chapters["chapter-02"]).toBeDefined();
    expect(s.phase).toBe("boot");
  });

  it("加载目标章节内容失败：保持当前章节不变", async () => {
    setStoreCh1(makeState());
    useGameStore.getState().ensureChapterState("chapter-02");
    mockedGetContent.mockRejectedValueOnce(new Error("network"));

    expect(await useGameStore.getState().switchChapter("chapter-02")).toBe(false);
    const s = useGameStore.getState();
    expect(s.chapterId).toBe("chapter-01");
    expect(s.content?.id).toBe("chapter-01");
    expect(s.state?.currentChapterId).toBe("chapter-01");
  });
});

describe("resetCurrentChapter / resetAllProgress（契约 8.1）", () => {
  it("resetCurrentChapter：仅重置当前章节，保留其他章节与 settings，重播当前章 boot", () => {
    const state = makeState({
      currentChapterId: "chapter-01",
      settings: { volume: 0.3, muted: true },
      chapters: {
        "chapter-01": makeChapterState({
          unlockedAccounts: ["guest", "owner"],
          solvedPuzzles: ["pz-a"],
          currentAccountId: "owner",
          notes: "旧笔记",
          flags: { demoFlag: true },
          stats: { wrongAttempts: 2, hintsUsed: 1 },
        }),
        "chapter-02": makeChapterState({ notes: "第二章保留", flags: { other: true } }),
      },
    });
    setStoreCh1(state);
    useUiStore.getState().openAppWindow({ app: "notepad", title: "记事本", icon: "notepad" });
    useBrowserSession.setState({ initialized: true });

    useGameStore.getState().resetCurrentChapter();

    const s = useGameStore.getState();
    expect(s.chapterId).toBe("chapter-01");
    expect(s.phase).toBe("boot");
    expect(s.state?.currentChapterId).toBe("chapter-01");
    expect(s.state?.settings).toEqual({ volume: 0.3, muted: true });
    expect(s.state?.chapters["chapter-01"]).toEqual(makeChapterState());
    expect(s.state?.chapters["chapter-02"]).toEqual(
      makeChapterState({ notes: "第二章保留", flags: { other: true } }),
    );
    expect(useUiStore.getState().windows).toHaveLength(0);
    expect(useBrowserSession.getState().initialized).toBe(false);
    expect(mockedPut).toHaveBeenCalledTimes(1);
    expect(lastPutState().chapters["chapter-02"]?.notes).toBe("第二章保留");
  });

  it("resetCurrentChapter 在 chapter-02 中只重置第二章并保留第一章", () => {
    setStoreCh1(
      makeState({
        currentChapterId: "chapter-02",
        chapters: {
          "chapter-01": makeChapterState({ notes: "第一章保留" }),
          "chapter-02": makeChapterState({ flags: { zipOpened: true } }),
        },
      }),
    );
    useGameStore.setState({ content: contentCh2, chapterId: "chapter-02" });

    useGameStore.getState().resetCurrentChapter();

    const s = useGameStore.getState();
    expect(s.chapterId).toBe("chapter-02");
    expect(s.content?.id).toBe("chapter-02");
    expect(s.state?.chapters["chapter-02"]).toEqual(makeChapterState({ unlockedAccounts: ["demo-user"] }));
    expect(s.state?.chapters["chapter-01"]?.notes).toBe("第一章保留");
    expect(s.phase).toBe("boot");
  });

  it("resetAllProgress：从 chapter-02 恢复为仅含 chapter-01 的初始状态并保留 settings", async () => {
    setStoreCh1(
      makeState({
        currentChapterId: "chapter-02",
        settings: { volume: 0.7, muted: true },
        chapters: {
          "chapter-01": makeChapterState({ notes: "第一章进度" }),
          "chapter-02": makeChapterState({ notes: "第二章进度" }),
        },
      }),
    );
    useGameStore.setState({ content: contentCh2, chapterId: "chapter-02", phase: "desktop" });
    useUiStore.getState().openAppWindow({ app: "notepad", title: "记事本", icon: "notepad" });
    mockedGetContent.mockClear();

    const ok = await useGameStore.getState().resetAllProgress();

    expect(ok).toBe(true);
    expect(mockedGetContent).toHaveBeenCalledWith("chapter-01");
    const s = useGameStore.getState();
    expect(s.chapterId).toBe("chapter-01");
    expect(s.content?.id).toBe("chapter-01");
    expect(s.phase).toBe("boot");
    expect(s.state?.currentChapterId).toBe("chapter-01");
    expect(s.state?.settings).toEqual({ volume: 0.7, muted: true });
    expect(Object.keys(s.state?.chapters ?? {})).toEqual(["chapter-01"]);
    expect(s.state?.chapters["chapter-01"]).toEqual(makeChapterState());
    expect(useUiStore.getState().windows).toHaveLength(0);
    expect(lastPutState().chapters["chapter-02"]).toBeUndefined();
  });

  it("resetAllProgress 加载第一章内容失败时保持原状态", async () => {
    setStoreCh1(makeState({ currentChapterId: "chapter-02", chapters: { "chapter-02": makeChapterState() } }));
    useGameStore.setState({ content: contentCh2, chapterId: "chapter-02", phase: "desktop" });
    mockedGetContent.mockRejectedValueOnce(new Error("network"));

    expect(await useGameStore.getState().resetAllProgress()).toBe(false);
    expect(useGameStore.getState().chapterId).toBe("chapter-02");
    expect(useGameStore.getState().content?.id).toBe("chapter-02");
  });
});

describe("finishBoot 自动登录（契约 8.1.1）", () => {
  it("无 autoLogin 的章节（第一章）：boot 结束进入登录界面，行为不变", () => {
    setStoreCh1(makeState(), "boot");
    useGameStore.getState().finishBoot();

    const s = useGameStore.getState();
    expect(s.phase).toBe("login");
    expect(s.bootReturnTo).toBe("login");
    expect(s.state?.chapters["chapter-01"]?.flags.biosSeen).toBe(true);
    expect(s.state?.chapters["chapter-01"]?.currentAccountId).toBeNull();
    expect(mockedPut).toHaveBeenCalledTimes(1);
  });

  it("存在 autoLogin 账户：boot 结束直接解锁并进入该账户桌面", () => {
    setStoreCh1(
      makeState({
        currentChapterId: "chapter-02",
        chapters: { "chapter-02": makeChapterState({ unlockedAccounts: [] }) },
      }),
      "boot",
    );
    useGameStore.setState({ content: contentCh2, chapterId: "chapter-02" });

    useGameStore.getState().finishBoot();

    const s = useGameStore.getState();
    expect(s.phase).toBe("desktop");
    const ch2 = s.state?.chapters["chapter-02"];
    expect(ch2?.currentAccountId).toBe("demo-user");
    expect(ch2?.unlockedAccounts).toContain("demo-user");
    expect(ch2?.flags.biosSeen).toBe(true);
    expect(mockedPut).toHaveBeenCalledTimes(1);
    expect(lastPutState().chapters["chapter-02"]?.currentAccountId).toBe("demo-user");
  });

  it("从桌面重新启动（bootReturnTo=desktop）不会改写当前账户", () => {
    setStoreCh1(
      makeState({
        currentChapterId: "chapter-02",
        chapters: {
          "chapter-02": makeChapterState({
            unlockedAccounts: ["demo-user"],
            currentAccountId: "demo-user",
            flags: { biosSeen: true },
          }),
        },
      }),
      "boot",
    );
    useGameStore.setState({ content: contentCh2, chapterId: "chapter-02", bootReturnTo: "desktop" });

    useGameStore.getState().finishBoot();

    const s = useGameStore.getState();
    expect(s.phase).toBe("desktop");
    expect(s.state?.chapters["chapter-02"]?.currentAccountId).toBe("demo-user");
    expect(s.bootReturnTo).toBe("login");
  });
});
