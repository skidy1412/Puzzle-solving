import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ChapterContent,
  ChapterState,
  ChapterSummary,
  PlayerState,
  SettlementResponse,
} from "../api/types";
import {
  ApiError,
  getLeaderboards,
  putPlayerState,
  submitSettlement,
} from "../api/client";
import { useGameStore } from "./gameStore";
import { useSettlementStore } from "./settlementStore";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    submitSettlement: vi.fn(),
    getLeaderboards: vi.fn(),
    putPlayerState: vi.fn(),
  };
});

const mockedSubmit = vi.mocked(submitSettlement);
const mockedLeaderboards = vi.mocked(getLeaderboards);
const mockedPut = vi.mocked(putPlayerState);

const chapters: ChapterSummary[] = [
  { id: "chapter-01", title: "第一章：尘封的旧电脑", description: "", order: 1 },
  { id: "chapter-02", title: "第二章：我在楼下", description: "", order: 2 },
];

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-01",
  title: "第一章：尘封的旧电脑",
  boot: { lines: [] },
  accounts: [],
  files: [],
  puzzles: [],
  database: { name: "demo_db", databases: ["demo_db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
};

function makeChapterState(partial: Partial<ChapterState> = {}): ChapterState {
  return {
    unlockedAccounts: [],
    solvedPuzzles: [],
    currentAccountId: null,
    readEmails: [],
    flags: {},
    notes: "",
    stats: { wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 },
    ...partial,
  };
}

function makeState(partial: Partial<PlayerState> = {}): PlayerState {
  return {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-01": makeChapterState({
        flags: { clueEmailSent: true },
        stats: { wrongAttempts: 1, hintsUsed: 0, activeTimeMs: 25 * 60 * 1000 },
      }),
    },
    ...partial,
  };
}

function setup(
  state: PlayerState,
  options: {
    phase?: "desktop" | "boot";
    player?: { playerId: string; token: string; username?: string } | null;
  } = {},
): void {
  useGameStore.setState({
    phase: options.phase ?? "desktop",
    chapters,
    content,
    state,
    chapterId: state.currentChapterId,
    player: options.player === undefined ? { playerId: "p1", token: "t1", username: "Alice" } : options.player,
    bootReturnTo: "login",
    errorMessage: null,
    saveStatus: "idle",
  });
}

function flushAsync(times = 5): Promise<void> {
  return (async () => {
    for (let i = 0; i < times; i += 1) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  })();
}

function makeSettlementResponse(): SettlementResponse {
  return {
    settlement: {
      username: "Alice",
      totalTimeMs: 45 * 60 * 1000,
      wrongAttempts: 3,
      hintsUsed: 1,
      achievementScore: 93,
      title: "独立思考",
      achievements: [
        { id: "speedrun", name: "速战速决", description: "用时不超过 45 分钟" },
        { id: "truth-seeker", name: "真相追寻者", description: "完成了本章（全程通关）的调查" },
      ],
      chapters: [
        {
          chapterId: "chapter-01",
          title: "第一章：尘封的旧电脑",
          chapterTitle: "第一章：尘封的旧电脑",
          achievementTitle: "福尔摩斯再世",
          activeTimeMs: 25 * 60 * 1000,
          wrongAttempts: 1,
          hintsUsed: 0,
          achievementScore: 98,
        },
        {
          chapterId: "chapter-02",
          title: "第二章：我在楼下",
          chapterTitle: "第二章：我在楼下",
          achievementTitle: "独立思考",
          activeTimeMs: 20 * 60 * 1000,
          wrongAttempts: 2,
          hintsUsed: 1,
          achievementScore: 95,
        },
      ],
      finalizedAt: "2026-12-20T10:00:00.000Z",
    },
    leaderboards: {
      time: [
        {
          rank: 1,
          username: "Alice",
          totalTimeMs: 45 * 60 * 1000,
          wrongAttempts: 3,
          hintsUsed: 1,
          achievementScore: 93,
          title: "独立思考",
          isMe: true,
        },
      ],
      achievement: [],
      mistakes: [],
    },
  };
}

beforeEach(() => {
  mockedSubmit.mockReset();
  mockedLeaderboards.mockReset().mockResolvedValue({ leaderboards: { time: [], achievement: [], mistakes: [] } });
  mockedPut.mockReset().mockResolvedValue({ updatedAt: "2026-12-20T00:00:00.000Z" });
  useSettlementStore.getState().reset();
});

describe("章节结算触发（契约 9.3.2）", () => {
  it("clueEmailSent=true 且未见：打开对应章节结算；重复 checkPending 不重复/不丢失", () => {
    setup(makeState());
    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().activeChapterId).toBe("chapter-01");
    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().activeChapterId).toBe("chapter-01");
    expect(useSettlementStore.getState().finalOpen).toBe(false);
  });

  it("未通关（无 clueEmailSent）不弹章节结算", () => {
    const state = makeState({ chapters: { "chapter-01": makeChapterState() } });
    setup(state);
    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().activeChapterId).toBeNull();
    expect(useSettlementStore.getState().finalOpen).toBe(false);
  });

  it("非桌面阶段（boot/auth）不触发", () => {
    setup(makeState(), { phase: "boot" });
    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().activeChapterId).toBeNull();
  });

  it("关闭章节结算写 flags[settlementSeen:<chapterId>]=true 并即时保存；之后不再自动弹出（刷新后也不弹）", () => {
    setup(makeState());
    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().activeChapterId).toBe("chapter-01");

    useSettlementStore.getState().markChapterSeen("chapter-01");

    const s = useSettlementStore.getState();
    expect(s.activeChapterId).toBeNull();
    expect(useGameStore.getState().state?.chapters["chapter-01"]?.flags).toMatchObject({
      clueEmailSent: true,
      "settlementSeen:chapter-01": true,
    });
    expect(mockedPut).toHaveBeenCalled();
    const payload = mockedPut.mock.calls[mockedPut.mock.calls.length - 1]![2];
    expect(payload.chapters["chapter-01"]?.flags["settlementSeen:chapter-01"]).toBe(true);

    // 同一会话再次检查：不重复弹出
    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().activeChapterId).toBeNull();

    // 模拟刷新：展示状态清空 + 从存档恢复的 state（带已看 flag）→ 不再自动弹出
    useSettlementStore.getState().reset();
    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().activeChapterId).toBeNull();
    expect(useSettlementStore.getState().finalOpen).toBe(false);
  });

  it("多章节同时满足时按章节 order 逐个展示，最后一个关闭后才进入总结算", async () => {
    setup(
      makeState({
        chapters: {
          "chapter-01": makeChapterState({
            flags: { clueEmailSent: true },
            stats: { wrongAttempts: 1, hintsUsed: 0, activeTimeMs: 25 * 60 * 1000 },
          }),
          "chapter-02": makeChapterState({
            flags: { clueEmailSent: true },
            stats: { wrongAttempts: 2, hintsUsed: 1, activeTimeMs: 20 * 60 * 1000 },
          }),
        },
      }),
    );
    mockedSubmit.mockResolvedValueOnce(makeSettlementResponse());

    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().activeChapterId).toBe("chapter-01");
    expect(mockedSubmit).not.toHaveBeenCalled();

    useSettlementStore.getState().markChapterSeen("chapter-01");
    expect(useSettlementStore.getState().activeChapterId).toBe("chapter-02");
    expect(mockedSubmit).not.toHaveBeenCalled();

    useSettlementStore.getState().markChapterSeen("chapter-02");
    expect(useSettlementStore.getState().activeChapterId).toBeNull();
    expect(useSettlementStore.getState().finalOpen).toBe(true);
    expect(useSettlementStore.getState().finalStatus).toBe("submitting");
    await flushAsync();
    expect(mockedSubmit).toHaveBeenCalledTimes(1);
    expect(mockedSubmit).toHaveBeenCalledWith("p1", "t1");
    expect(useSettlementStore.getState().finalStatus).toBe("ready");
  });

  it("章节结算展示中再次 checkPending 不抢跑总结算", () => {
    setup(
      makeState({
        chapters: {
          "chapter-01": makeChapterState({ flags: { clueEmailSent: true, "settlementSeen:chapter-01": true } }),
          "chapter-02": makeChapterState({ flags: { clueEmailSent: true } }),
        },
      }),
    );
    mockedSubmit.mockResolvedValue(makeSettlementResponse());
    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().activeChapterId).toBe("chapter-02");
    expect(useSettlementStore.getState().finalOpen).toBe(false);
    expect(mockedSubmit).not.toHaveBeenCalled();
  });

});

describe("通关总结算（提交、展示、关闭）", () => {
  function setupAllCleared(): void {
    setup(
      makeState({
        currentChapterId: "chapter-01",
        chapters: {
          "chapter-01": makeChapterState({
            flags: { clueEmailSent: true, "settlementSeen:chapter-01": true },
            stats: { wrongAttempts: 1, hintsUsed: 0, activeTimeMs: 25 * 60 * 1000 },
          }),
          "chapter-02": makeChapterState({
            flags: { clueEmailSent: true, "settlementSeen:chapter-02": true },
            stats: { wrongAttempts: 2, hintsUsed: 1, activeTimeMs: 20 * 60 * 1000 },
          }),
        },
      }),
    );
  }

  it("刷新后补触发：全部章节已通关、章节结算已看但 finalSettlementSeen 未 true → 进入桌面即提交并展示总结算", async () => {
    setupAllCleared();
    mockedSubmit.mockResolvedValue(makeSettlementResponse());
    // 模拟刷新后的全新展示状态
    useSettlementStore.getState().reset();
    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().activeChapterId).toBeNull();
    expect(useSettlementStore.getState().finalOpen).toBe(true);
    await flushAsync();
    expect(mockedSubmit).toHaveBeenCalledTimes(1);
    expect(useSettlementStore.getState().finalStatus).toBe("ready");
  });

  it("全通且未见：自动提交一次；成功展示服务器结算（achievementTitle 章节称号）与排行榜；重复 checkPending 不重复提交", async () => {
    setupAllCleared();
    mockedSubmit.mockResolvedValue(makeSettlementResponse());

    useSettlementStore.getState().checkPending();
    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().finalOpen).toBe(true);
    expect(useSettlementStore.getState().finalStatus).toBe("submitting");
    await flushAsync();

    const s = useSettlementStore.getState();
    expect(mockedSubmit).toHaveBeenCalledTimes(1);
    expect(s.finalStatus).toBe("ready");
    expect(s.finalAccountRequired).toBe(false);
    expect(s.finalView?.source).toBe("server");
    expect(s.finalView?.username).toBe("Alice");
    expect(s.finalView?.title).toBe("独立思考");
    expect(s.finalView?.totalTimeMs).toBe(45 * 60 * 1000);
    expect(s.finalView?.chapters.map((c) => c.title)).toEqual(["福尔摩斯再世", "独立思考"]);
    expect(s.finalLeaderboards?.time).toHaveLength(1);
    expect(s.finalLeaderboards?.time[0]?.isMe).toBe(true);
  });

  it("关闭总结算：写最终章节（order 最大）flags.finalSettlementSeen=true（即使当前在第一章）并即时保存；刷新后不再自动弹", async () => {
    setupAllCleared();
    mockedSubmit.mockResolvedValue(makeSettlementResponse());
    useSettlementStore.getState().checkPending();
    await flushAsync();

    useSettlementStore.getState().closeFinalSettlement();

    expect(useSettlementStore.getState().finalOpen).toBe(false);
    const state = useGameStore.getState().state!;
    expect(state.chapters["chapter-02"]?.flags.finalSettlementSeen).toBe(true);
    expect(state.chapters["chapter-01"]?.flags.finalSettlementSeen).toBeUndefined();
    expect(mockedPut).toHaveBeenCalled();
    const payload = mockedPut.mock.calls[mockedPut.mock.calls.length - 1]![2];
    expect(payload.chapters["chapter-02"]?.flags.finalSettlementSeen).toBe(true);

    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().finalOpen).toBe(false);

    // 模拟刷新：重置展示状态后再次检查（存档已有 finalSettlementSeen）→ 不自动弹出、不再提交
    mockedSubmit.mockClear();
    useSettlementStore.getState().reset();
    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().finalOpen).toBe(false);
    expect(mockedSubmit).not.toHaveBeenCalled();
  });

  it("提交中不允许关闭总结算（closeFinalSettlement 在 submitting 状态被忽略）", async () => {
    setupAllCleared();
    let resolveSubmit: (value: SettlementResponse) => void = () => undefined;
    mockedSubmit.mockImplementation(
      () =>
        new Promise<SettlementResponse>((resolve) => {
          resolveSubmit = resolve;
        }),
    );
    useSettlementStore.getState().checkPending();
    expect(useSettlementStore.getState().finalStatus).toBe("submitting");

    useSettlementStore.getState().closeFinalSettlement();
    expect(useSettlementStore.getState().finalOpen).toBe(true);
    expect(useGameStore.getState().state?.chapters["chapter-02"]?.flags.finalSettlementSeen).toBeUndefined();

    resolveSubmit(makeSettlementResponse());
    await flushAsync();
    expect(useSettlementStore.getState().finalStatus).toBe("ready");
  });

  it("匿名玩家 403 ACCOUNT_REQUIRED：仍展示本地个人总结算，标记 accountRequired 并加载公开榜", async () => {
    setupAllCleared();
    mockedSubmit.mockRejectedValueOnce(new ApiError("请先注册账号后再提交成绩", 403, "ACCOUNT_REQUIRED"));
    mockedLeaderboards.mockResolvedValueOnce({
      leaderboards: {
        time: [
          {
            rank: 1,
            username: "Bob",
            totalTimeMs: 60_000,
            wrongAttempts: 0,
            hintsUsed: 0,
            achievementScore: 100,
            title: "零失误",
          },
        ],
        achievement: [],
        mistakes: [],
      },
    });

    useSettlementStore.getState().checkPending();
    await flushAsync();

    const s = useSettlementStore.getState();
    expect(s.finalStatus).toBe("ready");
    expect(s.finalOpen).toBe(true);
    expect(s.finalAccountRequired).toBe(true);
    expect(s.finalServerResponse).toBeNull();
    expect(s.finalView?.source).toBe("local");
    expect(s.finalView?.username).toBe("Alice");
    expect(s.finalView?.totalTimeMs).toBe(45 * 60 * 1000);
    expect(s.finalView?.title).toBe("独立思考");
    expect(s.finalView?.chapters).toHaveLength(2);
    expect(mockedLeaderboards).toHaveBeenCalledTimes(1);
    expect(s.finalLeaderboardsLoading).toBe(false);
    expect(s.finalLeaderboards?.time[0]?.username).toBe("Bob");

    // 匿名关闭同样写 finalSettlementSeen，不重复自动触发
    useSettlementStore.getState().closeFinalSettlement();
    expect(useGameStore.getState().state?.chapters["chapter-02"]?.flags.finalSettlementSeen).toBe(true);
  });

  it("匿名玩家公开榜加载失败：显示错误并可重试", async () => {
    setupAllCleared();
    mockedSubmit.mockRejectedValueOnce(new ApiError("请先注册账号", 403, "ACCOUNT_REQUIRED"));
    mockedLeaderboards.mockRejectedValueOnce(new ApiError("无法连接服务器", 0, "NETWORK_ERROR"));

    useSettlementStore.getState().checkPending();
    await flushAsync();

    expect(useSettlementStore.getState().finalStatus).toBe("ready");
    expect(useSettlementStore.getState().finalLeaderboardsError).toBe("加载排行榜失败，请稍后重试。");

    mockedLeaderboards.mockResolvedValueOnce({
      leaderboards: { time: [], achievement: [], mistakes: [] },
    });
    await useSettlementStore.getState().retryFinalLeaderboards();
    expect(useSettlementStore.getState().finalLeaderboardsError).toBeNull();
    expect(useSettlementStore.getState().finalLeaderboards).toEqual({ time: [], achievement: [], mistakes: [] });
  });

  it("网络失败：显示错误与可重试，不无限自动重试；重试成功后转为 ready", async () => {
    setupAllCleared();
    mockedSubmit.mockRejectedValueOnce(new ApiError("无法连接服务器", 0, "NETWORK_ERROR"));

    useSettlementStore.getState().checkPending();
    await flushAsync();

    let s = useSettlementStore.getState();
    expect(s.finalStatus).toBe("error");
    expect(s.finalOpen).toBe(true);
    expect(s.finalError).toContain("无法提交成绩");
    expect(s.finalView?.source).toBe("local");
    expect(mockedSubmit).toHaveBeenCalledTimes(1);

    // 多次 checkPending 不会重复自动提交（finalOpen 为 true）
    useSettlementStore.getState().checkPending();
    useSettlementStore.getState().checkPending();
    expect(mockedSubmit).toHaveBeenCalledTimes(1);

    // 手动重试
    mockedSubmit.mockResolvedValueOnce(makeSettlementResponse());
    await useSettlementStore.getState().retryFinalSettlement();
    s = useSettlementStore.getState();
    expect(mockedSubmit).toHaveBeenCalledTimes(2);
    expect(s.finalStatus).toBe("ready");
    expect(s.finalError).toBeNull();
    expect(s.finalView?.source).toBe("server");
  });

  it("失败后关闭：写 finalSettlementSeen 并关闭，不阻塞游戏（可从菜单稍后重试）", async () => {
    setupAllCleared();
    mockedSubmit.mockRejectedValueOnce(new ApiError("无法连接服务器", 0, "NETWORK_ERROR"));
    useSettlementStore.getState().checkPending();
    await flushAsync();
    expect(useSettlementStore.getState().finalStatus).toBe("error");

    useSettlementStore.getState().closeFinalSettlement();
    expect(useSettlementStore.getState().finalOpen).toBe(false);
    expect(useGameStore.getState().state?.chapters["chapter-02"]?.flags.finalSettlementSeen).toBe(true);
  });

  it("NOT_ALL_CLEARED：给出合理提示并允许重试", async () => {
    setupAllCleared();
    mockedSubmit.mockRejectedValueOnce(new ApiError("尚未完成全部章节", 403, "NOT_ALL_CLEARED"));
    useSettlementStore.getState().checkPending();
    await flushAsync();
    const s = useSettlementStore.getState();
    expect(s.finalStatus).toBe("error");
    expect(s.finalError).toBe("尚未完成全部章节，暂时无法提交成绩。");
  });

  it("无玩家凭证：显示错误且不请求接口", async () => {
    setup(
      makeState({
        chapters: {
          "chapter-01": makeChapterState({
            flags: { clueEmailSent: true, "settlementSeen:chapter-01": true },
          }),
          "chapter-02": makeChapterState({
            flags: { clueEmailSent: true, "settlementSeen:chapter-02": true },
          }),
        },
      }),
      { player: null },
    );
    useSettlementStore.getState().checkPending();
    await flushAsync();
    const s = useSettlementStore.getState();
    expect(s.finalOpen).toBe(true);
    expect(s.finalStatus).toBe("error");
    expect(s.finalError).toContain("未找到玩家凭证");
    expect(mockedSubmit).not.toHaveBeenCalled();
  });
});
