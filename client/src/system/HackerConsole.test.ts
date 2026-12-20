import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, HackerConsoleConfig } from "../api/types";
import {
  advanceMathQuestion,
  clickFirewallNode,
  clickScanNode,
  createHackerGame,
  resolveHackerConfig,
  retryHacker,
  setMathInput,
  startHackerGame,
  submitInjectCode,
  submitMathAnswer,
  type HackerGameState,
  type ResolvedHackerConfig,
} from "../lib/hacker";

// SSR 下 zustand 的 useSyncExternalStore 只读 initial state，这里用可变假 store 读取当前测试状态。
const storeMock = vi.hoisted(() => {
  interface MockState {
    content: unknown;
    chapterId: string;
    state: { chapters: Record<string, { flags: Record<string, unknown> }> } | null;
    setFlags: (partial: Record<string, unknown>, opts?: unknown) => void;
  }
  const holder: { current: MockState } = {
    current: {
      content: null,
      chapterId: "chapter-01",
      state: { chapters: { "chapter-01": { flags: {} } } },
      setFlags: vi.fn(),
    },
  };
  const select = (selector: (s: MockState) => unknown): unknown => selector(holder.current);
  const useGameStore = Object.assign(select, {
    getState: () => holder.current,
  });
  return { holder, useGameStore };
});

const uiMock = vi.hoisted(() => {
  const holder: { current: { closeHackerConsole: () => void } } = {
    current: { closeHackerConsole: vi.fn() },
  };
  const select = (selector: (s: typeof holder.current) => unknown): unknown => selector(holder.current);
  const useUiStore = Object.assign(select, {
    getState: () => holder.current,
  });
  return { holder, useUiStore };
});

vi.mock("../state/gameStore", () => ({ useGameStore: storeMock.useGameStore }));
vi.mock("../state/uiStore", () => ({ useUiStore: uiMock.useUiStore }));

import {
  HackerConsole,
  armHackerCountdown,
  createHackerCountdownTracker,
  syncHackerCountdown,
  tickHackerCountdown,
} from "./HackerConsole";

function setContent(hackerConsole: HackerConsoleConfig | undefined, flags: Record<string, unknown> = {}): void {
  storeMock.holder.current = {
    ...storeMock.holder.current,
    content: (hackerConsole ? { hackerConsole } : {}) as unknown as ChapterContent,
    state: { chapters: { "chapter-01": { flags } } },
  };
}

function render(): string {
  return renderToStaticMarkup(createElement(HackerConsole));
}

describe("HackerConsole SSR 静态渲染（T-423）", () => {
  beforeEach(() => {
    setContent(undefined);
  });

  it("content 无 hackerConsole 时返回空", () => {
    expect(render()).toBe("");
  });

  it("默认（math 启用）：intro 提示四步流程，包含“密钥破解”", () => {
    setContent({ fileId: "wk_backup.img" });
    const html = render();
    expect(html).toContain("黑客控制台 v0.3");
    expect(html).toContain("模拟入侵分四步");
    expect(html).toContain("端口扫描");
    expect(html).toContain("防火墙破解");
    expect(html).toContain("会话注入");
    expect(html).toContain("密钥破解");
    expect(html).toContain("每步限时，失败可无限重试");
    expect(html).toContain("开始");
    expect(html).toContain("退出");
    expect(html).not.toContain("模拟入侵分三步");
  });

  it("math.enabled=false：保持原三阶段文案", () => {
    setContent({ fileId: "wk_backup.img", math: { enabled: false } });
    const html = render();
    expect(html).toContain("模拟入侵分三步");
    expect(html).not.toContain("模拟入侵分四步");
    expect(html).not.toContain("密钥破解");
  });

  it("自定义 math.title 出现在流程说明中", () => {
    setContent({ fileId: "wk_backup.img", math: { title: "解锁口令" } });
    const html = render();
    expect(html).toContain("解锁口令");
  });

  it("已完成（flag 已写入）：显示已接管与进入第二章", () => {
    setContent({ fileId: "wk_backup.img" }, { hackCompleted: true });
    const html = render();
    expect(html).toContain("已接管 zhouyi-laptop");
    expect(html).toContain("进入第二章");
    expect(html).toContain("wk_backup.img");
  });

  it("自定义 flag 名称生效", () => {
    setContent({ fileId: "demo.img", flag: "demoDone", successText: "已接管 demo-host" }, { demoDone: true });
    const html = render();
    expect(html).toContain("已接管 demo-host");
    expect(html).toContain("进入第二章");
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

  function makeRng(seed = 7): () => number {
    let state = seed >>> 0;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    };
  }

  function reachFirewall(config: ResolvedHackerConfig): HackerGameState {
    let game = startHackerGame(createHackerGame(config, makeRng(1)), config, makeRng(2));
    while (game.phase === "scan") {
      const open = game.scanNodes.find((node) => node.open && !node.lit)!;
      game = clickScanNode(game, open.id, config, makeRng(3));
    }
    return game;
  }

  function reachMath(config: ResolvedHackerConfig): HackerGameState {
    let game = reachFirewall(config);
    while (game.phase === "firewall") {
      if (!game.selectedFirewallId) {
        const service = game.firewallNodes.find((node) => node.kind === "service" && !node.matched)!;
        game = clickFirewallNode(game, service.id, config, makeRng(4));
      } else {
        const selectedId = game.selectedFirewallId;
        const selected = game.firewallNodes.find((node) => node.id === selectedId)!;
        const partner = game.firewallNodes.find(
          (node) => node.kind === "service" && !node.matched && node.id !== selectedId && node.pairId === selected.pairId,
        )!;
        game = clickFirewallNode(game, partner.id, config, makeRng(4));
      }
    }
    expect(game.phase).toBe("inject");
    game = submitInjectCode({ ...game, injectInput: game.shortCode }, config, makeRng(5));
    return game;
  }

  it("定时器间隔超过 500ms 时仍按真实经过时间扣除，到期进入超时失败", () => {
    const config = resolveHackerConfig({ fileId: "x.img", timeLimitSec: 20 });
    const game = startHackerGame(createHackerGame(config, makeRng(1)), config, makeRng(2));
    expect(game.phase).toBe("scan");
    const tracker = createHackerCountdownTracker();
    armHackerCountdown(tracker, game, config, Date.now());

    // 模拟切后台/主线程卡顿：一次间隔 1500ms（旧实现封顶 500ms 只扣 500ms）
    vi.advanceTimersByTime(1500);
    const afterLag = tickHackerCountdown(game, tracker, Date.now());
    expect(afterLag.timeLeftMs).toBe(18500);
    expect(afterLag.failure).toBeNull();

    // 再间隔 18500ms 后到期失败
    vi.advanceTimersByTime(18500);
    const expired = tickHackerCountdown(afterLag, tracker, Date.now());
    expect(expired.timeLeftMs).toBe(0);
    expect(expired.failure).toBe("scan-timeout");
  });

  it("防火墙错点扣 3 秒后截止时间同步前移；暂停期间不计时、恢复后按剩余时间继续", () => {
    const config = resolveHackerConfig({ fileId: "x.img", timeLimitSec: 20 });
    const firewall = reachFirewall(config);
    expect(firewall.phase).toBe("firewall");
    const tracker = createHackerCountdownTracker();
    armHackerCountdown(tracker, firewall, config, Date.now());

    vi.advanceTimersByTime(1000);
    const ticked = tickHackerCountdown(firewall, tracker, Date.now());
    expect(ticked.timeLeftMs).toBe(19000);

    const honeypot = ticked.firewallNodes.find((node) => node.kind === "honeypot")!;
    const penalized = clickFirewallNode(ticked, honeypot.id, config, makeRng(4));
    expect(penalized.timeLeftMs).toBe(16000);
    syncHackerCountdown(tracker, ticked, penalized, config, Date.now());
    expect(tracker.deadline).toBe(Date.now() + 16000);

    // 间隔 6000ms（>500ms）后剩余 10000ms
    vi.advanceTimersByTime(6000);
    const later = tickHackerCountdown(penalized, tracker, Date.now());
    expect(later.timeLeftMs).toBe(10000);
    expect(later.failure).toBeNull();

    // 暂停：清理 deadline；暂停 10 秒后再恢复，暂停期间不扣时
    tracker.deadline = null;
    vi.advanceTimersByTime(10000);
    armHackerCountdown(tracker, later, config, Date.now());
    expect(tracker.deadline).toBe(Date.now() + 10000);
    vi.advanceTimersByTime(2000);
    const resumed = tickHackerCountdown(later, tracker, Date.now());
    expect(resumed.timeLeftMs).toBe(8000);
  });

  it("数学换题重置为满时间；重试重置截止时间；超时进入 math-timeout", () => {
    const config = resolveHackerConfig({
      fileId: "x.img",
      timeLimitSec: 20,
      math: { timeLimitSec: 30, questionCount: 2, wrongPenaltySec: 5 },
    });
    const mathGame = reachMath(config);
    expect(mathGame.phase).toBe("math");
    expect(mathGame.timeLeftMs).toBe(30000);
    const tracker = createHackerCountdownTracker();
    armHackerCountdown(tracker, mathGame, config, Date.now());

    vi.advanceTimersByTime(6000);
    const ticked = tickHackerCountdown(mathGame, tracker, Date.now());
    expect(ticked.timeLeftMs).toBe(24000);

    const question = ticked.mathQuestions[0]!;
    const answered = submitMathAnswer(setMathInput(ticked, question.answer), config);
    syncHackerCountdown(tracker, ticked, answered, config, Date.now());
    const nextQuestion = advanceMathQuestion(answered, config);
    syncHackerCountdown(tracker, answered, nextQuestion, config, Date.now());
    expect(nextQuestion.mathIndex).toBe(1);
    expect(nextQuestion.timeLeftMs).toBe(30000);
    expect(tracker.deadline).toBe(Date.now() + 30000);

    vi.advanceTimersByTime(2000);
    const nextTicked = tickHackerCountdown(nextQuestion, tracker, Date.now());
    expect(nextTicked.timeLeftMs).toBe(28000);

    // 到期失败
    vi.advanceTimersByTime(28000);
    const failed = tickHackerCountdown(nextTicked, tracker, Date.now());
    expect(failed.timeLeftMs).toBe(0);
    expect(failed.failure).toBe("math-timeout");
    syncHackerCountdown(tracker, nextTicked, failed, config, Date.now());
    expect(tracker.deadline).toBeNull();

    // 重试重置为满时间（从数学第 1 题重新开始）
    const retried = retryHacker(failed, config, makeRng(9));
    syncHackerCountdown(tracker, failed, retried, config, Date.now());
    expect(retried.phase).toBe("math");
    expect(retried.mathIndex).toBe(0);
    expect(retried.timeLeftMs).toBe(30000);
    expect(tracker.deadline).toBe(Date.now() + 30000);
    vi.advanceTimersByTime(1000);
    expect(tickHackerCountdown(retried, tracker, Date.now()).timeLeftMs).toBe(29000);
  });

  it("配置变更时以当前剩余时间重新锚定截止时间", () => {
    const config = resolveHackerConfig({ fileId: "x.img", timeLimitSec: 20 });
    const game = startHackerGame(createHackerGame(config, makeRng(1)), config, makeRng(2));
    const tracker = createHackerCountdownTracker();
    armHackerCountdown(tracker, game, config, Date.now());
    vi.advanceTimersByTime(15000);
    const ticked = tickHackerCountdown(game, tracker, Date.now());
    expect(ticked.timeLeftMs).toBe(5000);

    // 配置变更后（例如内容热更新）重新锚定
    const changedConfig = resolveHackerConfig({ fileId: "x.img", timeLimitSec: 25 });
    vi.advanceTimersByTime(2000);
    const changed = { ...ticked };
    syncHackerCountdown(tracker, ticked, changed, changedConfig, Date.now());
    expect(tracker.deadline).toBe(Date.now() + 5000);
  });
});
