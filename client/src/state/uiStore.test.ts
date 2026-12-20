import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, ChapterSummary, GameFile, PlayerState } from "../api/types";
import { putPlayerState } from "../api/client";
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

const mockedPut = vi.mocked(putPlayerState);

const chapters: ChapterSummary[] = [{ id: "chapter-01", title: "测试章节", description: "", order: 1 }];

const catExeFile: GameFile = {
  id: "cat-exe",
  accountId: "demo-user",
  parentId: null,
  type: "program",
  name: "小猫.exe",
  programId: "white-cat",
};

const textFile: GameFile = {
  id: "note-1",
  accountId: "demo-user",
  parentId: null,
  type: "text",
  name: "便签.txt",
  content: "内容",
};

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-01",
  title: "测试章节",
  boot: { lines: [] },
  accounts: [],
  files: [catExeFile, textFile],
  puzzles: [],
  database: { name: "demo_db", databases: ["demo_db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  whiteCat: { fileId: "cat-exe", name: "小猫.exe", openingLines: ["a"], twistLines: ["b"] },
};

function setupStore(flags: Record<string, unknown> = {}): void {
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-01": {
        unlockedAccounts: ["demo-user"],
        solvedPuzzles: [],
        currentAccountId: "demo-user",
        readEmails: [],
        flags,
        notes: "",
        stats: { wrongAttempts: 0, hintsUsed: 0 },
      },
    },
  };
  useGameStore.setState({
    chapters,
    content,
    state,
    chapterId: "chapter-01",
    player: { playerId: "p1", token: "t1" },
    phase: "desktop",
    saveStatus: "idle",
  });
  useUiStore.setState({ windows: [], activeWindowId: null, nextZ: 10 });
}

function currentFlags(): Record<string, unknown> {
  const { state, chapterId } = useGameStore.getState();
  return state?.chapters[chapterId]?.flags ?? {};
}

beforeEach(() => {
  mockedPut.mockReset().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
  setupStore();
});

describe("BUG-003：玩家主动打开小猫.exe 时写 catExeOpened", () => {
  it("双击打开小猫.exe（openFile → openWhiteCat idle）写入 catExeOpened 并立即保存", () => {
    useUiStore.getState().openFile(catExeFile);

    expect(currentFlags().catExeOpened).toBe(true);
    expect(useUiStore.getState().windows.some((win) => win.app === "white-cat")).toBe(true);
    expect(mockedPut).toHaveBeenCalledTimes(1);
    expect(mockedPut.mock.calls[0]![2].chapters["chapter-01"]?.flags.catExeOpened).toBe(true);
  });

  it("已写过时不重复保存（幂等）", () => {
    setupStore({ catExeOpened: true });
    useUiStore.getState().openFile(catExeFile);

    expect(currentFlags().catExeOpened).toBe(true);
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it("合并后自动反转（twist）不写 catExeOpened，避免误判为玩家主动打开", () => {
    useUiStore.getState().openWhiteCat("twist");

    expect(currentFlags().catExeOpened).toBeUndefined();
    expect(mockedPut).not.toHaveBeenCalled();
    expect(useUiStore.getState().windows.some((win) => win.app === "white-cat")).toBe(true);
  });

  it("打开其他文件不写 catExeOpened", () => {
    useUiStore.getState().openFile(textFile);

    expect(currentFlags().catExeOpened).toBeUndefined();
    expect(mockedPut).not.toHaveBeenCalled();
  });
});

describe("BUG-306-02：反转未看完时打开小猫.exe 保持 twist", () => {
  function useTwistWhiteCat(): void {
    useGameStore.setState({
      content: {
        ...content,
        whiteCat: {
          ...content.whiteCat,
          twistTriggerFlag: "handoverMerged",
          twistSeenFlag: "twistSeen",
        },
      },
    });
  }

  function whiteCatWindows() {
    return useUiStore.getState().windows.filter((win) => win.app === "white-cat");
  }

  it("合并后未看反转：双击小猫.exe（openFile）以 twist 打开，不写 twistSeen", () => {
    setupStore({ handoverMerged: true });
    useTwistWhiteCat();
    useUiStore.getState().openFile(catExeFile);

    const wins = whiteCatWindows();
    expect(wins).toHaveLength(1);
    expect(wins[0]?.payload.whiteCatMode).toBe("twist");
    expect(currentFlags().twistSeen).toBeUndefined();
    // 玩家主动双击仍写 catExeOpened
    expect(currentFlags().catExeOpened).toBe(true);
  });

  it("已有 idle 窗口时双击切换到 twist，不新建第二个窗口", () => {
    setupStore({});
    useTwistWhiteCat();
    useUiStore.getState().openFile(catExeFile);
    expect(whiteCatWindows()[0]?.payload.whiteCatMode).toBe("idle");

    // 合并完成但反转尚未看完
    useGameStore.getState().setFlag("handoverMerged", true, { immediate: true });
    useUiStore.getState().openFile(catExeFile);
    expect(whiteCatWindows()).toHaveLength(1);
    expect(whiteCatWindows()[0]?.payload.whiteCatMode).toBe("twist");
    expect(currentFlags().twistSeen).toBeUndefined();
  });

  it("自动 twist 播放中玩家再次双击：保持同一 twist 窗口且不重复启动", () => {
    setupStore({ handoverMerged: true });
    useTwistWhiteCat();
    useUiStore.getState().openWhiteCat("twist");
    const before = whiteCatWindows()[0];
    expect(before?.payload.whiteCatMode).toBe("twist");

    useUiStore.getState().openFile(catExeFile);
    const after = whiteCatWindows();
    expect(after).toHaveLength(1);
    expect(after[0]?.id).toBe(before?.id);
    expect(after[0]?.payload.whiteCatMode).toBe("twist");
    // 同模式仅恢复/置顶，不重写 payload
    expect(after[0]?.payload).toBe(before?.payload);
    expect(currentFlags().twistSeen).toBeUndefined();
  });

  it("关闭窗口后再次双击可重新进入 twist，直至播完写入 twistSeen 后回到 idle", () => {
    setupStore({ handoverMerged: true });
    useTwistWhiteCat();
    useUiStore.getState().openFile(catExeFile);
    const winId = whiteCatWindows()[0]!.id;
    useUiStore.getState().closeWindow(winId);
    expect(whiteCatWindows()).toHaveLength(0);

    useUiStore.getState().openFile(catExeFile);
    expect(whiteCatWindows()[0]?.payload.whiteCatMode).toBe("twist");

    // 模拟反转播完写入 twistSeen
    useGameStore.getState().setFlag("twistSeen", true, { immediate: true });
    useUiStore.getState().openFile(catExeFile);
    expect(whiteCatWindows()[0]?.payload.whiteCatMode).toBe("idle");
  });

  it("twistSeen 已为 true：双击小猫.exe 仍为 idle", () => {
    setupStore({ handoverMerged: true, twistSeen: true });
    useTwistWhiteCat();
    useUiStore.getState().openFile(catExeFile);
    expect(whiteCatWindows()[0]?.payload.whiteCatMode).toBe("idle");
  });

  it("自动 openWhiteCat('twist') 仍保持 twist 且不写 catExeOpened", () => {
    setupStore({ handoverMerged: true });
    useTwistWhiteCat();
    useUiStore.getState().openWhiteCat("twist");
    expect(whiteCatWindows()[0]?.payload.whiteCatMode).toBe("twist");
    expect(currentFlags().catExeOpened).toBeUndefined();
  });
});

describe("T-417 BUG-416-03：外发通道改选模式状态（不持久化）", () => {
  it("openBridgeRevise 打开并标记改选；openBridge 复位为普通模式；closeBridge/closeAllWindows 清理", () => {
    useUiStore.setState({ bridgeOpen: false, bridgeRevise: false });
    useUiStore.getState().openBridgeRevise();
    expect(useUiStore.getState().bridgeOpen).toBe(true);
    expect(useUiStore.getState().bridgeRevise).toBe(true);

    useUiStore.getState().openBridge();
    expect(useUiStore.getState().bridgeOpen).toBe(true);
    expect(useUiStore.getState().bridgeRevise).toBe(false);

    useUiStore.getState().openBridgeRevise();
    useUiStore.getState().closeBridge();
    expect(useUiStore.getState().bridgeOpen).toBe(false);
    expect(useUiStore.getState().bridgeRevise).toBe(false);

    useUiStore.getState().openBridgeRevise();
    useUiStore.getState().closeAllWindows();
    expect(useUiStore.getState().bridgeOpen).toBe(false);
    expect(useUiStore.getState().bridgeRevise).toBe(false);
  });
});
