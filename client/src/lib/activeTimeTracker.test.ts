import { describe, expect, it } from "vitest";
import { createActiveTimeTracker, isGamePhase } from "./activeTimeTracker";

interface FakeHarness {
  clock: { now: number };
  store: {
    phase: string;
    chapterId: string;
    resetSeq: number;
    chapters: Record<string, number>;
    canSave: boolean;
    active: boolean;
    saves: number;
  };
  tracker: ReturnType<typeof createActiveTimeTracker>;
}

function createHarness(overrides: Partial<FakeHarness["store"]> = {}): FakeHarness {
  const clock = { now: 10_000 };
  const store: FakeHarness["store"] = {
    phase: "desktop",
    chapterId: "chapter-01",
    resetSeq: 0,
    chapters: { "chapter-01": 0, "chapter-02": 0 },
    canSave: true,
    active: true,
    saves: 0,
    ...overrides,
  };
  const tracker = createActiveTimeTracker({
    now: () => clock.now,
    saveIntervalMs: 2000,
    getSnapshot: () => ({
      phase: store.phase,
      chapterId: store.chapterId,
      resetSeq: store.resetSeq,
      canAddToChapter: (chapterId) => chapterId in store.chapters,
      canSave: store.canSave,
      addActiveTime: (ms, chapterId) => {
        store.chapters[chapterId] = (store.chapters[chapterId] ?? 0) + ms;
      },
      saveNow: () => {
        store.saves += 1;
      },
    }),
    computeActive: (phase) => store.active && isGamePhase(phase),
  });
  return { clock, store, tracker };
}

describe("活跃计时控制器（BUG-306-03 抽出的可注入逻辑）", () => {
  it("正常 tick 累加到所属章节；达到保存间隔才 flush，显式 save 强制 flush", () => {
    const { clock, store, tracker } = createHarness();
    clock.now += 1000;
    tracker.accrue();
    expect(store.chapters["chapter-01"]).toBe(1000);
    expect(store.saves).toBe(0);

    clock.now += 1000;
    tracker.accrue();
    expect(store.chapters["chapter-01"]).toBe(2000);
    expect(store.saves).toBe(1);

    clock.now += 500;
    tracker.accrue({ save: true });
    expect(store.chapters["chapter-01"]).toBe(2500);
    expect(store.saves).toBe(2);
  });

  it("离开游戏阶段（如 desktop → auth）先结算旧章节并 flush，之后不再累计", () => {
    const { clock, store, tracker } = createHarness();
    clock.now += 300;
    store.phase = "auth";
    store.active = false;
    tracker.handleStoreChange(
      { phase: "auth", chapterId: "chapter-01", resetSeq: 0 },
      { phase: "desktop", chapterId: "chapter-01", resetSeq: 0 },
    );
    expect(store.chapters["chapter-01"]).toBe(300);
    expect(store.saves).toBe(1);

    clock.now += 5000;
    tracker.accrue();
    expect(store.chapters["chapter-01"]).toBe(300);
  });

  it("正常切章（resetSeq 不变）：切章前时间归属旧章节，切章后计入新章节", () => {
    const { clock, store, tracker } = createHarness();
    clock.now += 1500;
    store.phase = "boot";
    store.chapterId = "chapter-02";
    tracker.handleStoreChange(
      { phase: "boot", chapterId: "chapter-02", resetSeq: 0 },
      { phase: "desktop", chapterId: "chapter-01", resetSeq: 0 },
    );
    expect(store.chapters["chapter-01"]).toBe(1500);
    expect(store.chapters["chapter-02"]).toBe(0);

    clock.now += 800;
    tracker.accrue();
    expect(store.chapters["chapter-01"]).toBe(1500);
    expect(store.chapters["chapter-02"]).toBe(800);
  });

  it("切换章节/重置时未指定章节不存在则不写入", () => {
    const { clock, store, tracker } = createHarness({
      chapterId: "chapter-99",
      chapters: { "chapter-01": 0 },
    });
    clock.now += 1000;
    tracker.accrue();
    expect(store.chapters["chapter-01"]).toBe(0);
  });

  it("BUG-306-03：检测到重置代次变化时丢弃重置前未结算时间与 pending，不触发 flush", () => {
    const { clock, store, tracker } = createHarness();
    clock.now += 1500;
    tracker.accrue();
    expect(store.chapters["chapter-01"]).toBe(1500);
    expect(store.saves).toBe(0); // pending=1500 < 2000

    // 重置：新章节 activeTimeMs 清零，代次 +1，phase 变为 boot（仍属游戏阶段）
    store.resetSeq = 1;
    store.phase = "boot";
    store.chapters["chapter-01"] = 0;
    clock.now += 900;
    tracker.handleStoreChange(
      { phase: "boot", chapterId: "chapter-01", resetSeq: 1 },
      { phase: "desktop", chapterId: "chapter-01", resetSeq: 0 },
    );
    expect(store.chapters["chapter-01"]).toBe(0);
    expect(store.saves).toBe(0);

    // 重置后的时间才计入新章节
    clock.now += 400;
    tracker.accrue();
    expect(store.chapters["chapter-01"]).toBe(400);
  });

  it("resetCurrentChapter 同步重置（同章）与 resetAllProgress（跨章）都丢弃旧时间", () => {
    const { clock, store, tracker } = createHarness({
      chapterId: "chapter-02",
      chapters: { "chapter-01": 0, "chapter-02": 0 },
    });
    clock.now += 3000;
    tracker.accrue();
    expect(store.chapters["chapter-02"]).toBe(3000);

    // 跨章重置：chapter-02 → chapter-01，旧章被移除、代次 +1
    store.resetSeq = 1;
    store.chapterId = "chapter-01";
    store.phase = "boot";
    store.chapters = { "chapter-01": 0 };
    clock.now += 700;
    tracker.handleStoreChange(
      { phase: "boot", chapterId: "chapter-01", resetSeq: 1 },
      { phase: "desktop", chapterId: "chapter-02", resetSeq: 0 },
    );
    expect(store.chapters["chapter-01"]).toBe(0);
    expect(store.chapters["chapter-02"]).toBeUndefined();

    clock.now += 250;
    tracker.accrue();
    expect(store.chapters["chapter-01"]).toBe(250);
  });

  it("非游戏阶段不累计；canSave 为 false 时 flush 不保存", () => {
    const { clock, store, tracker } = createHarness({ phase: "loading", active: true });
    clock.now += 1000;
    tracker.accrue();
    expect(store.chapters["chapter-01"]).toBe(0);

    store.phase = "desktop";
    tracker.handleStoreChange(
      { phase: "desktop", chapterId: "chapter-01", resetSeq: 0 },
      { phase: "loading", chapterId: "chapter-01", resetSeq: 0 },
    );
    store.canSave = false;
    clock.now += 500;
    tracker.accrue({ save: true });
    expect(store.chapters["chapter-01"]).toBe(500);
    expect(store.saves).toBe(0);
  });

  it("无相关变化的 store 通知不结算", () => {
    const { clock, store, tracker } = createHarness();
    clock.now += 500;
    tracker.handleStoreChange(
      { phase: "desktop", chapterId: "chapter-01", resetSeq: 0 },
      { phase: "desktop", chapterId: "chapter-01", resetSeq: 0 },
    );
    expect(store.chapters["chapter-01"]).toBe(0);
  });
});
