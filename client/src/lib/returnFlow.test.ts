import { describe, expect, it } from "vitest";
import type { ChapterContent, Flags, JumpPcConfig, ReturnProgramConfig } from "../api/types";
import {
  DEFAULT_RETURN_DURATION_MS,
  REENTER_DURATION_MS,
  RETURN_PROGRAM_ID,
  RETURN_WINDOW_TITLE,
  canRunReturnProgram,
  getJumpPcAction,
  getJumpPcCloseLabel,
  getJumpPcInfoLines,
  getJumpPcTitle,
  getReturnDurationMs,
  getReturnLineSchedule,
  getReturnProgressLines,
  getReturnProgressPercent,
  isReturnProgramFile,
  reenterCompletionFlags,
  resolveReenterTargetScene,
  resolveReenterText,
  returnCompletionFlags,
  visibleReturnLineCount,
} from "./returnFlow";
import { reconcileSceneFlags } from "./scenes";

const returnProgram: ReturnProgramConfig = {
  fileId: "return-exe",
  name: "回程.exe",
  description: "回程程序（黑猫给的）",
  flag: "returnProgramGiven",
  progressLines: ["正在通过回程程序重建连接…", "正在回到周工的笔记本…"],
  toScene: "zhou",
  durationMs: 2000,
  returnedFlag: "returnedToZhou",
};

const jumpPc: JumpPcConfig = {
  fileId: "jump-pc",
  title: "跳转电脑",
  infoLines: ["目标：周工的笔记本（2003）", "状态：连接中断", "需要：回程程序", "提示：去浏览器找找"],
  closeLabel: "关闭",
  connectLabel: "连接",
  returnProgram,
  reenter: {
    iconId: "jump-pc-reenter",
    name: "跳转电脑",
    text: "连接正常。正在前往 2026 …",
    toScene: "2026",
    showIfFlag: "returnedToZhou",
  },
};

const chapterLike = {
  scenes: [
    { id: "zhou", label: "周工的笔记本", wallpaper: "pitch-old", icons: [] },
    { id: "2026", label: "2026 · 你的电脑", wallpaper: "terminal-2026", icons: [] },
  ],
  glitch: { toScene: "2026" },
  passphrase: { scene: "2026" },
  jumpPc,
} as unknown as ChapterContent;

describe("跳转电脑判定（8.3.7）", () => {
  it("未获得回程程序：显示说明窗口（不写 flag）", () => {
    expect(getJumpPcAction(jumpPc, {})).toBe("info");
    expect(getJumpPcAction(jumpPc, undefined)).toBe("info");
    expect(getJumpPcAction(jumpPc, { returnProgramGiven: false })).toBe("info");
    expect(getJumpPcAction(jumpPc, { returnProgramGiven: "true" })).toBe("info");
    expect(getJumpPcAction(jumpPc, { returnProgramGiven: 1 })).toBe("info");
    expect(getJumpPcAction(null, { returnProgramGiven: true })).toBe("info");
    expect(getJumpPcAction({ ...jumpPc, returnProgram: undefined }, { returnProgramGiven: true })).toBe("info");
  });

  it("已获得回程程序：等同双击回程.exe（执行回程）", () => {
    expect(getJumpPcAction(jumpPc, { returnProgramGiven: true })).toBe("return");
    expect(canRunReturnProgram(jumpPc, { returnProgramGiven: true })).toBe(true);
    expect(canRunReturnProgram(jumpPc, {})).toBe(false);
    // flag 名来自内容配置
    const custom = { returnProgram: { ...returnProgram, flag: "customGiven" } };
    expect(canRunReturnProgram(custom, { customGiven: true })).toBe(true);
    expect(canRunReturnProgram(custom, { returnProgramGiven: true })).toBe(false);
  });

  it("说明窗口文案来自内容配置", () => {
    expect(getJumpPcTitle(jumpPc)).toBe("跳转电脑");
    expect(getJumpPcInfoLines(jumpPc)).toHaveLength(4);
    expect(getJumpPcCloseLabel(jumpPc)).toBe("关闭");
    expect(getJumpPcTitle(null)).toBe("跳转电脑");
    expect(getJumpPcCloseLabel(undefined)).toBe("关闭");
    expect(getJumpPcInfoLines(null)).toEqual([]);
    expect(getReturnProgressLines(returnProgram)).toEqual(["正在通过回程程序重建连接…", "正在回到周工的笔记本…"]);
    expect(getReturnProgressLines(null)).toEqual([]);
  });

  it("识别回程程序文件（programId 或 returnProgram.fileId）", () => {
    expect(isReturnProgramFile(chapterLike, { id: "return-exe", type: "program", programId: RETURN_PROGRAM_ID })).toBe(true);
    expect(isReturnProgramFile(chapterLike, { id: "return-exe", type: "program" })).toBe(true);
    expect(isReturnProgramFile({ jumpPc: { returnProgram: { fileId: "back.exe" } } }, { id: "back.exe", type: "program", programId: "other" })).toBe(true);
    expect(isReturnProgramFile(chapterLike, { id: "cat.exe", type: "program", programId: "white-cat" })).toBe(false);
    expect(isReturnProgramFile(chapterLike, { id: "return-exe", type: "text", programId: RETURN_PROGRAM_ID })).toBe(false);
    expect(isReturnProgramFile(null, { id: "return-exe", type: "program", programId: RETURN_PROGRAM_ID })).toBe(true);
    expect(isReturnProgramFile(chapterLike, null)).toBe(false);
  });
});

describe("回程进度时间轴", () => {
  it("时长来自 durationMs，非法/缺失回退默认值", () => {
    expect(getReturnDurationMs(returnProgram)).toBe(2000);
    expect(getReturnDurationMs({ durationMs: 0 })).toBe(0);
    expect(getReturnDurationMs({ durationMs: -1 })).toBe(DEFAULT_RETURN_DURATION_MS);
    expect(getReturnDurationMs({ durationMs: Number.NaN })).toBe(DEFAULT_RETURN_DURATION_MS);
    expect(getReturnDurationMs(null)).toBe(DEFAULT_RETURN_DURATION_MS);
  });

  it("进度文案逐行出现：第一行 0ms，其余均匀分布", () => {
    expect(getReturnLineSchedule(2, 2000)).toEqual([0, 1000]);
    expect(getReturnLineSchedule(4, 1000)).toEqual([0, 250, 500, 750]);
    expect(getReturnLineSchedule(1, 2000)).toEqual([0]);
    expect(getReturnLineSchedule(0, 2000)).toEqual([]);
    expect(getReturnLineSchedule(2, 0)).toEqual([0, 0]);
    expect(getReturnLineSchedule(-1, 2000)).toEqual([]);
  });

  it("已显示行数与进度百分比", () => {
    const schedule = getReturnLineSchedule(2, 2000);
    expect(visibleReturnLineCount(schedule, 0)).toBe(1);
    expect(visibleReturnLineCount(schedule, 999)).toBe(1);
    expect(visibleReturnLineCount(schedule, 1000)).toBe(2);
    expect(visibleReturnLineCount(schedule, 5000)).toBe(2);
    expect(getReturnProgressPercent(0, 2000)).toBe(0);
    expect(getReturnProgressPercent(1000, 2000)).toBe(50);
    expect(getReturnProgressPercent(2500, 2000)).toBe(100);
    expect(getReturnProgressPercent(-5, 2000)).toBe(0);
    expect(getReturnProgressPercent(123, 0)).toBe(100);
    expect(RETURN_WINDOW_TITLE).toBe("回程程序");
    expect(REENTER_DURATION_MS).toBe(900);
  });
});

describe("回程 / 再次前往 的状态迁移 flags", () => {
  it("回程完成：写 returnedFlag=true、activeScene=toScene、on2026=false", () => {
    expect(returnCompletionFlags(chapterLike, returnProgram)).toEqual({
      returnedToZhou: true,
      activeScene: "zhou",
      on2026: false,
    });
  });

  it("回程目标恰为现实场景时 on2026 同步为 true；returnedFlag 缺失时不写该键", () => {
    expect(returnCompletionFlags(chapterLike, { ...returnProgram, toScene: "2026" })).toEqual({
      returnedToZhou: true,
      activeScene: "2026",
      on2026: true,
    });
    expect(returnCompletionFlags(chapterLike, { ...returnProgram, returnedFlag: "  " })).toEqual({
      activeScene: "zhou",
      on2026: false,
    });
    expect(returnCompletionFlags(null, null)).toEqual({});
  });

  it("再次前往 2026：只写 activeScene=toScene、on2026=true（不改变 returnedToZhou）", () => {
    expect(reenterCompletionFlags(chapterLike, "2026")).toEqual({ activeScene: "2026", on2026: true });
    expect(reenterCompletionFlags(chapterLike, " 2026 ")).toEqual({ activeScene: "2026", on2026: true });
    expect(reenterCompletionFlags(null, "2026")).toEqual({ activeScene: "2026", on2026: true });
    expect(reenterCompletionFlags(chapterLike, "zhou")).toEqual({ activeScene: "zhou", on2026: false });
  });

  it("再次前往的提示文本与目标场景来自 jumpPc.reenter", () => {
    expect(resolveReenterTargetScene(chapterLike)).toBe("2026");
    expect(resolveReenterText(chapterLike)).toBe("连接正常。正在前往 2026 …");
    expect(resolveReenterTargetScene({ jumpPc: {} })).toBeNull();
    expect(resolveReenterText(null)).toBe("");
  });

  it("迁移后的 flags 与 reconcileSceneFlags 兼容（不再需要修正）", () => {
    const flags: Flags = { glitchedTo2026: true, on2026: true, activeScene: "2026" };
    const afterReturn: Flags = { ...flags, ...returnCompletionFlags(chapterLike, returnProgram) };
    expect(reconcileSceneFlags(chapterLike, afterReturn)).toBeNull();
    expect(afterReturn.activeScene).toBe("zhou");
    expect(afterReturn.on2026).toBe(false);
    const afterReenter: Flags = { ...afterReturn, ...reenterCompletionFlags(chapterLike, "2026") };
    expect(reconcileSceneFlags(chapterLike, afterReenter)).toBeNull();
    expect(afterReenter.activeScene).toBe("2026");
    expect(afterReenter.on2026).toBe(true);
    expect(afterReenter.returnedToZhou).toBe(true);
    // returnedToZhou 保留，周工场景 jump-pc-reenter 可见性逻辑可继续使用
    expect(afterReenter.returnedToZhou).toBe(true);
  });
});
