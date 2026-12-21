import { describe, expect, it } from "vitest";
import type { HackConsoleConfig } from "../api/types";
import {
  DEFAULT_HACK_ALPHABET,
  DEFAULT_HACK_FLAG,
  DEFAULT_HACK_MATH_TYPES,
  DEFAULT_HACK_PROCESS_NAMES,
  DEFAULT_HACK_PROCESS_TITLE,
  DEFAULT_HACK_SEQUENCE_TITLE,
  DEFAULT_HACK_MATH_TITLE,
  DEFAULT_HACK_SUCCESS_TEXT,
  DEFAULT_HACK_TARGET_LABEL,
  DEFAULT_HACK_TITLE,
  activeHackStage,
  advanceHackMathQuestion,
  advanceHackStage,
  applyTouchTimeLimitToHackConfig,
  clearHackProcessFeedback,
  clickHackProcess,
  createHackIntrusion,
  currentHackSequence,
  finishHackSequenceDisplay,
  hackFailureText,
  hackSecondsLeft,
  inputHackSequenceChar,
  replayHackSequence,
  resolveHackConsoleConfig,
  retryHackStage,
  setHackMathInput,
  skipHackMathQuestion,
  startHackIntrusion,
  submitHackMathAnswer,
  tickHackIntrusion,
  type HackIntrusionState,
  type ResolvedHackConsoleConfig,
  type ResolvedMathStage,
  type ResolvedProcessStage,
  type ResolvedSequenceStage,
} from "./hackIntrusion";
import { checkMathAnswer, type HackerMathQuestion } from "./hackerMath";

/** 可复现的伪随机数生成器（仅供测试注入）。 */
function makeRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function rawConfig(overrides: Partial<HackConsoleConfig> = {}): HackConsoleConfig {
  return {
    enabled: true,
    fileId: "chen_ws.img",
    stages: [
      {
        id: "process",
        timeLimitSec: 10,
        processCount: 4,
        anomalyCount: 2,
        wrongPenaltySec: 3,
        processNames: ["proc_a", "proc_b", "proc_c", "proc_d"],
      },
      {
        id: "sequence",
        timeLimitSec: 20,
        rounds: 2,
        startLength: 2,
        lengthIncrement: 1,
        flashMs: 100,
        gapMs: 20,
        wrongPenaltySec: 3,
        alphabet: "ABCD",
      },
      {
        id: "math",
        timeLimitSec: 30,
        questionCount: 2,
        wrongPenaltySec: 5,
        types: ["xor", "modinv"],
      },
    ],
    ...overrides,
  };
}

function onlyStage(stage: NonNullable<HackConsoleConfig["stages"]>[number]): ResolvedHackConsoleConfig {
  return resolveHackConsoleConfig({ enabled: true, stages: [stage] });
}

function startWithStage(stage: NonNullable<HackConsoleConfig["stages"]>[number], seed = 7) {
  const config = onlyStage(stage);
  const state = startHackIntrusion(createHackIntrusion(config), config, makeRng(seed));
  return { config, state, stage: config.stages[0] as ResolvedHackConsoleConfig["stages"][number] };
}

function anomalies(state: HackIntrusionState) {
  return state.processes.filter((item) => item.anomaly && !item.terminated);
}

function findWrongChar(alphabet: string, expected: string): string {
  const chars = Array.from(alphabet);
  const other = chars.find((ch) => ch.toUpperCase() !== expected.toUpperCase());
  if (!other) throw new Error("need at least two alphabet chars");
  return other;
}

describe("T-434 配置解析与默认值（§16.1）", () => {
  it("enabled=true + 三关仅写 id：字段回落 §16.1 默认值", () => {
    const config = resolveHackConsoleConfig({
      enabled: true,
      stages: [{ id: "process" }, { id: "sequence" }, { id: "math" }],
    });
    expect(config.enabled).toBe(true);
    expect(config.fileId).toBe("chen_ws.img");
    expect(config.title).toBe(DEFAULT_HACK_TITLE);
    expect(config.title).toBe("入侵程序 · CHEN-WS");
    expect(config.targetLabel).toBe(DEFAULT_HACK_TARGET_LABEL);
    expect(config.targetLabel).toBe("陈浩的工位机（2003-11-14 16:40 冻结）");
    expect(config.successText).toBe(DEFAULT_HACK_SUCCESS_TEXT);
    expect(config.successText).toBe("会话已建立。正在挂载 chen_ws.img …");
    expect(config.flag).toBe(DEFAULT_HACK_FLAG);
    expect(config.flag).toBe("hackCompleted");
    expect(config.stages.map((s) => s.id)).toEqual(["process", "sequence", "math"]);

    const process = config.stages[0] as ResolvedProcessStage;
    expect(process.title).toBe(DEFAULT_HACK_PROCESS_TITLE);
    expect(process.title).toBe("[1/3] 进程清理");
    expect(process.timeLimitSec).toBe(20);
    expect(process.failText).toBe("清理超时。重新试一次？");
    expect(process.retryLabel).toBe("重试");
    expect(process.processCount).toBe(9);
    expect(process.anomalyCount).toBe(3);
    expect(process.wrongPenaltySec).toBe(3);
    expect(process.processNames).toEqual([...DEFAULT_HACK_PROCESS_NAMES]);
    expect(process.processNames).toHaveLength(12);

    const sequence = config.stages[1] as ResolvedSequenceStage;
    expect(sequence.title).toBe(DEFAULT_HACK_SEQUENCE_TITLE);
    expect(sequence.title).toBe("[2/3] 恢复会话");
    expect(sequence.timeLimitSec).toBe(30);
    expect(sequence.failText).toBe("会话序列错乱。重新来一次？");
    expect(sequence.rounds).toBe(3);
    expect(sequence.startLength).toBe(4);
    expect(sequence.lengthIncrement).toBe(1);
    expect(sequence.flashMs).toBe(550);
    expect(sequence.gapMs).toBe(180);
    expect(sequence.wrongPenaltySec).toBe(3);
    expect(sequence.alphabet).toBe(DEFAULT_HACK_ALPHABET);
    expect(sequence.alphabet).toBe("0123456789ABCDEF");

    const math = config.stages[2] as ResolvedMathStage;
    expect(math.title).toBe(DEFAULT_HACK_MATH_TITLE);
    expect(math.title).toBe("[3/3] 密钥破解");
    expect(math.timeLimitSec).toBe(45);
    expect(math.failText).toBe("密钥破解超时。重新来一次？");
    expect(math.questionCount).toBe(2);
    expect(math.wrongPenaltySec).toBe(5);
    expect(math.wrongText).toBe("密钥不对，再算一次。");
    expect(math.skipLabel).toBe("换一题（-5 秒）");
    expect(math.types).toEqual([...DEFAULT_HACK_MATH_TYPES]);
    expect(math.types).toEqual(["xor", "congruence", "checksum", "radix", "modinv"]);
  });

  it("enabled 非 true / 缺少配置 / 无 stages / 无有效 stage → 不启用（退回原挂载）", () => {
    expect(resolveHackConsoleConfig(undefined).enabled).toBe(false);
    expect(resolveHackConsoleConfig(null).enabled).toBe(false);
    expect(resolveHackConsoleConfig({}).enabled).toBe(false);
    expect(resolveHackConsoleConfig({ enabled: false, stages: [{ id: "process" }] }).enabled).toBe(false);
    expect(resolveHackConsoleConfig({ enabled: true }).enabled).toBe(false);
    expect(resolveHackConsoleConfig({ enabled: true, stages: [] }).enabled).toBe(false);
    expect(
      resolveHackConsoleConfig({
        enabled: true,
        stages: [{ id: "unknown" } as unknown as NonNullable<HackConsoleConfig["stages"]>[number]],
      }).enabled,
    ).toBe(false);
  });

  it("仅配置部分 stage：按数组顺序保留，重复/未知 id 忽略", () => {
    const config = resolveHackConsoleConfig({
      enabled: true,
      stages: [{ id: "math", title: "破解" }, { id: "process" }, { id: "process" }, { id: "sequence" }],
    });
    expect(config.enabled).toBe(true);
    expect(config.stages.map((s) => s.id)).toEqual(["math", "process", "sequence"]);
    expect(config.stages[0]?.title).toBe("破解");
    expect(config.stages[1]?.title).toBe(DEFAULT_HACK_PROCESS_TITLE);
  });

  it("processCount/anomalyCount 不超过可用进程名数量，且异常数至少为 1", () => {
    const config = resolveHackConsoleConfig({
      enabled: true,
      stages: [
        {
          id: "process",
          processNames: ["a", "b", "c"],
          processCount: 50,
          anomalyCount: 10,
        },
        { id: "math", types: ["unknown" as never, "modinv"], skipLabel: "  " },
      ],
    });
    const process = config.stages[0] as ResolvedProcessStage;
    expect(process.processCount).toBe(3);
    expect(process.anomalyCount).toBe(3);
    const math = config.stages[1] as ResolvedMathStage;
    expect(math.types).toEqual(["modinv"]);
    expect(math.skipLabel).toBe("换一题（-5 秒）");
  });
});

describe("第 1 关：进程清理", () => {
  it("开始：随机选 processCount 个进程（唯一名称 / 4 位 PID / 状态），anomalyCount 个异常；可复现", () => {
    const config = resolveHackConsoleConfig(rawConfig());
    const initial = createHackIntrusion(config);
    expect(initial.phase).toBe("intro");
    expect(initial.timeLeftMs).toBe(10000);

    const a = startHackIntrusion(initial, config, makeRng(11));
    const b = startHackIntrusion(initial, config, makeRng(11));
    expect(a).toEqual(b);
    expect(a.phase).toBe("process");
    expect(a.failure).toBeNull();
    expect(a.stageCleared).toBe(false);
    expect(a.processes).toHaveLength(4);
    expect(new Set(a.processes.map((p) => p.name)).size).toBe(4);
    expect(new Set(a.processes.map((p) => p.pid)).size).toBe(4);
    for (const item of a.processes) {
      expect(item.name).toMatch(/^proc_[abcd]$/);
      expect(item.pid).toBeGreaterThanOrEqual(1000);
      expect(item.pid).toBeLessThanOrEqual(9999);
      expect(item.terminated).toBe(false);
      expect(typeof item.anomaly).toBe("boolean");
    }
    expect(a.processes.filter((p) => p.anomaly)).toHaveLength(2);
    expect(activeHackStage(a, config)?.id).toBe("process");
  });

  it("点击异常 → 标记终止；全部异常终止 → stageCleared；重复点击已终止项无效", () => {
    const { config, state: s1, stage } = startWithStage({
      id: "process",
      timeLimitSec: 10,
      processCount: 4,
      anomalyCount: 2,
      wrongPenaltySec: 3,
      processNames: ["proc_a", "proc_b", "proc_c", "proc_d"],
    });
    const processStage = stage as ResolvedProcessStage;
    const bad = anomalies(s1);
    expect(bad).toHaveLength(2);
    const s2 = clickHackProcess(s1, bad[0]!.id, processStage);
    expect(s2.processes.find((p) => p.id === bad[0]!.id)?.terminated).toBe(true);
    expect(s2.processFeedback).toBe("terminated");
    expect(s2.stageCleared).toBe(false);
    // 重复点击已终止项不变
    expect(clickHackProcess(s2, bad[0]!.id, processStage)).toBe(s2);
    const s3 = clickHackProcess(s2, bad[1]!.id, processStage);
    expect(s3.stageCleared).toBe(true);
    expect(s3.timeLeftMs).toBe(s2.timeLeftMs);
    // 未知 id / 完成后点击无效
    expect(clickHackProcess(s3, "missing", processStage)).toBe(s3);
    expect(clickHackProcess(s3, s3.processes.find((p) => !p.anomaly)!.id, processStage)).toBe(s3);
    // 完成本关后推进（仅一关 → success）
    const done = advanceHackStage(s3, config, makeRng(1));
    expect(done.phase).toBe("success");
    expect(hackFailureText(s3, config)).toBeNull();
  });

  it("误点正常进程扣时并记录 wrong 反馈；扣到 0 即失败；清除反馈", () => {
    const { state: s1, stage } = startWithStage({
      id: "process",
      timeLimitSec: 5,
      processCount: 4,
      anomalyCount: 2,
      wrongPenaltySec: 3,
      processNames: ["proc_a", "proc_b", "proc_c", "proc_d"],
    });
    const processStage = stage as ResolvedProcessStage;
    const normal = s1.processes.find((p) => !p.anomaly)!;
    const s2 = clickHackProcess(s1, normal.id, processStage);
    expect(s2.timeLeftMs).toBe(2000);
    expect(s2.processFeedback).toBe("wrong");
    expect(s2.processWrongId).toBe(normal.id);
    expect(s2.processWrongNonce).toBe(1);
    expect(s2.failure).toBeNull();
    const cleared = clearHackProcessFeedback(s2);
    expect(cleared.processFeedback).toBe("none");
    expect(cleared.processWrongId).toBeNull();
    // 状态不是 wrong 时清除为无操作
    expect(clearHackProcessFeedback(cleared)).toBe(cleared);

    const s3 = clickHackProcess(s2, normal.id, processStage);
    expect(s3.timeLeftMs).toBe(0);
    expect(s3.failure).toBe("process-timeout");
    expect(s3.processWrongNonce).toBe(2);
    expect(s3.stageCleared).toBe(false);
    // 失败后点击无效
    expect(clickHackProcess(s3, anomalies(s3)[0]!.id, processStage)).toBe(s3);
  });

  it("倒计时推进：扣减、归零超时失败；本关完成后冻结计时", () => {
    const { state: s1, stage: stageRaw } = startWithStage({
      id: "process",
      timeLimitSec: 10,
      processCount: 4,
      anomalyCount: 2,
      wrongPenaltySec: 3,
      processNames: ["proc_a", "proc_b", "proc_c", "proc_d"],
    });
    const processStage = stageRaw as ResolvedProcessStage;
    expect(tickHackIntrusion(s1, 2500).timeLeftMs).toBe(7500);
    expect(tickHackIntrusion(s1, -100)).toBe(s1);
    expect(tickHackIntrusion(s1, Number.NaN)).toBe(s1);
    const failedState = tickHackIntrusion(s1, 10000);
    expect(failedState.failure).toBe("process-timeout");
    expect(failedState.timeLeftMs).toBe(0);
    expect(tickHackIntrusion(failedState, 1000)).toBe(failedState);

    let cleared = s1;
    for (const item of anomalies(s1)) cleared = clickHackProcess(cleared, item.id, processStage);
    expect(cleared.stageCleared).toBe(true);
    expect(tickHackIntrusion(cleared, 5000)).toBe(cleared);
    // 失败界面文案取当前关卡 failText
    expect(hackFailureText(failedState, onlyStage({ id: "process", failText: "自定义超时" }))).toBe("自定义超时");
  });

  it("超时后重试：重新随机本关（attempt+1）、满时间、失败清空；未失败时重试无效", () => {
    const config = onlyStage({
      id: "process",
      timeLimitSec: 10,
      processCount: 4,
      anomalyCount: 2,
      wrongPenaltySec: 3,
      processNames: ["proc_a", "proc_b", "proc_c", "proc_d"],
    });
    const s1 = startHackIntrusion(createHackIntrusion(config), config, makeRng(5));
    expect(retryHackStage(s1, config, makeRng(6))).toBe(s1);
    const failed = tickHackIntrusion(s1, 20000);
    expect(failed.failure).toBe("process-timeout");
    const retried = retryHackStage(failed, config, makeRng(99));
    expect(retried.phase).toBe("process");
    expect(retried.failure).toBeNull();
    expect(retried.stageCleared).toBe(false);
    expect(retried.attempt).toBe(1);
    expect(retried.timeLeftMs).toBe(10000);
    expect(retried.processes).toHaveLength(4);
    expect(retried.processes.filter((p) => p.anomaly)).toHaveLength(2);
    expect(retried.processes.every((p) => !p.terminated)).toBe(true);
  });
});

describe("第 2 关：恢复会话（序列记忆）", () => {
  const seqStageRaw = {
    id: "sequence" as const,
    timeLimitSec: 20,
    rounds: 2,
    startLength: 2,
    lengthIncrement: 1,
    flashMs: 100,
    gapMs: 20,
    wrongPenaltySec: 3,
    alphabet: "ABCD",
  };

  it("开始：按 rounds 生成变长序列（字符来自 alphabet），初始为显示阶段；可复现", () => {
    const config = onlyStage(seqStageRaw);
    const initial = createHackIntrusion(config);
    const a = startHackIntrusion(initial, config, makeRng(31));
    const b = startHackIntrusion(initial, config, makeRng(31));
    expect(a).toEqual(b);
    expect(a.phase).toBe("sequence");
    expect(a.timeLeftMs).toBe(20000);
    expect(a.sequenceRounds).toHaveLength(2);
    expect(a.sequenceRounds[0]).toHaveLength(2);
    expect(a.sequenceRounds[1]).toHaveLength(3);
    for (const round of a.sequenceRounds) {
      for (const ch of round) expect("ABCD".includes(ch)).toBe(true);
    }
    expect(a.sequenceRoundIndex).toBe(0);
    expect(a.sequencePhase).toBe("display");
    expect(a.sequenceInput).toEqual([]);
  });

  it("显示阶段禁用输入；显示结束进入输入阶段；逐字符匹配推进，整轮完成进入下一轮，全部完成 → stageCleared", () => {
    const { state: s1, stage } = startWithStage(seqStageRaw, 41);
    const sequenceStage = stage as ResolvedSequenceStage;
    const round0 = currentHackSequence(s1);
    const ignored = inputHackSequenceChar(s1, round0[0]!, sequenceStage);
    expect(ignored).toBe(s1);

    const s2 = finishHackSequenceDisplay(s1);
    expect(s2.sequencePhase).toBe("input");
    expect(finishHackSequenceDisplay(s2)).toBe(s2);

    const s3 = inputHackSequenceChar(s2, round0[0]!.toLowerCase(), sequenceStage);
    expect(s3.sequenceInput).toEqual([round0[0]]);
    expect(s3.sequencePhase).toBe("input");
    const s4 = inputHackSequenceChar(s3, round0[1]!, sequenceStage);
    expect(s4.sequenceRoundIndex).toBe(1);
    expect(s4.sequencePhase).toBe("display");
    expect(s4.sequenceInput).toEqual([]);
    expect(s4.sequenceFeedback).toBe("round-clear");
    expect(s4.stageCleared).toBe(false);

    const round1 = currentHackSequence(s4);
    expect(round1).toHaveLength(3);
    const s5 = finishHackSequenceDisplay(s4);
    expect(s5.sequencePhase).toBe("input");
    expect(s5.sequenceFeedback).toBe("none");
    let cur = s5;
    for (let i = 0; i < round1.length; i += 1) {
      cur = inputHackSequenceChar(cur, round1[i]!, sequenceStage);
      if (i < round1.length - 1) {
        expect(cur.stageCleared).toBe(false);
        expect(cur.sequenceInput).toHaveLength(i + 1);
      }
    }
    expect(cur.stageCleared).toBe(true);
    expect(cur.sequenceFeedback).toBe("correct");
    expect(cur.sequenceRoundIndex).toBe(1);
    expect(cur.sequenceInput).toEqual(round1);
  });

  it("输错：扣时、清空输入、回到显示阶段重播本轮（不换题）；不扣到 0 可继续", () => {
    const { state: s1, stage } = startWithStage(seqStageRaw, 43);
    const sequenceStage = stage as ResolvedSequenceStage;
    const input0 = finishHackSequenceDisplay(s1);
    const round0 = currentHackSequence(input0);
    // 先输入正确第一个字符
    const partial = inputHackSequenceChar(input0, round0[0]!, sequenceStage);
    const wrongChar = findWrongChar("ABCD", round0[1]!);
    const wrong = inputHackSequenceChar(partial, wrongChar, sequenceStage);
    expect(wrong.timeLeftMs).toBe(17000);
    expect(wrong.sequenceInput).toEqual([]);
    expect(wrong.sequencePhase).toBe("display");
    expect(wrong.sequenceFeedback).toBe("wrong");
    expect(wrong.sequenceRoundIndex).toBe(0);
    expect(currentHackSequence(wrong)).toEqual(round0);
    expect(wrong.failure).toBeNull();

    const replayed = finishHackSequenceDisplay(wrong);
    expect(replayed.sequencePhase).toBe("input");
    expect(replayed.sequenceFeedback).toBe("none");
    expect(currentHackSequence(replayed)).toEqual(round0);
    expect(replayed.timeLeftMs).toBe(17000);
  });

  it("不在 alphabet 内的字符忽略；字母不区分大小写", () => {
    const { state: s1, stage } = startWithStage(seqStageRaw, 47);
    const sequenceStage = stage as ResolvedSequenceStage;
    const input0 = finishHackSequenceDisplay(s1);
    const round0 = currentHackSequence(input0);
    expect(inputHackSequenceChar(input0, "Z", sequenceStage)).toBe(input0);
    expect(inputHackSequenceChar(input0, "1", sequenceStage)).toBe(input0);
    expect(inputHackSequenceChar(input0, "", sequenceStage)).toBe(input0);
    expect(inputHackSequenceChar(input0, "AB", sequenceStage)).toBe(input0);
    const lower = inputHackSequenceChar(input0, round0[0]!.toLowerCase(), sequenceStage);
    expect(lower.sequenceInput).toHaveLength(1);
    expect(lower.sequenceInput[0]).toBe(round0[0]);
  });

  it("输错扣到 0 即失败；总倒计时超时失败；重试重置为新序列与满时间", () => {
    const fastFail = onlyStage({ ...seqStageRaw, timeLimitSec: 2, wrongPenaltySec: 3 });
    let st = startHackIntrusion(createHackIntrusion(fastFail), fastFail, makeRng(51));
    st = finishHackSequenceDisplay(st);
    const round = currentHackSequence(st);
    const failed = inputHackSequenceChar(st, findWrongChar("ABCD", round[0]!), fastFail.stages[0] as ResolvedSequenceStage);
    expect(failed.failure).toBe("sequence-timeout");
    expect(failed.timeLeftMs).toBe(0);
    // 失败后输入无效
    expect(inputHackSequenceChar(failed, round[0]!, fastFail.stages[0] as ResolvedSequenceStage)).toBe(failed);

    const { state: s1, stage } = startWithStage(seqStageRaw, 53);
    const sequenceStage = stage as ResolvedSequenceStage;
    const timeout = tickHackIntrusion(s1, 20000);
    expect(timeout.failure).toBe("sequence-timeout");
    expect(timeout.timeLeftMs).toBe(0);

    const config = onlyStage(seqStageRaw);
    const retried = retryHackStage(timeout, config, makeRng(77));
    expect(retried.failure).toBeNull();
    expect(retried.attempt).toBe(1);
    expect(retried.timeLeftMs).toBe(20000);
    expect(retried.sequenceRoundIndex).toBe(0);
    expect(retried.sequencePhase).toBe("display");
    expect(retried.sequenceRounds).toHaveLength(2);
    expect(retried.sequenceRounds[0]).toHaveLength(2);
    expect(retried.sequenceRounds[1]).toHaveLength(3);
    // 重播不重置总倒计时
    expect(tickHackIntrusion(retried, 4000).timeLeftMs).toBe(16000);
    void sequenceStage;
  });

  it("replayHackSequence：输入阶段 → 清空并回到显示阶段；显示阶段为无操作；不扣时", () => {
    const { state: s1, stage } = startWithStage(seqStageRaw, 57);
    const sequenceStage = stage as ResolvedSequenceStage;
    const input0 = finishHackSequenceDisplay(s1);
    const round = currentHackSequence(input0);
    const partial = inputHackSequenceChar(input0, round[0]!, sequenceStage);
    const replayed = replayHackSequence(partial);
    expect(replayed.sequencePhase).toBe("display");
    expect(replayed.sequenceInput).toEqual([]);
    expect(replayed.timeLeftMs).toBe(partial.timeLeftMs);
    expect(replayHackSequence(replayed)).toBe(replayed);
  });

  it("阶段顺序：sequence → math 的推进", () => {
    const config = resolveHackConsoleConfig({
      enabled: true,
      stages: [seqStageRaw, { id: "math", questionCount: 1, types: ["xor"] }],
    });
    let st = startHackIntrusion(createHackIntrusion(config), config, makeRng(61));
    const sequenceStage = config.stages[0] as ResolvedSequenceStage;
    while (!st.stageCleared) {
      if (st.sequencePhase === "display") {
        st = finishHackSequenceDisplay(st);
      } else {
        const seq = currentHackSequence(st);
        st = inputHackSequenceChar(st, seq[st.sequenceInput.length]!, sequenceStage);
      }
    }
    expect(st.phase).toBe("sequence");
    const next = advanceHackStage(st, config, makeRng(62));
    expect(next.phase).toBe("math");
    expect(next.stageIndex).toBe(1);
    expect(next.timeLeftMs).toBe(45000);
    expect(next.sequenceRounds).toEqual([]);
  });
});

describe("第 3 关：密钥破解（复用 hackerMath）", () => {
  const mathStageRaw = {
    id: "math" as const,
    timeLimitSec: 30,
    questionCount: 2,
    wrongPenaltySec: 5,
    wrongText: "密钥不对，再算一次。",
    skipLabel: "换一题（-5 秒）",
    types: ["xor", "modinv"] as const,
  };

  it("开始：从 types 生成 questionCount 道题，每题独立倒计时", () => {
    const config = onlyStage({ ...mathStageRaw, types: [...mathStageRaw.types] });
    const st = startHackIntrusion(createHackIntrusion(config), config, makeRng(71));
    expect(st.phase).toBe("math");
    expect(st.timeLeftMs).toBe(30000);
    expect(st.mathQuestions).toHaveLength(2);
    expect(new Set(st.mathQuestions.map((q) => q.type))).toEqual(new Set(["xor", "modinv"]));
    for (const q of st.mathQuestions) expect(checkMathAnswer(q, q.answer)).toBe(true);
    expect(st.mathIndex).toBe(0);
    expect(st.mathFeedback).toBe("none");
  });

  it("答错扣时并显示 wrong 反馈；修改输入清除错误；答对冻结计时、切题重置满时间、全部完成 → stageCleared", () => {
    const { state: s1, stage } = startWithStage({ ...mathStageRaw, types: [...mathStageRaw.types] }, 73);
    const mathStage = stage as ResolvedMathStage;
    // 空输入不处理
    expect(submitHackMathAnswer(s1, mathStage)).toBe(s1);
    const typed = setHackMathInput(s1, "not-an-answer");
    expect(typed.mathInput).toBe("not-an-answer");
    const wrong = submitHackMathAnswer(typed, mathStage);
    expect(wrong.mathFeedback).toBe("wrong");
    expect(wrong.timeLeftMs).toBe(25000);
    expect(wrong.failure).toBeNull();
    const retyped = setHackMathInput(wrong, "x");
    expect(retyped.mathFeedback).toBe("none");
    expect(retyped.mathInput).toBe("x");

    const q0 = wrong.mathQuestions[0] as HackerMathQuestion;
    const answered = submitHackMathAnswer(setHackMathInput(retyped, q0.answer), mathStage);
    expect(answered.mathFeedback).toBe("correct");
    expect(answered.mathInput).toBe("");
    // 答对反馈期间冻结计时且不接受改题/提交
    expect(tickHackIntrusion(answered, 5000)).toBe(answered);
    expect(setHackMathInput(answered, "1")).toBe(answered);
    expect(skipHackMathQuestion(answered, mathStage)).toBe(answered);
    expect(advanceHackMathQuestion(answered, mathStage).mathIndex).toBe(1);
    const nextQ = advanceHackMathQuestion(answered, mathStage);
    expect(nextQ.timeLeftMs).toBe(30000);
    expect(nextQ.mathFeedback).toBe("none");

    const q1 = nextQ.mathQuestions[1] as HackerMathQuestion;
    const answered2 = submitHackMathAnswer(setHackMathInput(nextQ, q1.answer), mathStage);
    expect(answered2.mathFeedback).toBe("correct");
    const cleared = advanceHackMathQuestion(answered2, mathStage);
    expect(cleared.stageCleared).toBe(true);
    expect(cleared.phase).toBe("math");
    const done = advanceHackStage(cleared, onlyStage({ ...mathStageRaw, types: [...mathStageRaw.types] }), makeRng(74));
    expect(done.phase).toBe("success");
    expect(done.failure).toBeNull();
  });

  it("换一题：扣时、替换为同题型新题、重置输入；扣到 0 或超时失败", () => {
    const { state: s1, stage } = startWithStage({ ...mathStageRaw, types: [...mathStageRaw.types] }, 79);
    const mathStage = stage as ResolvedMathStage;
    const before = s1.mathQuestions[0] as HackerMathQuestion;
    const typed = setHackMathInput(s1, "42");
    const skipped = skipHackMathQuestion(typed, mathStage, makeRng(123));
    expect(skipped.timeLeftMs).toBe(25000);
    expect(skipped.mathInput).toBe("");
    expect(skipped.mathIndex).toBe(0);
    expect(skipped.mathQuestions[0]?.type).toBe(before.type);
    expect(skipped.mathQuestions[0]?.prompt).not.toBe(before.prompt);
    expect(checkMathAnswer(skipped.mathQuestions[0]!, skipped.mathQuestions[0]!.answer)).toBe(true);
    expect(tickHackIntrusion(skipped, 5000).timeLeftMs).toBe(20000);

    const urgent = onlyStage({ ...mathStageRaw, timeLimitSec: 3, types: [...mathStageRaw.types] });
    const urgentState = startHackIntrusion(createHackIntrusion(urgent), urgent, makeRng(81));
    const failedBySkip = skipHackMathQuestion(urgentState, urgent.stages[0] as ResolvedMathStage, makeRng(82));
    expect(failedBySkip.failure).toBe("math-timeout");
    expect(failedBySkip.timeLeftMs).toBe(0);

    const almost = tickHackIntrusion(s1, 26000);
    expect(almost.timeLeftMs).toBe(4000);
    const failedByWrong = submitHackMathAnswer(setHackMathInput(almost, "wrong"), mathStage);
    expect(failedByWrong.failure).toBe("math-timeout");
    expect(failedByWrong.timeLeftMs).toBe(0);

    const timedOut = tickHackIntrusion(s1, 30000);
    expect(timedOut.failure).toBe("math-timeout");

    const retried = retryHackStage(timedOut, onlyStage({ ...mathStageRaw, types: [...mathStageRaw.types] }), makeRng(83));
    expect(retried.failure).toBeNull();
    expect(retried.attempt).toBe(1);
    expect(retried.mathIndex).toBe(0);
    expect(retried.timeLeftMs).toBe(30000);
    expect(retried.mathQuestions).toHaveLength(2);
    expect(retried.mathQuestions.every((q) => checkMathAnswer(q, q.answer))).toBe(true);
  });
});

describe("总流程：三关顺序 / 全部通过 / 重试", () => {
  it("process → sequence → math 依次通过 → success；全程无 failure、attempt 保持 0", () => {
    const config = resolveHackConsoleConfig(rawConfig());
    let st = startHackIntrusion(createHackIntrusion(config), config, makeRng(91));
    expect(st.phase).toBe("process");

    // 第 1 关
    const processStage = config.stages[0] as ResolvedProcessStage;
    for (const item of anomalies(st)) st = clickHackProcess(st, item.id, processStage);
    expect(st.stageCleared).toBe(true);
    st = advanceHackStage(st, config, makeRng(92));
    expect(st.phase).toBe("sequence");
    expect(st.stageIndex).toBe(1);
    expect(st.timeLeftMs).toBe(20000);

    // 第 2 关
    const sequenceStage = config.stages[1] as ResolvedSequenceStage;
    let guard = 0;
    while (!st.stageCleared && guard < 100) {
      guard += 1;
      if (st.sequencePhase === "display") {
        st = finishHackSequenceDisplay(st);
      } else {
        const seq = currentHackSequence(st);
        st = inputHackSequenceChar(st, seq[st.sequenceInput.length]!, sequenceStage);
      }
    }
    expect(st.stageCleared).toBe(true);
    st = advanceHackStage(st, config, makeRng(93));
    expect(st.phase).toBe("math");
    expect(st.stageIndex).toBe(2);
    expect(st.timeLeftMs).toBe(30000);

    // 第 3 关
    const mathStage = config.stages[2] as ResolvedMathStage;
    while (st.phase === "math" && !st.stageCleared) {
      if (st.mathFeedback === "correct") {
        st = advanceHackMathQuestion(st, mathStage);
      } else {
        const q = st.mathQuestions[st.mathIndex] as HackerMathQuestion;
        st = submitHackMathAnswer(setHackMathInput(st, q.answer), mathStage);
      }
    }
    expect(st.stageCleared).toBe(true);
    st = advanceHackStage(st, config, makeRng(94));
    expect(st.phase).toBe("success");
    expect(st.failure).toBeNull();
    expect(st.attempt).toBe(0);
    expect(st.timeLeftMs).toBe(0);
    // success 后 tick / advance / retry 均无操作；intro 阶段 tick 无操作
    expect(tickHackIntrusion(st, 1000)).toBe(st);
    expect(advanceHackStage(st, config)).toBe(st);
    expect(retryHackStage(st, config)).toBe(st);
    const intro = createHackIntrusion(config);
    expect(tickHackIntrusion(intro, 1000)).toBe(intro);
    expect(advanceHackStage(intro, config)).toBe(intro);
  });

  it("配置仅部分阶段时按数组顺序执行（math → process），且阶段标题取配置默认/自定义", () => {
    const config = resolveHackConsoleConfig({
      enabled: true,
      stages: [
        { id: "math", questionCount: 1, types: ["modinv"] },
        { id: "process", processCount: 2, anomalyCount: 1, processNames: ["x", "y"] },
      ],
    });
    expect(config.stages.map((s) => s.id)).toEqual(["math", "process"]);
    let st = startHackIntrusion(createHackIntrusion(config), config, makeRng(101));
    expect(st.phase).toBe("math");
    expect(activeHackStage(st, config)?.title).toBe(DEFAULT_HACK_MATH_TITLE);
    const mathStage = config.stages[0] as ResolvedMathStage;
    const q = st.mathQuestions[0] as HackerMathQuestion;
    st = submitHackMathAnswer(setHackMathInput(st, q.answer), mathStage);
    st = advanceHackMathQuestion(st, mathStage);
    expect(st.stageCleared).toBe(true);
    st = advanceHackStage(st, config, makeRng(102));
    expect(st.phase).toBe("process");
    expect(activeHackStage(st, config)?.title).toBe(DEFAULT_HACK_PROCESS_TITLE);
    const processStage = config.stages[1] as ResolvedProcessStage;
    for (const item of anomalies(st)) st = clickHackProcess(st, item.id, processStage);
    expect(st.stageCleared).toBe(true);
    st = advanceHackStage(st, config, makeRng(103));
    expect(st.phase).toBe("success");
  });

  it("失败重试发生在当前失败关卡（例如 sequence 失败仍从 sequence 重来）", () => {
    const config = resolveHackConsoleConfig(rawConfig());
    let st = startHackIntrusion(createHackIntrusion(config), config, makeRng(111));
    const processStage = config.stages[0] as ResolvedProcessStage;
    for (const item of anomalies(st)) st = clickHackProcess(st, item.id, processStage);
    st = advanceHackStage(st, config, makeRng(112));
    expect(st.phase).toBe("sequence");
    const seqStage = config.stages[1] as ResolvedSequenceStage;
    st = finishHackSequenceDisplay(st);
    const round = currentHackSequence(st);
    const wrongChar = findWrongChar(seqStage.alphabet, round[0]!);
    // 连续输错直到失败（20s / 每次 3s → 第 7 次扣到 0）
    for (let i = 0; i < 10 && !st.failure; i += 1) {
      if (st.sequencePhase === "display") st = finishHackSequenceDisplay(st);
      st = inputHackSequenceChar(st, wrongChar, seqStage);
    }
    expect(st.failure).toBe("sequence-timeout");
    expect(hackFailureText(st, config)).toBe("会话序列错乱。重新来一次？");
    const retried = retryHackStage(st, config, makeRng(113));
    expect(retried.phase).toBe("sequence");
    expect(retried.stageIndex).toBe(1);
    expect(retried.failure).toBeNull();
    expect(retried.timeLeftMs).toBe(20000);
    expect(retried.attempt).toBe(1);
    // 重试后第 1 关的状态为清空状态，仍需重玩第 2 关
    expect(retried.processes).toEqual([]);
    expect(retried.sequencePhase).toBe("display");
  });

  it("时间辅助：hackSecondsLeft 向上取整；默认时间限制毫秒", () => {
    expect(hackSecondsLeft(0)).toBe(0);
    expect(hackSecondsLeft(-5)).toBe(0);
    expect(hackSecondsLeft(1)).toBe(1);
    expect(hackSecondsLeft(20000)).toBe(20);
    expect(hackSecondsLeft(19999)).toBe(20);
    expect(hackSecondsLeft(Number.NaN)).toBe(0);
  });
});

describe("触屏限时放宽 50%（T-456 / §22.2）", () => {
  function touchBase(): ResolvedHackConsoleConfig {
    return resolveHackConsoleConfig(
      rawConfig({
        stages: [
          { id: "process", timeLimitSec: 20, processCount: 4, anomalyCount: 2, wrongPenaltySec: 3 },
          { id: "sequence", timeLimitSec: 30, rounds: 2, startLength: 2, wrongPenaltySec: 3 },
          { id: "math", timeLimitSec: 45, questionCount: 2, wrongPenaltySec: 5 },
        ] as HackConsoleConfig["stages"],
      }),
    );
  }

  it("非触屏原样返回同一配置对象（桌面端不变）", () => {
    const base = touchBase();
    expect(applyTouchTimeLimitToHackConfig(base, false)).toBe(base);
    expect(base.stages.map((stage) => stage.timeLimitSec)).toEqual([20, 30, 45]);
  });

  it("触屏：每关限时 × 1.5（20→30、30→45、45→67.5），扣时惩罚不变", () => {
    const touch = applyTouchTimeLimitToHackConfig(touchBase(), true);
    expect(touch.stages.map((stage) => stage.timeLimitSec)).toEqual([30, 45, 67.5]);
    expect(touch.stages.map((stage) => stage.wrongPenaltySec)).toEqual([3, 3, 5]);
  });

  it("初始化/开始/下一关/重试/数学换题均使用有效限时；超时按 1.5 倍边界", () => {
    const touch = applyTouchTimeLimitToHackConfig(touchBase(), true);
    const created = createHackIntrusion(touch);
    expect(created.timeLeftMs).toBe(30_000);
    let st = startHackIntrusion(created, touch, makeRng(201));
    expect(st.phase).toBe("process");
    expect(st.timeLeftMs).toBe(30_000);
    // 20 秒后不超时；到 30 秒边界才超时
    st = tickHackIntrusion(st, 20_000);
    expect(st.failure).toBeNull();
    st = tickHackIntrusion(st, 10_000);
    expect(st.failure).toBe("process-timeout");
    const retried = retryHackStage(st, touch, makeRng(202));
    expect(retried.timeLeftMs).toBe(30_000);
    // 误点正常进程仍扣 3 秒（惩罚不变）
    const processStage = touch.stages[0] as ResolvedProcessStage;
    const normal = retried.processes.find((item) => !item.anomaly)!;
    const wrongClick = clickHackProcess(retried, normal.id, processStage);
    expect(wrongClick.timeLeftMs).toBe(27_000);
    // 进入下一关：sequence 45 秒
    let cur = retried;
    for (const item of cur.processes.filter((p) => p.anomaly)) cur = clickHackProcess(cur, item.id, processStage);
    expect(cur.stageCleared).toBe(true);
    cur = advanceHackStage(cur, touch, makeRng(203));
    expect(cur.phase).toBe("sequence");
    expect(cur.timeLeftMs).toBe(45_000);
    // 序列关错一次扣 3 秒
    const seqStage = touch.stages[1] as ResolvedSequenceStage;
    cur = finishHackSequenceDisplay(cur);
    const round = currentHackSequence(cur);
    const wrongChar = Array.from(seqStage.alphabet).find((ch) => ch.toUpperCase() !== round[0]!.toUpperCase())!;
    const seqWrong = inputHackSequenceChar(cur, wrongChar, seqStage);
    expect(seqWrong.timeLeftMs).toBe(42_000);
    // 进入数学关：67.5 秒；答错扣 5 秒；答对换题重置为 67.5 秒
    let mathState: HackIntrusionState = {
      ...cur,
      sequenceFeedback: "correct",
      stageCleared: true,
    };
    mathState = advanceHackStage(mathState, touch, makeRng(204));
    expect(mathState.phase).toBe("math");
    expect(mathState.timeLeftMs).toBe(67_500);
    const mathStage = touch.stages[2] as ResolvedMathStage;
    const q = mathState.mathQuestions[0]!;
    const wrongAns = "zz"; // 非数字/非十六进制：必然判错
    const mathWrong = submitHackMathAnswer(setHackMathInput(mathState, wrongAns), mathStage);
    expect(mathWrong.timeLeftMs).toBe(62_500);
    const mathRight = submitHackMathAnswer(setHackMathInput(mathState, q.answer), mathStage);
    const nextQ = advanceHackMathQuestion(mathRight, mathStage);
    if (!nextQ.stageCleared) expect(nextQ.timeLeftMs).toBe(67_500);
    // 超时判定：数学关 67.5 秒边界
    const almost = tickHackIntrusion(mathState, 67_400);
    expect(almost.failure).toBeNull();
    const timeout = tickHackIntrusion(almost, 100);
    expect(timeout.failure).toBe("math-timeout");
  });
});
