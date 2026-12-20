import { describe, expect, it } from "vitest";
import type { AgentProgress } from "./types";
import {
  DEFAULT_IDLE_MS,
  GREETING_KEY,
  createProactiveTracker,
  evaluateProactive,
  noteActivity,
  type ProactiveTracker,
} from "./proactive";

const ANSWER_PLAINTEXTS = [
  ["0713", "hello", "-world"].join(""),
  ["0713", "hello", " world"].join(""),
  ["02", "15"].join(""),
  ["root", ":admin"].join(""),
  ["sys_", "2003lin"].join(""),
  ["贝克街", "221b"].join(""),
  ["admin", ":hy_", "admin"].join(""),
  ["old", "traff", "ord"].join(""),
  ["matchday", "99"].join(""),
];
const REVEAL_WORDS = /周工|周一|卧底|国安|间谍|特工/;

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

function assertSafe(text: string): void {
  expect(text).not.toMatch(REVEAL_WORDS);
  const lower = text.toLowerCase();
  for (const secret of ANSWER_PLAINTEXTS) {
    expect(lower).not.toContain(secret);
  }
  expect(lower).not.toMatch(/\bstop\b/);
}

function withFlags(flags: Record<string, unknown>): AgentProgress {
  return makeProgress({ flags });
}

describe("主动问候", () => {
  it("首次进入桌面打招呼一次，之后不重复", () => {
    let tracker: ProactiveTracker = createProactiveTracker();
    const p = makeProgress();

    const first = evaluateProactive(p, tracker, { now: 1_000 });
    expect(first.messages).toHaveLength(1);
    expect(first.messages[0]).toMatchObject({ key: GREETING_KEY, kind: "greeting" });
    expect(first.messages[0]?.text).toContain("煤球");
    assertSafe(first.messages[0]?.text ?? "");
    tracker = first.tracker;

    const second = evaluateProactive(p, tracker, { now: 2_000 });
    expect(second.messages).toEqual([]);
    tracker = second.tracker;

    // 退出再进入桌面（同一页面会话）：问候不再重复
    const third = evaluateProactive(p, tracker, { now: 3_000 });
    expect(third.messages).toEqual([]);
  });

  it("首次评估时已有进度：只打招呼，不重放历史事件", () => {
    const p = withFlags({
      ownerUnlocked: true,
      mysqlLoggedIn: true,
      mailBoxOpened: true,
      encryptedMemoUnlocked: true,
      mailReplySent: true,
    });
    const first = evaluateProactive(p, createProactiveTracker(), { now: 1_000 });
    expect(first.messages.map((m) => m.kind)).toEqual(["greeting"]);
    const second = evaluateProactive(p, first.tracker, { now: 2_000 });
    expect(second.messages).toEqual([]);
  });

  it("问候文案包含当前阶段轻提示", () => {
    const guest = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 1_000 });
    expect(guest.messages[0]?.text).toContain("访客桌面");

    const owner = evaluateProactive(
      withFlags({ ownerUnlocked: true }),
      createProactiveTracker(),
      { now: 1_000 },
    );
    expect(owner.messages[0]?.text).toContain("林工的桌面");
  });
});

describe("关键进度事件主动点评", () => {
  it("每个事件只在 false → true 时点评一次", () => {
    let tracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 1_000 }).tracker;
    const steps: Array<[Record<string, unknown>, string]> = [
      [{ ownerUnlocked: true }, "event:ownerUnlocked"],
      [{ ownerUnlocked: true, mysqlLoggedIn: true }, "event:mysqlLoggedIn"],
      [{ ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true }, "event:mailBoxOpened"],
      [{ ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true, encryptedMemoUnlocked: true }, "event:encryptedMemoUnlocked"],
      [
        {
          ownerUnlocked: true,
          mysqlLoggedIn: true,
          mailBoxOpened: true,
          encryptedMemoUnlocked: true,
          mailReplySent: true,
          siteDomainUnlocked: true,
        },
        "event:mailReplySent",
      ],
      [
        {
          ownerUnlocked: true,
          mysqlLoggedIn: true,
          mailBoxOpened: true,
          encryptedMemoUnlocked: true,
          mailReplySent: true,
          siteDomainUnlocked: true,
          siteAdminLoggedIn: true,
        },
        "event:siteAdminLoggedIn",
      ],
      [
        {
          ownerUnlocked: true,
          mysqlLoggedIn: true,
          mailBoxOpened: true,
          encryptedMemoUnlocked: true,
          mailReplySent: true,
          siteDomainUnlocked: true,
          siteAdminLoggedIn: true,
          siteZhouLoggedIn: true,
        },
        "event:siteZhouLoggedIn",
      ],
      [
        {
          ownerUnlocked: true,
          mysqlLoggedIn: true,
          mailBoxOpened: true,
          encryptedMemoUnlocked: true,
          mailReplySent: true,
          siteDomainUnlocked: true,
          siteAdminLoggedIn: true,
          siteZhouLoggedIn: true,
          ddosTriggered: true,
          ddosStopped: true,
        },
        "event:ddosStopped",
      ],
      [
        {
          ownerUnlocked: true,
          mysqlLoggedIn: true,
          mailBoxOpened: true,
          encryptedMemoUnlocked: true,
          mailReplySent: true,
          siteDomainUnlocked: true,
          siteAdminLoggedIn: true,
          siteZhouLoggedIn: true,
          ddosTriggered: true,
          ddosStopped: true,
          packetCaptured: true,
        },
        "event:packetCaptured",
      ],
      [
        {
          ownerUnlocked: true,
          mysqlLoggedIn: true,
          mailBoxOpened: true,
          encryptedMemoUnlocked: true,
          mailReplySent: true,
          siteDomainUnlocked: true,
          siteAdminLoggedIn: true,
          siteZhouLoggedIn: true,
          ddosTriggered: true,
          ddosStopped: true,
          packetCaptured: true,
          zhouMailOpened: true,
        },
        "event:zhouMailOpened",
      ],
      [
        {
          ownerUnlocked: true,
          mysqlLoggedIn: true,
          mailBoxOpened: true,
          encryptedMemoUnlocked: true,
          mailReplySent: true,
          siteDomainUnlocked: true,
          siteAdminLoggedIn: true,
          siteZhouLoggedIn: true,
          ddosTriggered: true,
          ddosStopped: true,
          packetCaptured: true,
          zhouMailOpened: true,
          keyInfoFound: true,
        },
        "event:keyInfoFound",
      ],
      [
        {
          ownerUnlocked: true,
          mysqlLoggedIn: true,
          mailBoxOpened: true,
          encryptedMemoUnlocked: true,
          mailReplySent: true,
          siteDomainUnlocked: true,
          siteAdminLoggedIn: true,
          siteZhouLoggedIn: true,
          ddosTriggered: true,
          ddosStopped: true,
          packetCaptured: true,
          zhouMailOpened: true,
          keyInfoFound: true,
          mailFormFilled: true,
        },
        "event:mailFormFilled",
      ],
    ];

    let now = 1_000;
    for (const [flags, expectedKey] of steps) {
      now += 1_000;
      const p = withFlags(flags);
      const result = evaluateProactive(p, tracker, { now });
      expect(result.messages.map((m) => m.key), expectedKey).toEqual([expectedKey]);
      expect(result.messages[0]?.kind).toBe("event");
      assertSafe(result.messages[0]?.text ?? "");
      tracker = result.tracker;

      // 同一事件不重复触发
      const repeat = evaluateProactive(p, tracker, { now: now + 100 });
      expect(repeat.messages, expectedKey).toEqual([]);
      tracker = repeat.tracker;
    }
  });

  it("同一时刻多个 flag 变化：按固定顺序各点评一次", () => {
    const tracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 0 }).tracker;
    const p = withFlags({ ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true });
    const result = evaluateProactive(p, tracker, { now: 1_000 });
    expect(result.messages.map((m) => m.key)).toEqual([
      "event:ownerUnlocked",
      "event:mysqlLoggedIn",
      "event:mailBoxOpened",
    ]);
  });

  it("已解谜题（solvedPuzzles）与 flag 触发等价", () => {
    const tracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 0 }).tracker;
    const p = makeProgress({ solvedPuzzles: ["pz-owner-password"] });
    const result = evaluateProactive(p, tracker, { now: 1_000 });
    expect(result.messages.map((m) => m.key)).toEqual(["event:ownerUnlocked"]);
  });
});

describe("连续错误与久未进展主动询问（不消耗提示次数）", () => {
  it("wrongAttempts 每满 3 次询问一次“要不要给点提示”，不改变进度/统计", () => {
    let tracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 0 }).tracker;

    const at = (wrongAttempts: number) => {
      const p = makeProgress({ wrongAttempts });
      const result = evaluateProactive(p, tracker, { now: 10_000, wrongThreshold: 3 });
      tracker = result.tracker;
      return result.messages;
    };

    expect(at(1)).toEqual([]);
    expect(at(2)).toEqual([]);
    const third = at(3);
    expect(third).toHaveLength(1);
    expect(third[0]).toMatchObject({ key: "wrong:3", kind: "wrong-offer" });
    expect(third[0]?.text).toContain("提示");
    assertSafe(third[0]?.text ?? "");

    expect(at(3)).toEqual([]);
    expect(at(4)).toEqual([]);
    expect(at(5)).toEqual([]);
    const sixth = at(6);
    expect(sixth.map((m) => m.key)).toEqual(["wrong:6"]);
    expect(sixth[0]?.text).toContain("提示");
  });

  it("主动询问不依赖 revealHint，也不会修改 hintsUsed", () => {
    const p = makeProgress({ wrongAttempts: 3, hintsUsed: 0 });
    const tracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 0 }).tracker;
    const result = evaluateProactive(p, tracker, { now: 10_000 });
    expect(result.messages[0]?.kind).toBe("wrong-offer");
    expect(p.hintsUsed).toBe(0);
    expect(p.hintLevels).toEqual({});
    expect("revealedHint" in result).toBe(false);
  });

  it("长时间无进展：到阈值主动询问一次；玩家互动后重新计时", () => {
    const p = makeProgress();
    let tracker = evaluateProactive(p, createProactiveTracker(), { now: 0, idleMs: 1_000 }).tracker;

    let result = evaluateProactive(p, tracker, { now: 999, idleMs: 1_000 });
    expect(result.messages).toEqual([]);
    tracker = result.tracker;

    result = evaluateProactive(p, tracker, { now: 1_000, idleMs: 1_000 });
    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toMatchObject({ key: "idle:guest-start:0", kind: "idle-offer" });
    expect(result.messages[0]?.text).toContain("提示");
    assertSafe(result.messages[0]?.text ?? "");
    tracker = result.tracker;

    // 同一静置周期不重复刷屏
    result = evaluateProactive(p, tracker, { now: 2_000, idleMs: 1_000 });
    expect(result.messages).toEqual([]);
    tracker = result.tracker;

    // 玩家互动后重新计时：不足 idleMs 不提醒，达到后再次提醒
    tracker = noteActivity(tracker, 2_500);
    result = evaluateProactive(p, tracker, { now: 3_000, idleMs: 1_000 });
    expect(result.messages).toEqual([]);
    tracker = result.tracker;
    result = evaluateProactive(p, tracker, { now: 3_500, idleMs: 1_000 });
    expect(result.messages.map((m) => m.key)).toEqual(["idle:guest-start:2500"]);
  });

  it("进度变化会重置久未进展计时", () => {
    let tracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 0, idleMs: 1_000 }).tracker;
    const progressed = withFlags({ ownerUnlocked: true });
    const result = evaluateProactive(progressed, tracker, { now: 5_000, idleMs: 1_000 });
    // 有事件时先点评事件；进度变化把活动时间记为当前时刻，因此不会同时触发 idle
    expect(result.messages.map((m) => m.kind)).toEqual(["event"]);
    expect(result.messages.some((m) => m.kind === "idle-offer")).toBe(false);
    tracker = result.tracker;
    const later = evaluateProactive(progressed, tracker, { now: 5_999, idleMs: 1_000 });
    expect(later.messages).toEqual([]);
    const afterIdle = evaluateProactive(progressed, tracker, { now: 6_000, idleMs: 1_000 });
    expect(afterIdle.messages.map((m) => m.kind)).toEqual(["idle-offer"]);
  });

  it("默认阈值：3 次错误 / 3 分钟无进展", () => {
    expect(DEFAULT_IDLE_MS).toBe(180_000);
    const tracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 0 }).tracker;
    const atLimit = evaluateProactive(makeProgress({ wrongAttempts: 3 }), tracker, { now: 1_000 });
    expect(atLimit.messages.map((m) => m.kind)).toEqual(["wrong-offer"]);

    const idleTracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 0 }).tracker;
    const still = evaluateProactive(makeProgress(), idleTracker, { now: DEFAULT_IDLE_MS - 1 });
    expect(still.messages).toEqual([]);
    const idle = evaluateProactive(makeProgress(), idleTracker, { now: DEFAULT_IDLE_MS });
    expect(idle.messages.map((m) => m.kind)).toEqual(["idle-offer"]);
  });
});

describe("重置进度", () => {
  it("重置后重新打招呼，事件可再次点评", () => {
    let tracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 0 }).tracker;
    let result = evaluateProactive(withFlags({ ownerUnlocked: true }), tracker, { now: 1_000 });
    expect(result.messages.map((m) => m.key)).toEqual(["event:ownerUnlocked"]);
    tracker = result.tracker;

    // 重置进度：所有进度清空、统计归零
    result = evaluateProactive(makeProgress(), tracker, { now: 2_000 });
    expect(result.messages.map((m) => m.kind)).toEqual(["greeting"]);
    tracker = result.tracker;

    // 重新完成后事件再次点评
    result = evaluateProactive(withFlags({ ownerUnlocked: true }), tracker, { now: 3_000 });
    expect(result.messages.map((m) => m.key)).toEqual(["event:ownerUnlocked"]);
  });

  it("只点过提示（访客阶段、无任何事件）后重置：重新问候一次", () => {
    let tracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 0 }).tracker;
    // 访客阶段只揭示过一级提示，未解锁任何事件
    const hinted = makeProgress({
      flags: { hintLevels: { "hint-owner-password": 1 } },
      hintLevels: { "hint-owner-password": 1 },
      hintsUsed: 1,
    });
    let result = evaluateProactive(hinted, tracker, { now: 1_000 });
    expect(result.messages).toEqual([]);
    tracker = result.tracker;

    // 再次评估同一状态不重复问候
    result = evaluateProactive(hinted, tracker, { now: 1_500 });
    expect(result.messages).toEqual([]);
    tracker = result.tracker;

    // 重置进度：hintsUsed / hintLevels / flags 全部归零
    const fresh = makeProgress();
    result = evaluateProactive(fresh, tracker, { now: 2_000 });
    expect(result.messages.map((m) => m.kind)).toEqual(["greeting"]);
    tracker = result.tracker;

    // 重置后 stats/hintLevels 保持为空，不触发错误的提示询问
    expect(fresh.hintLevels).toEqual({});
    expect(fresh.hintsUsed).toBe(0);
    expect(fresh.wrongAttempts).toBe(0);
    result = evaluateProactive(fresh, tracker, { now: 3_000 });
    expect(result.messages).toEqual([]);
  });

  it("只有错误统计（从未解锁事件）后重置：重新问候一次，不残留错误计数", () => {
    let tracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 0 }).tracker;
    const wrong = makeProgress({ wrongAttempts: 1 });
    let result = evaluateProactive(wrong, tracker, { now: 1_000, wrongThreshold: 3 });
    expect(result.messages).toEqual([]);
    tracker = result.tracker;

    // 重置进度：统计归零
    const fresh = makeProgress();
    result = evaluateProactive(fresh, tracker, { now: 2_000, wrongThreshold: 3 });
    expect(result.messages.map((m) => m.kind)).toEqual(["greeting"]);
    tracker = result.tracker;

    // 重置后重新累计错误：从 0 开始，不沿用重置前的计数
    result = evaluateProactive(makeProgress({ wrongAttempts: 1 }), tracker, { now: 3_000, wrongThreshold: 3 });
    expect(result.messages).toEqual([]);
    result = evaluateProactive(makeProgress({ wrongAttempts: 3 }), result.tracker, { now: 4_000, wrongThreshold: 3 });
    expect(result.messages.map((m) => m.key)).toEqual(["wrong:3"]);
  });

  it("只有已读邮件/其他 flag 后重置：重新问候一次", () => {
    let tracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 0 }).tracker;
    const readOnly = makeProgress({ readEmails: ["mail-1"], flags: { ddosTriggered: true } });
    let result = evaluateProactive(readOnly, tracker, { now: 1_000 });
    expect(result.messages).toEqual([]);
    tracker = result.tracker;

    result = evaluateProactive(makeProgress(), tracker, { now: 2_000 });
    expect(result.messages.map((m) => m.kind)).toEqual(["greeting"]);
  });

  it("重置后再次只点提示：不会因为旧 tracker 已问候过而不问候", () => {
    let tracker = evaluateProactive(makeProgress(), createProactiveTracker(), { now: 0 }).tracker;
    const hinted = makeProgress({
      flags: { hintLevels: { "hint-mysql-login": 2 } },
      hintLevels: { "hint-mysql-login": 2 },
      hintsUsed: 2,
    });
    tracker = evaluateProactive(hinted, tracker, { now: 1_000 }).tracker;
    // 重置
    const resetResult = evaluateProactive(makeProgress(), tracker, { now: 2_000 });
    expect(resetResult.messages.map((m) => m.kind)).toEqual(["greeting"]);
    tracker = resetResult.tracker;
    // 重置后再次在访客阶段点提示，然后再次重置 → 仍会重新问候
    tracker = evaluateProactive(hinted, tracker, { now: 3_000 }).tracker;
    const secondReset = evaluateProactive(makeProgress(), tracker, { now: 4_000 });
    expect(secondReset.messages.map((m) => m.kind)).toEqual(["greeting"]);
  });
});
