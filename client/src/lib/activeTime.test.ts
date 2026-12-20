import { describe, expect, it } from "vitest";
import type { ChapterState, PlayerState } from "../api/types";
import {
  computeTotalTimeMs,
  formatDuration,
  getChapterActiveTimeMs,
  isActiveNow,
} from "./activeTime";

describe("isActiveNow", () => {
  it("仅当页面可见且窗口聚焦时为活跃", () => {
    expect(isActiveNow("visible", true)).toBe(true);
    expect(isActiveNow("hidden", true)).toBe(false);
    expect(isActiveNow("visible", false)).toBe(false);
    expect(isActiveNow("hidden", false)).toBe(false);
    expect(isActiveNow("prerender", true)).toBe(false);
  });
});

describe("formatDuration", () => {
  it("不足 1 小时显示 mm:ss", () => {
    expect(formatDuration(0)).toBe("00:00");
    expect(formatDuration(999)).toBe("00:00");
    expect(formatDuration(1000)).toBe("00:01");
    expect(formatDuration(59_999)).toBe("00:59");
    expect(formatDuration(60_000)).toBe("01:00");
    expect(formatDuration(20 * 60 * 1000)).toBe("20:00");
    expect(formatDuration(3_599_000)).toBe("59:59");
  });

  it("≥1 小时显示 hh:mm:ss", () => {
    expect(formatDuration(3_600_000)).toBe("01:00:00");
    expect(formatDuration(3_661_000)).toBe("01:01:01");
    expect(formatDuration(45 * 60 * 1000 + 5_000)).toBe("45:05");
    expect(formatDuration(100 * 60 * 60 * 1000)).toBe("100:00:00");
  });

  it("负数/NaN/Infinity 安全按 00:00", () => {
    expect(formatDuration(-5000)).toBe("00:00");
    expect(formatDuration(Number.NaN)).toBe("00:00");
    expect(formatDuration(Number.POSITIVE_INFINITY)).toBe("00:00");
  });
});

function makeChapter(stats?: Partial<ChapterState["stats"]>): ChapterState {
  return {
    unlockedAccounts: [],
    solvedPuzzles: [],
    currentAccountId: null,
    readEmails: [],
    flags: {},
    notes: "",
    stats: { wrongAttempts: 0, hintsUsed: 0, ...stats },
  };
}

function makeState(chapters: Record<string, ChapterState>): PlayerState {
  return {
    schemaVersion: 1,
    currentChapterId: Object.keys(chapters)[0] ?? "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters,
  };
}

describe("computeTotalTimeMs", () => {
  it("总用时 = state 中所有章节 activeTimeMs 之和", () => {
    const state = makeState({
      "chapter-01": makeChapter({ activeTimeMs: 60_000 }),
      "chapter-02": makeChapter({ activeTimeMs: 90_500 }),
    });
    expect(computeTotalTimeMs(state)).toBe(150_500);
  });

  it("旧存档缺 stats/activeTimeMs、脏数据、负数按 0；只统计 state 中存在的章节", () => {
    expect(computeTotalTimeMs(null)).toBe(0);
    expect(computeTotalTimeMs(undefined)).toBe(0);
    const legacy = makeState({
      "chapter-01": {
        unlockedAccounts: [],
        solvedPuzzles: [],
        currentAccountId: null,
        readEmails: [],
        flags: {},
        notes: "",
        stats: { wrongAttempts: 1, hintsUsed: 1 },
      },
      "chapter-02": makeChapter({ activeTimeMs: -500 }),
      "chapter-03": makeChapter({ activeTimeMs: Number.NaN }),
    });
    expect(computeTotalTimeMs(legacy)).toBe(0);
    expect(getChapterActiveTimeMs(legacy.chapters["chapter-01"])).toBe(0);
  });
});

describe("getChapterActiveTimeMs", () => {
  it("读取合法值，缺失/负数/非数字返回 0", () => {
    expect(getChapterActiveTimeMs(makeChapter({ activeTimeMs: 1234.9 }))).toBe(1234);
    expect(getChapterActiveTimeMs(makeChapter())).toBe(0);
    expect(getChapterActiveTimeMs(makeChapter({ activeTimeMs: -1 }))).toBe(0);
    expect(getChapterActiveTimeMs(null)).toBe(0);
  });
});
