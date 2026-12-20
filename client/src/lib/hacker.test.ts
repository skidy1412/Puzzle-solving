import { describe, expect, it } from "vitest";
import {
  DEFAULT_HACKER_ENTER_CHAPTER_ID,
  DEFAULT_HACKER_FLAG,
  DEFAULT_HACKER_TIME_LIMIT_SEC,
  FIREWALL_PENALTY_MS,
  MOUNT_DURATION_MS,
  clickFirewallNode,
  clickScanNode,
  createHackerGame,
  formatMountProgress,
  generateShortCode,
  hackerFailureText,
  hackerSecondsLeft,
  hackerStageGuide,
  hackerTimeLimitMs,
  isHackerStageActive,
  isShortCodeMatch,
  normalizeShortCode,
  resolveHackerConfig,
  retryHacker,
  setInjectInput,
  startHackerGame,
  submitInjectCode,
  tickHacker,
  type HackerGameState,
} from "./hacker";

/** 可复现的伪随机数生成器（仅为测试提供确定布局，不用于生产）。 */
function makeRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const config = resolveHackerConfig(undefined);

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
  it("缺省使用内置默认值（倒计时 45 秒、chapter-02、hackCompleted）", () => {
    expect(config.title).toBe("黑客控制台 v0.3");
    expect(config.fileId).toBe("wk_backup.img");
    expect(config.timeLimitSec).toBe(DEFAULT_HACKER_TIME_LIMIT_SEC);
    expect(config.enterChapterId).toBe(DEFAULT_HACKER_ENTER_CHAPTER_ID);
    expect(config.flag).toBe(DEFAULT_HACKER_FLAG);
    expect(hackerTimeLimitMs(config)).toBe(DEFAULT_HACKER_TIME_LIMIT_SEC * 1000);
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
    expect(resolveHackerConfig({ fileId: "a", timeLimitSec: -5 }).timeLimitSec).toBe(DEFAULT_HACKER_TIME_LIMIT_SEC);
    expect(resolveHackerConfig({ fileId: "a", timeLimitSec: 0 }).timeLimitSec).toBe(DEFAULT_HACKER_TIME_LIMIT_SEC);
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

describe("阶段③ 会话注入与成功", () => {
  function enterInject(rng = makeRng(5)): HackerGameState {
    return solveFirewall(solveScan(startScan(rng), makeRng(23)), makeRng(29));
  }

  it("空输入提交不判失败；错误短码 → 会话被丢弃，可重试并换新短码", () => {
    const inject = enterInject();
    expect(submitInjectCode(inject)).toBe(inject);
    const blank = setInjectInput(inject, "   ");
    expect(submitInjectCode(blank)).toBe(blank);

    const wrong = submitInjectCode(setInjectInput(inject, "ZZ-ZZ"));
    // 极小概率与随机短码重合时改用另一个值
    const failureState = wrong.failure ? wrong : submitInjectCode(setInjectInput(inject, "YY-YY"));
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

  it("输入正确短码（忽略大小写/连字符）→ 成功，计时停止", () => {
    const inject = enterInject();
    const typed = inject.shortCode.replace("-", "").toLowerCase();
    const withInput = setInjectInput(inject, ` ${typed} `);
    const success = submitInjectCode(withInput);
    expect(success.phase).toBe("success");
    expect(success.failure).toBeNull();
    expect(success.injectInput).toBe("");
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
