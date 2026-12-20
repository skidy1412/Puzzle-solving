import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, ChapterState, ChapterSummary, GameFile, PlayerState } from "../api/types";
import { getChapterContent, putPlayerState, validatePuzzle } from "../api/client";
import { findVisibleProgramFile } from "../lib/chapter3";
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

const chenAccount = {
  id: "user-a",
  displayName: "测试用户",
  avatar: "owner",
  isGuest: false,
  loginPuzzleId: "pz-test-boot",
};

const imgFile: GameFile = {
  id: "disk.img",
  accountId: "user-a",
  parentId: null,
  scene: "s1",
  type: "program",
  programId: "mount-image",
  name: "disk.img",
  showIf: { flag: "imgDownloaded" },
  mountImage: {
    enterChapterId: "chapter-03",
    flag: "imageMounted",
    durationMs: 2000,
    lines: ["正在挂载 disk.img …", "第二行"],
  },
};

const noteFile: GameFile = {
  id: "note",
  accountId: "user-a",
  parentId: null,
  scene: "s1",
  type: "text",
  name: "字条.txt",
  content: "内容",
  onOpenFlag: "noteSeen",
};

const programFiles: GameFile[] = [
  { id: "iomega-file", accountId: "user-a", parentId: null, scene: "s1", type: "program", name: "Iomega 工具", programId: "iomega" },
  { id: "vss-file", accountId: "user-a", parentId: null, scene: "s1", type: "program", name: "sys-audit_ws", programId: "vss" },
  { id: "diff-file", accountId: "user-a", parentId: null, scene: "s1", type: "program", name: "源码对比", programId: "diff-view", showIf: { flag: "vssRestored" } },
  { id: "drawer-file", accountId: "user-a", parentId: null, scene: "s1", type: "program", name: "上锁抽屉", programId: "drawer" },
  { id: "compare-file", accountId: "user-a", parentId: null, scene: "s1", type: "program", name: "合影.bmp", programId: "image-compare", src: "/content-assets/chapter-03/photo.png" },
  { id: "csv-file", accountId: "user-a", parentId: null, scene: "s1", type: "program", name: "导出记录.csv", programId: "csv-table" },
  { id: "outlook-file", accountId: "user-a", parentId: null, scene: "s1", type: "program", name: "Outlook Express", programId: "outlook" },
  { id: "unknown-file", accountId: "user-a", parentId: null, scene: "s1", type: "program", name: "未知程序", programId: "something-else" },
];

const contentCh2: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-02",
  title: "第二章",
  boot: { lines: [] },
  accounts: [{ id: "user-a", displayName: "测试用户", avatar: "owner", isGuest: true, loginPuzzleId: null, autoLogin: true }],
  files: [imgFile, noteFile],
  puzzles: [],
  database: { name: "db2", databases: ["db2"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  scenes: [{ id: "s1", label: "场景一", wallpaper: "pitch-old", icons: ["disk.img", "note"] }],
};

const contentCh3: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-03",
  title: "第三章",
  boot: { lines: [{ text: "BIOS CH3" }] },
  accounts: [chenAccount],
  files: programFiles,
  puzzles: [],
  database: { name: "db3", databases: ["db3"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  login: { fixedUsername: "user-a", hintText: "提示：某个日子。", flag: "loggedIn", maxFailuresHint: 5, failHintText: "黑猫的话。" },
  scenes: [
    {
      id: "chen",
      taskbarLabel: "2003-11-14 · 工位机",
      wallpaper: "desk-frozen",
      clock: { mode: "fixed", text: "2003-11-14 16:40" },
      icons: ["iomega-file", "vss-file", "compare-file"],
    },
  ],
  iomega: {
    fileId: "iomega-file",
    windowTitle: "Iomega — 写入会话",
    progressPercent: 97,
    remainingLabel: "3 MB",
    writtenFiles: [{ name: "a.txt", size: "512 B", status: "完成" }],
    puzzleId: "pz-test-zip",
    prompt: "写不进去的那个文件是：",
    wrongText: "不是它。",
    flag: "sessionOpened",
    trayText: "Iomega — 已暂停",
    trayTooltip: "有 1 个写入会话未完成",
  },
  vss: {
    fileId: "vss-file",
    windowTitle: "sys-audit_ws — VSS",
    fileName: "code.cpp",
    checkedOutBy: "user-a",
    checkedOutAt: "2003-10-15",
    prompt: "VSS 密码：",
    puzzleId: "pz-test-vss",
    wrongText: "密码不对。",
    flag: "vssRestored",
    failCountFlag: "vssFailCount",
  },
  diff: { fileId: "diff-file", leftLabel: "code.cpp (v0.9)", rightLabel: "code.cpp (v1.4)", left: "int a;", right: "int a;\nint b;", prompt: "通向谁？", puzzleId: "pz-test-diff", wrongText: "不对。", flag: "filterDiffed" },
  drawer: { fileId: "drawer-file", prompt: "抽屉密码：", code: "code-0404", wrongText: "锁没开。", flag: "drawerOpened" },
  photoCompare: {
    fileId: "compare-file",
    otherChapterId: "chapter-01",
    otherFileId: "photo-a.png",
    label: "对照",
    line: "同一行字。",
    flag: "photoCompared",
    requireChapterFlag: { chapterId: "chapter-01", flag: "clueEmailSent" },
  },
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

function setupStore(chapterId: "chapter-02" | "chapter-03", extraChapters: PlayerState["chapters"] = {}): void {
  const isCh3 = chapterId === "chapter-03";
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: chapterId,
    settings: { volume: 0.5, muted: false },
    chapters: {
      ...extraChapters,
      [chapterId]: makeChapterState({
        unlockedAccounts: ["user-a"],
        currentAccountId: "user-a",
      }),
    },
  };
  useGameStore.setState({
    chapters,
    content: isCh3 ? contentCh3 : contentCh2,
    state,
    chapterId,
    player: { playerId: "p1", token: "t1" },
    phase: "desktop",
    saveStatus: "idle",
  });
  useUiStore.setState({ windows: [], activeWindowId: null, nextZ: 10, mountImage: null, notice: null });
}

function currentFlags(chapterId: string = useGameStore.getState().chapterId): Record<string, unknown> {
  return useGameStore.getState().state?.chapters[chapterId]?.flags ?? {};
}

function currentWindows() {
  return useUiStore.getState().windows;
}

beforeEach(() => {
  mockedPut.mockReset().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
  mockedValidate.mockReset().mockResolvedValue({ success: false });
  mockedGetContent.mockReset().mockResolvedValue(contentCh3);
  setupStore("chapter-02");
});

describe("第二章 → 第三章入口：chen_ws.img 挂载（§13.1）", () => {
  it("未下载（showIf 不满足）时磁盘文件不可见；下载后 openFile 打开挂载覆盖层", () => {
    useUiStore.getState().openFile(imgFile);
    expect(useUiStore.getState().mountImage).toEqual({
      enterChapterId: "chapter-03",
      flag: "imageMounted",
      durationMs: 2000,
      lines: ["正在挂载 disk.img …", "第二行"],
    });
    expect(currentWindows()).toHaveLength(0);
    // 尚未写入 imageMounted
    expect(currentFlags().imageMounted).toBeUndefined();
  });

  it("挂载完成：写 imageMounted（immediate）→ ensureChapterState → switchChapter(chapter-03) 进入 boot", async () => {
    useUiStore.getState().openFile(imgFile);
    const ok = await finishMountImage();
    expect(ok).toBe(true);
    const game = useGameStore.getState();
    expect(game.chapterId).toBe("chapter-03");
    expect(game.phase).toBe("boot");
    expect(game.content?.id).toBe("chapter-03");
    expect(game.state?.currentChapterId).toBe("chapter-03");
    expect(game.state?.chapters["chapter-03"]).toBeDefined();
    expect(game.state?.chapters["chapter-02"]?.flags.imageMounted).toBe(true);
    expect(useUiStore.getState().mountImage).toBeNull();
    expect(mockedGetContent).toHaveBeenCalledWith("chapter-03");
    const savedSnapshots = mockedPut.mock.calls.map((call) => call[2]);
    expect(savedSnapshots.some((snap) => snap.chapters["chapter-02"]?.flags.imageMounted === true)).toBe(true);
    expect(savedSnapshots.some((snap) => snap.currentChapterId === "chapter-03")).toBe(true);
  });

  it("已挂载后再次双击仍可进入第三章", async () => {
    setupStore("chapter-02", {
      "chapter-03": makeChapterState({ unlockedAccounts: ["user-a"], flags: { imageMounted: true } }),
    });
    await useGameStore.getState().setFlag("imageMounted", true, { immediate: true });
    useUiStore.getState().openFile(imgFile);
    expect(useUiStore.getState().mountImage).not.toBeNull();
    const ok = await finishMountImage();
    expect(ok).toBe(true);
    expect(useGameStore.getState().chapterId).toBe("chapter-03");
    expect(useGameStore.getState().phase).toBe("boot");
  });

  it("目标章节加载失败：关闭覆盖层并给出提示，保持当前章节不变", async () => {
    mockedGetContent.mockRejectedValueOnce(new Error("network"));
    useUiStore.getState().openFile(imgFile);
    const ok = await finishMountImage();
    expect(ok).toBe(false);
    expect(useGameStore.getState().chapterId).toBe("chapter-02");
    expect(useGameStore.getState().phase).toBe("desktop");
    expect(useUiStore.getState().mountImage).toBeNull();
    expect(useUiStore.getState().notice).toBe("无法进入下一章：请确认章节内容可用后重试。");
  });

  it("无 mountImage 配置的 mount-image 程序：不打开覆盖层、不报错", () => {
    const broken: GameFile = { ...imgFile, id: "broken", mountImage: { enterChapterId: "" } };
    useUiStore.getState().openFile(broken);
    expect(useUiStore.getState().mountImage).toBeNull();
    expect(useUiStore.getState().notice).toBe("程序暂时无法运行。");
  });
});

describe("files[].onOpenFlag（§13.2）", () => {
  it("打开带 onOpenFlag 的文件写入 flag=true 并立即保存（幂等）", () => {
    useUiStore.getState().openFile(noteFile);
    expect(currentFlags().noteSeen).toBe(true);
    expect(mockedPut).toHaveBeenCalledTimes(1);
    expect(currentWindows().some((win) => win.app === "text")).toBe(true);

    mockedPut.mockClear();
    useUiStore.getState().closeAllWindows();
    useUiStore.getState().openFile(noteFile);
    expect(currentFlags().noteSeen).toBe(true);
    expect(mockedPut).not.toHaveBeenCalled();
  });
});

describe("第三章内置程序分发（§13.2）", () => {
  beforeEach(() => {
    setupStore("chapter-03");
  });

  it("iomega / vss / drawer 打开 program 窗口并带 programId 与配置标题", () => {
    useUiStore.getState().openFile(programFiles[0]!);
    useUiStore.getState().openFile(programFiles[1]!);
    useUiStore.getState().openFile(programFiles[3]!);
    const wins = currentWindows();
    expect(wins.map((win) => win.app)).toEqual(["program", "program", "program"]);
    expect(wins[0]).toMatchObject({ title: "Iomega — 写入会话", payload: { fileId: "iomega-file", programId: "iomega" } });
    expect(wins[1]).toMatchObject({ title: "sys-audit_ws — VSS", payload: { fileId: "vss-file", programId: "vss" } });
    expect(wins[2]).toMatchObject({ title: "上锁抽屉", payload: { fileId: "drawer-file", programId: "drawer" } });
  });

  it("T-413 新实现程序（csv-table / outlook 等）打开对应 program 窗口，不报错、不写 flag", () => {
    useUiStore.getState().openFile(programFiles[5]!);
    useUiStore.getState().openFile(programFiles[6]!);
    const wins = currentWindows();
    expect(wins).toHaveLength(2);
    expect(wins[0]).toMatchObject({ app: "program", title: "导出记录.csv", width: 760, height: 600, payload: { programId: "csv-table" } });
    expect(wins[1]).toMatchObject({ app: "program", title: "Outlook Express", width: 820, height: 560, payload: { programId: "outlook" } });
    expect(useUiStore.getState().notice).toBeNull();
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it("未知 programId 沿用既有行为：轻提示、不打开窗口", () => {
    useUiStore.getState().openFile(programFiles[7]!);
    expect(currentWindows()).toHaveLength(0);
    expect(useUiStore.getState().notice).toBe("程序暂时无法运行。");
  });

  it("diff-view：恢复前因 showIf 不可见；恢复后可打开源码对比窗口", () => {
    expect(findVisibleProgramFile(contentCh3, "user-a", {}, "diff-view")).toBeNull();
    useGameStore.getState().setFlag("vssRestored", true, { immediate: true });
    const visible = findVisibleProgramFile(contentCh3, "user-a", currentFlags(), "diff-view");
    expect(visible?.id).toBe("diff-file");
    useUiStore.getState().openFile(visible!);
    expect(currentWindows()[0]).toMatchObject({ app: "program", payload: { programId: "diff-view" } });
  });

  it("image-compare：第一章未通关时提示且不写 flag；通关后打开并写 photoCompared", () => {
    useUiStore.getState().openFile(programFiles[4]!);
    expect(currentWindows()).toHaveLength(0);
    expect(useUiStore.getState().notice).toBe("需要先完成第一章。");
    expect(currentFlags().photoCompared).toBeUndefined();

    setupStore("chapter-03", {
      "chapter-01": makeChapterState({ flags: { clueEmailSent: true } }),
    });
    useUiStore.getState().openFile(programFiles[4]!);
    expect(currentWindows()[0]).toMatchObject({
      app: "program",
      title: "合影.bmp",
      payload: { fileId: "compare-file", programId: "image-compare" },
    });
    expect(currentFlags().photoCompared).toBe(true);
    expect(mockedPut).toHaveBeenCalledTimes(1);
    expect(mockedPut.mock.calls[0]![2].chapters["chapter-03"]?.flags.photoCompared).toBe(true);
  });
});

describe("第三章登录与数值 flag 计数（§13.2）", () => {
  beforeEach(() => {
    setupStore("chapter-03");
  });

  function setFreshChapter3Flags(flags: Record<string, unknown> = {}): void {
    const state = useGameStore.getState().state as PlayerState;
    useGameStore.setState({
      state: {
        ...state,
        chapters: { ...state.chapters, "chapter-03": makeChapterState({ flags }) },
      },
    });
  }

  it("completeCharacterLogin：写登录 flag、解锁账户、进入桌面并立即保存", () => {
    useGameStore.getState().completeCharacterLogin(chenAccount, "loggedIn");
    const game = useGameStore.getState();
    expect(game.phase).toBe("desktop");
    const chapter = game.state?.chapters["chapter-03"];
    expect(chapter?.flags.loggedIn).toBe(true);
    expect(chapter?.currentAccountId).toBe("user-a");
    expect(chapter?.unlockedAccounts).toContain("user-a");
    expect(chapter?.solvedPuzzles).toContain("pz-test-boot");
    expect(mockedPut).toHaveBeenCalledTimes(1);
    expect(mockedPut.mock.calls[0]![2].chapters["chapter-03"]?.flags.loggedIn).toBe(true);
  });

  it("completeCharacterLogin：不传 flag 时不写多余 flag", () => {
    useGameStore.getState().completeCharacterLogin(chenAccount, null);
    const chapter = useGameStore.getState().state?.chapters["chapter-03"];
    expect(chapter?.currentAccountId).toBe("user-a");
    expect(chapter?.flags.loggedIn).toBeUndefined();
  });

  it("BUG-416-07：首次一次答对写 bootFirstTry=true（immediate），不调用 validate、不增 failCount", () => {
    setupStore("chapter-03");
    setFreshChapter3Flags();
    mockedPut.mockClear();
    useGameStore.getState().completeCharacterLogin(chenAccount, "loggedIn");
    expect(currentFlags().bootFirstTry).toBe(true);
    expect(currentFlags().loggedIn).toBe(true);
    expect(currentFlags().loginFailCount).toBeUndefined();
    expect(mockedValidate).not.toHaveBeenCalled();
    const saved = mockedPut.mock.calls.at(-1)?.[2];
    expect(saved?.chapters["chapter-03"]?.flags.bootFirstTry).toBe(true);
  });

  it("BUG-416-07：真实登录流程（先 validate 成功写 solvedPuzzles，再 completeCharacterLogin）仍写快照", async () => {
    setupStore("chapter-03");
    setFreshChapter3Flags();
    mockedValidate.mockResolvedValueOnce({ success: true });
    expect(await useGameStore.getState().validate("pz-test-boot", "right-1")).toEqual({ ok: true });
    expect(useGameStore.getState().state?.chapters["chapter-03"]?.solvedPuzzles).toContain("pz-test-boot");
    useGameStore.getState().completeCharacterLogin(chenAccount, "loggedIn");
    expect(currentFlags().bootFirstTry).toBe(true);
    expect(currentFlags().loginFailCount).toBeUndefined();

    // 失败两次后再成功：快照为 false，登录失败计数保留
    setupStore("chapter-03");
    setFreshChapter3Flags();
    useGameStore.getState().incrementFlagCount("loginFailCount");
    useGameStore.getState().incrementFlagCount("loginFailCount");
    mockedValidate.mockResolvedValueOnce({ success: true });
    expect(await useGameStore.getState().validate("pz-test-boot", "right-2")).toEqual({ ok: true });
    useGameStore.getState().completeCharacterLogin(chenAccount, "loggedIn");
    expect(currentFlags().bootFirstTry).toBe(false);
    expect(currentFlags().loginFailCount).toBe(2);
  });

  it("BUG-416-07：失败若干次后再答对写 bootFirstTry=false；loginFailCount 保留；已登录后再次进入不改快照、不调 validate", () => {
    setupStore("chapter-03");
    setFreshChapter3Flags();
    useGameStore.getState().incrementFlagCount("loginFailCount");
    useGameStore.getState().incrementFlagCount("loginFailCount");
    useGameStore.getState().completeCharacterLogin(chenAccount, "loggedIn");
    expect(currentFlags().bootFirstTry).toBe(false);
    expect(currentFlags().loginFailCount).toBe(2);

    // 注销后再次进入（免密自动路径）：快照与失败计数均保持不变
    useGameStore.getState().logout();
    expect(useGameStore.getState().phase).toBe("login");
    useGameStore.getState().completeCharacterLogin(chenAccount, "loggedIn");
    expect(useGameStore.getState().phase).toBe("desktop");
    expect(currentFlags().bootFirstTry).toBe(false);
    expect(currentFlags().loginFailCount).toBe(2);
    expect(mockedValidate).not.toHaveBeenCalled();
  });

  it("BUG-416-07：旧存档已登录但无 bootFirstTry 时再次进入不补写快照（走成就回退）", () => {
    setupStore("chapter-03");
    setFreshChapter3Flags({ loggedIn: true, loginFailCount: 1 });
    useGameStore.getState().completeCharacterLogin(chenAccount, "loggedIn");
    expect(currentFlags().bootFirstTry).toBeUndefined();
    expect(currentFlags().loginFailCount).toBe(1);
  });

  it("incrementFlagCount：从缺失/非法值开始累加，每次立即保存", async () => {
    expect(useGameStore.getState().incrementFlagCount("loginFailCount")).toBe(1);
    expect(useGameStore.getState().incrementFlagCount("loginFailCount")).toBe(2);
    expect(currentFlags().loginFailCount).toBe(2);
    // 串行保存：首轮 PUT 完成后再发出携带最新计数的第二次 PUT
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(mockedPut).toHaveBeenCalledTimes(2);
    expect(mockedPut.mock.calls[1]![2].chapters["chapter-03"]?.flags.loginFailCount).toBe(2);

    useGameStore.setState({
      state: {
        ...(useGameStore.getState().state as PlayerState),
        chapters: {
          ...(useGameStore.getState().state?.chapters ?? {}),
          "chapter-03": makeChapterState({ flags: { vssFailCount: "bad" } }),
        },
      },
    });
    expect(useGameStore.getState().incrementFlagCount("vssFailCount")).toBe(1);
    expect(useGameStore.getState().incrementFlagCount("")).toBe(0);
  });

  it("VSS 失败流：validate 失败计 wrongAttempts，vssFailCount 累加并立即保存；成功写 vssRestored", async () => {
    mockedValidate.mockResolvedValueOnce({ success: false });
    const fail = await useGameStore.getState().validate("pz-test-vss", "wrong-1");
    expect(fail).toEqual({ ok: false });
    expect(useGameStore.getState().state?.chapters["chapter-03"]?.stats.wrongAttempts).toBe(1);
    expect(useGameStore.getState().incrementFlagCount("vssFailCount")).toBe(1);
    expect(currentFlags().vssFailCount).toBe(1);
    expect(currentFlags().vssRestored).toBeUndefined();

    mockedValidate.mockResolvedValueOnce({ success: true });
    const ok = await useGameStore.getState().validate("pz-test-vss", "right-1");
    expect(ok).toEqual({ ok: true });
    expect(useGameStore.getState().state?.chapters["chapter-03"]?.solvedPuzzles).toContain("pz-test-vss");
    useGameStore.getState().setFlag("vssRestored", true, { immediate: true });
    expect(currentFlags().vssRestored).toBe(true);
  });

  it("Iomega / diff 成功：validate 成功记录 solvedPuzzles，flag 立即保存", async () => {
    mockedValidate.mockResolvedValueOnce({ success: true });
    expect(await useGameStore.getState().validate("pz-test-zip", "entry-a")).toEqual({ ok: true });
    useGameStore.getState().setFlag("sessionOpened", true, { immediate: true });
    expect(useGameStore.getState().state?.chapters["chapter-03"]?.solvedPuzzles).toContain("pz-test-zip");
    expect(currentFlags().sessionOpened).toBe(true);
    expect(mockedPut.mock.calls.some((call) => call[2].chapters["chapter-03"]?.flags.sessionOpened === true)).toBe(true);

    mockedValidate.mockResolvedValueOnce({ success: true });
    expect(await useGameStore.getState().validate("pz-test-diff", "entry-b")).toEqual({ ok: true });
    useGameStore.getState().setFlag("filterDiffed", true, { immediate: true });
    expect(currentFlags().filterDiffed).toBe(true);
  });

  it("登录失败计数与 wrongAttempts 同步：validate 失败后写 loginFailCount", async () => {
    mockedValidate.mockResolvedValueOnce({ success: false });
    expect(await useGameStore.getState().validate("pz-test-boot", "guess-1")).toEqual({ ok: false });
    useGameStore.getState().incrementFlagCount("loginFailCount");
    expect(currentFlags().loginFailCount).toBe(1);
    expect(useGameStore.getState().state?.chapters["chapter-03"]?.stats.wrongAttempts).toBe(1);
    expect(useGameStore.getState().phase).toBe("desktop");
    expect(useGameStore.getState().state?.chapters["chapter-03"]?.currentAccountId).toBe("user-a");
  });
});

describe("T-414 第三章收尾：audit.exe / cat.exe 程序分发与收尾层状态", () => {
  const auditFile: GameFile = {
    id: "audit.exe",
    accountId: "user-a",
    parentId: null,
    scene: "s1",
    type: "program",
    name: "audit.exe",
    programId: "audit-exe",
  };
  const catFile: GameFile = {
    id: "cat.exe",
    accountId: "user-a",
    parentId: null,
    scene: "s1",
    type: "program",
    name: "猫.exe",
    programId: "cat-exe",
  };

  it("audit.exe 打开 program 窗口（auditExe.title 优先 / 尺寸 700×470 / 不写 flag）", () => {
    setupStore("chapter-03");
    useGameStore.setState({ content: { ...contentCh3, auditExe: { title: "审计工具甲" } } });
    useUiStore.getState().openFile(auditFile);
    expect(currentWindows()).toHaveLength(1);
    expect(currentWindows()[0]).toMatchObject({
      app: "program",
      title: "审计工具甲",
      width: 700,
      height: 470,
      payload: { fileId: "audit.exe", programId: "audit-exe" },
    });
    expect(useUiStore.getState().notice).toBeNull();
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it("audit.exe 无配置标题时回退文件名", () => {
    setupStore("chapter-03");
    useUiStore.getState().openFile(auditFile);
    expect(currentWindows()[0]).toMatchObject({ title: "audit.exe", payload: { programId: "audit-exe" } });
  });

  it("cat.exe 打开 program 窗口（不写 flag、不报错）", () => {
    setupStore("chapter-03");
    useUiStore.getState().openFile(catFile);
    expect(currentWindows()).toHaveLength(1);
    expect(currentWindows()[0]).toMatchObject({
      app: "program",
      title: "猫.exe",
      width: 520,
      height: 380,
      payload: { fileId: "cat.exe", programId: "cat-exe" },
    });
    expect(useUiStore.getState().notice).toBeNull();
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it("收尾层临时状态：openBridge / hideEndingFlow / openCatCross 与 closeAllWindows 清理", () => {
    setupStore("chapter-03");
    const ui = useUiStore.getState();
    ui.openBridge();
    ui.hideEndingFlow();
    ui.openCatCross();
    expect(useUiStore.getState()).toMatchObject({ bridgeOpen: true, endingHidden: true, catCrossActive: true });

    useUiStore.getState().closeAllWindows();
    expect(useUiStore.getState()).toMatchObject({ bridgeOpen: false, endingHidden: false, catCrossActive: false });

    useUiStore.getState().openBridge();
    useUiStore.getState().closeBridge();
    useUiStore.getState().hideEndingFlow();
    useUiStore.getState().showEndingFlow();
    useUiStore.getState().openCatCross();
    useUiStore.getState().closeCatCross();
    expect(useUiStore.getState()).toMatchObject({ bridgeOpen: false, endingHidden: false, catCrossActive: false });
  });
});
