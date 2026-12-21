import { describe, expect, it } from "vitest";
import {
  DEFAULT_HACKER_ENTER_CHAPTER_ID,
  DEFAULT_HACKER_FLAG,
  DEFAULT_HACKER_MATH_GUIDE_TEXT,
  DEFAULT_HACKER_MATH_QUESTION_COUNT,
  DEFAULT_HACKER_MATH_TIME_LIMIT_SEC,
  DEFAULT_HACKER_MATH_TIMEOUT_TEXT,
  DEFAULT_HACKER_MATH_TITLE,
  DEFAULT_HACKER_MATH_TYPES,
  DEFAULT_HACKER_MATH_WRONG_PENALTY_SEC,
  DEFAULT_HACKER_MATH_WRONG_TEXT,
  DEFAULT_HACKER_TIME_LIMIT_SEC,
  FIREWALL_PENALTY_MS,
  MOUNT_DURATION_MS,
  advanceMathQuestion,
  applyTouchTimeLimitToHackerConfig,
  clickFirewallNode,
  clickScanNode,
  createHackerGame,
  formatMountProgress,
  generateShortCode,
  hackerFailureText,
  hackerMathPenaltyMs,
  hackerMathTimeLimitMs,
  hackerSecondsLeft,
  hackerStageGuide,
  hackerTimeLimitMs,
  isHackerStageActive,
  isShortCodeMatch,
  normalizeShortCode,
  resolveHackerConfig,
  retryHacker,
  setInjectInput,
  setMathInput,
  skipMathQuestion,
  startHackerGame,
  submitInjectCode,
  submitMathAnswer,
  tickHacker,
  type HackerGameState,
  type ResolvedHackerConfig,
} from "./hacker";
import type { HackerMathQuestion } from "./hackerMath";

/** 可复现的伪随机数生成器（仅为测试提供确定布局，不用于生产）。 */
function makeRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** 默认配置（math 缺省 → 启用第 4 阶段，共 4 阶段）。 */
const defaultConfig = resolveHackerConfig(undefined);
/** 关闭第 4 阶段的配置（用于验证原有三阶段流程仍可走通）。 */
const config = resolveHackerConfig({ fileId: "wk_backup.img", math: { enabled: false } });

function startScan(rng = makeRng(7)): HackerGameState {
  return startHackerGame(createHackerGame(config, rng), config, rng);
}

/** 依次点击全部开放端口，直到进入防火墙阶段。 */
function solveScan(state: HackerGameState, rng = makeRng(11)): HackerGameState {
  let next = state;
  for (const node of state.scanNodes.filter((item) => item.open)) {
    next = clickScanNode(next, node.id, config, rng);
  }
  return next;
}

/** 依次点击全部同源真实端口对，直到进入会话注入阶段。 */
function solveFirewall(state: HackerGameState, rng = makeRng(13)): HackerGameState {
  let next = state;
  const services = state.firewallNodes.filter((node) => node.kind === "service");
  const visited = new Set<string>();
  for (const node of services) {
    if (visited.has(node.id)) continue;
    const partner = services.find((item) => item.id !== node.id && item.pairId === node.pairId);
    if (!partner || visited.has(partner.id)) continue;
    next = clickFirewallNode(next, node.id, config, rng);
    next = clickFirewallNode(next, partner.id, config, rng);
    visited.add(node.id);
    visited.add(partner.id);
  }
  return next;
}

describe("resolveHackerConfig / 配置默认值", () => {
  it("缺省使用内置默认值（倒计时 45 秒、chapter-02、hackCompleted、math 默认启用）", () => {
    expect(defaultConfig.title).toBe("黑客控制台 v0.3");
    expect(defaultConfig.fileId).toBe("wk_backup.img");
    expect(defaultConfig.timeLimitSec).toBe(DEFAULT_HACKER_TIME_LIMIT_SEC);
    expect(defaultConfig.enterChapterId).toBe(DEFAULT_HACKER_ENTER_CHAPTER_ID);
    expect(defaultConfig.flag).toBe(DEFAULT_HACKER_FLAG);
    expect(hackerTimeLimitMs(defaultConfig)).toBe(DEFAULT_HACKER_TIME_LIMIT_SEC * 1000);
    // T-423：math 缺省时内置默认（启用、2 题、45 秒、错题/换题扣 5 秒、5 类题型）
    expect(defaultConfig.math.enabled).toBe(true);
    expect(defaultConfig.math.questionCount).toBe(DEFAULT_HACKER_MATH_QUESTION_COUNT);
    expect(defaultConfig.math.questionCount).toBe(2);
    expect(defaultConfig.math.timeLimitSec).toBe(DEFAULT_HACKER_MATH_TIME_LIMIT_SEC);
    expect(defaultConfig.math.timeLimitSec).toBe(45);
    expect(defaultConfig.math.wrongPenaltySec).toBe(DEFAULT_HACKER_MATH_WRONG_PENALTY_SEC);
    expect(defaultConfig.math.wrongPenaltySec).toBe(5);
    expect(defaultConfig.math.types).toEqual([...DEFAULT_HACKER_MATH_TYPES]);
    expect(defaultConfig.math.types).toEqual(["rsa", "xor", "congruence", "checksum", "radix"]);
    expect(defaultConfig.math.title).toBe(DEFAULT_HACKER_MATH_TITLE);
    expect(defaultConfig.math.title).toBe("密钥破解");
    expect(defaultConfig.math.guideText).toBe(DEFAULT_HACKER_MATH_GUIDE_TEXT);
    expect(defaultConfig.math.wrongText).toBe(DEFAULT_HACKER_MATH_WRONG_TEXT);
    expect(defaultConfig.math.timeoutText).toBe(DEFAULT_HACKER_MATH_TIMEOUT_TEXT);
    expect(defaultConfig.math.skipLabel).toBe("换一题（-5 秒）");
    expect(hackerMathTimeLimitMs(defaultConfig)).toBe(45_000);
    expect(hackerMathPenaltyMs(defaultConfig)).toBe(5000);
  });

  it("读取 content.hackerConsole 字段；非法 timeLimitSec 回退默认值", () => {
    const custom = resolveHackerConfig({
      fileId: "demo.img",
      title: "演示控制台",
      targetLabel: "演示镜像",
      timeLimitSec: 20,
      successText: "已接管 demo-host",
      mountText: "正在挂载 demo.img … 100%",
      enterChapterId: "chapter-02",
      flag: "demoDone",
    });
    expect(custom.fileId).toBe("demo.img");
    expect(custom.title).toBe("演示控制台");
    expect(custom.timeLimitSec).toBe(20);
    expect(custom.successText).toBe("已接管 demo-host");
    expect(custom.flag).toBe("demoDone");
    expect(custom.math.enabled).toBe(true);
    expect(resolveHackerConfig({ fileId: "a", timeLimitSec: -5 }).timeLimitSec).toBe(DEFAULT_HACKER_TIME_LIMIT_SEC);
    expect(resolveHackerConfig({ fileId: "a", timeLimitSec: 0 }).timeLimitSec).toBe(DEFAULT_HACKER_TIME_LIMIT_SEC);
  });

  it("读取 math 配置（与 chapter-01 字段一致）；非法值回退默认", () => {
    const custom = resolveHackerConfig({
      fileId: "wk_backup.img",
      math: {
        enabled: true,
        questionCount: 3,
        timeLimitSec: 30,
        wrongPenaltySec: 8,
        types: ["xor", "rsa", "xor", "unknown" as never],
        title: "解锁口令",
        guideText: "自定义引导",
        wrongText: "自定义错题",
        timeoutText: "自定义超时",
        skipLabel: "跳过",
      },
    });
    expect(custom.math).toEqual({
      enabled: true,
      questionCount: 3,
      timeLimitSec: 30,
      wrongPenaltySec: 8,
      types: ["xor", "rsa"],
      title: "解锁口令",
      guideText: "自定义引导",
      wrongText: "自定义错题",
      timeoutText: "自定义超时",
      skipLabel: "跳过",
    });
    expect(hackerMathTimeLimitMs(custom)).toBe(30_000);
    expect(hackerMathPenaltyMs(custom)).toBe(8000);

    expect(resolveHackerConfig({ fileId: "a", math: { enabled: false } }).math.enabled).toBe(false);
    const fallback = resolveHackerConfig({
      fileId: "a",
      math: { questionCount: 0, timeLimitSec: -1, wrongPenaltySec: -2, types: [], title: "  " },
    });
    expect(fallback.math.enabled).toBe(true);
    expect(fallback.math.questionCount).toBe(DEFAULT_HACKER_MATH_QUESTION_COUNT);
    expect(fallback.math.timeLimitSec).toBe(DEFAULT_HACKER_MATH_TIME_LIMIT_SEC);
    expect(fallback.math.wrongPenaltySec).toBe(DEFAULT_HACKER_MATH_WRONG_PENALTY_SEC);
    expect(fallback.math.types).toEqual([...DEFAULT_HACKER_MATH_TYPES]);
    expect(fallback.math.title).toBe(DEFAULT_HACKER_MATH_TITLE);
    // 错误扣秒为 0 是合法配置；skipLabel 缺省文案跟随扣秒数
    const zeroPenalty = resolveHackerConfig({ fileId: "a", math: { wrongPenaltySec: 0 } });
    expect(zeroPenalty.math.wrongPenaltySec).toBe(0);
    expect(zeroPenalty.math.skipLabel).toBe("换一题（-0 秒）");
    const customPenalty = resolveHackerConfig({ fileId: "a", math: { wrongPenaltySec: 7 } });
    expect(customPenalty.math.skipLabel).toBe("换一题（-7 秒）");
  });
});

describe("短码生成与校验", () => {
  it("生成 XX-XX 形式的大写短码，且不包含易混淆字符", () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const code = generateShortCode(makeRng(seed));
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]{2}-[A-HJ-NP-Z2-9]{2}$/);
    }
  });

  it("同一随机序列生成结果可复现", () => {
    const a = generateShortCode(makeRng(99));
    const b = generateShortCode(makeRng(99));
    expect(a).toBe(b);
  });

  it("规范化忽略大小写、空白与连字符", () => {
    expect(normalizeShortCode(" ab-cd ")).toBe("ABCD");
    expect(normalizeShortCode("a b c d")).toBe("ABCD");
    expect(isShortCodeMatch("AB-CD", " ab cd ")).toBe(true);
    expect(isShortCodeMatch("AB-CD", "ab-cd")).toBe(true);
    expect(isShortCodeMatch("AB-CD", "AB-CE")).toBe(false);
    expect(isShortCodeMatch("AB-CD", "")).toBe(false);
    expect(isShortCodeMatch("", "")).toBe(false);
  });
});

describe("挂载进度文案", () => {
  it("替换 mountText 中的百分比", () => {
    expect(formatMountProgress("正在挂载 demo.img … 100%", 37)).toBe("正在挂载 demo.img … 37%");
    expect(formatMountProgress("正在挂载 demo.img … 100%", 0)).toBe("正在挂载 demo.img … 0%");
    expect(formatMountProgress("正在挂载 demo.img … 100%", 150)).toBe("正在挂载 demo.img … 100%");
  });

  it("无百分比时追加进度", () => {
    expect(formatMountProgress("正在挂载 demo.img", 55)).toBe("正在挂载 demo.img 55%");
  });

  it("挂载动画时长约 1.5 秒", () => {
    expect(MOUNT_DURATION_MS).toBe(1500);
  });
});

describe("阶段① 端口扫描", () => {
  it("初始为 intro，点击开始进入 scan 并生成开放与关闭端口", () => {
    const intro = createHackerGame(config, makeRng(1));
    expect(intro.phase).toBe("intro");
    expect(tickHacker(intro, 10_000).timeLeftMs).toBe(hackerTimeLimitMs(config));

    const scan = startScan();
    expect(scan.phase).toBe("scan");
    expect(scan.timeLeftMs).toBe(hackerTimeLimitMs(config));
    expect(scan.scanNodes).toHaveLength(8);
    const open = scan.scanNodes.filter((node) => node.open);
    expect(open).toHaveLength(4);
    expect(new Set(scan.scanNodes.map((node) => node.port)).size).toBe(8);
  });

  it("点击关闭端口或已点亮端口无效；点亮全部开放端口后进入防火墙并重置倒计时", () => {
    const scan = startScan();
    const closed = scan.scanNodes.find((node) => !node.open)!;
    expect(clickScanNode(scan, closed.id, config, makeRng())).toBe(scan);

    let state = tickHacker(scan, 5000);
    const open = state.scanNodes.filter((node) => node.open);
    for (let i = 0; i < open.length - 1; i += 1) {
      state = clickScanNode(state, open[i]!.id, config, makeRng(20 + i));
      expect(state.phase).toBe("scan");
      // 重复点击已点亮节点不改变状态
      const again = clickScanNode(state, open[i]!.id, config, makeRng());
      expect(again).toBe(state);
    }
    const done = clickScanNode(state, open[open.length - 1]!.id, config, makeRng(31));
    expect(done.phase).toBe("firewall");
    expect(done.timeLeftMs).toBe(hackerTimeLimitMs(config));
    expect(done.firewallNodes.length).toBeGreaterThan(0);
    expect(done.firewallNodes.filter((node) => node.kind === "service")).toHaveLength(6);
    expect(done.firewallNodes.filter((node) => node.kind === "honeypot")).toHaveLength(2);
  });

  it("倒计时归零：扫描超时失败，不推进阶段", () => {
    const scan = tickHacker(startScan(), 2000);
    const failed = tickHacker(scan, hackerTimeLimitMs(config));
    expect(failed.failure).toBe("scan-timeout");
    expect(failed.timeLeftMs).toBe(0);
    expect(failed.phase).toBe("scan");
    // 失败后计时/点击均无效果
    expect(tickHacker(failed, 1000)).toBe(failed);
    expect(clickScanNode(failed, failed.scanNodes.find((n) => n.open)!.id, config, makeRng())).toBe(failed);
    expect(hackerFailureText(failed.failure)).toBe("扫描超时。重新来一次？");
  });

  it("重试：从扫描阶段重新开始，倒计时重置，attempt +1，不写任何存档字段", () => {
    const failed = tickHacker(startScan(), hackerTimeLimitMs(config) + 1);
    expect(failed.failure).toBe("scan-timeout");
    const retried = retryHacker(failed, config, makeRng(77));
    expect(retried.phase).toBe("scan");
    expect(retried.failure).toBeNull();
    expect(retried.timeLeftMs).toBe(hackerTimeLimitMs(config));
    expect(retried.attempt).toBe(1);
    expect(retried.scanNodes.every((node) => !node.lit)).toBe(true);
  });
});

describe("阶段② 防火墙", () => {
  function enterFirewall(rng = makeRng(7)): HackerGameState {
    return solveScan(startScan(rng), makeRng(21));
  }

  it("点击两个同来源端口对 → 配对成功，不清空进度", () => {
    const fw = enterFirewall();
    const services = fw.firewallNodes.filter((node) => node.kind === "service");
    const first = services[0]!;
    const partner = services.find((node) => node.id !== first.id && node.pairId === first.pairId)!;
    let state = clickFirewallNode(fw, first.id, config, makeRng());
    expect(state.selectedFirewallId).toBe(first.id);
    state = clickFirewallNode(state, partner.id, config, makeRng());
    expect(state.selectedFirewallId).toBeNull();
    expect(state.firewallFeedback).toBe("matched");
    expect(state.firewallNodes.find((n) => n.id === first.id)?.matched).toBe(true);
    expect(state.firewallNodes.find((n) => n.id === partner.id)?.matched).toBe(true);
    expect(state.phase).toBe("firewall");
    // 已匹配节点不可再点击
    expect(clickFirewallNode(state, first.id, config, makeRng())).toBe(state);
  });

  it("点击红色蜜罐节点：扣除 3 秒，选中态清空", () => {
    const fw = enterFirewall();
    const honey = fw.firewallNodes.find((node) => node.kind === "honeypot")!;
    const state = clickFirewallNode(fw, honey.id, config, makeRng());
    expect(state.timeLeftMs).toBe(fw.timeLeftMs - FIREWALL_PENALTY_MS);
    expect(state.firewallFeedback).toBe("honeypot");
    expect(state.selectedFirewallId).toBeNull();
    expect(state.phase).toBe("firewall");
  });

  it("点击不匹配的端口对：扣除 3 秒并清空选中", () => {
    const fw = enterFirewall();
    const services = fw.firewallNodes.filter((node) => node.kind === "service");
    const first = services[0]!;
    const other = services.find((node) => node.pairId !== first.pairId)!;
    let state = clickFirewallNode(fw, first.id, config, makeRng());
    state = clickFirewallNode(state, other.id, config, makeRng());
    expect(state.timeLeftMs).toBe(fw.timeLeftMs - FIREWALL_PENALTY_MS);
    expect(state.firewallFeedback).toBe("mismatch");
    expect(state.selectedFirewallId).toBeNull();
    expect(state.firewallNodes.some((n) => n.matched)).toBe(false);
  });

  it("错点把时间扣到 0：防火墙超时失败；重试重置防火墙", () => {
    const fw = enterFirewall();
    const honey = fw.firewallNodes.find((node) => node.kind === "honeypot")!;
    const low = { ...fw, timeLeftMs: FIREWALL_PENALTY_MS - 1 };
    const failed = clickFirewallNode(low, honey.id, config, makeRng());
    expect(failed.failure).toBe("firewall-timeout");
    expect(failed.timeLeftMs).toBe(0);
    expect(hackerFailureText(failed.failure)).toBe("规则拒绝。防火墙重置，再试一次。");
    const retried = retryHacker(failed, config, makeRng(55));
    expect(retried.phase).toBe("firewall");
    expect(retried.failure).toBeNull();
    expect(retried.timeLeftMs).toBe(hackerTimeLimitMs(config));
    expect(retried.attempt).toBe(fw.attempt + 1);
    expect(retried.firewallNodes.some((n) => n.matched)).toBe(false);
  });

  it("全部同源端口对匹配后进入会话注入并重置倒计时", () => {
    const fw = enterFirewall();
    const inject = solveFirewall(fw, makeRng(33));
    expect(inject.phase).toBe("inject");
    expect(inject.timeLeftMs).toBe(hackerTimeLimitMs(config));
    expect(inject.injectInput).toBe("");
    expect(inject.shortCode).toMatch(/^[A-HJ-NP-Z2-9]{2}-[A-HJ-NP-Z2-9]{2}$/);
  });
});

describe("阶段③ 会话注入与成功（math.enabled=false 时保持原三阶段）", () => {
  function enterInject(rng = makeRng(5)): HackerGameState {
    return solveFirewall(solveScan(startScan(rng), makeRng(23)), makeRng(29));
  }

  it("空输入提交不判失败；错误短码 → 会话被丢弃，可重试并换新短码", () => {
    const inject = enterInject();
    expect(submitInjectCode(inject, config, makeRng())).toBe(inject);
    const blank = setInjectInput(inject, "   ");
    expect(submitInjectCode(blank, config, makeRng())).toBe(blank);

    const wrong = submitInjectCode(setInjectInput(inject, "ZZ-ZZ"), config, makeRng());
    // 极小概率与随机短码重合时改用另一个值
    const failureState = wrong.failure ? wrong : submitInjectCode(setInjectInput(inject, "YY-YY"), config, makeRng());
    expect(failureState.failure).toBe("code-mismatch");
    expect(failureState.phase).toBe("inject");
    expect(hackerFailureText(failureState.failure)).toBe("短码不匹配，会话被丢弃。");

    const retried = retryHacker(failureState, config, makeRng(101));
    expect(retried.phase).toBe("inject");
    expect(retried.failure).toBeNull();
    expect(retried.timeLeftMs).toBe(hackerTimeLimitMs(config));
    expect(retried.attempt).toBe(inject.attempt + 1);
    expect(retried.shortCode).toMatch(/^[A-HJ-NP-Z2-9]{2}-[A-HJ-NP-Z2-9]{2}$/);
  });

  it("关闭第 4 阶段时：输入正确短码（忽略大小写/连字符）→ 直接成功，计时停止", () => {
    const inject = enterInject();
    const typed = inject.shortCode.replace("-", "").toLowerCase();
    const withInput = setInjectInput(inject, ` ${typed} `);
    const success = submitInjectCode(withInput, config, makeRng());
    expect(success.phase).toBe("success");
    expect(success.failure).toBeNull();
    expect(success.injectInput).toBe("");
    expect(success.mathQuestions).toEqual([]);
    expect(tickHacker(success, 99999)).toBe(success);
    expect(isHackerStageActive(success.phase)).toBe(false);
  });

  it("注入阶段超时 → inject-timeout 失败", () => {
    const inject = enterInject();
    const failed = tickHacker(inject, hackerTimeLimitMs(config));
    expect(failed.failure).toBe("inject-timeout");
    expect(failed.phase).toBe("inject");
    const retried = retryHacker(failed, config, makeRng(123));
    expect(retried.phase).toBe("inject");
    expect(retried.failure).toBeNull();
  });

  it("tick 忽略非正数/非法 delta，且 intro/success 不扣时", () => {
    const inject = enterInject();
    expect(tickHacker(inject, 0)).toBe(inject);
    expect(tickHacker(inject, -100)).toBe(inject);
    expect(tickHacker(inject, Number.NaN)).toBe(inject);
    const intro = createHackerGame(config, makeRng(1));
    expect(tickHacker(intro, 5000)).toBe(intro);
  });
});

describe("阶段④ 密钥破解（T-423）", () => {
  function enterInjectFor(cfg: ResolvedHackerConfig, seed = 5): HackerGameState {
    const rng = makeRng(seed);
    let state = startHackerGame(createHackerGame(cfg, rng), cfg, rng);
    for (const node of state.scanNodes.filter((item) => item.open)) {
      state = clickScanNode(state, node.id, cfg, rng);
    }
    const services = state.firewallNodes.filter((node) => node.kind === "service");
    const visited = new Set<string>();
    for (const node of services) {
      if (visited.has(node.id)) continue;
      const partner = services.find((item) => item.id !== node.id && item.pairId === node.pairId);
      if (!partner || visited.has(partner.id)) continue;
      state = clickFirewallNode(state, node.id, cfg, rng);
      state = clickFirewallNode(state, partner.id, cfg, rng);
      visited.add(node.id);
      visited.add(partner.id);
    }
    return state;
  }

  function enterMath(cfg: ResolvedHackerConfig = defaultConfig, seed = 5): HackerGameState {
    const rng = makeRng(seed + 100);
    const inject = enterInjectFor(cfg, seed);
    const typed = inject.shortCode.replace("-", "").toLowerCase();
    return submitInjectCode(setInjectInput(inject, ` ${typed} `), cfg, rng);
  }

  function wrongFor(question: HackerMathQuestion): string {
    if (question.answerFormat === "hex") {
      const expected = question.answer.toLowerCase().replace(/^0x/, "").replace(/^0+/, "");
      return expected === "ff" ? "00" : "ff";
    }
    return question.answer === "0" ? "1" : "0";
  }

  /** 用于验证规范化判定的等价输入写法。 */
  function answerInput(question: HackerMathQuestion): string {
    if (question.answerFormat === "hex") {
      return ` 0x${question.answer.toLowerCase()} `;
    }
    return ` ${question.answer} `;
  }

  it("math 启用时：会话注入正确后进入第 4 阶段（2 道不同题型的题、独立计时 45 秒），不直接成功", () => {
    const math = enterMath();
    expect(math.phase).toBe("math");
    expect(math.failure).toBeNull();
    expect(math.mathQuestions).toHaveLength(2);
    expect(new Set(math.mathQuestions.map((q) => q.type)).size).toBe(2);
    expect(math.mathIndex).toBe(0);
    expect(math.mathInput).toBe("");
    expect(math.mathFeedback).toBe("none");
    expect(math.timeLeftMs).toBe(hackerMathTimeLimitMs(defaultConfig));
    expect(math.timeLeftMs).toBe(45_000);
    expect(isHackerStageActive(math.phase)).toBe(true);
  });

  it("答错：错误反馈并扣 5 秒，可改答案重试；答对后冻结计时，短暂反馈后进入下一题并重置计时", () => {
    const math = enterMath();
    const q1 = math.mathQuestions[0]!;
    const wrong = submitMathAnswer(setMathInput(math, wrongFor(q1)), defaultConfig);
    expect(wrong.failure).toBeNull();
    expect(wrong.mathFeedback).toBe("wrong");
    expect(wrong.timeLeftMs).toBe(40_000);
    expect(wrong.mathInput).toBe(wrongFor(q1));
    expect(wrong.phase).toBe("math");
    // 修改输入清除错误提示
    expect(setMathInput(wrong, "x").mathFeedback).toBe("none");
    // 再次答错继续扣秒
    const wrongAgain = submitMathAnswer(setMathInput(wrong, wrongFor(q1)), defaultConfig);
    expect(wrongAgain.timeLeftMs).toBe(35_000);
    expect(wrongAgain.mathFeedback).toBe("wrong");
    // 答对（含空白/0x/小写等规范化形式）
    const correct = submitMathAnswer(setMathInput(wrongAgain, answerInput(q1)), defaultConfig);
    expect(correct.mathFeedback).toBe("correct");
    expect(correct.failure).toBeNull();
    expect(correct.phase).toBe("math");
    // 答对反馈期间计时冻结，且不接受输入/提交/换题
    const frozen = tickHacker(correct, 10_000);
    expect(frozen).toBe(correct);
    expect(setMathInput(correct, "zz")).toBe(correct);
    expect(submitMathAnswer(correct, defaultConfig)).toBe(correct);
    expect(skipMathQuestion(correct, defaultConfig, makeRng(1))).toBe(correct);
    // 未处于“correct”时 advance 无效
    expect(advanceMathQuestion(wrong, defaultConfig)).toBe(wrong);

    const second = advanceMathQuestion(correct, defaultConfig);
    expect(second.phase).toBe("math");
    expect(second.mathIndex).toBe(1);
    expect(second.timeLeftMs).toBe(45_000);
    expect(second.mathInput).toBe("");
    expect(second.mathFeedback).toBe("none");
    expect(second.mathQuestions).toEqual(math.mathQuestions);
  });

  it("两道题都答对 → 进入 success（原有成功流程），计时停止", () => {
    const math = enterMath(defaultConfig, 9);
    let state = submitMathAnswer(setMathInput(math, math.mathQuestions[0]!.answer), defaultConfig);
    expect(state.mathFeedback).toBe("correct");
    state = advanceMathQuestion(state, defaultConfig);
    expect(state.phase).toBe("math");
    state = submitMathAnswer(setMathInput(state, math.mathQuestions[1]!.answer), defaultConfig);
    expect(state.mathFeedback).toBe("correct");
    expect(state.phase).toBe("math");
    state = advanceMathQuestion(state, defaultConfig);
    expect(state.phase).toBe("success");
    expect(state.failure).toBeNull();
    expect(state.timeLeftMs).toBe(0);
    expect(state.mathFeedback).toBe("none");
    expect(tickHacker(state, 99_999)).toBe(state);
    expect(isHackerStageActive(state.phase)).toBe(false);
  });

  it("答错把时间扣到 0 → math-timeout 失败；自然超时同理；失败后操作无效", () => {
    const math = enterMath(defaultConfig, 13);
    const low = { ...math, timeLeftMs: hackerMathPenaltyMs(defaultConfig) - 1 };
    const failed = submitMathAnswer(setMathInput(low, wrongFor(low.mathQuestions[0]!)), defaultConfig);
    expect(failed.failure).toBe("math-timeout");
    expect(failed.phase).toBe("math");
    expect(failed.timeLeftMs).toBe(0);
    expect(hackerFailureText(failed.failure, defaultConfig)).toBe(defaultConfig.math.timeoutText);
    expect(hackerFailureText(failed.failure, config)).toBe(DEFAULT_HACKER_MATH_TIMEOUT_TEXT);
    expect(tickHacker(failed, 1000)).toBe(failed);
    expect(setMathInput(failed, "1")).toBe(failed);
    expect(submitMathAnswer(failed, defaultConfig)).toBe(failed);
    expect(skipMathQuestion(failed, defaultConfig, makeRng(2))).toBe(failed);
    expect(advanceMathQuestion(failed, defaultConfig)).toBe(failed);

    const timedOut = tickHacker(math, hackerMathTimeLimitMs(defaultConfig));
    expect(timedOut.failure).toBe("math-timeout");
    expect(timedOut.timeLeftMs).toBe(0);
  });

  it("重试：重开第 4 阶段（新题、从第 1 题开始、计时重置、attempt+1）", () => {
    const math = enterMath(defaultConfig, 21);
    const answered = advanceMathQuestion(
      submitMathAnswer(setMathInput(math, math.mathQuestions[0]!.answer), defaultConfig),
      defaultConfig,
    );
    expect(answered.mathIndex).toBe(1);
    const failed = tickHacker(answered, hackerMathTimeLimitMs(defaultConfig));
    expect(failed.failure).toBe("math-timeout");
    const retried = retryHacker(failed, defaultConfig, makeRng(303));
    expect(retried.phase).toBe("math");
    expect(retried.failure).toBeNull();
    expect(retried.mathIndex).toBe(0);
    expect(retried.timeLeftMs).toBe(hackerMathTimeLimitMs(defaultConfig));
    expect(retried.mathFeedback).toBe("none");
    expect(retried.mathInput).toBe("");
    expect(retried.mathQuestions).toHaveLength(2);
    expect(retried.attempt).toBe(math.attempt + 1);
    // 重试后仍可正常答对并成功
    let state = retried;
    for (let i = 0; i < retried.mathQuestions.length; i += 1) {
      state = submitMathAnswer(setMathInput(state, state.mathQuestions[i]!.answer), defaultConfig);
      state = advanceMathQuestion(state, defaultConfig);
    }
    expect(state.phase).toBe("success");
  });

  it("换一题：扣 5 秒、丢弃当前题换同类新题、不视作失败；扣到 0 则超时失败", () => {
    const math = enterMath(defaultConfig, 33);
    const q1 = math.mathQuestions[0]!;
    const skipped = skipMathQuestion(setMathInput(math, "abc"), defaultConfig, makeRng(404));
    expect(skipped.phase).toBe("math");
    expect(skipped.failure).toBeNull();
    expect(skipped.timeLeftMs).toBe(40_000);
    expect(skipped.mathInput).toBe("");
    expect(skipped.mathFeedback).toBe("none");
    expect(skipped.mathQuestions[0]!.type).toBe(q1.type);
    expect(skipped.mathQuestions[0]!.prompt).not.toBe(q1.prompt);
    expect(skipped.mathQuestions[1]).toEqual(math.mathQuestions[1]);
    expect(skipped.mathIndex).toBe(0);

    const low = { ...math, timeLeftMs: hackerMathPenaltyMs(defaultConfig) };
    const failed = skipMathQuestion(low, defaultConfig, makeRng(505));
    expect(failed.failure).toBe("math-timeout");
    expect(failed.timeLeftMs).toBe(0);
  });

  it("空输入提交无效；非第 4 阶段调用数学操作无效果", () => {
    const math = enterMath(defaultConfig, 41);
    expect(submitMathAnswer(math, defaultConfig)).toBe(math);
    const blank = setMathInput(math, "   ");
    expect(submitMathAnswer(blank, defaultConfig)).toBe(blank);
    expect(setMathInput(math, "")).toBe(math);
    const scan = startScan();
    expect(setMathInput(scan, "1")).toBe(scan);
    expect(submitMathAnswer(scan, defaultConfig)).toBe(scan);
    expect(skipMathQuestion(scan, defaultConfig)).toBe(scan);
    expect(advanceMathQuestion(scan, defaultConfig)).toBe(scan);
  });

  it("自定义题量/题型/时长：单类题型允许重复、每题独立计时", () => {
    const custom = resolveHackerConfig({
      fileId: "wk_backup.img",
      math: { questionCount: 3, timeLimitSec: 20, wrongPenaltySec: 3, types: ["xor"] },
    });
    const math = enterMath(custom, 51);
    expect(math.phase).toBe("math");
    expect(math.mathQuestions).toHaveLength(3);
    expect(math.mathQuestions.every((q) => q.type === "xor")).toBe(true);
    expect(math.timeLeftMs).toBe(20_000);
    let state = tickHacker(math, 8000);
    expect(state.timeLeftMs).toBe(12_000);
    state = submitMathAnswer(setMathInput(state, state.mathQuestions[0]!.answer), custom);
    state = advanceMathQuestion(state, custom);
    expect(state.mathIndex).toBe(1);
    expect(state.timeLeftMs).toBe(20_000);
    expect(hackerMathTimeLimitMs(custom)).toBe(20_000);
    expect(hackerMathPenaltyMs(custom)).toBe(3000);
  });

  it("阶段引导：math.enabled=false 为 [1/3]..[3/3]；默认启用为 [1/4]..[4/4]", () => {
    expect(hackerStageGuide("scan", config)?.stepLabel).toBe("[1/3]");
    expect(hackerStageGuide("firewall", config)?.stepLabel).toBe("[2/3]");
    expect(hackerStageGuide("inject", config)?.stepLabel).toBe("[3/3]");
    expect(hackerStageGuide("math", config)).toBeNull();
    expect(hackerStageGuide("scan", defaultConfig)?.stepLabel).toBe("[1/4]");
    expect(hackerStageGuide("firewall", defaultConfig)?.stepLabel).toBe("[2/4]");
    expect(hackerStageGuide("inject", defaultConfig)?.stepLabel).toBe("[3/4]");
    const mathGuide = hackerStageGuide("math", defaultConfig);
    expect(mathGuide?.stepLabel).toBe("[4/4]");
    expect(mathGuide?.title).toBe("密钥破解");
    expect(mathGuide?.guidance).toBe(defaultConfig.math.guideText);
  });
});

describe("展示辅助", () => {
  it("阶段引导文案", () => {
    expect(hackerStageGuide("scan")?.title).toBe("端口扫描");
    expect(hackerStageGuide("firewall")?.title).toBe("防火墙");
    expect(hackerStageGuide("inject")?.title).toBe("会话注入");
    expect(hackerStageGuide("intro")).toBeNull();
    expect(hackerStageGuide("success")).toBeNull();
  });

  it("剩余秒数向上取整且不小于 0", () => {
    expect(hackerSecondsLeft(45000)).toBe(45);
    expect(hackerSecondsLeft(44901)).toBe(45);
    expect(hackerSecondsLeft(1)).toBe(1);
    expect(hackerSecondsLeft(0)).toBe(0);
    expect(hackerSecondsLeft(-10)).toBe(0);
  });
});

describe("触屏限时放宽 50%（T-456 / §22.2）", () => {
  const base = resolveHackerConfig({ fileId: "wk_backup.img", timeLimitSec: 20, math: { timeLimitSec: 30, wrongPenaltySec: 5 } });

  it("非触屏原样返回同一配置对象（桌面端不变）", () => {
    expect(applyTouchTimeLimitToHackerConfig(base, false)).toBe(base);
    expect(hackerTimeLimitMs(base)).toBe(20_000);
    expect(hackerMathTimeLimitMs(base)).toBe(30_000);
  });

  it("触屏：阶段与数学题限时均 × 1.5，扣时惩罚不变", () => {
    const touch = applyTouchTimeLimitToHackerConfig(base, true);
    expect(touch.timeLimitSec).toBe(30);
    expect(touch.math.timeLimitSec).toBe(45);
    expect(hackerTimeLimitMs(touch)).toBe(30_000);
    expect(hackerMathTimeLimitMs(touch)).toBe(45_000);
    expect(FIREWALL_PENALTY_MS).toBe(3000);
    expect(hackerMathPenaltyMs(touch)).toBe(5000);
  });

  it("默认 45 秒配置触屏后为 67.5 秒（67500ms）", () => {
    const defaults = resolveHackerConfig(undefined);
    const touch = applyTouchTimeLimitToHackerConfig(defaults, true);
    expect(touch.timeLimitSec).toBe(67.5);
    expect(hackerTimeLimitMs(touch)).toBe(67_500);
    expect(hackerMathTimeLimitMs(touch)).toBe(67_500);
  });

  it("初始化/开始/前进/换题/重试全部使用有效限时；超时判定按 1.5 倍边界", () => {
    const touch = applyTouchTimeLimitToHackerConfig(base, true);
    const created = createHackerGame(touch, makeRng(3));
    expect(created.timeLeftMs).toBe(30_000);
    let state = startHackerGame(created, touch, makeRng(3));
    expect(state.timeLeftMs).toBe(30_000);
    // 20 秒后（原限时已到）触屏仍剩余 10 秒，不超时
    state = tickHacker(state, 20_000);
    expect(state.failure).toBeNull();
    expect(state.timeLeftMs).toBe(10_000);
    // 到达 30 秒边界才超时
    state = tickHacker(state, 10_000);
    expect(state.failure).toBe("scan-timeout");
    const retried = retryHacker(state, touch, makeRng(4));
    expect(retried.phase).toBe("scan");
    expect(retried.timeLeftMs).toBe(30_000);
    // 进入数学题：每题 45 秒（30 × 1.5）
    let inject = retried;
    for (const node of inject.scanNodes.filter((n) => n.open)) inject = clickScanNode(inject, node.id, touch, makeRng(5));
    const services = inject.firewallNodes.filter((n) => n.kind === "service");
    const visited = new Set<string>();
    for (const node of services) {
      if (visited.has(node.id)) continue;
      const partner = services.find((n) => n.id !== node.id && n.pairId === node.pairId);
      if (!partner || visited.has(partner.id)) continue;
      inject = clickFirewallNode(inject, node.id, touch);
      inject = clickFirewallNode(inject, partner.id, touch);
      visited.add(node.id);
      visited.add(partner.id);
    }
    expect(inject.phase).toBe("inject");
    inject = submitInjectCode(setInjectInput(inject, inject.shortCode), touch, makeRng(6));
    expect(inject.phase).toBe("math");
    expect(inject.timeLeftMs).toBe(45_000);
    const answered = submitMathAnswer(setMathInput(inject, inject.mathQuestions[0]!.answer), touch);
    const advanced = advanceMathQuestion(answered, touch);
    if (advanced.phase === "math") expect(advanced.timeLeftMs).toBe(45_000);
    // 答错仍扣 5 秒（惩罚不变）
    const wrongAnswer = "zz"; // 非数字/非十六进制：对任何题型都必然判错
    const wrong = submitMathAnswer(setMathInput(inject, wrongAnswer), touch);
    expect(wrong.timeLeftMs).toBe(40_000);
    // 换一题仍扣 5 秒
    const skipped = skipMathQuestion(inject, touch, makeRng(7));
    expect(skipped.timeLeftMs).toBe(40_000);
  });
});
