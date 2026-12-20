import { beforeEach, describe, expect, it } from "vitest";
import type { CleanupConfig } from "../api/types";
import { IDLE_CLEANUP } from "../lib/cleanup";
import { useCleanupStore } from "./cleanupStore";

const config: CleanupConfig = {
  triggerFlag: "seen",
  flag: "rescued",
  requiredFileIds: ["a", "b"],
  targetIconId: "floppy-a",
  durationSec: 30,
  stopPercent: 87,
  wrongOnTimeout: 1,
};

beforeEach(() => {
  useCleanupStore.getState().reset();
});

describe("cleanupStore（单实例清理状态机）", () => {
  it("startRound 开启新一轮；collect 收集并在全部收集后进入 success", () => {
    useCleanupStore.getState().startRound(1000);
    expect(useCleanupStore.getState().round).toEqual({ phase: "running", startedAt: 1000, collected: [] });

    const first = useCleanupStore.getState().collect(config, "a");
    expect(first.phase).toBe("running");
    expect(useCleanupStore.getState().round.collected).toEqual(["a"]);

    // 无关文件不改变状态
    expect(useCleanupStore.getState().collect(config, "zzz")).toBe(first);

    const second = useCleanupStore.getState().collect(config, "b");
    expect(second.phase).toBe("success");
    expect(useCleanupStore.getState().round.collected).toEqual(["a", "b"]);
  });

  it("markTimeout 仅 running 生效；retry 清空收集并重置计时（可无限重试）", () => {
    useCleanupStore.getState().startRound(1000);
    useCleanupStore.getState().collect(config, "a");
    useCleanupStore.getState().markTimeout();
    expect(useCleanupStore.getState().round.phase).toBe("timeout");
    expect(useCleanupStore.getState().round.collected).toEqual(["a"]);

    useCleanupStore.getState().retry(50_000);
    expect(useCleanupStore.getState().round).toEqual({ phase: "running", startedAt: 50_000, collected: [] });

    // timeout 后再调 markTimeout 不会重复迁移
    useCleanupStore.getState().markTimeout();
    const timedOut = useCleanupStore.getState().round;
    useCleanupStore.getState().markTimeout();
    expect(useCleanupStore.getState().round).toBe(timedOut);
  });

  it("reset 回到 idle（已成功/已取消后不再收集）", () => {
    useCleanupStore.getState().startRound(1000);
    useCleanupStore.getState().reset();
    expect(useCleanupStore.getState().round).toEqual(IDLE_CLEANUP);
    expect(useCleanupStore.getState().collect(config, "a").phase).toBe("idle");
  });
});
