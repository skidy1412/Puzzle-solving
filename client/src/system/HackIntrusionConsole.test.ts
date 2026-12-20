import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, HackConsoleConfig } from "../api/types";
import {
  advanceHackMathQuestion,
  advanceHackStage,
  clickHackProcess,
  createHackIntrusion,
  finishHackSequenceDisplay,
  inputHackSequenceChar,
  resolveHackConsoleConfig,
  retryHackStage,
  setHackMathInput,
  startHackIntrusion,
  submitHackMathAnswer,
  tickHackIntrusion,
  type HackIntrusionState,
  type ResolvedHackConsoleConfig,
} from "../lib/hackIntrusion";

// SSR 下 zustand 的 useSyncExternalStore 只读 initial state，这里用可变假 store 读取当前测试状态。
const storeMock = vi.hoisted(() => {
  interface MockState {
    content: unknown;
    setFlags: (partial: Record<string, unknown>, opts?: unknown) => void;
  }
  const holder: { current: MockState } = {
    current: { content: null, setFlags: vi.fn() },
  };
  const select = (selector: (s: MockState) => unknown): unknown => selector(holder.current);
  const useGameStore = Object.assign(select, {
    getState: () => holder.current,
  });
  return { holder, useGameStore };
});

const uiMock = vi.hoisted(() => {
  interface MockUi {
    hackIntrusion: unknown;
    closeHackIntrusion: () => void;
    openMountImage: (config: unknown) => void;
    showNotice: (text: string) => void;
  }
  const holder: { current: MockUi } = {
    current: {
      hackIntrusion: { enterChapterId: "chapter-03", flag: "imageMounted", durationMs: 2000, lines: [] },
      closeHackIntrusion: vi.fn(),
      openMountImage: vi.fn(),
      showNotice: vi.fn(),
    },
  };
  const select = (selector: (s: MockUi) => unknown): unknown => selector(holder.current);
  const useUiStore = Object.assign(select, {
    getState: () => holder.current,
  });
  return { holder, useUiStore };
});

vi.mock("../state/gameStore", () => ({ useGameStore: storeMock.useGameStore }));
vi.mock("../state/uiStore", () => ({ useUiStore: uiMock.useUiStore }));

import {
  HackIntrusionConsole,
  armHackCountdown,
  createHackCountdownTracker,
  syncHackCountdown,
  tickHackCountdown,
} from "./HackIntrusionConsole";

function makeRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const fullRaw: HackConsoleConfig = {
  enabled: true,
  fileId: "chen_ws.img",
  title: "入侵程序 · CHEN-WS",
  targetLabel: "陈浩的工位机（2003-11-14 16:40 冻结）",
  successText: "会话已建立。正在挂载 chen_ws.img …",
  flag: "hackCompleted",
  stages: [{ id: "process" }, { id: "sequence" }, { id: "math" }],
};

const processRaw: HackConsoleConfig = {
  enabled: true,
  stages: [
    {
      id: "process",
      title: "[1/3] 进程清理",
      timeLimitSec: 20,
      processCount: 3,
      anomalyCount: 1,
      wrongPenaltySec: 3,
      processNames: ["alpha_svc", "beta_svc", "gamma_svc"],
    },
  ],
};

const sequenceRaw: HackConsoleConfig = {
  enabled: true,
  stages: [
    {
      id: "sequence",
      title: "[2/3] 恢复会话",
      timeLimitSec: 30,
      rounds: 2,
      startLength: 2,
      lengthIncrement: 1,
      wrongPenaltySec: 3,
      alphabet: "ABCD",
    },
  ],
};

const mathRaw: HackConsoleConfig = {
  enabled: true,
  stages: [
    {
      id: "math",
      title: "[3/3] 密钥破解",
      timeLimitSec: 45,
      questionCount: 2,
      wrongPenaltySec: 5,
      wrongText: "密钥不对，再算一次。",
      skipLabel: "换一题（-5 秒）",
      types: ["modinv"],
    },
  ],
};

function setContent(hackConsole: HackConsoleConfig | null): void {
  storeMock.holder.current = {
    ...storeMock.holder.current,
    content: (hackConsole ? { hackConsole } : {}) as unknown as ChapterContent,
  };
}

function render(initialState?: HackIntrusionState): string {
  return renderToStaticMarkup(createElement(HackIntrusionConsole, { initialState }));
}

function resolved(raw: HackConsoleConfig): ResolvedHackConsoleConfig {
  return resolveHackConsoleConfig(raw);
}

function startState(raw: HackConsoleConfig, seed = 7): HackIntrusionState {
  const config = resolved(raw);
  return startHackIntrusion(createHackIntrusion(config), config, makeRng(seed));
}

describe("HackIntrusionConsole SSR 静态渲染（T-434）", () => {
  beforeEach(() => {
    setContent(fullRaw);
    uiMock.holder.current.hackIntrusion = {
      enterChapterId: "chapter-03",
      flag: "imageMounted",
      durationMs: 2000,
      lines: [],
    };
  });

  it("content 无 hackConsole 时返回空；未打开覆盖层时返回空", () => {
    setContent(null);
    expect(render()).toBe("");
    setContent(fullRaw);
    uiMock.holder.current.hackIntrusion = null;
    expect(render()).toBe("");
    uiMock.holder.current.hackIntrusion = {
      enterChapterId: "chapter-03",
      flag: "imageMounted",
      durationMs: 2000,
      lines: [],
    };
  });

  it("intro：显示标题、目标、三关流程说明、开始/退出按钮；复古覆盖层结构", () => {
    const html = render();
    expect(html).toContain("xp-hacker-overlay xp-hack-overlay");
    expect(html).toContain('role="dialog"');
    expect(html).toContain("入侵程序 · CHEN-WS");
    expect(html).toContain("陈浩的工位机（2003-11-14 16:40 冻结）");
    expect(html).toContain("chen_ws.img");
    expect(html).toContain("[1/3] 进程清理");
    expect(html).toContain("[2/3] 恢复会话");
    expect(html).toContain("[3/3] 密钥破解");
    expect(html).toContain("开始");
    expect(html).toContain("退出");
    // intro 不显示倒计时
    expect(html).not.toContain("剩余 ");
  });

  it("第 1 关：进程名/PID/状态、异常闪烁标记、阶段标题与引导、倒计时", () => {
    setContent(processRaw);
    const state = startState(processRaw, 11);
    const html = render(state);
    expect(html).toContain("[1/3] 进程清理");
    expect(html).toContain("点掉所有闪烁的异常进程");
    expect(html).toContain("剩余 20s");
    for (const name of ["alpha_svc", "beta_svc", "gamma_svc"]) {
      expect(html).toContain(name);
    }
    expect(html).toContain("PID ");
    expect(html).toContain("RUNNING");
    expect(html).toContain("xp-hack-proc is-anomaly");
    // 恰有一个异常进程按钮
    expect(html.match(/is-anomaly/g)).toHaveLength(1);
  });

  it("第 1 关：点击异常后显示已终止；误点正常显示抖动与扣时提示", () => {
    setContent(processRaw);
    const config = resolved(processRaw);
    const stage = config.stages[0] as Extract<ResolvedHackConsoleConfig["stages"][number], { id: "process" }>;
    const started = startState(processRaw, 11);
    const anomalyItem = started.processes.find((p) => p.anomaly)!;
    const terminated = clickHackProcess(started, anomalyItem.id, stage);
    const terminatedHtml = render(terminated);
    expect(terminatedHtml).toContain("已终止");
    expect(terminatedHtml).toContain("is-terminated");
    expect(terminatedHtml).not.toContain("is-anomaly");
    expect(terminatedHtml).toContain("异常进程已全部终止。");

    const normalItem = started.processes.find((p) => !p.anomaly)!;
    const wrong = clickHackProcess(started, normalItem.id, stage);
    const wrongHtml = render(wrong);
    expect(wrongHtml).toContain("is-wrong");
    expect(wrongHtml).toContain("误点正常进程，扣 3 秒。");
    expect(wrongHtml).toContain("剩余 17s");
  });

  it("第 1 关：超时失败界面显示 failText 与 retryLabel", () => {
    setContent(processRaw);
    const failed = tickHackIntrusion(startState(processRaw, 11), 20000);
    const html = render(failed);
    expect(html).toContain("清理超时。重新试一次？");
    expect(html).toContain("重试");
    expect(html).toContain("退出");
    expect(html).not.toContain("剩余 ");
  });

  it("第 2 关：显示阶段显示轮次、观察提示、十六进制键盘（禁用）与重播按钮", () => {
    setContent(sequenceRaw);
    const started = startState(sequenceRaw, 13);
    const html = render(started);
    expect(html).toContain("[2/3] 恢复会话");
    expect(html).toContain("按闪烁顺序依次点出十六进制信号");
    expect(html).toContain("第 1/2 轮");
    expect(html).toContain("观察序列…");
    expect(html).toContain("剩余 30s");
    for (const ch of ["A", "B", "C", "D"]) {
      expect(html).toContain(`>${ch}</button>`);
    }
    expect(html).toContain("重播本轮");
    expect(html).toContain("已输入 0/2");
  });

  it("第 2 关：输入阶段显示已输入进度；输错显示扣时提示并回到显示阶段；全过显示完成反馈", () => {
    setContent(sequenceRaw);
    const config = resolved(sequenceRaw);
    const stage = config.stages[0] as Extract<ResolvedHackConsoleConfig["stages"][number], { id: "sequence" }>;
    const started = startState(sequenceRaw, 13);
    const inputPhase = finishHackSequenceDisplay(started);
    const inputHtml = render(inputPhase);
    expect(inputHtml).toContain("输入序列");
    expect(inputHtml).toContain("已输入 0/2");

    const round = inputPhase.sequenceRounds[0]!;
    const partial = inputHackSequenceChar(inputPhase, round[0]!, stage);
    const partialHtml = render(partial);
    expect(partialHtml).toContain("已输入 1/2");

    const wrongChar = ["A", "B", "C", "D"].find((ch) => ch !== round[1])!;
    const wrong = inputHackSequenceChar(partial, wrongChar, stage);
    const wrongHtml = render(wrong);
    expect(wrongHtml).toContain("is-wrong");
    expect(wrongHtml).toContain("序列错误，扣 3 秒，重新播放本轮序列。");
    expect(wrongHtml).toContain("观察序列…");
    expect(wrongHtml).toContain("剩余 27s");

    // 完成所有轮
    let done = inputPhase;
    while (!done.stageCleared) {
      if (done.sequencePhase === "display") {
        done = finishHackSequenceDisplay(done);
      } else {
        const seq = done.sequenceRounds[done.sequenceRoundIndex]!;
        done = inputHackSequenceChar(done, seq[done.sequenceInput.length]!, stage);
      }
    }
    const doneHtml = render(done);
    expect(doneHtml).toContain("序列重建完成");
    expect(doneHtml).toContain("会话序列已重建。");
  });

  it("第 2 关：超时失败界面显示自定义 failText / retryLabel", () => {
    const raw: HackConsoleConfig = {
      enabled: true,
      stages: [{ id: "sequence", failText: "自定义序列失败。", retryLabel: "再来" }],
    };
    setContent(raw);
    const failed = tickHackIntrusion(startState(raw, 17), 30000);
    const html = render(failed);
    expect(html).toContain("自定义序列失败。");
    expect(html).toContain("再来");
  });

  it("第 3 关：题号、题型标签（modinv）、倒计时进度条、提交/换一题与错误反馈", () => {
    setContent(mathRaw);
    const started = startState(mathRaw, 19);
    const html = render(started);
    expect(html).toContain("[3/3] 密钥破解");
    expect(html).toContain("通道还差最后一步");
    expect(html).toContain("密钥 1/2");
    expect(html).toContain("模逆");
    expect(html).toContain("乘法逆元");
    expect(html).toContain("xp-hacker-math-timebar");
    expect(html).toContain("剩余 45s");
    expect(html).toContain("提交");
    expect(html).toContain("换一题（-5 秒）");

    const config = resolved(mathRaw);
    const stage = config.stages[0] as Extract<ResolvedHackConsoleConfig["stages"][number], { id: "math" }>;
    // 明显不可能命中的输入（题目答案均为 0<x<m 或小整数），触发答错反馈
    const wrongFeedback = submitHackMathAnswer(setHackMathInput(started, "999999"), stage);
    expect(wrongFeedback.mathFeedback).toBe("wrong");
    const wrongHtml = render(wrongFeedback);
    expect(wrongHtml).toContain("密钥不对，再算一次。");
    expect(wrongHtml).toContain("is-wrong");
    expect(wrongHtml).toContain("剩余 40s");
  });

  it("第 3 关：答对反馈与最后一题完成反馈；超时失败", () => {
    const oneRaw: HackConsoleConfig = {
      enabled: true,
      stages: [{ id: "math", timeLimitSec: 30, questionCount: 1, types: ["xor"], failText: "自定义数学失败。" }],
    };
    setContent(oneRaw);
    const config = resolved(oneRaw);
    const stage = config.stages[0] as Extract<ResolvedHackConsoleConfig["stages"][number], { id: "math" }>;
    const started = startState(oneRaw, 23);
    const q = started.mathQuestions[0]!;
    const answered = submitHackMathAnswer(setHackMathInput(started, q.answer), stage);
    expect(answered.mathFeedback).toBe("correct");
    const correctHtml = render(answered);
    expect(correctHtml).toContain("密钥正确。正在打开通道…");

    const cleared = advanceHackMathQuestion(answered, stage);
    const clearedHtml = render(cleared);
    expect(clearedHtml).toContain("密钥正确。会话通道已打开。");

    const timeout = tickHackIntrusion(started, 30000);
    const timeoutHtml = render(timeout);
    expect(timeoutHtml).toContain("自定义数学失败。");
  });

  it("全部通过：success 界面显示 successText", () => {
    const oneRaw: HackConsoleConfig = {
      enabled: true,
      successText: "会话已建立。正在挂载 chen_ws.img …",
      stages: [{ id: "math", questionCount: 1, types: ["xor"] }],
    };
    setContent(oneRaw);
    const config = resolved(oneRaw);
    const stage = config.stages[0] as Extract<ResolvedHackConsoleConfig["stages"][number], { id: "math" }>;
    const started = startState(oneRaw, 29);
    const q = started.mathQuestions[0]!;
    const answered = submitHackMathAnswer(setHackMathInput(started, q.answer), stage);
    const cleared = advanceHackMathQuestion(answered, stage);
    const success = advanceHackStage(cleared, config, makeRng(30));
    expect(success.phase).toBe("success");
    const html = render(success);
    expect(html).toContain("会话已建立。正在挂载 chen_ws.img …");
    expect(html).toContain("xp-hacker-success");
    // 成功展示期间不提供退出，确保 1s 后必定写入 flag 并衔接挂载
    expect(html).not.toContain("退出");
  });

  it("自定义 title/targetLabel 反映在顶部", () => {
    setContent({ ...fullRaw, title: "自定义入侵", targetLabel: "自定义目标" });
    const html = render();
    expect(html).toContain("自定义入侵");
    expect(html).toContain("目标：自定义目标");
  });
});

describe("倒计时按绝对截止时间结算（BUG-439-01）", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function processStage(raw: HackConsoleConfig) {
    return resolved(raw).stages[0] as Extract<ResolvedHackConsoleConfig["stages"][number], { id: "process" }>;
  }

  function mathStageOf(raw: HackConsoleConfig) {
    return resolved(raw).stages[0] as Extract<ResolvedHackConsoleConfig["stages"][number], { id: "math" }>;
  }

  it("定时器间隔超过 500ms 时仍按真实经过时间扣除，到期进入超时失败", () => {
    const config = resolved(processRaw);
    const state = startState(processRaw, 11);
    const tracker = createHackCountdownTracker();
    armHackCountdown(tracker, state, config, Date.now());

    // 模拟切后台/主线程卡顿：一次间隔 1500ms（旧实现封顶 500ms 只扣 500ms）
    vi.advanceTimersByTime(1500);
    const afterLag = tickHackCountdown(state, tracker, Date.now());
    expect(afterLag.timeLeftMs).toBe(18500);
    expect(afterLag.failure).toBeNull();

    // 再间隔 18500ms 后到期失败
    vi.advanceTimersByTime(18500);
    const expired = tickHackCountdown(afterLag, tracker, Date.now());
    expect(expired.timeLeftMs).toBe(0);
    expect(expired.failure).toBe("process-timeout");
  });

  it("误点扣 3 秒后截止时间同步前移；切后台恢复仍按真实经过时间结算", () => {
    const config = resolved(processRaw);
    const stage = processStage(processRaw);
    const started = startState(processRaw, 11);
    const tracker = createHackCountdownTracker();
    armHackCountdown(tracker, started, config, Date.now());

    vi.advanceTimersByTime(1000);
    const ticked = tickHackCountdown(started, tracker, Date.now());
    expect(ticked.timeLeftMs).toBe(19000);

    const normal = ticked.processes.find((p) => !p.anomaly)!;
    const wrong = clickHackProcess(ticked, normal.id, stage);
    expect(wrong.timeLeftMs).toBe(16000);
    syncHackCountdown(tracker, ticked, wrong, config, Date.now());
    expect(tracker.deadline).toBe(Date.now() + 16000);

    // 间隔 2000ms（>500ms）后剩余 14000ms
    vi.advanceTimersByTime(2000);
    const later = tickHackCountdown(wrong, tracker, Date.now());
    expect(later.timeLeftMs).toBe(14000);
    expect(later.failure).toBeNull();
  });

  it("重试、进入下一关、数学换题与配置变更时重置截止时间", () => {
    // 1) 超时失败 → 重试重置为满时间
    const procConfig = resolved(processRaw);
    const procStarted = startState(processRaw, 11);
    const procTracker = createHackCountdownTracker();
    armHackCountdown(procTracker, procStarted, procConfig, Date.now());
    vi.advanceTimersByTime(20000);
    const procFailed = tickHackCountdown(procStarted, procTracker, Date.now());
    expect(procFailed.failure).toBe("process-timeout");
    syncHackCountdown(procTracker, procStarted, procFailed, procConfig, Date.now());
    expect(procTracker.deadline).toBeNull();
    const retried = retryHackStage(procFailed, procConfig, makeRng(5));
    syncHackCountdown(procTracker, procFailed, retried, procConfig, Date.now());
    expect(retried.attempt).toBe(1);
    expect(retried.timeLeftMs).toBe(20000);
    expect(procTracker.deadline).toBe(Date.now() + 20000);
    vi.advanceTimersByTime(4000);
    expect(tickHackCountdown(retried, procTracker, Date.now()).timeLeftMs).toBe(16000);

    // 2) 进入下一关重置为下一关满时间
    const multiConfig = resolved(fullRaw);
    const clearedManual: HackIntrusionState = { ...procStarted, stageCleared: true, timeLeftMs: 4321 };
    const nextStage = advanceHackStage(clearedManual, multiConfig, makeRng(6));
    expect(nextStage.stageIndex).toBe(1);
    expect(nextStage.timeLeftMs).toBe(30000);
    syncHackCountdown(procTracker, clearedManual, nextStage, multiConfig, Date.now());
    expect(procTracker.deadline).toBe(Date.now() + 30000);
    vi.advanceTimersByTime(1000);
    expect(tickHackCountdown(nextStage, procTracker, Date.now()).timeLeftMs).toBe(29000);

    // 3) 数学关进入下一题重置为本题满时间
    const mathConfig = resolved(mathRaw);
    const mathStarted = startState(mathRaw, 19);
    const mathTracker = createHackCountdownTracker();
    armHackCountdown(mathTracker, mathStarted, mathConfig, Date.now());
    vi.advanceTimersByTime(10000);
    const mathTicked = tickHackCountdown(mathStarted, mathTracker, Date.now());
    expect(mathTicked.timeLeftMs).toBe(35000);
    const mathStage = mathStageOf(mathRaw);
    const q = mathTicked.mathQuestions[0]!;
    const answered = submitHackMathAnswer(setHackMathInput(mathTicked, q.answer), mathStage);
    syncHackCountdown(mathTracker, mathTicked, answered, mathConfig, Date.now());
    const nextQuestion = advanceHackMathQuestion(answered, mathStage);
    syncHackCountdown(mathTracker, answered, nextQuestion, mathConfig, Date.now());
    expect(nextQuestion.mathIndex).toBe(1);
    expect(nextQuestion.timeLeftMs).toBe(45000);
    expect(mathTracker.deadline).toBe(Date.now() + 45000);
    vi.advanceTimersByTime(1000);
    const nextTicked = tickHackCountdown(nextQuestion, mathTracker, Date.now());
    expect(nextTicked.timeLeftMs).toBe(44000);

    // 4) 配置变更重置截止时间（以新配置对象重新锚定）
    vi.advanceTimersByTime(5000);
    const edited = setHackMathInput(nextTicked, "123");
    const changedConfig = { ...mathConfig, title: "变更后的标题" } as ResolvedHackConsoleConfig;
    syncHackCountdown(mathTracker, nextTicked, edited, changedConfig, Date.now());
    expect(mathTracker.deadline).toBe(Date.now() + edited.timeLeftMs);
  });
});
