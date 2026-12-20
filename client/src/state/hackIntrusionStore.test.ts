import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ChapterContent,
  ChapterState,
  ChapterSummary,
  GameFile,
  HackConsoleConfig,
  PlayerState,
} from "../api/types";
import { getChapterContent, putPlayerState, validatePuzzle } from "../api/client";
import { finishHackIntrusion } from "./hackIntrusionFlow";
import { useGameStore } from "./gameStore";
import { finishMountImage } from "./mountImageFlow";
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
  };
});

const mockedPut = vi.mocked(putPlayerState);
const mockedGetContent = vi.mocked(getChapterContent);
const mockedValidate = vi.mocked(validatePuzzle);

const chapters: ChapterSummary[] = [
  { id: "chapter-01", title: "第一章", description: "", order: 1 },
  { id: "chapter-02", title: "第二章", description: "", order: 2 },
  { id: "chapter-03", title: "第三章", description: "", order: 3 },
];

const imgFile: GameFile = {
  id: "chen_ws.img",
  accountId: "zhouyi",
  parentId: null,
  scene: "zhou",
  type: "program",
  programId: "mount-image",
  name: "chen_ws.img",
  showIf: { flag: "chenImgDownloaded" },
  mountImage: {
    enterChapterId: "chapter-03",
    flag: "imageMounted",
    durationMs: 2000,
    lines: ["正在挂载 chen_ws.img …", "1.4 GB · 校验通过 · 只读快照"],
  },
};

const hackConsoleEnabled: HackConsoleConfig = {
  enabled: true,
  fileId: "chen_ws.img",
  title: "入侵程序 · CHEN-WS",
  targetLabel: "陈浩的工位机（2003-11-14 16:40 冻结）",
  successText: "会话已建立。正在挂载 chen_ws.img …",
  flag: "hackCompleted",
  stages: [{ id: "process" }, { id: "sequence" }, { id: "math" }],
};

function makeChapter2(hackConsole?: HackConsoleConfig | null): ChapterContent {
  const content: ChapterContent = {
    schemaVersion: 1,
    id: "chapter-02",
    title: "第二章",
    boot: { lines: [] },
    accounts: [
      { id: "zhouyi", displayName: "周工", avatar: "owner", isGuest: false, loginPuzzleId: null },
    ],
    files: [imgFile],
    puzzles: [],
    database: { name: "db2", databases: ["db2"], tables: [] },
    emails: [],
    websites: [],
    hints: [],
    scenes: [{ id: "zhou", label: "周工", wallpaper: "pitch-old", icons: ["chen_ws.img"] }],
  };
  if (hackConsole !== null) {
    content.hackConsole = hackConsole ?? hackConsoleEnabled;
  }
  return content;
}

const contentCh3: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-03",
  title: "第三章",
  boot: { lines: [{ text: "BIOS CH3" }] },
  accounts: [
    { id: "chenhao", displayName: "陈浩", avatar: "owner", isGuest: false, loginPuzzleId: "pz3-boot" },
  ],
  files: [],
  puzzles: [],
  database: { name: "db3", databases: ["db3"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
};

function makeChapterState(partial: Partial<ChapterState> = {}): ChapterState {
  return {
    unlockedAccounts: [],
    solvedPuzzles: [],
    currentAccountId: null,
    readEmails: [],
    flags: {},
    notes: "",
    stats: { wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 },
    ...partial,
  };
}

function setupStore(
  flags: Record<string, unknown> = {},
  contentOverride: ChapterContent = makeChapter2(),
  extraChapters: PlayerState["chapters"] = {},
): void {
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: "chapter-02",
    settings: { volume: 0.5, muted: false },
    chapters: {
      ...extraChapters,
      "chapter-02": makeChapterState({
        unlockedAccounts: ["zhouyi"],
        currentAccountId: "zhouyi",
        flags,
      }),
    },
  };
  useGameStore.setState({
    chapters,
    content: contentOverride,
    state,
    chapterId: "chapter-02",
    player: { playerId: "p1", token: "t1" },
    phase: "desktop",
    saveStatus: "idle",
  });
  useUiStore.setState({
    windows: [],
    activeWindowId: null,
    nextZ: 10,
    mountImage: null,
    hackIntrusion: null,
    notice: null,
  });
}

function currentFlags(): Record<string, unknown> {
  return useGameStore.getState().state?.chapters["chapter-02"]?.flags ?? {};
}

beforeEach(() => {
  mockedPut.mockReset().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
  mockedValidate.mockReset().mockResolvedValue({ success: false });
  mockedGetContent.mockReset().mockResolvedValue(contentCh3);
  setupStore();
});

describe("T-434 入口：双击 chen_ws.img 的覆盖层分流", () => {
  it("hackConsole.enabled=true 且未完成：打开入侵程序覆盖层，不直接挂载、不写 flag、不保存", () => {
    useUiStore.getState().openFile(imgFile);
    const ui = useUiStore.getState();
    expect(ui.hackIntrusion).toEqual({
      enterChapterId: "chapter-03",
      flag: "imageMounted",
      durationMs: 2000,
      lines: ["正在挂载 chen_ws.img …", "1.4 GB · 校验通过 · 只读快照"],
    });
    expect(ui.mountImage).toBeNull();
    expect(ui.windows).toHaveLength(0);
    expect(currentFlags().hackCompleted).toBeUndefined();
    expect(currentFlags().imageMounted).toBeUndefined();
    expect(mockedPut).not.toHaveBeenCalled();
    expect(useGameStore.getState().chapterId).toBe("chapter-02");
  });

  it("已 hackCompleted：双击直接走原挂载进度，可重复进入第三章", async () => {
    setupStore({ hackCompleted: true });
    useUiStore.getState().openFile(imgFile);
    const ui = useUiStore.getState();
    expect(ui.hackIntrusion).toBeNull();
    expect(ui.mountImage).not.toBeNull();
    expect(ui.mountImage?.enterChapterId).toBe("chapter-03");

    const ok = await finishMountImage();
    expect(ok).toBe(true);
    expect(useGameStore.getState().chapterId).toBe("chapter-03");
    expect(useGameStore.getState().phase).toBe("boot");
    expect(currentFlags().imageMounted).toBe(true);
  });

  it("enabled=false / 缺少 hackConsole / enabled=true 但无 stages：保持原挂载进度", () => {
    const cases: Array<ChapterContent> = [
      makeChapter2({ ...hackConsoleEnabled, enabled: false }),
      makeChapter2(null),
      makeChapter2({ enabled: true, stages: [] }),
      makeChapter2({ enabled: true }),
    ];
    for (const content of cases) {
      setupStore({}, content);
      useUiStore.getState().openFile(imgFile);
      const ui = useUiStore.getState();
      expect(ui.hackIntrusion).toBeNull();
      expect(ui.mountImage).not.toBeNull();
      expect(currentFlags().hackCompleted).toBeUndefined();
    }
  });

  it("自定义 flag 名：按该 flag 判断是否已拦截/已完成；成功时写入自定义 flag", () => {
    const custom = makeChapter2({ ...hackConsoleEnabled, flag: "chenHacked" });
    setupStore({ chenHacked: true }, custom);
    useUiStore.getState().openFile(imgFile);
    expect(useUiStore.getState().hackIntrusion).toBeNull();
    expect(useUiStore.getState().mountImage).not.toBeNull();

    setupStore({}, custom);
    useUiStore.getState().openFile(imgFile);
    expect(useUiStore.getState().hackIntrusion).not.toBeNull();
    expect(finishHackIntrusion()).toBe(true);
    expect(currentFlags().chenHacked).toBe(true);
    expect(currentFlags().hackCompleted).toBeUndefined();
  });

  it("文件匹配：fileId 或 programId mount-image 匹配；非 mount-image 且不匹配 fileId 的程序不进入小游戏", () => {
    const otherMount: GameFile = {
      ...imgFile,
      id: "other.img",
      name: "other.img",
    };
    // programId = "mount-image" 仍匹配
    useUiStore.getState().openFile(otherMount);
    expect(useUiStore.getState().hackIntrusion).not.toBeNull();

    setupStore();
    const notMount: GameFile = {
      id: "note.txt",
      accountId: "zhouyi",
      parentId: null,
      type: "text",
      name: "note.txt",
      content: "内容",
    };
    useUiStore.getState().openFile(notMount);
    expect(useUiStore.getState().hackIntrusion).toBeNull();
    expect(useUiStore.getState().mountImage).toBeNull();
    expect(useUiStore.getState().windows.some((win) => win.app === "text")).toBe(true);
  });
});

describe("T-434 成功衔接：写 flag → 挂载进度 → 进入第三章", () => {
  it("finishHackIntrusion：写 hackCompleted（immediate）→ 关闭入侵覆盖层 → 打开原挂载进度，不直接切章", async () => {
    useUiStore.getState().openFile(imgFile);
    expect(useUiStore.getState().hackIntrusion).not.toBeNull();

    const ok = finishHackIntrusion();
    expect(ok).toBe(true);
    // 写 flag 并立即保存
    expect(currentFlags().hackCompleted).toBe(true);
    expect(currentFlags().imageMounted).toBeUndefined();
    const snapshots = mockedPut.mock.calls.map((call) => call[2]);
    expect(snapshots.some((snap) => snap.chapters["chapter-02"]?.flags.hackCompleted === true)).toBe(true);
    // 关闭入侵覆盖层，衔接原有挂载进度（尚未切章）
    const ui = useUiStore.getState();
    expect(ui.hackIntrusion).toBeNull();
    expect(ui.mountImage).not.toBeNull();
    expect(useGameStore.getState().chapterId).toBe("chapter-02");
    expect(useGameStore.getState().phase).toBe("desktop");
    // 不产生 wrongAttempts
    expect(useGameStore.getState().state?.chapters["chapter-02"]?.stats.wrongAttempts).toBe(0);

    // 挂载进度完成 → 写 imageMounted → ensureChapterState → switchChapter(chapter-03)
    const mounted = await finishMountImage();
    expect(mounted).toBe(true);
    const game = useGameStore.getState();
    expect(game.chapterId).toBe("chapter-03");
    expect(game.phase).toBe("boot");
    expect(game.content?.id).toBe("chapter-03");
    expect(game.state?.currentChapterId).toBe("chapter-03");
    expect(game.state?.chapters["chapter-02"]?.flags.hackCompleted).toBe(true);
    expect(game.state?.chapters["chapter-02"]?.flags.imageMounted).toBe(true);
    expect(useUiStore.getState().mountImage).toBeNull();
    expect(useUiStore.getState().hackIntrusion).toBeNull();
    expect(mockedGetContent).toHaveBeenCalledWith("chapter-03");
  });

  it("未打开入侵覆盖层时 finishHackIntrusion 无操作（不写 flag/不保存/不打开挂载）", () => {
    expect(finishHackIntrusion()).toBe(false);
    expect(currentFlags().hackCompleted).toBeUndefined();
    expect(useUiStore.getState().mountImage).toBeNull();
    expect(mockedPut).not.toHaveBeenCalled();
  });
});

describe("T-434 覆盖层关闭/清理与重来", () => {
  it("退出（closeHackIntrusion）：关闭覆盖层、不写任何 flag；再次双击仍进入小游戏", () => {
    useUiStore.getState().openFile(imgFile);
    expect(useUiStore.getState().hackIntrusion).not.toBeNull();
    useUiStore.getState().closeHackIntrusion();
    expect(useUiStore.getState().hackIntrusion).toBeNull();
    expect(useUiStore.getState().mountImage).toBeNull();
    expect(currentFlags()).toEqual({});
    expect(mockedPut).not.toHaveBeenCalled();

    useUiStore.getState().openFile(imgFile);
    expect(useUiStore.getState().hackIntrusion).not.toBeNull();
  });

  it("closeAllWindows（切章/重置/注销）清理入侵覆盖层状态", () => {
    useUiStore.getState().openFile(imgFile);
    useUiStore.getState().closeAllWindows();
    expect(useUiStore.getState().hackIntrusion).toBeNull();
    expect(useUiStore.getState().mountImage).toBeNull();
    expect(currentFlags()).toEqual({});
  });

  it("已 hackCompleted 且停留在第二章：再次双击直接挂载（不再进小游戏）", () => {
    setupStore({ hackCompleted: true });
    useUiStore.getState().openFile(imgFile);
    expect(useUiStore.getState().hackIntrusion).toBeNull();
    expect(useUiStore.getState().mountImage).not.toBeNull();
  });
});
