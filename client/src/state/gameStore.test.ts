import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Account, ChapterContent, ChapterStats, ChapterSummary, PlayerState } from "../api/types";
import {
  createPlayer,
  getChapterContent,
  getChapters,
  getPlayerState,
  putPlayerState,
  validatePuzzle,
} from "../api/client";
import { useGameStore } from "./gameStore";
import { normalizeState } from "./initState";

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
  websites: [],
  hints: [],
};

const chapters: ChapterSummary[] = [
  { id: "chapter-01", title: "第一章", description: "", order: 1 },
];

const ownerAccount: Account = {
  id: "owner",
  displayName: "Owner",
  avatar: "owner",
  isGuest: false,
  loginPuzzleId: "pz-owner-password",
  desktop: { wallpaper: "classic-teal", icons: [] },
};

function setupStore(solvedPuzzles: string[] = []): void {
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-01": {
        unlockedAccounts: ["guest"],
        solvedPuzzles,
        currentAccountId: null,
        readEmails: [],
        flags: {},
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
    player: null,
    phase: "login",
    saveStatus: "idle",
  });
}

function solvedPuzzles(): string[] {
  const { state, chapterId } = useGameStore.getState();
  return state?.chapters[chapterId]?.solvedPuzzles ?? [];
}

function stats(): ChapterStats {
  const { state, chapterId } = useGameStore.getState();
  return state?.chapters[chapterId]?.stats ?? { wrongAttempts: 0, hintsUsed: 0 };
}

function hintLevels(): Record<string, number> {
  const { state, chapterId } = useGameStore.getState();
  const raw = state?.chapters[chapterId]?.flags.hintLevels;
  return (raw as Record<string, number> | undefined) ?? {};
}

function stubStoredPlayer(player: { playerId: string; token: string; username?: string } | null): void {
  const store = new Map<string, string>();
  if (player) store.set("puzzle-computer:player", JSON.stringify(player));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  stubStoredPlayer({ playerId: "p1", token: "t1" });
  mockedValidate.mockReset();
  mockedValidate.mockResolvedValue({ success: true });
  mockedPut.mockReset();
  mockedPut.mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
  setupStore();
  // 清理上一个用例遗留的防抖保存定时器（player 为 null 时不会真正发请求）
  void useGameStore.getState().saveNow();
});

describe("validate 记录 solvedPuzzles", () => {
  it("校验成功后去重加入 solvedPuzzles，重复解开同一谜题不重复添加", async () => {
    await useGameStore.getState().validate("pz-encrypted-memo", "dummy-memo-pass");
    expect(solvedPuzzles()).toEqual(["pz-encrypted-memo"]);

    await useGameStore.getState().validate("pz-encrypted-memo", "dummy-memo-pass");
    expect(solvedPuzzles()).toEqual(["pz-encrypted-memo"]);

    await useGameStore.getState().validate("pz-mysql-login", "root:pass");
    await useGameStore.getState().validate("pz-mail-send", "dummy-reply");
    expect(solvedPuzzles()).toEqual(["pz-encrypted-memo", "pz-mysql-login", "pz-mail-send"]);
  });

  it("校验失败或请求失败不写入 solvedPuzzles", async () => {
    mockedValidate.mockResolvedValueOnce({ success: false });
    expect((await useGameStore.getState().validate("pz-mysql-login", "bad")).ok).toBe(false);
    expect(solvedPuzzles()).toEqual([]);

    mockedValidate.mockRejectedValueOnce(new Error("network"));
    const result = await useGameStore.getState().validate("pz-mysql-login", "bad");
    expect(result).toEqual({ ok: false, error: "request" });
    expect(solvedPuzzles()).toEqual([]);
  });

  it("与 unlockAndEnter 共用列表且不重复添加", async () => {
    await useGameStore.getState().validate("pz-owner-password", "dummy-owner-pass");
    useGameStore.getState().unlockAndEnter(ownerAccount);
    expect(solvedPuzzles()).toEqual(["pz-owner-password"]);
  });

  it("重置全部进度清空 solvedPuzzles", async () => {
    await useGameStore.getState().validate("pz-mysql-login", "root:pass");
    expect(solvedPuzzles()).toEqual(["pz-mysql-login"]);

    await useGameStore.getState().resetAllProgress();
    expect(solvedPuzzles()).toEqual([]);
  });

  it("重置当前章节清空 solvedPuzzles", async () => {
    await useGameStore.getState().validate("pz-mysql-login", "root:pass");
    expect(solvedPuzzles()).toEqual(["pz-mysql-login"]);

    useGameStore.getState().resetCurrentChapter();
    expect(solvedPuzzles()).toEqual([]);
  });
});

describe("stats.wrongAttempts 计数与持久化", () => {
  it("validate 返回 success:false 时 +1；成功不 +1", async () => {
    mockedValidate.mockResolvedValueOnce({ success: false });
    expect((await useGameStore.getState().validate("pz-encrypted-memo", "wrong-pass")).ok).toBe(false);
    expect(stats().wrongAttempts).toBe(1);

    mockedValidate.mockResolvedValueOnce({ success: false });
    await useGameStore.getState().validate("pz-mysql-login", "root:bad");
    await useGameStore.getState().validate("pz-owner-password", "right-pass");
    expect(stats().wrongAttempts).toBe(2);
    expect(stats().hintsUsed).toBe(0);
  });

  it("空输入/纯空白提交返回失败不计数", async () => {
    mockedValidate.mockResolvedValue({ success: false });
    await useGameStore.getState().validate("pz-mail-send", "");
    await useGameStore.getState().validate("pz-mail-send", "   \t ");
    expect(stats().wrongAttempts).toBe(0);
  });

  it("网络错误/请求抛错不计数", async () => {
    mockedValidate.mockRejectedValueOnce(new Error("network"));
    const result = await useGameStore.getState().validate("pz-mysql-login", "root:pass");
    expect(result).toEqual({ ok: false, error: "request" });
    expect(stats().wrongAttempts).toBe(0);
  });

  it("校验失败计数随存档 PUT 保存", async () => {
    setupStore();
    useGameStore.setState({ player: { playerId: "p1", token: "t1" } });
    mockedValidate.mockResolvedValueOnce({ success: false });
    await useGameStore.getState().validate("pz-mail-login", "wrong-mail-pass");
    await useGameStore.getState().saveNow();

    expect(mockedPut).toHaveBeenCalled();
    const lastCall = mockedPut.mock.calls[mockedPut.mock.calls.length - 1]!;
    expect(lastCall[0]).toBe("p1");
    expect(lastCall[2].chapters["chapter-01"]?.stats).toEqual({ wrongAttempts: 1, hintsUsed: 0 });
  });

  it("校验失败计数即时保存（不等防抖/无需额外 saveNow）", async () => {
    setupStore();
    useGameStore.setState({ player: { playerId: "p1", token: "t1" } });
    mockedValidate.mockResolvedValueOnce({ success: false });
    await useGameStore.getState().validate("pz-mail-login", "wrong-mail-pass");

    expect(mockedPut).toHaveBeenCalledTimes(1);
    const firstCall = mockedPut.mock.calls[0]!;
    expect(firstCall[0]).toBe("p1");
    expect(firstCall[2].chapters["chapter-01"]?.stats).toEqual({ wrongAttempts: 1, hintsUsed: 0 });
  });

  it("recordWrongAttempt 即时保存（不等防抖/无需额外 saveNow）", () => {
    setupStore();
    useGameStore.setState({ player: { playerId: "p2", token: "t2" } });
    useGameStore.getState().recordWrongAttempt();

    expect(mockedPut).toHaveBeenCalledTimes(1);
    const firstCall = mockedPut.mock.calls[0]!;
    expect(firstCall[0]).toBe("p2");
    expect(firstCall[2].chapters["chapter-01"]?.stats.wrongAttempts).toBe(1);
  });

  it("recordWrongAttempt 计数并随存档写入（邮箱不匹配 / DDoS 超时入口）", async () => {
    setupStore();
    useGameStore.setState({ player: { playerId: "p2", token: "t2" } });
    useGameStore.getState().recordWrongAttempt();
    useGameStore.getState().recordWrongAttempt();
    expect(stats().wrongAttempts).toBe(2);
    await useGameStore.getState().saveNow();

    const lastCall = mockedPut.mock.calls[mockedPut.mock.calls.length - 1]!;
    expect(lastCall[2].chapters["chapter-01"]?.stats.wrongAttempts).toBe(2);
  });

  it("重置进度后 wrongAttempts 归零", async () => {
    useGameStore.getState().recordWrongAttempt();
    expect(stats().wrongAttempts).toBe(1);
    await useGameStore.getState().resetAllProgress();
    expect(stats()).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
  });
});

describe("stats.hintsUsed 计数与提示进度", () => {
  it("每次揭示一级 +1，全部显示后按钮禁用不再计", () => {
    expect(useGameStore.getState().revealHint("hint-a", 2)).toBe(true);
    expect(stats().hintsUsed).toBe(1);
    expect(hintLevels()).toEqual({ "hint-a": 1 });

    expect(useGameStore.getState().revealHint("hint-a", 2)).toBe(true);
    expect(stats().hintsUsed).toBe(2);
    expect(hintLevels()).toEqual({ "hint-a": 2 });

    // 已达全部显示：再次调用不重复计数
    expect(useGameStore.getState().revealHint("hint-a", 2)).toBe(false);
    expect(stats().hintsUsed).toBe(2);
    expect(hintLevels()).toEqual({ "hint-a": 2 });
  });

  it("同一级不重复计数：已显示级数从 flags 恢复后再揭示只计新增一级", () => {
    useGameStore.getState().revealHint("hint-a", 3);
    expect(stats().hintsUsed).toBe(1);

    // 模拟刷新：按存档重新归一化（保留 stats 与 hintLevels），不重计已显示级数
    const saved = useGameStore.getState().state!;
    const normalized = normalizeState(saved, chapters, content);
    useGameStore.setState({ state: normalized });
    expect(stats().hintsUsed).toBe(1);
    expect(hintLevels()).toEqual({ "hint-a": 1 });

    // 刷新后只读取 flags 展示，不增加；点击【显示下一条】才 +1
    expect(useGameStore.getState().revealHint("hint-a", 3)).toBe(true);
    expect(stats().hintsUsed).toBe(2);
    expect(hintLevels()).toEqual({ "hint-a": 2 });
  });

  it("空步骤提示不计数", () => {
    expect(useGameStore.getState().revealHint("hint-empty", 0)).toBe(false);
    expect(stats().hintsUsed).toBe(0);
  });

  it("重置进度后 hintsUsed 与 hintLevels 归零", async () => {
    useGameStore.getState().revealHint("hint-a", 2);
    expect(stats().hintsUsed).toBe(1);
    await useGameStore.getState().resetAllProgress();
    expect(stats()).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
    expect(hintLevels()).toEqual({});
  });
});

describe("recordHintUsed（§21.4 暗号攻略计入提示次数）", () => {
  it("当前章节 stats.hintsUsed +1 并立即保存，不改 hintLevels 与其他 stats/flags", () => {
    setupStore();
    const base = useGameStore.getState().state!;
    useGameStore.setState({
      player: { playerId: "p3", token: "t3" },
      state: {
        ...base,
        chapters: {
          ...base.chapters,
          "chapter-01": {
            ...base.chapters["chapter-01"]!,
            flags: { biosSeen: true, hintLevels: { "hint-a": 2 } },
            stats: { wrongAttempts: 3, hintsUsed: 1, activeTimeMs: 7000 },
          },
        },
      },
    });

    expect(useGameStore.getState().recordHintUsed()).toBe(true);

    const chapter = useGameStore.getState().state!.chapters["chapter-01"]!;
    expect(chapter.stats).toEqual({ wrongAttempts: 3, hintsUsed: 2, activeTimeMs: 7000 });
    expect(chapter.flags).toEqual({ biosSeen: true, hintLevels: { "hint-a": 2 } });
    expect(mockedPut).toHaveBeenCalledTimes(1);
    const call = mockedPut.mock.calls[0]!;
    expect(call[0]).toBe("p3");
    expect(call[1]).toBe("t3");
    expect(call[2].chapters["chapter-01"]?.stats.hintsUsed).toBe(2);
  });

  it("连续调用每次都 +1 并写入存档，不影响其他章节统计", async () => {
    setupStore();
    const base = useGameStore.getState().state!;
    useGameStore.setState({
      player: { playerId: "p3", token: "t3" },
      state: {
        ...base,
        chapters: {
          ...base.chapters,
          "chapter-02": {
            ...base.chapters["chapter-01"]!,
            flags: {},
            stats: { wrongAttempts: 0, hintsUsed: 5, activeTimeMs: 0 },
          },
        },
      },
    });

    expect(useGameStore.getState().recordHintUsed()).toBe(true);
    expect(useGameStore.getState().recordHintUsed()).toBe(true);
    expect(stats().hintsUsed).toBe(2);
    expect(useGameStore.getState().state!.chapters["chapter-02"]?.stats.hintsUsed).toBe(5);

    await useGameStore.getState().saveNow();
    const lastCall = mockedPut.mock.calls[mockedPut.mock.calls.length - 1]!;
    expect(lastCall[2].chapters["chapter-01"]?.stats.hintsUsed).toBe(2);
    expect(lastCall[2].chapters["chapter-02"]?.stats.hintsUsed).toBe(5);
  });

  it("无 state 返回 false，不写入也不保存", () => {
    useGameStore.setState({ state: null, player: { playerId: "p4", token: "t4" } });

    expect(useGameStore.getState().recordHintUsed()).toBe(false);
    expect(useGameStore.getState().state).toBeNull();
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it("无当前章节状态返回 false，不写入也不保存", () => {
    setupStore();
    const before = useGameStore.getState().state;
    useGameStore.setState({ chapterId: "chapter-99", player: { playerId: "p5", token: "t5" } });

    expect(useGameStore.getState().recordHintUsed()).toBe(false);
    expect(useGameStore.getState().state).toBe(before);
    expect(mockedPut).not.toHaveBeenCalled();
  });
});

describe("bootstrap 载入旧存档时规范化回写", () => {
  const mockedGetChapters = vi.mocked(getChapters);
  const mockedGetChapterContent = vi.mocked(getChapterContent);
  const mockedGetPlayerState = vi.mocked(getPlayerState);
  const mockedCreatePlayer = vi.mocked(createPlayer);

  const validState: PlayerState = {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-01": {
        unlockedAccounts: [],
        solvedPuzzles: ["pz-encrypted-memo"],
        currentAccountId: null,
        readEmails: ["mail-1"],
        flags: { biosSeen: true },
        notes: "我的推理",
        stats: { wrongAttempts: 2, hintsUsed: 1, activeTimeMs: 0 },
      },
    },
  };

  beforeEach(() => {
    mockedGetChapters.mockReset().mockResolvedValue({ chapters });
    mockedGetChapterContent.mockReset().mockResolvedValue(content);
    mockedCreatePlayer.mockReset().mockResolvedValue({ playerId: "p1", token: "t1" });
    mockedGetPlayerState.mockReset();
    mockedPut.mockReset().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    useGameStore.setState({ player: null, state: null, phase: "loading" });
  });

  it("旧存档缺 stats：载入后立即 PUT，payload 补上 stats:{0,0}", async () => {
    const legacyState = {
      ...validState,
      chapters: {
        "chapter-01": {
          unlockedAccounts: [],
          solvedPuzzles: ["pz-encrypted-memo"],
          currentAccountId: null,
          readEmails: ["mail-1"],
          flags: { biosSeen: true },
          notes: "我的推理",
        },
      },
    } as unknown as PlayerState;
    mockedGetPlayerState.mockResolvedValue({ state: legacyState, updatedAt: "2026-01-01T00:00:00.000Z" });

    await useGameStore.getState().bootstrap();

    expect(stats()).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
    expect(mockedPut).toHaveBeenCalledTimes(1);
    const [playerId, token, payload] = mockedPut.mock.calls[0]!;
    expect(playerId).toBe("p1");
    expect(token).toBe("t1");
    expect(payload.chapters["chapter-01"]?.stats).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
    expect(payload.chapters["chapter-01"]?.notes).toBe("我的推理");
  });

  it("已有合法 stats 且规范化无变化：载入不产生多余保存", async () => {
    mockedGetPlayerState.mockResolvedValue({
      state: structuredClone(validState),
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    await useGameStore.getState().bootstrap();

    expect(stats()).toEqual({ wrongAttempts: 2, hintsUsed: 1, activeTimeMs: 0 });
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it("新玩家初始 state 仍然立即保存，且含默认 stats", async () => {
    mockedGetPlayerState.mockResolvedValue({ state: null, updatedAt: "2026-01-01T00:00:00.000Z" });

    await useGameStore.getState().bootstrap();

    expect(mockedPut).toHaveBeenCalledTimes(1);
    const [, , payload] = mockedPut.mock.calls[0]!;
    expect(payload.chapters["chapter-01"]?.stats).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
  });
});
