import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, ChapterState, ChapterSummary, PlayerState } from "../api/types";
import { getChapterContent, putPlayerState } from "../api/client";
import { createActiveTimeTracker, isGamePhase, type ActiveTimeTrackerSnapshot } from "../lib/activeTimeTracker";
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

function makeContent(id: string): ChapterContent {
  return {
    schemaVersion: 1,
    id,
    title: id,
    boot: { lines: [] },
    accounts: [],
    files: [],
    puzzles: [],
    database: { name: "demo_db", databases: ["demo_db"], tables: [] },
    emails: [],
    websites: [],
    hints: [],
  };
}

function makeChapter(activeTimeMs: number): ChapterState {
  return {
    unlockedAccounts: [],
    solvedPuzzles: [],
    currentAccountId: null,
    readEmails: [],
    flags: {},
    notes: "",
    stats: { wrongAttempts: 0, hintsUsed: 0, activeTimeMs },
  };
}

function makeState(chapterId: string, activeTimes: Record<string, number>): PlayerState {
  const chapterStates: Record<string, ChapterState> = {};
  for (const [id, ms] of Object.entries(activeTimes)) {
    chapterStates[id] = makeChapter(ms);
  }
  return {
    schemaVersion: 1,
    currentChapterId: chapterId,
    settings: { volume: 0.5, muted: false },
    chapters: chapterStates,
  };
}

function setupStore(chapterId: string, activeTimes: Record<string, number>): void {
  const content = makeContent(chapterId);
  const state = makeState(chapterId, activeTimes);
  mockedPut.mockReset().mockResolvedValue({ updatedAt: "2026-12-20T00:00:00.000Z" });
  mockedGetContent.mockReset().mockImplementation(async (id: string) => makeContent(id));
  useGameStore.setState({
    chapters,
    content,
    state,
    chapterId,
    player: { playerId: "p1", token: "t1" },
    phase: "desktop",
    errorMessage: null,
    saveStatus: "idle",
    activeTimeResetSeq: 0,
  });
}

/** 与 useActiveTimeTracker 相同的接线：真实 store + 真实订阅 + 可控时钟。 */
function startTracker(clock: { now: number }): { tracker: ReturnType<typeof createActiveTimeTracker>; stop: () => void } {
  const tracker = createActiveTimeTracker({
    now: () => clock.now,
    getSnapshot: (): ActiveTimeTrackerSnapshot => {
      const game = useGameStore.getState();
      return {
        phase: game.phase,
        chapterId: game.chapterId,
        resetSeq: game.activeTimeResetSeq,
        canAddToChapter: (chapterId) => Boolean(game.state?.chapters[chapterId]),
        canSave: Boolean(game.player && game.state && isGamePhase(game.phase)),
        addActiveTime: game.addActiveTime,
        saveNow: () => {
          void game.saveNow();
        },
      };
    },
    computeActive: (phase) => isGamePhase(phase),
  });
  const stop = useGameStore.subscribe((state, prevState) => {
    tracker.handleStoreChange(
      { phase: state.phase, chapterId: state.chapterId, resetSeq: state.activeTimeResetSeq },
      { phase: prevState.phase, chapterId: prevState.chapterId, resetSeq: prevState.activeTimeResetSeq },
    );
  });
  return { tracker, stop };
}

function activeTimeOf(chapterId: string): number | undefined {
  return useGameStore.getState().state?.chapters[chapterId]?.stats.activeTimeMs;
}

beforeEach(() => {
  mockedPut.mockReset();
  mockedGetContent.mockReset();
});

describe("BUG-306-03：重置章节后 activeTimeMs 不残留重置前时间", () => {
  it("resetCurrentChapter：重置前流逝但未结算的时间不写入新章节，activeTimeMs 精确为 0", async () => {
    setupStore("chapter-01", { "chapter-01": 1000 });
    const clock = { now: 1_000_000 };
    const { tracker, stop } = startTracker(clock);
    try {
      // 已结算一段（写入内存 1000+4000=5000，pending=4000 未保存）
      clock.now += 4000;
      tracker.accrue();
      expect(activeTimeOf("chapter-01")).toBe(5000);
      mockedPut.mockClear();

      // 重置前又流逝 3000ms（尚未结算），此时重置
      clock.now += 3000;
      useGameStore.getState().resetCurrentChapter();
      expect(activeTimeOf("chapter-01")).toBe(0);

      // 重置动作保存的新存档中 activeTimeMs 必须为 0
      await new Promise((resolve) => setTimeout(resolve, 0));
      const lastPayload = mockedPut.mock.calls.at(-1)?.[2];
      expect(lastPayload?.chapters["chapter-01"]?.stats.activeTimeMs).toBe(0);

      // 重置后的时间才正常计入新章节
      clock.now += 700;
      tracker.accrue();
      expect(activeTimeOf("chapter-01")).toBe(700);
    } finally {
      stop();
    }
  });

  it("resetAllProgress（当前在第一章）：保留第一章初始 state，activeTimeMs 精确为 0", async () => {
    setupStore("chapter-01", { "chapter-01": 1000, "chapter-02": 2000 });
    const clock = { now: 2_000_000 };
    const { tracker, stop } = startTracker(clock);
    try {
      clock.now += 2500;
      tracker.accrue();
      expect(activeTimeOf("chapter-01")).toBe(3500);

      clock.now += 1200;
      const ok = await useGameStore.getState().resetAllProgress();
      expect(ok).toBe(true);
      const state = useGameStore.getState().state;
      expect(Object.keys(state?.chapters ?? {})).toEqual(["chapter-01"]);
      expect(state?.chapters["chapter-01"]?.stats.activeTimeMs).toBe(0);
      const lastPayload = mockedPut.mock.calls.at(-1)?.[2];
      expect(lastPayload?.chapters["chapter-01"]?.stats.activeTimeMs).toBe(0);
    } finally {
      stop();
    }
  });

  it("resetAllProgress（当前在第二章）：切换回第一章后新存档 activeTimeMs 精确为 0", async () => {
    setupStore("chapter-02", { "chapter-01": 1000, "chapter-02": 2000 });
    const clock = { now: 3_000_000 };
    const { tracker, stop } = startTracker(clock);
    try {
      clock.now += 3000;
      tracker.accrue();
      expect(activeTimeOf("chapter-02")).toBe(5000);

      // 重置前未结算的 2000ms 不得带入第一章
      clock.now += 2000;
      const ok = await useGameStore.getState().resetAllProgress();
      expect(ok).toBe(true);
      const state = useGameStore.getState().state;
      expect(Object.keys(state?.chapters ?? {})).toEqual(["chapter-01"]);
      expect(state?.chapters["chapter-01"]?.stats.activeTimeMs).toBe(0);
      expect(mockedGetContent).toHaveBeenCalledWith("chapter-01");
      const lastPayload = mockedPut.mock.calls.at(-1)?.[2];
      expect(lastPayload?.chapters["chapter-01"]?.stats.activeTimeMs).toBe(0);

      // 重置后的时间计入新章节
      clock.now += 900;
      tracker.accrue();
      expect(activeTimeOf("chapter-01")).toBe(900);
    } finally {
      stop();
    }
  });

  it("switchChapter 不丢旧章时长：切章前时间归属旧章，切章后计入新章", async () => {
    setupStore("chapter-01", { "chapter-01": 1000, "chapter-02": 2000 });
    const clock = { now: 4_000_000 };
    const { tracker, stop } = startTracker(clock);
    try {
      clock.now += 2000;
      const ok = await useGameStore.getState().switchChapter("chapter-02");
      expect(ok).toBe(true);
      expect(useGameStore.getState().chapterId).toBe("chapter-02");
      // 切章前 2000ms 仍计入旧章节
      expect(activeTimeOf("chapter-01")).toBe(3000);
      expect(activeTimeOf("chapter-02")).toBe(2000);

      // 切章后的时间计入新章节
      clock.now += 500;
      tracker.accrue();
      expect(activeTimeOf("chapter-01")).toBe(3000);
      expect(activeTimeOf("chapter-02")).toBe(2500);
    } finally {
      stop();
    }
  });

  it("正常 tick 与隐藏 flush 行为不变：累计并按需保存", async () => {
    setupStore("chapter-01", { "chapter-01": 1000 });
    const clock = { now: 5_000_000 };
    const { tracker, stop } = startTracker(clock);
    try {
      clock.now += 1000;
      tracker.accrue();
      expect(activeTimeOf("chapter-01")).toBe(2000);
      expect(mockedPut).not.toHaveBeenCalled();

      clock.now += 2000;
      tracker.accrue({ save: true });
      expect(activeTimeOf("chapter-01")).toBe(4000);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(mockedPut).toHaveBeenCalledTimes(1);
      expect(mockedPut.mock.calls[0]?.[2].chapters["chapter-01"]?.stats.activeTimeMs).toBe(4000);
    } finally {
      stop();
    }
  });
});
