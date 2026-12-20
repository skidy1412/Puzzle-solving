import { describe, expect, it, vi } from "vitest";
import type { Hint } from "../api/types";
import { HINT_ORDER, chooseNextHint, formatHintStep, getActiveHints, isHintPending } from "./hints";
import { handleQuickAction } from "./engine";
import {
  CH1_COMMIT_FORGE_KEY,
  CH1_COMMIT_FORGE_LINE,
  CH1_SEEN_PREFIX,
  isCommitForgedFound,
  progressSignature,
} from "./progress";
import { GREETING_KEY, createProactiveTracker, evaluateProactive, type ProactiveTracker } from "./proactive";
import {
  AGENT_HEARD_STORAGE_KEY,
  loadPersistedAgentKeys,
  resetAgentSession,
  setAgentSessionTracker,
} from "./session";
import type { AgentProgress } from "./types";

// 测试用“答案”占位（真实答案不得出现在 agent 代码/测试中；拆分写法避免明文）
const FORGE_ANSWER = ["a41f", "2c8"].join("");
const FORBIDDEN_WORDS = /伪造|篡改|伪造者|不是他写的/;

function ch1Progress(
  flags: Record<string, unknown> = {},
  patch: Partial<AgentProgress> = {},
): AgentProgress {
  return {
    chapterId: "chapter-01",
    currentAccountId: "guest",
    unlockedAccounts: ["guest"],
    solvedPuzzles: [],
    readEmails: [],
    flags,
    hintLevels: {},
    wrongAttempts: 0,
    hintsUsed: 0,
    ...patch,
  };
}

function ch2Progress(flags: Record<string, unknown> = {}): AgentProgress {
  return {
    ...ch1Progress(flags),
    chapterId: "chapter-02",
    currentAccountId: "zhouyi",
    unlockedAccounts: ["zhouyi"],
  };
}

const FORGE_HINT: Hint = {
  id: "hint-commit-forge",
  title: "哪一条提交不是他写的",
  steps: ["第一步占位", "第二步占位", "第三步占位"],
};

const CH1_HINTS: Hint[] = [
  { id: "hint-owner-password", title: "林工的主账户密码", steps: ["一", "二", "三"] },
  { id: "hint-mysql-login", title: "本机 MySQL", steps: ["一", "二"] },
  { id: "hint-mail-login", title: "林工的邮箱", steps: ["一", "二"] },
  { id: "hint-encrypted-memo", title: "加密备忘录", steps: ["一", "二"] },
  { id: "hint-mail-send", title: "神秘发件人的问题", steps: ["一", "二"] },
  { id: "hint-site-login", title: "CodeHub 登录", steps: ["一", "二", "三"] },
  { id: "hint-ddos", title: "停止 DDoS 攻击", steps: ["一", "二"] },
  { id: "hint-capture", title: "capture.txt", steps: ["一", "二"] },
  { id: "hint-zhou-mail", title: "周工的邮箱", steps: ["一", "二"] },
  FORGE_HINT,
];

describe("第一章 v1.1 hint-commit-forge（提示顺序 / 门控 / 容错）", () => {
  it("HINT_ORDER：hint-commit-forge 在第一章既有 9 条之后、第二章之前", () => {
    expect(HINT_ORDER.slice(0, 9)).toEqual([
      "hint-owner-password",
      "hint-mysql-login",
      "hint-mail-login",
      "hint-encrypted-memo",
      "hint-mail-send",
      "hint-site-login",
      "hint-ddos",
      "hint-capture",
      "hint-zhou-mail",
    ]);
    expect(HINT_ORDER[9]).toBe("hint-commit-forge");
    expect(HINT_ORDER[10]).toBe("hint-recycle");
  });

  it("门控：进入 CodeHub 相关阶段（siteDomainUnlocked / siteAdminLoggedIn）且未解出才待办", () => {
    // 未拿到网站域名 / 未登录管理员：不待办
    expect(isHintPending("hint-commit-forge", ch1Progress())).toBe(false);
    expect(isHintPending("hint-commit-forge", ch1Progress({ ownerUnlocked: true }))).toBe(false);
    // 拿到网站域名 或 已登录管理员：待办
    expect(isHintPending("hint-commit-forge", ch1Progress({ siteDomainUnlocked: true }))).toBe(true);
    expect(isHintPending("hint-commit-forge", ch1Progress({ siteAdminLoggedIn: true }))).toBe(true);
    // 已解出：不再待办
    expect(
      isHintPending("hint-commit-forge", ch1Progress({ siteAdminLoggedIn: true, commitForgedFound: true })),
    ).toBe(false);
    expect(
      isHintPending("hint-commit-forge", ch1Progress({ siteDomainUnlocked: true }, { solvedPuzzles: ["pz-commit-forge"] })),
    ).toBe(false);
    // 普通主线提示不因新提示而改变门控
    expect(isHintPending("hint-site-login", ch1Progress({ siteDomainUnlocked: true }))).toBe(false);
    expect(
      isHintPending(
        "hint-site-login",
        ch1Progress({ siteDomainUnlocked: true, mailReplySent: true }),
      ),
    ).toBe(true);
  });

  it("不阻塞主线提示：主线提示看完前优先主线，做完主线后再轮到 hint-commit-forge", () => {
    const preSite = {
      ownerUnlocked: true,
      mysqlLoggedIn: true,
      mailBoxOpened: true,
      encryptedMemoUnlocked: true,
      mailReplySent: true,
    };
    // site-login 阶段（已拿到域名，尚未登录双账号）：优先 hint-site-login
    const siteStage = ch1Progress({ ...preSite, siteDomainUnlocked: true });
    expect(getActiveHints(siteStage, CH1_HINTS).map((h) => h.id)).toEqual([
      "hint-site-login",
      "hint-commit-forge",
    ]);
    expect(chooseNextHint(siteStage, CH1_HINTS).hint?.id).toBe("hint-site-login");

    // hint-site-login 看完但还没解出：仍顺延到 hint-commit-forge，不卡主线
    const siteExhausted = ch1Progress(
      { ...preSite, siteDomainUnlocked: true },
      { hintLevels: { "hint-site-login": 3 } },
    );
    expect(chooseNextHint(siteExhausted, CH1_HINTS).hint?.id).toBe("hint-commit-forge");

    // 主线后续提示（ddos / capture / zhou-mail）存在时仍优先于 hint-commit-forge
    const ddosStage = ch1Progress({
      ...preSite,
      siteAdminLoggedIn: true,
      siteZhouLoggedIn: true,
      ddosTriggered: true,
    });
    expect(
      getActiveHints(ddosStage, CH1_HINTS).map((h) => h.id),
    ).toEqual(["hint-ddos", "hint-commit-forge"]);
    expect(chooseNextHint(ddosStage, CH1_HINTS).hint?.id).toBe("hint-ddos");

    const zhouMailStage = ch1Progress({
      ...preSite,
      siteAdminLoggedIn: true,
      siteZhouLoggedIn: true,
      ddosTriggered: true,
      ddosStopped: true,
      packetCaptured: true,
    });
    expect(
      getActiveHints(zhouMailStage, CH1_HINTS).map((h) => h.id),
    ).toEqual(["hint-capture", "hint-zhou-mail", "hint-commit-forge"]);
    expect(chooseNextHint(zhouMailStage, CH1_HINTS).hint?.id).toBe("hint-capture");

    // 主线都完成（第一章 complete）：只剩 hint-commit-forge 作为可选的收尾提示
    const complete = ch1Progress({
      ...preSite,
      siteAdminLoggedIn: true,
      siteZhouLoggedIn: true,
      ddosTriggered: true,
      ddosStopped: true,
      packetCaptured: true,
      zhouMailOpened: true,
      keyInfoFound: true,
      mailFormFilled: true,
    });
    expect(chooseNextHint(complete, CH1_HINTS).hint?.id).toBe("hint-commit-forge");
  });

  it("content.hints 缺 hint-commit-forge 时安全跳过、不崩溃", () => {
    const withoutForge = CH1_HINTS.filter((h) => h.id !== "hint-commit-forge");
    const onlyForgePending = ch1Progress({
      ownerUnlocked: true,
      mysqlLoggedIn: true,
      mailBoxOpened: true,
      encryptedMemoUnlocked: true,
      mailReplySent: true,
      siteAdminLoggedIn: true,
      siteZhouLoggedIn: true,
      ddosTriggered: true,
      ddosStopped: true,
      packetCaptured: true,
      zhouMailOpened: true,
      keyInfoFound: true,
      mailFormFilled: true,
    });
    expect(chooseNextHint(onlyForgePending, withoutForge).hint).toBeNull();
    expect(getActiveHints(onlyForgePending, withoutForge)).toEqual([]);
    // 门控仍认定待办（只是没有内容可揭示）
    expect(isHintPending("hint-commit-forge", onlyForgePending)).toBe(true);
  });

  it("提示走 revealHint 计数：每次揭示下一级，文案只来自 content.hints", () => {
    const p = ch1Progress({
      ownerUnlocked: true,
      mysqlLoggedIn: true,
      mailBoxOpened: true,
      encryptedMemoUnlocked: true,
      mailReplySent: true,
      siteDomainUnlocked: true,
      siteAdminLoggedIn: true,
      siteZhouLoggedIn: true,
    });
    const revealHint = vi.fn(() => true);
    const reply = handleQuickAction("hint", p, CH1_HINTS, { revealHint }, 0);
    expect(reply.revealedHint).toEqual({ hintId: "hint-commit-forge", level: 1, total: 3 });
    expect(revealHint).toHaveBeenCalledWith("hint-commit-forge", 3);
    expect(reply.messages[0]).toContain(FORGE_HINT.title);
    expect(reply.messages[0]).toContain("第一步占位");
    const formatted = formatHintStep(FORGE_HINT, 2, 2, 3);
    expect(formatted).toContain("第三步占位");
    expect(formatted.toLowerCase()).not.toContain(FORGE_ANSWER.toLowerCase());
  });

  it("第一章提示与相关台词不含答案明文与“伪造/篡改”等泄底词", () => {
    const hintTexts = [FORGE_HINT.title, ...FORGE_HINT.steps];
    for (const text of hintTexts) {
      expect(text.toLowerCase()).not.toContain(FORGE_ANSWER.toLowerCase());
    }
    // 主动台词不点破答案、不提及伪造/不是他写的等词
    expect(CH1_COMMIT_FORGE_LINE.toLowerCase()).not.toContain(FORGE_ANSWER.toLowerCase());
    expect(CH1_COMMIT_FORGE_LINE).not.toMatch(FORBIDDEN_WORDS);
    expect(CH1_COMMIT_FORGE_LINE).toBe("……这个人上班从来不在凌晨两点。");
  });
});

describe("第一章 v1.1 commitForgedFound 主动台词", () => {
  it("首次 commitForgedFound === true 时主动说一次，之后不重复", () => {
    let tracker: ProactiveTracker = createProactiveTracker();
    const base = ch1Progress({ siteDomainUnlocked: true, siteAdminLoggedIn: true });
    const first = evaluateProactive(base, tracker, { now: 1_000 });
    expect(first.messages.map((m) => m.key)).toEqual([GREETING_KEY]);
    tracker = first.tracker;

    // flag 由 false → true：主动说一次
    const found = ch1Progress({ siteDomainUnlocked: true, siteAdminLoggedIn: true, commitForgedFound: true });
    const second = evaluateProactive(found, tracker, { now: 2_000 });
    expect(second.messages).toHaveLength(1);
    expect(second.messages[0]).toMatchObject({
      key: CH1_COMMIT_FORGE_KEY,
      kind: "event",
      text: CH1_COMMIT_FORGE_LINE,
    });
    expect(second.messages[0]?.text).not.toMatch(FORBIDDEN_WORDS);
    expect(second.messages[0]?.text?.toLowerCase()).not.toContain(FORGE_ANSWER.toLowerCase());
    tracker = second.tracker;

    // 同一进度再次评估不重复
    expect(evaluateProactive(found, tracker, { now: 3_000 }).messages).toEqual([]);

    // 后续主线事件照常点评，不因该台词受影响
    const later = ch1Progress({
      siteDomainUnlocked: true,
      siteAdminLoggedIn: true,
      commitForgedFound: true,
      siteZhouLoggedIn: true,
    });
    const next = evaluateProactive(later, tracker, { now: 4_000 });
    expect(next.messages.map((m) => m.key)).toEqual(["event:siteZhouLoggedIn"]);
  });

  it("首次评估时 commitForgedFound 已为 true：只打招呼不重放（与既有基线规则一致）", () => {
    const found = ch1Progress({ siteDomainUnlocked: true, commitForgedFound: true });
    const first = evaluateProactive(found, createProactiveTracker(), { now: 1_000 });
    expect(first.messages.map((m) => m.key)).toEqual([GREETING_KEY]);
    expect(evaluateProactive(found, first.tracker, { now: 2_000 }).messages).toEqual([]);
  });

  it("刷新后（见 ch1: 已说记录）不重复说，且不影响既有问候/提示/主动询问", () => {
    let tracker: ProactiveTracker = createProactiveTracker();
    tracker = evaluateProactive(ch1Progress({ siteDomainUnlocked: true }), tracker, { now: 1_000 }).tracker;
    const found = ch1Progress({ siteDomainUnlocked: true, commitForgedFound: true });
    const spoken = evaluateProactive(found, tracker, { now: 2_000 });
    expect(spoken.messages.map((m) => m.key)).toEqual([CH1_COMMIT_FORGE_KEY]);
    tracker = spoken.tracker;
    expect(tracker.seenKeys).toContain(CH1_COMMIT_FORGE_KEY);

    // 模拟刷新：新 tracker 带入持久化的 ch1: 记录
    const refreshed = createProactiveTracker();
    refreshed.seenKeys = [CH1_COMMIT_FORGE_KEY];
    const afterRefresh = evaluateProactive(found, refreshed, { now: 3_000 });
    // 首次评估只打招呼（baseline），不会再补说该台词
    expect(afterRefresh.messages.map((m) => m.key)).toEqual([GREETING_KEY]);
    const again = evaluateProactive(found, afterRefresh.tracker, { now: 4_000 });
    expect(again.messages).toEqual([]);

    // 刷新后新 tracker 已初始化（模拟同会话后续）：即使 flag 仍为 true 也不会再触发
    const inited = createProactiveTracker();
    inited.initialized = true;
    inited.chapterId = "chapter-01";
    inited.seenKeys = [GREETING_KEY, CH1_COMMIT_FORGE_KEY];
    inited.lastProgressSignature = progressSignature(found);
    inited.events = {
      ownerUnlocked: false,
      encryptedMemoUnlocked: false,
      mysqlLoggedIn: false,
      mailBoxOpened: false,
      mailReplySent: false,
      siteAdminLoggedIn: true,
      siteZhouLoggedIn: false,
      ddosStopped: false,
      packetCaptured: false,
      zhouMailOpened: false,
      keyInfoFound: false,
      mailFormFilled: false,
    };
    expect(evaluateProactive(found, inited, { now: 5_000, idleMs: 0 }).messages).toEqual([]);

    // 既有主动询问仍正常：连续错误满 3 次会询问是否要提示
    const wrong = ch1Progress(
      { siteDomainUnlocked: true, commitForgedFound: true },
      { wrongAttempts: 3 },
    );
    const offer = evaluateProactive(wrong, spoken.tracker, { now: 6_000, wrongThreshold: 3 });
    expect(offer.messages.map((m) => m.kind)).toEqual(["wrong-offer"]);
  });

  it("重置后可重新触发（重置会话 / 进度归零两条路径）", () => {
    // 路径一：进度归零（上一份有痕迹、现在全部归零）→ 清空 seenKeys → 再次解出时重新说
    let tracker = createProactiveTracker();
    tracker = evaluateProactive(ch1Progress({ siteDomainUnlocked: true }), tracker, { now: 1_000 }).tracker;
    const found = ch1Progress({ siteDomainUnlocked: true, commitForgedFound: true });
    const first = evaluateProactive(found, tracker, { now: 2_000 });
    expect(first.messages.map((m) => m.key)).toEqual([CH1_COMMIT_FORGE_KEY]);
    tracker = first.tracker;

    const reset = evaluateProactive(ch1Progress(), tracker, { now: 3_000 });
    expect(reset.messages.map((m) => m.key)).toEqual([GREETING_KEY]);
    expect(reset.tracker.seenKeys).not.toContain(CH1_COMMIT_FORGE_KEY);
    tracker = reset.tracker;
    tracker = evaluateProactive(ch1Progress({ siteDomainUnlocked: true }), tracker, { now: 4_000 }).tracker;

    const retriggered = evaluateProactive(found, tracker, { now: 5_000 });
    expect(retriggered.messages.map((m) => m.key)).toEqual([CH1_COMMIT_FORGE_KEY]);
    tracker = retriggered.tracker;

    // 路径二：resetAgentSession（resetAllProgress）清空 tracker 与持久化记录
    resetAgentSession();
    const fresh = evaluateProactive(ch1Progress({ siteDomainUnlocked: true }), createProactiveTracker(), {
      now: 6_000,
    });
    expect(fresh.messages.map((m) => m.key)).toEqual([GREETING_KEY]);
    const again = evaluateProactive(found, fresh.tracker, { now: 7_000 });
    expect(again.messages.map((m) => m.key)).toEqual([CH1_COMMIT_FORGE_KEY]);
  });

  it("其他章节不触发第一章台词（第二章即使带 commitForgedFound 也不说）", () => {
    const tracker = createProactiveTracker();
    const p = ch2Progress({ commitForgedFound: true, memoRestored: true });
    const result = evaluateProactive(p, tracker, { now: 1_000 });
    expect(result.messages.map((m) => m.key)).not.toContain(CH1_COMMIT_FORGE_KEY);
    expect(result.messages.map((m) => m.text)).not.toContain(CH1_COMMIT_FORGE_LINE);
  });

  it("commitForgedFound 纳入第一章进度签名（用于久未进展重置与刷新识别）", () => {
    const base = ch1Progress({ siteDomainUnlocked: true });
    const found = ch1Progress({ siteDomainUnlocked: true, commitForgedFound: true });
    expect(progressSignature(found)).not.toBe(progressSignature(base));
    // 玩家做完判断型谜题后，久未进展计时重新开始
    let tracker = evaluateProactive(base, createProactiveTracker(), { now: 0, idleMs: 1_000 }).tracker;
    const talked = evaluateProactive(found, tracker, { now: 5_000, idleMs: 1_000 });
    expect(talked.messages.map((m) => m.key)).toEqual([CH1_COMMIT_FORGE_KEY]);
    tracker = talked.tracker;
    // 签名变化重置计时：5_000 + 999 未到阈值
    expect(evaluateProactive(found, tracker, { now: 5_999, idleMs: 1_000 }).messages).toEqual([]);
    // 到阈值才提醒
    const idle = evaluateProactive(found, talked.tracker, { now: 6_000, idleMs: 1_000 });
    expect(idle.messages.map((m) => m.kind)).toEqual(["idle-offer"]);
  });

  it("isCommitForgedFound 兼容 flag 与 solvedPuzzles", () => {
    expect(isCommitForgedFound(ch1Progress())).toBe(false);
    expect(isCommitForgedFound(ch1Progress({ commitForgedFound: true }))).toBe(true);
    expect(isCommitForgedFound(ch1Progress({}, { solvedPuzzles: ["pz-commit-forge"] }))).toBe(true);
  });
});

describe("第一章一次性台词持久化（sessionStorage，ch1: 前缀）", () => {
  function makeFakeStorage(): { storage: Storage; dump: () => Record<string, string> } {
    const map = new Map<string, string>();
    const storage = {
      get length() {
        return map.size;
      },
      clear: () => map.clear(),
      getItem: (key: string) => map.get(key) ?? null,
      key: (index: number) => [...map.keys()][index] ?? null,
      removeItem: (key: string) => {
        map.delete(key);
      },
      setItem: (key: string, value: string) => {
        map.set(key, String(value));
      },
    } as Storage;
    return { storage, dump: () => Object.fromEntries(map.entries()) };
  }

  it("ch1: 前缀的已说记录写入 sessionStorage；刷新读回不重复；resetAgentSession 清空后可重触发", () => {
    const { storage, dump } = makeFakeStorage();
    const globalWithWindow = globalThis as unknown as { window?: unknown };
    const previousWindow = globalWithWindow.window;
    globalWithWindow.window = { sessionStorage: storage };
    try {
      resetAgentSession();
      const base = ch1Progress({ siteDomainUnlocked: true });
      const found = ch1Progress({ siteDomainUnlocked: true, commitForgedFound: true });
      let tracker = evaluateProactive(base, createProactiveTracker(), { now: 1_000 }).tracker;
      setAgentSessionTracker(tracker);
      tracker = evaluateProactive(found, tracker, { now: 2_000 }).tracker;
      setAgentSessionTracker(tracker);

      const saved = JSON.parse(dump()[AGENT_HEARD_STORAGE_KEY] ?? "[]") as string[];
      expect(saved).toContain(CH1_COMMIT_FORGE_KEY);
      expect(saved.every((key) => key.startsWith(CH1_SEEN_PREFIX) || key.startsWith("ch2:"))).toBe(true);
      expect(loadPersistedAgentKeys()).toContain(CH1_COMMIT_FORGE_KEY);

      // 模拟刷新：新会话读回持久化记录 → 不再补说
      const refreshed = createProactiveTracker();
      refreshed.seenKeys = loadPersistedAgentKeys();
      const afterRefresh = evaluateProactive(found, refreshed, { now: 3_000 });
      expect(afterRefresh.messages.map((m) => m.key)).toEqual([GREETING_KEY]);

      // 重置：清空持久化记录；重新走到解出前再解出 → 再次触发
      resetAgentSession();
      expect(dump()[AGENT_HEARD_STORAGE_KEY]).toBeUndefined();
      expect(loadPersistedAgentKeys()).toEqual([]);
      const restarted = evaluateProactive(base, createProactiveTracker(), { now: 4_000 });
      expect(restarted.messages.map((m) => m.key)).toEqual([GREETING_KEY]);
      const again = evaluateProactive(found, restarted.tracker, { now: 5_000 });
      expect(again.messages.map((m) => m.key)).toEqual([CH1_COMMIT_FORGE_KEY]);
    } finally {
      if (previousWindow === undefined) delete globalWithWindow.window;
      else globalWithWindow.window = previousWindow;
    }
  });
});
