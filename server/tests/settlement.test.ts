import { afterEach, describe, expect, it } from "vitest";
import { buildSettlement } from "../src/services/settlementService.js";
import type { PublicLeaderboardRow, LeaderboardRow } from "../src/services/leaderboardService.js";
import type { Settlement, SettlementChapterDetail } from "../src/services/settlementService.js";
import {
  asObject,
  createM3Context,
  errorCode,
  errorMessage,
  type M3Context,
} from "./helpers/m3Context.js";

const contexts: M3Context[] = [];

afterEach(async () => {
  while (contexts.length > 0) {
    const ctx = contexts.pop();
    if (ctx) await ctx.close();
  }
});

async function setup(): Promise<M3Context> {
  const ctx = await createM3Context();
  contexts.push(ctx);
  return ctx;
}

interface PlayerCreds {
  playerId: string;
  token: string;
  username: string;
}

async function registerPlayer(
  ctx: M3Context,
  username: string,
  password = "secret123",
): Promise<PlayerCreds> {
  const res = await ctx.request("POST", "/api/accounts/register", {
    body: { username, password },
  });
  expect(res.status).toBe(201);
  const body = asObject(res.body);
  return {
    playerId: String(body.playerId),
    token: String(body.token),
    username: String(body.username),
  };
}

interface ChapterStateOptions {
  cleared?: boolean;
  activeTimeMs?: unknown;
  wrongAttempts?: unknown;
  hintsUsed?: unknown;
  omitStats?: boolean;
}

function makeChapterState(opts: ChapterStateOptions = {}): Record<string, unknown> {
  const chapter: Record<string, unknown> = {
    unlockedAccounts: ["guest", "owner"],
    solvedPuzzles: [],
    currentAccountId: "owner",
    readEmails: [],
    flags: { clueEmailSent: opts.cleared ?? true },
    notes: "",
  };
  if (!opts.omitStats) {
    const stats: Record<string, unknown> = {};
    if (opts.activeTimeMs !== undefined) stats.activeTimeMs = opts.activeTimeMs;
    if (opts.wrongAttempts !== undefined) stats.wrongAttempts = opts.wrongAttempts;
    if (opts.hintsUsed !== undefined) stats.hintsUsed = opts.hintsUsed;
    chapter.stats = stats;
  }
  return chapter;
}

function makeState(chapters: Record<string, Record<string, unknown>>): Record<string, unknown> {
  return {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters,
  };
}

/** 以当前真实内容目录的全部章节构造“全部通关”存档；overrides 覆盖指定章节（适配第二章/第三章落盘） */
function makeFullState(
  ctx: M3Context,
  overrides: Record<string, Record<string, unknown>> = {},
): Record<string, unknown> {
  const chapters: Record<string, Record<string, unknown>> = {};
  for (const chapter of ctx.contentStore.getChapterList()) {
    chapters[chapter.id] = overrides[chapter.id] ?? makeChapterState();
  }
  return makeState(chapters);
}

async function saveState(
  ctx: M3Context,
  creds: { playerId: string; token: string },
  state: Record<string, unknown>,
): Promise<void> {
  const res = await ctx.request("PUT", `/api/players/${creds.playerId}/state`, {
    token: creds.token,
    body: { state },
  });
  expect(res.status).toBe(200);
}

async function submit(
  ctx: M3Context,
  creds: { playerId: string; token: string },
  options: { body?: unknown } = {},
): Promise<{ status: number; text: string; body: unknown }> {
  return ctx.request("POST", `/api/players/${creds.playerId}/settlement`, {
    token: creds.token,
    body: options.body ?? {},
  });
}

function getSettlement(res: { body: unknown }): Settlement {
  return asObject(asObject(res.body).settlement) as unknown as Settlement;
}

function getLeaderboards<T = LeaderboardRow>(
  res: { body: unknown },
): { time: T[]; achievement: T[]; mistakes: T[] } {
  return asObject(asObject(res.body).leaderboards) as unknown as {
    time: T[];
    achievement: T[];
    mistakes: T[];
  };
}

describe("POST /api/players/:playerId/settlement — 鉴权与前置校验", () => {
  it("缺少/错误 token → 401 UNAUTHORIZED；玩家不存在 → 404 PLAYER_NOT_FOUND", async () => {
    const ctx = await setup();
    const creds = await registerPlayer(ctx, "Alice");

    const noToken = await ctx.request("POST", `/api/players/${creds.playerId}/settlement`, {
      body: {},
    });
    expect(noToken.status).toBe(401);
    expect(errorCode(noToken.body)).toBe("UNAUTHORIZED");

    const badToken = await ctx.request("POST", `/api/players/${creds.playerId}/settlement`, {
      token: "deadbeef",
      body: {},
    });
    expect(badToken.status).toBe(401);
    expect(errorCode(badToken.body)).toBe("UNAUTHORIZED");

    const noPlayer = await ctx.request("POST", "/api/players/no-such-player/settlement", {
      token: creds.token,
      body: {},
    });
    expect(noPlayer.status).toBe(404);
    expect(errorCode(noPlayer.body)).toBe("PLAYER_NOT_FOUND");
  });

  it("旧匿名玩家（无账号）即使全通也返回 403 ACCOUNT_REQUIRED", async () => {
    const ctx = await setup();
    const created = await ctx.request("POST", "/api/players");
    expect(created.status).toBe(201);
    const creds = asObject(created.body) as unknown as { playerId: string; token: string };
    await saveState(ctx, creds, makeState({ "chapter-01": makeChapterState(), "chapter-02": makeChapterState() }));

    const res = await submit(ctx, creds);
    expect(res.status).toBe(403);
    expect(errorCode(res.body)).toBe("ACCOUNT_REQUIRED");
    expect(errorMessage(res.body)).toContain("注册");
  });

  it("已注册但无存档 → 403 NOT_ALL_CLEARED", async () => {
    const ctx = await setup();
    const creds = await registerPlayer(ctx, "Bob");
    const res = await submit(ctx, creds);
    expect(res.status).toBe(403);
    expect(errorCode(res.body)).toBe("NOT_ALL_CLEARED");
  });

  it("未全通/缺章/章节未清除/flag 非布尔 true → 403 NOT_ALL_CLEARED", async () => {
    const ctx = await setup();
    const creds = await registerPlayer(ctx, "Carol");
    const cases: Array<Record<string, unknown>> = [
      // 只有第一章
      makeState({ "chapter-01": makeChapterState({ cleared: true }) }),
      // 第二章 clueEmailSent=false
      makeState({
        "chapter-01": makeChapterState({ cleared: true }),
        "chapter-02": makeChapterState({ cleared: false }),
      }),
      // 第二章缺 flags
      makeState({
        "chapter-01": makeChapterState({ cleared: true }),
        "chapter-02": { stats: { activeTimeMs: 1000 }, flags: {} },
      }),
      // 字符串 "true" 不算（必须严格 === true）
      makeState({
        "chapter-01": makeChapterState({ cleared: true }),
        "chapter-02": {
          flags: { clueEmailSent: "true" },
          stats: { activeTimeMs: 0, wrongAttempts: 0, hintsUsed: 0 },
        },
      }),
      // chapters 非对象
      { schemaVersion: 1, chapters: [] },
    ];
    for (const state of cases) {
      await saveState(ctx, creds, state);
      const res = await submit(ctx, creds);
      expect(res.status, JSON.stringify(state)).toBe(403);
      expect(errorCode(res.body)).toBe("NOT_ALL_CLEARED");
    }
    // 没有写入排行榜
    expect((ctx.db.prepare("SELECT COUNT(*) AS n FROM leaderboard").get() as { n: number }).n).toBe(0);
  });
});

describe("POST /api/players/:playerId/settlement — 成功结算", () => {
  it("全通 200：正确汇总多章统计、规则、章节明细、三榜与 isMe，且不含敏感字段", async () => {
    const ctx = await setup();
    const creds = await registerPlayer(ctx, "Alice_01", "secret123");
    await saveState(
      ctx,
      creds,
      makeFullState(ctx, {
        "chapter-01": makeChapterState({ activeTimeMs: 60000, wrongAttempts: 0, hintsUsed: 0 }),
        "chapter-02": makeChapterState({ activeTimeMs: 90000, wrongAttempts: 2, hintsUsed: 1 }),
      }),
    );

    const res = await submit(ctx, creds, { body: {} });
    expect(res.status).toBe(200);
    const top = asObject(res.body);
    expect(Object.keys(top).sort()).toEqual(["leaderboards", "settlement"]);

    const settlement = getSettlement(res);
    expect(Object.keys(settlement).sort()).toEqual(
      [
        "username",
        "totalTimeMs",
        "wrongAttempts",
        "hintsUsed",
        "achievementScore",
        "title",
        "achievements",
        "chapters",
        "finalizedAt",
      ].sort(),
    );
    expect(settlement.username).toBe("Alice_01");
    expect(settlement.totalTimeMs).toBe(150000);
    expect(settlement.wrongAttempts).toBe(2);
    expect(settlement.hintsUsed).toBe(1);
    expect(settlement.achievementScore).toBe(95);
    expect(settlement.title).toBe("独立思考");
    expect(settlement.achievements.map((a) => a.id)).toEqual(["speedrun", "truth-seeker"]);
    expect(settlement.achievements[0].description).toBe("用时不超过 45 分钟");
    expect(Number.isNaN(Date.parse(settlement.finalizedAt))).toBe(false);

    const chapterList = ctx.contentStore.getChapterList();
    expect(chapterList.map((c) => c.id).slice(0, 2)).toEqual(["chapter-01", "chapter-02"]);
    expect(chapterList.length).toBeGreaterThanOrEqual(2);
    expect(settlement.chapters).toHaveLength(chapterList.length);
    const [c1, c2] = settlement.chapters as SettlementChapterDetail[];
    expect(c1).toMatchObject({
      chapterId: "chapter-01",
      title: chapterList[0].title,
      chapterTitle: chapterList[0].title,
      achievementTitle: "零失误",
      activeTimeMs: 60000,
      wrongAttempts: 0,
      hintsUsed: 0,
      achievementScore: 100,
    });
    expect(c2).toMatchObject({
      chapterId: "chapter-02",
      title: chapterList[1].title,
      chapterTitle: chapterList[1].title,
      achievementTitle: "独立思考",
      activeTimeMs: 90000,
      wrongAttempts: 2,
      hintsUsed: 1,
      achievementScore: 95,
    });
    if (chapterList.length > 2) {
      expect(settlement.chapters[2]).toMatchObject({
        chapterId: "chapter-03",
        title: chapterList[2].title,
        chapterTitle: chapterList[2].title,
        activeTimeMs: 0,
        wrongAttempts: 0,
        hintsUsed: 0,
        achievementScore: 100,
      });
    }

    // 三榜：每榜只有当前玩家，rank 1，isMe=true
    const boards = getLeaderboards(res);
    expect(Object.keys(boards).sort()).toEqual(["achievement", "mistakes", "time"]);
    for (const kind of ["time", "achievement", "mistakes"] as const) {
      expect(boards[kind]).toHaveLength(1);
      const row = boards[kind][0];
      expect(row).toEqual({
        rank: 1,
        username: "Alice_01",
        totalTimeMs: 150000,
        wrongAttempts: 2,
        hintsUsed: 1,
        achievementScore: 95,
        title: "独立思考",
        isMe: true,
      });
    }

    // 不泄露敏感信息
    expect(res.text).not.toContain(creds.token);
    expect(res.text).not.toContain(creds.playerId);
    expect(res.text).not.toContain("secret123");
    expect(res.text).not.toContain("password");
    expect(res.text).not.toContain("salt");
    expect(res.text).not.toContain("playerId");

    // DB upsert 内容
    const row = ctx.db.prepare("SELECT * FROM leaderboard WHERE player_id = ?").get(creds.playerId) as Record<
      string,
      unknown
    >;
    expect(row.username).toBe("Alice_01");
    expect(Number(row.total_time_ms)).toBe(150000);
    expect(Number(row.wrong_attempts)).toBe(2);
    expect(Number(row.hints_used)).toBe(1);
    expect(Number(row.achievement_score)).toBe(95);
    expect(row.title).toBe("独立思考");
    expect(row.finalized_at).toBe(settlement.finalizedAt);
    const storedChapters = JSON.parse(String(row.chapters_json)) as SettlementChapterDetail[];
    expect(storedChapters).toHaveLength(ctx.contentStore.getChapterList().length);
    expect(storedChapters[0].chapterId).toBe("chapter-01");
  });

  it("缺失/非法/负数/小数统计容错：缺失或非数字按 0，负数按 0，小数 floor", async () => {
    const ctx = await setup();
    const creds = await registerPlayer(ctx, "Tolerant");
    await saveState(
      ctx,
      creds,
      makeFullState(ctx, {
        // 第一章缺 stats
        "chapter-01": makeChapterState({ omitStats: true }),
        // 第二章：小数 time、负数 wrong、字符串 hints
        "chapter-02": makeChapterState({
          activeTimeMs: 1234.9,
          wrongAttempts: -3,
          hintsUsed: "2",
        }),
      }),
    );
    const res = await submit(ctx, creds);
    expect(res.status).toBe(200);
    const settlement = getSettlement(res);
    expect(settlement.totalTimeMs).toBe(1234);
    expect(settlement.wrongAttempts).toBe(0);
    expect(settlement.hintsUsed).toBe(0);
    expect(settlement.achievementScore).toBe(100);
    expect(settlement.title).toBe("零失误");
    expect(settlement.achievements.map((a) => a.id)).toEqual([
      "zero-mistake",
      "no-hint",
      "speedrun",
      "truth-seeker",
    ]);
    expect(settlement.chapters[0]).toMatchObject({
      chapterId: "chapter-01",
      activeTimeMs: 0,
      wrongAttempts: 0,
      hintsUsed: 0,
      achievementScore: 100,
      achievementTitle: "零失误",
    });
    expect(settlement.chapters[1]).toMatchObject({
      chapterId: "chapter-02",
      activeTimeMs: 1234,
      wrongAttempts: 0,
      hintsUsed: 0,
      achievementScore: 100,
    });
  });

  it("全程超 45 分钟不得速通；高错误得“福尔摩斯再世”/“真相追寻者”", async () => {
    const ctx = await setup();
    const creds = await registerPlayer(ctx, "Slow");
    await saveState(
      ctx,
      creds,
      makeFullState(ctx, {
        "chapter-01": makeChapterState({
          activeTimeMs: 30 * 60 * 1000,
          wrongAttempts: 4,
          hintsUsed: 0,
        }),
        "chapter-02": makeChapterState({
          activeTimeMs: 16 * 60 * 1000,
          wrongAttempts: 0,
          hintsUsed: 0,
        }),
      }),
    );
    const res = await submit(ctx, creds);
    expect(res.status).toBe(200);
    const settlement = getSettlement(res);
    // 总用时 46 分钟 > 45 分钟
    expect(settlement.totalTimeMs).toBe(46 * 60 * 1000);
    expect(settlement.wrongAttempts).toBe(4);
    expect(settlement.achievementScore).toBe(92);
    expect(settlement.title).toBe("福尔摩斯再世");
    expect(settlement.achievements.map((a) => a.id)).toEqual(["no-hint", "truth-seeker"]);
    // 第一章 4 次错误 → 福尔摩斯再世；第二章 0 错误 0 提示 → 零失误
    expect(settlement.chapters[0].achievementTitle).toBe("福尔摩斯再世");
    expect(settlement.chapters[1].achievementTitle).toBe("零失误");

    // 换一个玩家：错误过多 → 真相追寻者
    const weak = await registerPlayer(ctx, "Weak");
    await saveState(
      ctx,
      weak,
      makeFullState(ctx, {
        "chapter-01": makeChapterState({
          activeTimeMs: 46 * 60 * 1000,
          wrongAttempts: 11,
          hintsUsed: 9,
        }),
        "chapter-02": makeChapterState({ activeTimeMs: 0, wrongAttempts: 0, hintsUsed: 0 }),
      }),
    );
    const weakRes = await submit(ctx, weak);
    expect(weakRes.status).toBe(200);
    const weakSettlement = getSettlement(weakRes);
    expect(weakSettlement.achievementScore).toBe(69);
    expect(weakSettlement.title).toBe("真相追寻者");
    expect(weakSettlement.achievements.map((a) => a.id)).toEqual(["truth-seeker"]);
    // 当前玩家自己的 isMe（weak 在榜中）
    const boards = getLeaderboards(weakRes);
    const meRows = boards.time.filter((r) => r.isMe);
    expect(meRows).toHaveLength(1);
    expect(meRows[0].username).toBe("Weak");
  });

  it("重复提交为 upsert：不产生重复行，finalized_at 与成绩更新", async () => {
    const ctx = await setup();
    const creds = await registerPlayer(ctx, "Repeat");
    const clearState = (time: number, wrong: number, hints: number) =>
      makeFullState(ctx, {
        "chapter-01": makeChapterState({ activeTimeMs: time, wrongAttempts: wrong, hintsUsed: hints }),
        "chapter-02": makeChapterState({ activeTimeMs: 0, wrongAttempts: 0, hintsUsed: 0 }),
      });

    await saveState(ctx, creds, clearState(5000, 0, 0));
    const first = await submit(ctx, creds);
    expect(first.status).toBe(200);
    const firstSettlement = getSettlement(first);
    expect(firstSettlement.achievementScore).toBe(100);
    expect(firstSettlement.title).toBe("零失误");

    await new Promise((resolve) => setTimeout(resolve, 10));
    await saveState(ctx, creds, clearState(7000, 2, 1));
    const second = await submit(ctx, creds, { body: { ignored: "anything" } });
    expect(second.status).toBe(200);
    const secondSettlement = getSettlement(second);
    expect(secondSettlement.totalTimeMs).toBe(7000);
    expect(secondSettlement.achievementScore).toBe(95);
    expect(secondSettlement.title).toBe("独立思考");
    expect(Date.parse(secondSettlement.finalizedAt)).toBeGreaterThan(
      Date.parse(firstSettlement.finalizedAt),
    );

    const rows = ctx.db.prepare("SELECT * FROM leaderboard WHERE player_id = ?").all(creds.playerId) as Array<
      Record<string, unknown>
    >;
    expect(rows).toHaveLength(1);
    expect(Number(rows[0].total_time_ms)).toBe(7000);
    expect(Number(rows[0].achievement_score)).toBe(95);
    expect(rows[0].finalized_at).toBe(secondSettlement.finalizedAt);
    expect((ctx.db.prepare("SELECT COUNT(*) AS n FROM leaderboard").get() as { n: number }).n).toBe(1);
    const boards = getLeaderboards(second);
    expect(boards.time).toHaveLength(1);
    expect(boards.time[0].achievementScore).toBe(95);
    expect(boards.time[0].isMe).toBe(true);
  });

  it("非法 JSON 请求体 → 400 INVALID_REQUEST", async () => {
    const ctx = await setup();
    const creds = await registerPlayer(ctx, "JsonErr");
    const res = await ctx.request("POST", `/api/players/${creds.playerId}/settlement`, {
      token: creds.token,
      rawBody: "{bad",
    });
    expect(res.status).toBe(400);
    expect(errorCode(res.body)).toBe("INVALID_REQUEST");
  });
});

describe("排行榜排序、并列规则与公开接口", () => {
  async function seedRow(
    ctx: M3Context,
    username: string,
    input: {
      totalTimeMs: number;
      wrongAttempts: number;
      hintsUsed: number;
      achievementScore: number;
      title?: string;
      finalizedAt: string;
    },
  ): Promise<string> {
    const { playerId } = ctx.playerService.createPlayer();
    ctx.leaderboardService.upsert({
      playerId,
      username,
      totalTimeMs: input.totalTimeMs,
      wrongAttempts: input.wrongAttempts,
      hintsUsed: input.hintsUsed,
      achievementScore: input.achievementScore,
      title: input.title ?? "独立思考",
      chaptersJson: "[]",
      finalizedAt: input.finalizedAt,
    });
    return playerId;
  }

  it("三榜排序与并列 tie-break 严格按契约 9.4.2，rank 从 1 连续编号", async () => {
    const ctx = await setup();
    const t = (s: number) => `2026-01-01T00:00:0${s}.000Z`;
    await seedRow(ctx, "A", { totalTimeMs: 100, wrongAttempts: 2, hintsUsed: 1, achievementScore: 95, finalizedAt: t(3) });
    await seedRow(ctx, "B", { totalTimeMs: 100, wrongAttempts: 2, hintsUsed: 1, achievementScore: 95, finalizedAt: t(1) });
    await seedRow(ctx, "C", { totalTimeMs: 100, wrongAttempts: 1, hintsUsed: 1, achievementScore: 97, finalizedAt: t(5) });
    await seedRow(ctx, "D", { totalTimeMs: 80, wrongAttempts: 3, hintsUsed: 0, achievementScore: 94, finalizedAt: t(2) });
    await seedRow(ctx, "E", { totalTimeMs: 120, wrongAttempts: 0, hintsUsed: 0, achievementScore: 100, finalizedAt: t(4) });
    // 额外：错误次数相同但提示不同（time 榜并列第 3 层 tie-break：hints_used ASC）
    // F: time 100, wrong 2, hints 0 → 分数 96；用于验证 time 榜在同 time 同 wrong 下 hints 少者在前
    await seedRow(ctx, "F", { totalTimeMs: 100, wrongAttempts: 2, hintsUsed: 0, achievementScore: 96, finalizedAt: t(9) });

    const res = await ctx.request("GET", "/api/leaderboards");
    expect(res.status).toBe(200);
    const body = asObject(res.body);
    expect(Object.keys(body)).toEqual(["leaderboards"]);
    const boards = asObject(body.leaderboards) as unknown as {
      time: PublicLeaderboardRow[];
      achievement: PublicLeaderboardRow[];
      mistakes: PublicLeaderboardRow[];
    };

    // time: total_time_ms ASC, wrong ASC, hints ASC, finalized_at ASC
    // 80: D | 100: C(wrong1), F(wrong2,hints0), B(wrong2,hints1,早), A(wrong2,hints1,晚) | 120: E
    expect(boards.time.map((r) => r.username)).toEqual(["D", "C", "F", "B", "A", "E"]);
    // achievement: score DESC, time ASC, wrong ASC, finalized_at ASC
    // 100:E | 97:C | 96:F | 95:B(早) A(晚) | 94:D
    expect(boards.achievement.map((r) => r.username)).toEqual(["E", "C", "F", "B", "A", "D"]);
    // mistakes: wrong ASC, hints ASC, time ASC, finalized_at ASC
    // 0: E | 1: C | 2: F(hints0) B(hints1,早) A(hints1,晚) | 3: D
    expect(boards.mistakes.map((r) => r.username)).toEqual(["E", "C", "F", "B", "A", "D"]);

    for (const kind of ["time", "achievement", "mistakes"] as const) {
      expect(boards[kind].map((r) => r.rank)).toEqual([1, 2, 3, 4, 5, 6]);
      for (const row of boards[kind]) {
        // 公开接口不返回 isMe / playerId
        expect(Object.keys(row).sort()).toEqual(
          [
            "rank",
            "username",
            "totalTimeMs",
            "wrongAttempts",
            "hintsUsed",
            "achievementScore",
            "title",
          ].sort(),
        );
        expect("isMe" in row).toBe(false);
        expect("playerId" in row).toBe(false);
      }
    }
    expect(res.text).not.toContain("playerId");
    expect(res.text).not.toContain("isMe");
  });

  it("GET /api/leaderboards 公开（无需鉴权）；空表返回三个空数组", async () => {
    const ctx = await setup();
    const res = await ctx.request("GET", "/api/leaderboards");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ leaderboards: { time: [], achievement: [], mistakes: [] } });
  });

  it("Top 50 截断：55 条数据各榜仅取前 50，rank 1..50 连续；榜外玩家 isMe 全为 false", async () => {
    const ctx = await setup();
    // 54 条比 viewer 更快的成绩
    const base = Date.parse("2026-01-01T00:00:00.000Z");
    for (let i = 0; i < 54; i += 1) {
      const { playerId } = ctx.playerService.createPlayer();
      const wrong = i % 5;
      ctx.leaderboardService.upsert({
        playerId,
        username: `bulk-${String(i).padStart(2, "0")}`,
        totalTimeMs: 1000 + i,
        wrongAttempts: wrong,
        hintsUsed: 0,
        achievementScore: 100 - 2 * wrong,
        title: "独立思考",
        chaptersJson: "[]",
        finalizedAt: new Date(base + i * 1000).toISOString(),
      });
    }

    const viewer = await registerPlayer(ctx, "ViewerSlow");
    await saveState(
      ctx,
      viewer,
      makeFullState(ctx, {
        "chapter-01": makeChapterState({ activeTimeMs: 999999, wrongAttempts: 100, hintsUsed: 100 }),
        "chapter-02": makeChapterState({ activeTimeMs: 0, wrongAttempts: 0, hintsUsed: 0 }),
      }),
    );

    const res = await submit(ctx, viewer, { body: {} });
    expect(res.status).toBe(200);
    const boards = getLeaderboards(res);
    for (const kind of ["time", "achievement", "mistakes"] as const) {
      const rows = boards[kind];
      expect(rows, kind).toHaveLength(50);
      expect(rows.map((r) => r.rank)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
      expect(rows.every((r) => r.isMe === false)).toBe(true);
      expect(rows.some((r) => r.username === "ViewerSlow")).toBe(false);
    }
    // time 榜：最慢的 4 个 bulk（序号 50..53）+ viewer 被截断
    const timeNames = boards.time.map((r) => r.username);
    expect(timeNames[0]).toBe("bulk-00");
    expect(timeNames[49]).toBe("bulk-49");
    expect(timeNames).not.toContain("bulk-50");
    expect(timeNames).not.toContain("bulk-53");

    // 公开接口同样截断为 50
    const pub = await ctx.request("GET", "/api/leaderboards");
    expect(pub.status).toBe(200);
    const pubBoards = asObject(asObject(pub.body).leaderboards) as unknown as {
      time: PublicLeaderboardRow[];
      achievement: PublicLeaderboardRow[];
      mistakes: PublicLeaderboardRow[];
    };
    for (const kind of ["time", "achievement", "mistakes"] as const) {
      expect(pubBoards[kind]).toHaveLength(50);
      expect(pubBoards[kind].map((r) => r.rank)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
      expect(pub.text).not.toContain("isMe");
    }
    expect((ctx.db.prepare("SELECT COUNT(*) AS n FROM leaderboard").get() as { n: number }).n).toBe(55);
  });

  it("settlement 响应中的 isMe 仅标记当前玩家（榜内可定位到自己的排名）", async () => {
    const ctx = await setup();
    const first = await registerPlayer(ctx, "First");
    const second = await registerPlayer(ctx, "Second");
    await saveState(
      ctx,
      first,
      makeFullState(ctx, {
        "chapter-01": makeChapterState({ activeTimeMs: 10000, wrongAttempts: 1, hintsUsed: 0 }),
        "chapter-02": makeChapterState({ activeTimeMs: 0, wrongAttempts: 0, hintsUsed: 0 }),
      }),
    );
    await saveState(
      ctx,
      second,
      makeFullState(ctx, {
        "chapter-01": makeChapterState({ activeTimeMs: 5000, wrongAttempts: 0, hintsUsed: 0 }),
        "chapter-02": makeChapterState({ activeTimeMs: 0, wrongAttempts: 0, hintsUsed: 0 }),
      }),
    );
    expect((await submit(ctx, first)).status).toBe(200);
    const secondRes = await submit(ctx, second);
    expect(secondRes.status).toBe(200);
    const boards = getLeaderboards(secondRes);
    expect(boards.time.map((r) => r.username)).toEqual(["Second", "First"]);
    expect(boards.time.map((r) => r.isMe)).toEqual([true, false]);
    expect(boards.achievement.map((r) => r.isMe)).toEqual([true, false]);
    expect(boards.mistakes.map((r) => r.isMe)).toEqual([true, false]);
    expect(boards.time.map((r) => r.rank)).toEqual([1, 2]);

    // 公开接口不带 isMe
    const pub = await ctx.request("GET", "/api/leaderboards");
    expect(pub.text).not.toContain("isMe");
  });
});

describe("buildSettlement 纯函数", () => {
  it("全通时汇总章节并按章节清单顺序输出；空章节清单不算全通", () => {
    const state = makeState({
      "chapter-01": makeChapterState({ activeTimeMs: 1000, wrongAttempts: 0, hintsUsed: 0 }),
      "chapter-02": makeChapterState({ activeTimeMs: 2000, wrongAttempts: 1, hintsUsed: 2 }),
    });
    const ok = buildSettlement({
      username: "Pure",
      state,
      chapters: [
        { id: "chapter-01", title: "第一章" },
        { id: "chapter-02", title: "第二章" },
      ],
      finalizedAt: "2026-12-20T00:00:00.000Z",
    });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.settlement.chapters.map((c) => c.chapterId)).toEqual(["chapter-01", "chapter-02"]);
      expect(ok.settlement.totalTimeMs).toBe(3000);
      expect(ok.settlement.wrongAttempts).toBe(1);
      expect(ok.settlement.hintsUsed).toBe(2);
      expect(ok.settlement.achievementScore).toBe(96);
      expect(ok.settlement.title).toBe("独立思考");
    }
    expect(
      buildSettlement({ username: "Pure", state, chapters: [], finalizedAt: "2026-12-20T00:00:00.000Z" }).ok,
    ).toBe(false);
    expect(
      buildSettlement({ username: "Pure", state: null, chapters: [{ id: "c1", title: "c1" }], finalizedAt: "x" }).ok,
    ).toBe(false);
  });
});
