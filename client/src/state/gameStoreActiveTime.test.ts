import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, ChapterSummary, PlayerState } from "../api/types";
import { getChapterContent, putPlayerState } from "../api/client";
import { useGameStore } from "./gameStore";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    putPlayerState: vi.fn(),
    getChapterContent: vi.fn(),
  };
});

const mockedPut = vi.mocked(putPlayerState);
const mockedGetContent = vi.mocked(getChapterContent);

const chapters: ChapterSummary[] = [
  { id: "chapter-01", title: "第一章", description: "", order: 1 },
  { id: "chapter-02", title: "第二章", description: "", order: 2 },
];

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-01",
  title: "第一章",
  boot: { lines: [] },
  accounts: [],
  files: [],
  puzzles: [],
  database: { name: "demo_db", databases: ["demo_db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
};

function makeState(): PlayerState {
  return {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-01": {
        unlockedAccounts: [],
        solvedPuzzles: [],
        currentAccountId: null,
        readEmails: [],
        flags: {},
        notes: "",
        stats: { wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 1000 },
      },
      "chapter-02": {
        unlockedAccounts: [],
        solvedPuzzles: [],
        currentAccountId: null,
        readEmails: [],
        flags: {},
        notes: "",
        stats: { wrongAttempts: 1, hintsUsed: 2, activeTimeMs: 2000 },
      },
    },
  };
}

function totalOf(chapterId: string): number | undefined {
  return useGameStore.getState().state?.chapters[chapterId]?.stats.activeTimeMs;
}

beforeEach(async () => {
  mockedPut.mockReset().mockResolvedValue({ updatedAt: "2026-12-20T00:00:00.000Z" });
  mockedGetContent.mockReset().mockImplementation(async (chapterId: string) => ({
    ...content,
    id: chapterId,
    title: chapterId === "chapter-02" ? "第二章" : "第一章",
  }));
  useGameStore.setState({
    chapters,
    content,
    state: makeState(),
    chapterId: "chapter-01",
    player: { playerId: "p1", token: "t1" },
    phase: "desktop",
    errorMessage: null,
    saveStatus: "idle",
  });
  await useGameStore.getState().saveNow();
  mockedPut.mockClear();
});

describe("addActiveTime（契约 9.2）", () => {
  it("默认只累加到当前章节的 stats.activeTimeMs，不改动其他章节与其他统计", () => {
    useGameStore.getState().addActiveTime(500);
    useGameStore.getState().addActiveTime(250.9);

    expect(totalOf("chapter-01")).toBe(1000 + 500 + 250);
    expect(useGameStore.getState().state?.chapters["chapter-01"]?.stats).toEqual({
      wrongAttempts: 0,
      hintsUsed: 0,
      activeTimeMs: 1750,
    });
    expect(useGameStore.getState().state?.chapters["chapter-02"]?.stats).toEqual({
      wrongAttempts: 1,
      hintsUsed: 2,
      activeTimeMs: 2000,
    });
  });

  it("不触发每 tick 的 PUT（仅内存累计）", () => {
    useGameStore.getState().addActiveTime(500);
    useGameStore.getState().addActiveTime(500);
    expect(mockedPut).not.toHaveBeenCalled();
  });

  it("可显式指定目标章节（切章归属）：只写目标章节，当前 chapterId 不变", () => {
    useGameStore.getState().addActiveTime(300, "chapter-02");
    expect(totalOf("chapter-01")).toBe(1000);
    expect(totalOf("chapter-02")).toBe(2300);
    expect(useGameStore.getState().chapterId).toBe("chapter-01");
  });

  it("切换章节后继续计入新的当前章", async () => {
    useGameStore.getState().addActiveTime(100);
    expect(await useGameStore.getState().switchChapter("chapter-02")).toBe(true);
    mockedPut.mockClear();
    useGameStore.getState().addActiveTime(400);
    expect(totalOf("chapter-01")).toBe(1100);
    expect(totalOf("chapter-02")).toBe(2400);
  });

  it("忽略非法/非正数/不存在的章节", () => {
    const before = structuredClone(useGameStore.getState().state);
    useGameStore.getState().addActiveTime(0);
    useGameStore.getState().addActiveTime(-100);
    useGameStore.getState().addActiveTime(Number.NaN);
    useGameStore.getState().addActiveTime(Number.POSITIVE_INFINITY);
    useGameStore.getState().addActiveTime(100, "chapter-99");
    expect(useGameStore.getState().state).toEqual(before);
  });

  it("旧存档 stats 缺 activeTimeMs 时从 0 开始累计", () => {
    const state = makeState();
    state.chapters["chapter-01"]!.stats = { wrongAttempts: 0, hintsUsed: 0 };
    useGameStore.setState({ state });
    useGameStore.getState().addActiveTime(750);
    expect(totalOf("chapter-01")).toBe(750);
  });

  it("saveNow 时把当前 activeTimeMs 随存档 PUT 落库", async () => {
    useGameStore.getState().addActiveTime(12_345);
    await useGameStore.getState().saveNow();
    expect(mockedPut).toHaveBeenCalledTimes(1);
    const [, , payload] = mockedPut.mock.calls[0]!;
    expect(payload.chapters["chapter-01"]?.stats.activeTimeMs).toBe(13_345);
  });
});

describe("重置清零活跃用时", () => {
  it("resetCurrentChapter 仅清零当前章 activeTimeMs，其他章节保留", () => {
    useGameStore.getState().resetCurrentChapter();
    const state = useGameStore.getState().state;
    expect(state?.chapters["chapter-01"]?.stats).toEqual({
      wrongAttempts: 0,
      hintsUsed: 0,
      activeTimeMs: 0,
    });
    expect(state?.chapters["chapter-02"]?.stats.activeTimeMs).toBe(2000);
  });

  it("resetAllProgress 清零全部章节（仅保留第一章初始 state，activeTimeMs=0）", async () => {
    const ok = await useGameStore.getState().resetAllProgress();
    expect(ok).toBe(true);
    const state = useGameStore.getState().state;
    expect(Object.keys(state?.chapters ?? {})).toEqual(["chapter-01"]);
    expect(state?.chapters["chapter-01"]?.stats).toEqual({
      wrongAttempts: 0,
      hintsUsed: 0,
      activeTimeMs: 0,
    });
  });
});
