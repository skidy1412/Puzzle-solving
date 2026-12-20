import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, ChapterSummary, ForgePuzzleConfig, GameFile, GhostEntryConfig, PlayerState } from "../api/types";
import { putPlayerState, validatePuzzle } from "../api/client";
import { getAccountFiles } from "../lib/files";
import {
  WORK_LOGS_READ_FLAG,
  ghostSolvedFlags,
  getGhostRevealText,
  isGhostEntryButtonVisible,
  withWorkLogRead,
} from "../lib/ghostEntry";
import {
  FORGE_SOLVED_HASH_FLAG,
  forgeSolvedFlags,
  isForgeCommitMarked,
  isForgePuzzleVisible,
} from "../lib/repo";
import { useGameStore } from "./gameStore";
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

const mockedValidate = vi.mocked(validatePuzzle);
const mockedPut = vi.mocked(putPlayerState);

// 测试用伪造配置（不含任何真实谜底/文案）
const GHOST: GhostEntryConfig = {
  puzzleId: "pz-fake-ghost",
  buttonLabel: "伪按钮",
  confirmText: "伪确认",
  wrongText: "伪错误",
  revealedText: "伪灰字",
  solvedFlag: "fakeGhostSolved",
  minReadCount: 3,
};

const FORGE: ForgePuzzleConfig = {
  puzzleId: "pz-fake-forge",
  buttonLabel: "伪判定按钮",
  confirmText: "伪确认文案",
  wrongText: "伪失败文案",
  solvedFlag: "fakeForgeSolved",
  solvedTag: "伪标签",
};

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function makeLog(day: number, extra: Partial<GameFile> = {}): GameFile {
  const date = `01-${pad(day)}`;
  return {
    id: `log-${date}`,
    accountId: "u1",
    parentId: "work-folder",
    type: "text",
    name: `${date}.txt`,
    content: `日志 ${date}`,
    ...extra,
  };
}

const workFolder: GameFile = {
  id: "work-folder",
  accountId: "u1",
  parentId: null,
  type: "folder",
  name: "工作",
  ghostEntry: GHOST,
};

const otherFolder: GameFile = {
  id: "other-folder",
  accountId: "u1",
  parentId: null,
  type: "folder",
  name: "其他",
};

const files: GameFile[] = [
  workFolder,
  otherFolder,
  makeLog(1),
  makeLog(2),
  makeLog(3, { showIf: { flag: "fakeGapSolved" } }),
  makeLog(4),
  {
    id: "notes",
    accountId: "u1",
    parentId: "work-folder",
    type: "text",
    name: "notes.txt",
    content: "不是日志",
  },
  {
    id: "other-log",
    accountId: "u1",
    parentId: "other-folder",
    type: "text",
    name: "01-01.txt",
    content: "其他文件夹的文本",
  },
];

const chapters: ChapterSummary[] = [{ id: "chapter-02", title: "伪章节", description: "", order: 2 }];

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-02",
  title: "伪章节",
  boot: { lines: [] },
  accounts: [
    {
      id: "u1",
      displayName: "测试用户",
      avatar: "u1",
      isGuest: true,
      loginPuzzleId: null,
      desktop: { wallpaper: "classic-teal", icons: [] },
    },
  ],
  files,
  puzzles: [],
  database: { name: "db", databases: [], tables: [] },
  emails: [],
  websites: [],
  hints: [],
};

function setupStore(flags: Record<string, unknown> = {}): void {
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
        stats: { wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 },
      },
    },
  };
  useGameStore.setState({
    chapters,
    content,
    state,
    chapterId: "chapter-02",
    player: { playerId: "p1", token: "t1" },
    phase: "desktop",
    bootReturnTo: "desktop",
    saveStatus: "idle",
  });
  useUiStore.setState({ windows: [], activeWindowId: null, nextZ: 10 });
}

function currentFlags(): Record<string, unknown> {
  const { state, chapterId } = useGameStore.getState();
  return state?.chapters[chapterId]?.flags ?? {};
}

function currentWrongAttempts(): number {
  const { state, chapterId } = useGameStore.getState();
  return state?.chapters[chapterId]?.stats.wrongAttempts ?? 0;
}

beforeEach(() => {
  mockedPut.mockReset().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
  mockedValidate.mockReset().mockResolvedValue({ success: true });
  setupStore();
});

describe("uiStore.openFile 记录工作日志阅读（workLogsRead）", () => {
  it("打开任意工作日志 → 记入 workLogsRead 并立即保存", () => {
    const log = files.find((file) => file.id === "log-01-02")!;
    useUiStore.getState().openFile(log);

    expect(currentFlags().workLogsRead).toEqual({ "01-02": true });
    expect(useUiStore.getState().windows.some((win) => win.app === "text")).toBe(true);
    expect(mockedPut).toHaveBeenCalledTimes(1);
    const saved = mockedPut.mock.calls[0]![2];
    expect(saved.chapters["chapter-02"]?.flags.workLogsRead).toEqual({ "01-02": true });
  });

  it("重复打开同一日志不重复写入、不重复保存（去重）", () => {
    const log = files.find((file) => file.id === "log-01-02")!;
    useUiStore.getState().openFile(log);
    const afterFirst = mockedPut.mock.calls.length;
    useUiStore.getState().openFile(log);

    expect(currentFlags().workLogsRead).toEqual({ "01-02": true });
    expect(mockedPut.mock.calls.length).toBe(afterFirst);
  });

  it("累计多个日期；隐藏日志在恢复可见后打开也会计入", () => {
    const visibleBefore = getAccountFiles(content, "u1", {});
    expect(visibleBefore.some((file) => file.id === "log-01-03")).toBe(false);
    useUiStore.getState().openFile(files.find((file) => file.id === "log-01-01")!);
    useUiStore.getState().openFile(files.find((file) => file.id === "log-01-04")!);
    expect(currentFlags().workLogsRead).toEqual({ "01-01": true, "01-04": true });

    // 日期查找/恢复后（showIf 满足）打开隐藏的那一天
    useGameStore.getState().setFlag("fakeGapSolved", true, { immediate: true });
    const restored = getAccountFiles(content, "u1", currentFlags()).find((file) => file.id === "log-01-03");
    expect(restored).toBeTruthy();
    useUiStore.getState().openFile(restored!);
    expect(currentFlags().workLogsRead).toEqual({ "01-01": true, "01-03": true, "01-04": true });
  });

  it("非日志文件、其他文件夹文件不写入 workLogsRead", () => {
    useUiStore.getState().openFile(files.find((file) => file.id === "notes")!);
    useUiStore.getState().openFile(files.find((file) => file.id === "other-log")!);
    expect(currentFlags().workLogsRead).toBeUndefined();
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it("按钮显示条件随已读份数变化，解出后隐藏", () => {
    const dates = ["01-01", "01-02", "01-03", "01-04"];
    expect(isGhostEntryButtonVisible(GHOST, {}, 0)).toBe(false);
    useUiStore.getState().openFile(files.find((file) => file.id === "log-01-01")!);
    useUiStore.getState().openFile(files.find((file) => file.id === "log-01-02")!);
    useUiStore.getState().openFile(files.find((file) => file.id === "log-01-04")!);
    const read = currentFlags().workLogsRead as Record<string, true>;
    const readCount = dates.filter((date) => read[date] === true).length;
    expect(readCount).toBe(3);
    expect(isGhostEntryButtonVisible(GHOST, currentFlags(), readCount)).toBe(true);
    expect(isGhostEntryButtonVisible(GHOST, { ...currentFlags(), fakeGhostSolved: true }, readCount)).toBe(false);
  });

  it("重置当前章节后 workLogsRead / ghostEntryFound / ghostEntryFile 清空", () => {
    useUiStore.getState().openFile(files.find((file) => file.id === "log-01-01")!);
    useGameStore.getState().setFlags(ghostSolvedFlags(GHOST, "01-02"), { immediate: true });
    expect(currentFlags().workLogsRead).toEqual({ "01-01": true });
    expect(currentFlags().ghostEntryFile).toBe("01-02.txt");

    useGameStore.getState().resetCurrentChapter();
    expect(currentFlags().workLogsRead).toBeUndefined();
    expect(currentFlags().fakeGhostSolved).toBeUndefined();
    expect(currentFlags().ghostEntryFile).toBeUndefined();
  });
});

describe("ghostEntry 判定流程（store.validate + flags 持久化）", () => {
  it("失败：显示判错但未写 flag，wrongAttempts 每次错误提交只 +1；成功：写 solvedFlag 与 ghostEntryFile", async () => {
    mockedValidate.mockResolvedValueOnce({ success: false });
    const wrong = await useGameStore.getState().validate(GHOST.puzzleId, "05-05");
    expect(wrong.ok).toBe(false);
    expect(currentWrongAttempts()).toBe(1);
    expect(currentFlags().fakeGhostSolved).toBeUndefined();
    expect(currentFlags().ghostEntryFile).toBeUndefined();

    mockedValidate.mockResolvedValueOnce({ success: false });
    await useGameStore.getState().validate(GHOST.puzzleId, "05-06");
    expect(currentWrongAttempts()).toBe(2);
    expect(mockedValidate).toHaveBeenLastCalledWith("chapter-02", GHOST.puzzleId, "05-06");

    mockedValidate.mockResolvedValueOnce({ success: true });
    const ok = await useGameStore.getState().validate(GHOST.puzzleId, "05-07");
    expect(ok.ok).toBe(true);
    expect(currentWrongAttempts()).toBe(2);
    useGameStore.getState().setFlags(ghostSolvedFlags(GHOST, "05-07"), { immediate: true });

    expect(currentFlags().fakeGhostSolved).toBe(true);
    expect(currentFlags().ghostEntryFile).toBe("05-07.txt");
    expect(mockedPut).toHaveBeenCalled();
    const saved = mockedPut.mock.calls[mockedPut.mock.calls.length - 1]![2];
    expect(saved.chapters["chapter-02"]?.flags.ghostEntryFile).toBe("05-07.txt");

    // 灰字条件：仅所选日期对应的文件名显示
    const chosen = { parentId: "work-folder", name: "05-07.txt" };
    expect(getGhostRevealText(content, chosen, currentFlags())).toBe(GHOST.revealedText);
    expect(getGhostRevealText(content, { parentId: "work-folder", name: "05-08.txt" }, currentFlags())).toBeNull();
  });

  it("withWorkLogRead 与 store flags 合并语义一致（去重、保持其他 flag）", () => {
    const next = withWorkLogRead(currentFlags(), "01-03");
    expect(next).toEqual({ "01-03": true });
    const merged = { ...currentFlags(), [WORK_LOGS_READ_FLAG]: next };
    expect(merged).toEqual({ workLogsRead: { "01-03": true } });
    expect(withWorkLogRead({ workLogsRead: { "01-03": true } }, "01-03")).toBeNull();
  });
});

describe("forgePuzzle 判定流程（store.validate + flags 持久化）", () => {
  it("失败计一次错误；成功后写 solvedFlag 与所选 hash，按钮隐藏且仅所选行标记", async () => {
    mockedValidate.mockResolvedValueOnce({ success: false });
    const wrong = await useGameStore.getState().validate(FORGE.puzzleId, "aaaa111");
    expect(wrong.ok).toBe(false);
    expect(currentWrongAttempts()).toBe(1);
    expect(isForgePuzzleVisible(FORGE, currentFlags())).toBe(true);
    expect(isForgeCommitMarked(FORGE, currentFlags(), "aaaa111")).toBe(false);
    expect(mockedValidate).toHaveBeenLastCalledWith("chapter-02", FORGE.puzzleId, "aaaa111");

    mockedValidate.mockResolvedValueOnce({ success: true });
    const ok = await useGameStore.getState().validate(FORGE.puzzleId, "bbbb222");
    expect(ok.ok).toBe(true);
    expect(currentWrongAttempts()).toBe(1);
    useGameStore.getState().setFlags(forgeSolvedFlags(FORGE, "bbbb222"), { immediate: true });

    expect(currentFlags().fakeForgeSolved).toBe(true);
    expect(currentFlags()[FORGE_SOLVED_HASH_FLAG]).toBe("bbbb222");
    expect(isForgePuzzleVisible(FORGE, currentFlags())).toBe(false);
    expect(isForgeCommitMarked(FORGE, currentFlags(), "bbbb222")).toBe(true);
    expect(isForgeCommitMarked(FORGE, currentFlags(), "aaaa111")).toBe(false);
    expect(isForgeCommitMarked(FORGE, currentFlags(), "cccc333")).toBe(false);

    const saved = mockedPut.mock.calls[mockedPut.mock.calls.length - 1]![2];
    expect(saved.chapters["chapter-02"]?.flags.fakeForgeSolved).toBe(true);
    expect(saved.chapters["chapter-02"]?.flags[FORGE_SOLVED_HASH_FLAG]).toBe("bbbb222");
  });

  it("网络错误（validate 抛错）不写 flag、不增加 wrongAttempts", async () => {
    mockedValidate.mockRejectedValueOnce(new Error("network"));
    const result = await useGameStore.getState().validate(FORGE.puzzleId, "bbbb222");
    expect(result).toEqual({ ok: false, error: "request" });
    expect(currentWrongAttempts()).toBe(0);
    expect(currentFlags().fakeForgeSolved).toBeUndefined();
  });
});
