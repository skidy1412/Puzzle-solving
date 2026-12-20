import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { putPlayerState } from "../api/client";
import type { ChapterContent, Flags, GameFile, PlayerState } from "../api/types";
import {
  getJumpPcAction,
  reenterCompletionFlags,
  returnCompletionFlags,
} from "../lib/returnFlow";
import { reconcileSceneFlags } from "../lib/scenes";
import { useGameStore } from "./gameStore";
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

const returnFile: GameFile = {
  id: "return-exe",
  accountId: "u1",
  parentId: null,
  scene: "2026",
  type: "program",
  programId: "return-exe",
  name: "回程.exe",
  meta: { description: "回程程序（黑猫给的）" },
  showIf: { flag: "returnProgramGiven" },
};

const contentCh2: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-02",
  title: "第二章：回程单元测试",
  boot: { lines: [] },
  accounts: [{ id: "u1", displayName: "测试", avatar: "owner", isGuest: true, loginPuzzleId: null, autoLogin: true }],
  files: [returnFile],
  puzzles: [],
  database: { name: "unit_db", databases: ["unit_db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  scenes: [
    { id: "zhou", label: "周工的笔记本", taskbarLabel: "2003 · 周工的笔记本", wallpaper: "pitch-old", icons: ["jump-pc-reenter"], clock: { mode: "fixed", text: "2003-11-02 03:12" } },
    { id: "2026", label: "2026 · 你的电脑", taskbarLabel: "2026 · 你的电脑", wallpaper: "terminal-2026", icons: ["browser-2026", "jump-pc", "return-exe"], clock: { mode: "real" } },
  ],
  glitch: { toScene: "2026" },
  passphrase: { scene: "2026" },
  jumpPc: {
    fileId: "jump-pc",
    title: "跳转电脑",
    infoLines: ["目标：周工的笔记本（2003）", "状态：连接中断", "需要：回程程序", "提示：去浏览器查查"],
    closeLabel: "关闭",
    connectLabel: "连接",
    returnProgram: {
      fileId: "return-exe",
      name: "回程.exe",
      description: "回程程序（黑猫给的）",
      flag: "returnProgramGiven",
      progressLines: ["正在通过回程程序重建连接…", "正在回到周工的笔记本…"],
      toScene: "zhou",
      durationMs: 2000,
      returnedFlag: "returnedToZhou",
    },
    reenter: {
      iconId: "jump-pc-reenter",
      name: "跳转电脑",
      text: "连接正常。正在前往 2026 …",
      toScene: "2026",
      showIfFlag: "returnedToZhou",
    },
  },
};

const realWindow = (globalThis as unknown as { window?: unknown }).window;

function setupStore(flags: Flags) {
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
    validate: async () => ({ ok: false }),
  });
}

function currentFlags(): Flags {
  return useGameStore.getState().state?.chapters["chapter-02"]?.flags ?? {};
}

beforeEach(() => {
  (globalThis as unknown as { window?: unknown }).window = undefined;
  mockedPutState.mockReset();
  mockedPutState.mockResolvedValue({ updatedAt: "2003-11-02 03:12" });
  useUiStore.getState().closeAllWindows();
  setupStore({ glitchedTo2026: true, on2026: true, activeScene: "2026" });
});

afterAll(() => {
  if (realWindow === undefined) delete (globalThis as unknown as { window?: unknown }).window;
  else (globalThis as unknown as { window?: unknown }).window = realWindow;
});

describe("回程程序 / 跳转电脑 交互状态（8.3.7）", () => {
  it("未获得回程程序时双击 回程.exe：不触发回程，仅提示；跳转电脑判定为说明窗口", () => {
    useUiStore.getState().openFile(returnFile);
    const ui = useUiStore.getState();
    expect(ui.returnTransitionActive).toBe(false);
    expect(ui.notice).toBe("程序暂时无法运行。");
    expect(getJumpPcAction(contentCh2.jumpPc, currentFlags())).toBe("info");
    // 不写任何 flag、不计错误
    expect(currentFlags().returnProgramGiven).toBeUndefined();
    expect(useGameStore.getState().state?.chapters["chapter-02"]?.stats.wrongAttempts).toBe(0);
  });

  it("已获得回程程序（黑猫口令成功写 flag）后双击 回程.exe：打开回程连接进度覆盖层", () => {
    setupStore({ glitchedTo2026: true, on2026: true, activeScene: "2026", returnProgramGiven: true });
    expect(useUiStore.getState().returnTransitionActive).toBe(false);
    useUiStore.getState().openFile(returnFile);
    expect(useUiStore.getState().returnTransitionActive).toBe(true);
    expect(getJumpPcAction(contentCh2.jumpPc, currentFlags())).toBe("return");
    useUiStore.getState().finishReturnTransition();
    expect(useUiStore.getState().returnTransitionActive).toBe(false);
  });

  it("双击跳转电脑（已获得回程程序）走同一回程覆盖层；openReturnTransition 可重入设置", () => {
    useUiStore.getState().openReturnTransition();
    expect(useUiStore.getState().returnTransitionActive).toBe(true);
    useUiStore.getState().closeAllWindows();
    expect(useUiStore.getState().returnTransitionActive).toBe(false);
  });

  it("回程完成：flag 迁移立即保存，activeScene/on2026 同步，刷新恢复在周工场景", () => {
    setupStore({
      glitchedTo2026: true,
      on2026: true,
      activeScene: "2026",
      returnProgramGiven: true,
      newsClues: { "news-1": true },
    });
    const completion = returnCompletionFlags(contentCh2, contentCh2.jumpPc!.returnProgram);
    expect(completion).toEqual({ returnedToZhou: true, activeScene: "zhou", on2026: false });
    useGameStore.getState().setFlags(completion, { immediate: true });
    const flags = currentFlags();
    expect(flags.returnedToZhou).toBe(true);
    expect(flags.activeScene).toBe("zhou");
    expect(flags.on2026).toBe(false);
    expect(flags.returnProgramGiven).toBe(true);
    expect(flags.newsClues).toEqual({ "news-1": true });
    expect(mockedPutState).toHaveBeenCalled();
    expect(reconcileSceneFlags(contentCh2, flags)).toBeNull();
  });

  it("再次前往 2026：只写 activeScene/on2026，不改变 returnedToZhou 与已收藏线索", () => {
    setupStore({
      glitchedTo2026: true,
      on2026: false,
      activeScene: "zhou",
      returnProgramGiven: true,
      returnedToZhou: true,
      newsClues: { "news-1": true, "news-2": true },
    });
    useUiStore.getState().openReenterTransition("连接正常。正在前往 2026 …", "2026");
    expect(useUiStore.getState().reenterTransition).toEqual({
      text: "连接正常。正在前往 2026 …",
      toScene: "2026",
    });
    const reenter = useUiStore.getState().reenterTransition!;
    useGameStore.getState().setFlags(reenterCompletionFlags(contentCh2, reenter.toScene), { immediate: true });
    const flags = currentFlags();
    expect(flags.activeScene).toBe("2026");
    expect(flags.on2026).toBe(true);
    expect(flags.returnedToZhou).toBe(true);
    expect(flags.newsClues).toEqual({ "news-1": true, "news-2": true });
    expect(reconcileSceneFlags(contentCh2, flags)).toBeNull();
    // 切到 2026 后仍可再次回程
    expect(getJumpPcAction(contentCh2.jumpPc, flags)).toBe("return");
    useUiStore.getState().closeAllWindows();
    expect(useUiStore.getState().reenterTransition).toBeNull();
  });
});
