import { describe, expect, it } from "vitest";
import type { AgentProgress } from "./types";
import { evaluateProactive } from "./proactive";
import {
  getAgentSessionGeneration,
  getAgentSessionTracker,
  noteAgentActivity,
  resetAgentSession,
  setAgentSessionTracker,
} from "./session";

function makeProgress(patch: Partial<AgentProgress> = {}): AgentProgress {
  return {
    chapterId: "chapter-01",
    currentAccountId: "guest",
    unlockedAccounts: ["guest"],
    solvedPuzzles: [],
    readEmails: [],
    flags: {},
    hintLevels: {},
    wrongAttempts: 0,
    hintsUsed: 0,
    ...patch,
  };
}

describe("agent 会话级 tracker（resetAllProgress 重置）", () => {
  it("只点过提示（无事件）后 resetAgentSession：重新进入桌面必有一次问候", () => {
    resetAgentSession();
    const hinted = makeProgress({
      flags: { hintLevels: { "hint-owner-password": 1 } },
      hintLevels: { "hint-owner-password": 1 },
      hintsUsed: 1,
    });
    const first = evaluateProactive(hinted, getAgentSessionTracker(), { now: 1_000 });
    expect(first.messages.map((m) => m.kind)).toEqual(["greeting"]);
    setAgentSessionTracker(first.tracker);

    // 同一会话内不再重复问候
    const again = evaluateProactive(hinted, getAgentSessionTracker(), { now: 2_000 });
    expect(again.messages).toEqual([]);
    setAgentSessionTracker(again.tracker);

    // 重置进度 → 重置会话 tracker 与代号
    const genBefore = getAgentSessionGeneration();
    resetAgentSession();
    expect(getAgentSessionGeneration()).toBe(genBefore + 1);
    expect(getAgentSessionTracker().initialized).toBe(false);

    // 重新进入桌面（重置后的初始进度）→ 必定问候一次
    const fresh = evaluateProactive(makeProgress(), getAgentSessionTracker(), { now: 3_000 });
    expect(fresh.messages.map((m) => m.kind)).toEqual(["greeting"]);
  });

  it("从未留下任何进度痕迹时重置：重新进入桌面仍会问候", () => {
    resetAgentSession();
    const first = evaluateProactive(makeProgress(), getAgentSessionTracker(), { now: 1_000 });
    expect(first.messages.map((m) => m.kind)).toEqual(["greeting"]);
    setAgentSessionTracker(first.tracker);

    resetAgentSession();
    const afterReset = evaluateProactive(makeProgress(), getAgentSessionTracker(), { now: 2_000 });
    expect(afterReset.messages.map((m) => m.kind)).toEqual(["greeting"]);
  });

  it("noteAgentActivity 只刷新活动时间，不清除已问候记录", () => {
    resetAgentSession();
    const first = evaluateProactive(makeProgress(), getAgentSessionTracker(), { now: 1_000 });
    setAgentSessionTracker(first.tracker);

    noteAgentActivity(5_000);
    const tracker = getAgentSessionTracker();
    expect(tracker.initialized).toBe(true);
    expect(tracker.seenKeys).toContain("greet:desktop");
    expect(tracker.lastActivityAt).toBe(5_000);

    const again = evaluateProactive(makeProgress(), tracker, { now: 6_000 });
    expect(again.messages).toEqual([]);
  });
});
