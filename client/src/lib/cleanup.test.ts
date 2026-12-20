import { describe, expect, it } from "vitest";
import type { ChapterContent, CleanupConfig, Flags } from "../api/types";
import {
  CLEANUP_LINE_ROTATE_MS,
  IDLE_CLEANUP,
  buildCleanLogDisplayContent,
  canTriggerCleanup,
  cleanupDurationMs,
  cleanupElapsedMs,
  cleanupFailCount,
  cleanupProgressPercent,
  cleanupStopPercent,
  cleanupSuccessFlags,
  cleanupTimeoutFlags,
  cleanupWrongOnTimeout,
  collectCleanupFile,
  evaluateCleanupDrop,
  isCleanLogFile,
  isCleanupCollected,
  isCleanupSceneActive,
  isCleanupTimedOut,
  requiredCleanupFileIds,
  runningCleanupLine,
  startCleanupRound,
  timeoutCleanupRound,
} from "./cleanup";

const config: CleanupConfig = {
  triggerFlag: "fakeSeen",
  flag: "rescued",
  requiredFileIds: ["doc-a", "img-b"],
  targetIconId: "floppy-a",
  durationSec: 30,
  wrongOnTimeout: 1,
  title: "远程清理程序正在运行",
  runningLines: ["正在删除：甲", "正在删除：乙"],
  stopPercent: 87,
  successText: "已复制 2 个文件",
  stoppedText: "CONNECTION LOST",
  timeoutText: "清理未完成。再试一次。",
  retryLabel: "再试一次",
  failCleanLogLine: "[SYSTEM] 2001-01-01 00:00  RESCUE 未完成",
};

function contentWith(cleanup?: CleanupConfig): ChapterContent {
  return {
    schemaVersion: 1,
    id: "chapter-fake",
    title: "单元测试",
    boot: { lines: [] },
    accounts: [],
    files: [],
    puzzles: [],
    database: { name: "db", databases: [], tables: [] },
    emails: [],
    websites: [],
    hints: [],
    scenes: [
      { id: "past", label: "旧机", wallpaper: "pitch-old", icons: [], clock: { mode: "fixed", text: "2001-01-01 00:00" } },
      { id: "now", label: "新机", wallpaper: "terminal-2026", icons: [], clock: { mode: "real" } },
    ],
    glitch: { toScene: "now", flag: "glitched" },
    cleanup,
  };
}

describe("清理配置与触发条件", () => {
  const content = contentWith(config);

  it("时长/停止百分比/超时计错次数的解析与兜底", () => {
    expect(cleanupDurationMs(config)).toBe(30_000);
    expect(cleanupDurationMs({ ...config, durationSec: 0 })).toBe(30_000);
    expect(cleanupStopPercent(config)).toBe(87);
    expect(cleanupStopPercent({ ...config, stopPercent: 250 })).toBe(100);
    expect(cleanupStopPercent({ ...config, stopPercent: undefined })).toBe(100);
    expect(cleanupWrongOnTimeout(config)).toBe(1);
    expect(cleanupWrongOnTimeout({ ...config, wrongOnTimeout: 2 })).toBe(2);
    expect(cleanupWrongOnTimeout({ ...config, wrongOnTimeout: undefined })).toBe(1);
    expect(requiredCleanupFileIds(config)).toEqual(["doc-a", "img-b"]);
    expect(requiredCleanupFileIds({ ...config, requiredFileIds: ["x", "", "x", "y"] })).toEqual(["x", "y"]);
  });

  it("触发：triggerFlag 为 true、flag 未 true、不在 2026 场景、配置存在", () => {
    expect(canTriggerCleanup(contentWith(undefined), { fakeSeen: true })).toBe(false);
    expect(canTriggerCleanup(content, {})).toBe(false);
    expect(canTriggerCleanup(content, { fakeSeen: true })).toBe(true);
    expect(canTriggerCleanup(content, { fakeSeen: true, activeScene: "past" })).toBe(true);
    expect(canTriggerCleanup(content, { fakeSeen: true, rescued: true })).toBe(false);
    // 在 2026 场景不触发
    expect(canTriggerCleanup(content, { fakeSeen: true, activeScene: "now" })).toBe(false);
    // 已 on2026 但 activeScene 缺失（回退首场景）仍视为周工场景
    expect(canTriggerCleanup(content, { fakeSeen: true, on2026: true })).toBe(true);
  });

  it("isCleanupSceneActive：非 2026 场景为 true，2026 场景为 false", () => {
    expect(isCleanupSceneActive(content, { activeScene: "past" })).toBe(true);
    expect(isCleanupSceneActive(content, { activeScene: "now" })).toBe(false);
    expect(isCleanupSceneActive(null, {})).toBe(false);
  });

  it("BUG-312-03：旧通关存档（clueEmailSent=true 且无 filesRescued）不触发清理；新流程仍触发；filesRescued=true 不触发", () => {
    const ch2Config: CleanupConfig = { ...config, triggerFlag: "twistSeen", flag: "filesRescued" };
    const ch2Content = contentWith(ch2Config);

    // 旧通关存档（M3 期通关、未做过清理倒计时）：视为已完成/跳过
    expect(
      canTriggerCleanup(ch2Content, {
        handoverMerged: true,
        twistSeen: true,
        clueEmailSent: true,
      }),
    ).toBe(false);

    // 新 v0.3 流程：twistSeen 后尚未清理 → 触发
    expect(
      canTriggerCleanup(ch2Content, {
        handoverMerged: true,
        twistSeen: true,
      }),
    ).toBe(true);

    // 已完成清理（filesRescued=true）不再触发
    expect(
      canTriggerCleanup(ch2Content, {
        handoverMerged: true,
        twistSeen: true,
        filesRescued: true,
      }),
    ).toBe(false);
    expect(
      canTriggerCleanup(ch2Content, {
        handoverMerged: true,
        twistSeen: true,
        filesRescued: true,
        clueEmailSent: true,
      }),
    ).toBe(false);

    // 未看反转（twistSeen 未 true）不触发
    expect(canTriggerCleanup(ch2Content, { handoverMerged: true, clueEmailSent: true })).toBe(false);
  });
});

describe("清理状态机：启动 / 收集 / 成功", () => {
  const t0 = 1_000_000;

  it("idle → running；收集 requiredFileIds 内文件，重复/无关文件无效；全部收集后 success", () => {
    let state = startCleanupRound(t0);
    expect(state).toEqual({ phase: "running", startedAt: t0, collected: [] });

    state = collectCleanupFile(state, config, "doc-a");
    expect(state.phase).toBe("running");
    expect(isCleanupCollected(state, "doc-a")).toBe(true);
    expect(collectCleanupFile(state, config, "doc-a")).toBe(state); // 重复收集不改变
    expect(collectCleanupFile(state, config, "unrelated")).toBe(state); // 非必需文件不改变

    state = collectCleanupFile(state, config, "img-b");
    expect(state.phase).toBe("success");
    expect(state.collected).toEqual(["doc-a", "img-b"]);
    // 成功后不再收集
    expect(collectCleanupFile(state, config, "doc-a")).toBe(state);
  });

  it("drop 判定：仅清理进行中、拖到 targetIconId、且是 requiredFileIds 之一时收集", () => {
    const running = startCleanupRound(t0);
    expect(evaluateCleanupDrop(config, running, "doc-a", "floppy-a")).toBe("collect");
    expect(evaluateCleanupDrop(config, running, "img-b", "floppy-a")).toBe("collect");
    expect(evaluateCleanupDrop(config, running, "doc-a", "other-icon")).toBe("none");
    expect(evaluateCleanupDrop(config, running, "unrelated", "floppy-a")).toBe("none");
    expect(evaluateCleanupDrop(config, IDLE_CLEANUP, "doc-a", "floppy-a")).toBe("none");
    expect(evaluateCleanupDrop(config, { ...running, phase: "success" }, "doc-a", "floppy-a")).toBe("none");
    expect(evaluateCleanupDrop(config, { ...running, phase: "timeout" }, "doc-a", "floppy-a")).toBe("none");
    const half = collectCleanupFile(running, config, "doc-a");
    expect(evaluateCleanupDrop(config, half, "doc-a", "floppy-a")).toBe("none");
    expect(evaluateCleanupDrop(null, running, "doc-a", "floppy-a")).toBe("none");
  });

  it("进度条：running 按 elapsed 线性推进并封顶 stopPercent；success/timeout 停在 stopPercent", () => {
    const running = startCleanupRound(t0);
    expect(cleanupProgressPercent(config, IDLE_CLEANUP, t0)).toBe(0);
    expect(cleanupProgressPercent(config, running, t0)).toBe(0);
    expect(cleanupProgressPercent(config, running, t0 + 15_000)).toBeCloseTo(43.5, 5);
    expect(cleanupProgressPercent(config, running, t0 + 30_000)).toBe(87);
    expect(cleanupProgressPercent(config, running, t0 + 99_000)).toBe(87);
    expect(cleanupProgressPercent(config, { ...running, phase: "success" }, t0 + 1_000)).toBe(87);
    expect(cleanupProgressPercent(config, timeoutCleanupRound(running), t0 + 31_000)).toBe(87);
    expect(cleanupElapsedMs(running, t0 + 1_234)).toBe(1_234);
    expect(cleanupElapsedMs(running, t0 - 10)).toBe(0);
  });

  it("运行文案按 elapsed 轮播", () => {
    expect(runningCleanupLine(config, 0)).toBe("正在删除：甲");
    expect(runningCleanupLine(config, CLEANUP_LINE_ROTATE_MS)).toBe("正在删除：乙");
    expect(runningCleanupLine(config, CLEANUP_LINE_ROTATE_MS * 2)).toBe("正在删除：甲");
    expect(runningCleanupLine({ ...config, runningLines: [] }, 0)).toBe("");
    expect(runningCleanupLine(null, 0)).toBe("");
  });

  it("成功 flags：rescued=true 且 cleanupFailed=false", () => {
    expect(cleanupSuccessFlags(config)).toEqual({ rescued: true, cleanupFailed: false });
  });
});

describe("清理状态机：超时 / 重试 / 计错", () => {
  const t0 = 2_000_000;

  it("到 durationSec 才超时；timeout 迁移仅从 running 生效（幂等）", () => {
    const running = startCleanupRound(t0);
    expect(isCleanupTimedOut(config, running, t0 + 29_999)).toBe(false);
    expect(isCleanupTimedOut(config, running, t0 + 30_000)).toBe(true);
    const timedOut = timeoutCleanupRound(running);
    expect(timedOut.phase).toBe("timeout");
    expect(timedOut.collected).toEqual(running.collected);
    // 已经是 timeout，再次调用不会改变状态（防止重复计错）
    expect(timeoutCleanupRound(timedOut)).toBe(timedOut);
    expect(isCleanupTimedOut(config, timedOut, t0 + 31_000)).toBe(false);
  });

  it("重试（startCleanupRound）清空收集并重置计时", () => {
    const half = collectCleanupFile(startCleanupRound(t0), config, "doc-a");
    const retried = startCleanupRound(t0 + 40_000);
    expect(retried).toEqual({ phase: "running", startedAt: t0 + 40_000, collected: [] });
    expect(half.collected).toEqual(["doc-a"]);
    expect(cleanupProgressPercent(config, retried, t0 + 40_000)).toBe(0);
  });

  it("超时 flags：cleanupFailed=true 并累计次数；缺计数时按 1 起算", () => {
    expect(cleanupFailCount({})).toBe(0);
    expect(cleanupFailCount({ cleanupFailed: true })).toBe(1);
    expect(cleanupFailCount({ cleanupFailed: true, cleanupFailCount: 3 })).toBe(3);
    expect(cleanupTimeoutFlags({})).toEqual({ cleanupFailed: true, cleanupFailCount: 1 });
    expect(cleanupTimeoutFlags({ cleanupFailed: true, cleanupFailCount: 1 })).toEqual({
      cleanupFailed: true,
      cleanupFailCount: 2,
    });
  });
});

describe("clean.log 追加展示行", () => {
  const base = "行1\n行2\n行3";
  const file = { id: "log-x", name: "clean.log", content: base };
  const flagsFailed: Flags = { cleanupFailed: true };

  it("仅识别 clean.log（按 id 或文件名）", () => {
    expect(isCleanLogFile(file)).toBe(true);
    expect(isCleanLogFile({ id: "x", name: "CLEAN.LOG" })).toBe(true);
    expect(isCleanLogFile({ id: "clean.log", name: "其他.txt" })).toBe(true);
    expect(isCleanLogFile({ id: "other", name: "note.txt" })).toBe(false);
    expect(isCleanLogFile(null)).toBe(false);
  });

  it("cleanupFailed=true 时在末尾追加一行；未失败时不追加；不修改原对象", () => {
    expect(buildCleanLogDisplayContent(file, {}, config)).toBe(base);
    expect(buildCleanLogDisplayContent(file, { cleanupFailed: false }, config)).toBe(base);
    const withLine = buildCleanLogDisplayContent(file, flagsFailed, config);
    expect(withLine).toBe(`${base}\n${config.failCleanLogLine}`);
    expect(file.content).toBe(base);
    expect(file.content.split("\n")).toHaveLength(3);
  });

  it("多次超时按 cleanupFailCount 追加多行；原文末尾换行不产生空行", () => {
    const two = buildCleanLogDisplayContent(file, { cleanupFailed: true, cleanupFailCount: 2 }, config);
    expect(two).toBe(`${base}\n${config.failCleanLogLine}\n${config.failCleanLogLine}`);
    const trailing = { ...file, content: "a\nb\n" };
    expect(buildCleanLogDisplayContent(trailing, flagsFailed, config)).toBe(`a\nb\n${config.failCleanLogLine}`);
  });

  it("非 clean.log 文件与缺少配置行时不追加", () => {
    expect(buildCleanLogDisplayContent({ id: "x", name: "other.txt", content: "abc" }, flagsFailed, config)).toBe("abc");
    expect(buildCleanLogDisplayContent(file, flagsFailed, { ...config, failCleanLogLine: undefined })).toBe(base);
    expect(buildCleanLogDisplayContent(file, flagsFailed, undefined)).toBe(base);
  });
});
