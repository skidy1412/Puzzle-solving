import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Account, ChapterContent, ChapterStats, ChapterSummary, PlayerState } from "../api/types";
import { putPlayerState, validatePuzzle } from "../api/client";
import { useGameStore } from "./gameStore";
import { normalizeState } from "./initState";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, validatePuzzle: vi.fn(), putPlayerState: vi.fn() };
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

beforeEach(() => {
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

  it("重置进度清空 solvedPuzzles", async () => {
    await useGameStore.getState().validate("pz-mysql-login", "root:pass");
    expect(solvedPuzzles()).toEqual(["pz-mysql-login"]);

    useGameStore.getState().resetProgress();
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
    useGameStore.getState().resetProgress();
    expect(stats()).toEqual({ wrongAttempts: 0, hintsUsed: 0 });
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

  it("重置进度后 hintsUsed 与 hintLevels 归零", () => {
    useGameStore.getState().revealHint("hint-a", 2);
    expect(stats().hintsUsed).toBe(1);
    useGameStore.getState().resetProgress();
    expect(stats()).toEqual({ wrongAttempts: 0, hintsUsed: 0 });
    expect(hintLevels()).toEqual({});
  });
});
