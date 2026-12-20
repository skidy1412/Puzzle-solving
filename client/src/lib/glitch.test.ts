import { describe, expect, it } from "vitest";
import type { ChapterContent, GlitchConfig } from "../api/types";
import {
  GLITCH_NOISE_MS,
  findPendingGlitch,
  getGlitchTimeline,
  glitchCompletionFlags,
  glitchLineRevealSchedule,
  shouldTriggerGlitch,
} from "./glitch";

const glitch: GlitchConfig = {
  triggerPuzzleId: "pz-fake",
  delayMs: 1000,
  flag: "fakeGlitched",
  toScene: "scene-b",
  lines: ["LINE ONE", "LINE TWO"],
  durationMs: 2600,
};

const fakeContent: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-fake",
  title: "单元测试",
  boot: { lines: [] },
  accounts: [],
  files: [
    {
      id: "sheet-1",
      accountId: "u1",
      parentId: null,
      type: "worksheet",
      name: "表格.xls",
      content: "table",
      worksheet: { puzzleId: "pz-fake", solvedFlag: "fakeSolved", glitchTrigger: true },
    },
  ],
  puzzles: [],
  database: { name: "unit_db", databases: ["unit_db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  glitch,
};

describe("故障转场纯逻辑（M2 8.3.3）", () => {
  it("一次性触发：已触发/已在目标场景/on2026 为真都不再触发", () => {
    expect(shouldTriggerGlitch(glitch, {})).toBe(true);
    expect(shouldTriggerGlitch(glitch, { activeScene: "scene-a" })).toBe(true);
    expect(shouldTriggerGlitch(glitch, { fakeGlitched: true })).toBe(false);
    expect(shouldTriggerGlitch(glitch, { on2026: true })).toBe(false);
    expect(shouldTriggerGlitch(glitch, { activeScene: "scene-b" })).toBe(false);
    expect(shouldTriggerGlitch(null, {})).toBe(false);
  });

  it("结束时写入的 flags：trigger flag + on2026 + activeScene", () => {
    expect(glitchCompletionFlags(glitch)).toEqual({
      fakeGlitched: true,
      on2026: true,
      activeScene: "scene-b",
    });
    expect(glitchCompletionFlags({ toScene: "scene-b" })).toEqual({ on2026: true, activeScene: "scene-b" });
  });

  it("时间轴与逐行显示安排", () => {
    expect(getGlitchTimeline(glitch)).toEqual({ noiseMs: GLITCH_NOISE_MS, screenMs: 2600, totalMs: 3600 });
    expect(getGlitchTimeline({ durationMs: 800 }).totalMs).toBe(GLITCH_NOISE_MS + 800);
    expect(getGlitchTimeline({}).screenMs).toBe(2600);
    expect(glitchLineRevealSchedule(0, 2600)).toEqual([]);
    const schedule = glitchLineRevealSchedule(4, 2600);
    expect(schedule).toHaveLength(4);
    expect(schedule[0]).toBeGreaterThan(0);
    expect(schedule[schedule.length - 1]).toBeLessThan(2600);
    expect(schedule).toEqual([...schedule].sort((a, b) => a - b));
  });

  it("刷新恢复：表格已解出且故障未完成时返回待播放配置；已完成/未解开返回 null", () => {
    expect(findPendingGlitch(fakeContent, {})).toBeNull();
    expect(findPendingGlitch(fakeContent, { fakeSolved: true })).toBe(glitch);
    expect(findPendingGlitch(fakeContent, {}, ["pz-fake"])).toBe(glitch);
    expect(findPendingGlitch(fakeContent, { fakeSolved: true, fakeGlitched: true })).toBeNull();
    expect(findPendingGlitch(fakeContent, { fakeSolved: true, on2026: true })).toBeNull();
    expect(findPendingGlitch(fakeContent, { fakeSolved: true, activeScene: "scene-b" })).toBeNull();
    expect(findPendingGlitch(null, { fakeSolved: true })).toBeNull();
  });
});
