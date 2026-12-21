import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, Hint, PlayerState, WalkthroughResponse } from "../api/types";
import { useGameStore } from "../state/gameStore";
import { isChapter02Progress } from "./chapter02";
import { handleFreeInput } from "./engine";
import { resolvePassphraseFreeInput, type PassphraseStoreDeps } from "./passphrase";
import {
  WALKTHROUGH_HINT_LINES,
  appendWalkthroughHint,
  pickWalkthroughHint,
  shouldAppendWalkthroughHint,
} from "./persona";
import { resetAgentSession } from "./session";
import { resolveSilenceFreeInput, type SilenceStoreDeps } from "./silence";
import type { AgentProgress } from "./types";
import {
  WALKTHROUGH_COMPLETE_TEXT,
  WALKTHROUGH_ERROR_TEXT,
  WALKTHROUGH_INVALID_CODE_TEXT,
  WALKTHROUGH_RATE_LIMITED_TEXT,
  formatWalkthroughSegment,
  isWalkthroughCodeAttempt,
  resolveWalkthroughCode,
  type WalkthroughDecision,
  type WalkthroughDeps,
} from "./walkthrough";

// 测试用占位内容：不得写死任何真实谜题答案
const FAKE_SEGMENT = {
  id: "wt-demo-step",
  title: "演示环节标题",
  where: "演示位置 → 演示入口",
  answer: "演示答案-甲",
  explanation: ["解析第一句：先看演示线索。", "解析第二句：再拼出演示答案。"],
};

const FAKE_RESPONSE: WalkthroughResponse = {
  matched: true,
  chapterId: "chapter-01",
  complete: false,
  segment: FAKE_SEGMENT,
  total: 3,
  remaining: 2,
};

const FAKE_PASSPHRASE_INPUT = ["我在", "楼下"].join("");

const FAKE_CONTENT = {
  id: "chapter-02",
  passphrase: {
    puzzleId: "pz2-passphrase",
    scene: "2026",
    successFlag: "passphraseAccepted",
    programFlag: "returnProgramGiven",
    programFileId: "return-exe",
    successText: "成功第一行",
    wrongText: "不对。再想想。",
    notNowText: "……你在说什么？",
  },
} as unknown as ChapterContent;

const HINTS: Hint[] = [{ id: "hint-recycle", title: "演示提示", steps: ["一", "二", "三"] }];

const CHAPTERS = [
  { id: "chapter-01", title: "第一章", description: "", order: 1 },
  { id: "chapter-02", title: "第二章", description: "", order: 2 },
  { id: "chapter-03", title: "第三章", description: "", order: 3 },
];

function makeProgress(
  chapterId: string,
  flags: Record<string, unknown> = {},
  patch: Partial<AgentProgress> = {},
): AgentProgress {
  return {
    chapterId,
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

function makeFetchResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? "" : JSON.stringify(body)),
  } as unknown as Response;
}

function stubFetch(impl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  const mock = vi.fn(impl);
  vi.stubGlobal("fetch", mock);
  return mock;
}

beforeEach(() => {
  resetAgentSession();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetAgentSession();
});

describe("isWalkthroughCodeAttempt：暗号请求识别（§21.4）", () => {
  const positives = [
    "今天是周一",
    "暗号：今天是周一",
    "暗号:今天是周一",
    "暗语 今天是周一",
    "今天是周一喵！",
    "  今天是周一  ",
    "请问暗号是什么",
    "暗号",
    "暗语",
    "今天是一周的第一天吗？今天是周一",
    "今天是周天",
    "今天是周日",
    "今 天 是 周 一",
    "今天 是 周 一",
    "今天 是周一",
    "今　天　是　周　一",
    "暗 号：今 天 是 周 一",
  ];
  it.each(positives)("应识别为暗号请求：%s", (text) => {
    expect(isWalkthroughCodeAttempt(text)).toBe(true);
  });

  const negatives = [
    "",
    "   ",
    "今天周三",
    "今天周二",
    "我在楼下",
    "我 在 楼 下",
    "我　在　楼　下",
    "周一是谁",
    "周一是谁？",
    "周 一 是 谁",
    "周 一 是 谁？",
    "口令是什么",
    "口 令 是 什 么",
    "口令",
    "密码是什么",
    "你好",
    "聊聊这台电脑",
    "今天天气不错",
  ];
  it.each(negatives)("不应识别为暗号请求：%s", (text) => {
    expect(isWalkthroughCodeAttempt(text)).toBe(false);
  });

  it("全角/半角标点经 NFKC 归一后仍可识别", () => {
    expect(isWalkthroughCodeAttempt("暗号：今天是周一！")).toBe(true);
    expect(isWalkthroughCodeAttempt("暗号：今天是周一")).toBe(true);
    expect(isWalkthroughCodeAttempt("【暗号】")).toBe(true);
  });

  it("非字符串/空值安全返回 false", () => {
    expect(isWalkthroughCodeAttempt(undefined as unknown as string)).toBe(false);
    expect(isWalkthroughCodeAttempt(null as unknown as string)).toBe(false);
  });
});

describe("resolveWalkthroughCode：经 fake fetch 调 POST /api/agent/walkthrough", () => {
  it("成功返回 segment：展示 title/where/answer/explanation，调用 recordHintUsed 一次，透传进度白名单", async () => {
    const fetchMock = stubFetch(async () => makeFetchResponse(200, FAKE_RESPONSE));
    const recordHintUsed = vi.fn(() => true);
    const progress = makeProgress(
      "chapter-01",
      { ownerUnlocked: true, hintLevels: { "hint-owner-password": 1 } },
      { solvedPuzzles: ["pz-owner-password"], readEmails: ["mail-1"], wrongAttempts: 2, hintsUsed: 1 },
    );

    const decision = await resolveWalkthroughCode("暗号：今天是周一", progress, { recordHintUsed });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("/api/agent/walkthrough");
    expect(init?.method).toBe("POST");
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    // 只发送 chapterId / code / progress 白名单；progress 只含 solvedPuzzles 与 flags
    expect(Object.keys(body).sort()).toEqual(["chapterId", "code", "progress"]);
    expect(body.chapterId).toBe("chapter-01");
    expect(body.code).toBe("暗号：今天是周一");
    expect(body.progress).toEqual({
      solvedPuzzles: ["pz-owner-password"],
      flags: { ownerUnlocked: true, hintLevels: { "hint-owner-password": 1 } },
    });
    // 不携带 notes/邮箱/其他进度字段
    const bodyText = String(init?.body);
    expect(bodyText).not.toContain("readEmails");
    expect(bodyText).not.toContain("mail-1");
    expect(bodyText).not.toContain("hintsUsed");
    expect(bodyText).not.toContain("wrongAttempts");
    expect(bodyText).not.toContain("notes");

    expect(decision.handled).toBe(true);
    expect(decision.kind).toBe("segment");
    expect(decision.hintCounted).toBe(true);
    expect(recordHintUsed).toHaveBeenCalledTimes(1);
    const text = decision.messages.join("\n");
    expect(text).toContain(FAKE_SEGMENT.title);
    expect(text).toContain(FAKE_SEGMENT.where);
    expect(text).toContain(FAKE_SEGMENT.answer);
    expect(text).toContain(`· ${FAKE_SEGMENT.explanation[0]}`);
    expect(text).toContain(`· ${FAKE_SEGMENT.explanation[1]}`);
    expect(text).toContain("记一次提示");
    expect(text).toContain("喵");
  });

  it("progress 按当前章节与 flags 原样透传（第二章/第三章）", async () => {
    for (const [chapterId, flags, solved] of [
      ["chapter-02", { memoRestored: true, newsClues: { "news-1": true } }, ["pz2-recycle-name"]],
      ["chapter-03", { chenLoggedIn: true, bridgeChoice: "a" }, ["pz3-boot"]],
    ] as Array<[string, Record<string, unknown>, string[]]>) {
      const bodies: Array<Record<string, unknown>> = [];
      const resolve = vi.fn(async (payload: unknown) => {
        bodies.push(payload as Record<string, unknown>);
        return { ...FAKE_RESPONSE, chapterId, segment: FAKE_SEGMENT };
      });
      const progress = makeProgress(chapterId, flags, { solvedPuzzles: solved });
      await resolveWalkthroughCode("今天是周一", progress, { resolve, recordHintUsed: vi.fn(() => true) });
      expect(bodies[0]).toEqual({
        chapterId,
        code: "今天是周一",
        progress: { solvedPuzzles: solved, flags },
      });
    }
  });

  it("complete=true：回复已全部走完类台词，不调用 recordHintUsed", async () => {
    stubFetch(async () =>
      makeFetchResponse(200, {
        matched: true,
        chapterId: "chapter-01",
        complete: true,
        segment: null,
        total: 10,
        remaining: 0,
      }),
    );
    const recordHintUsed = vi.fn(() => true);
    const decision = await resolveWalkthroughCode("今天是周一", makeProgress("chapter-01"), {
      recordHintUsed,
    });
    expect(decision.handled).toBe(true);
    expect(decision.kind).toBe("complete");
    expect(decision.messages).toEqual([WALKTHROUGH_COMPLETE_TEXT]);
    expect(decision.messages[0]).toContain("喵");
    expect(recordHintUsed).not.toHaveBeenCalled();
  });

  it("403 INVALID_CODE：回“暗号不对”类煤球台词，不计数、不抛错", async () => {
    stubFetch(async () =>
      makeFetchResponse(403, { error: { code: "INVALID_CODE", message: "暗号不对。再想想，喵。" } }),
    );
    const recordHintUsed = vi.fn(() => true);
    const decision = await resolveWalkthroughCode("今天是周二", makeProgress("chapter-02"), {
      recordHintUsed,
    });
    expect(decision.handled).toBe(true);
    expect(decision.kind).toBe("invalid-code");
    expect(decision.messages).toEqual([WALKTHROUGH_INVALID_CODE_TEXT]);
    expect(decision.messages[0]).toContain("不对");
    expect(decision.messages[0]).toContain("喵");
    expect(decision.hintCounted).toBeUndefined();
    expect(recordHintUsed).not.toHaveBeenCalled();
  });

  it("429 RATE_LIMITED：回慢一点类台词，不计数、不抛错", async () => {
    stubFetch(async () =>
      makeFetchResponse(429, { error: { code: "RATE_LIMITED", message: "问得太快了" } }),
    );
    const recordHintUsed = vi.fn(() => true);
    const decision = await resolveWalkthroughCode("今天是周一", makeProgress("chapter-01"), {
      recordHintUsed,
    });
    expect(decision.handled).toBe(true);
    expect(decision.kind).toBe("rate-limited");
    expect(decision.messages).toEqual([WALKTHROUGH_RATE_LIMITED_TEXT]);
    expect(decision.messages[0]).toContain("喵");
    expect(recordHintUsed).not.toHaveBeenCalled();
  });

  it("网络错误 / 500 / 响应异常：回稍后再试类台词，不计数、不抛错", async () => {
    const cases: Array<() => Promise<Response>> = [
      async () => {
        throw new Error("network down");
      },
      async () => makeFetchResponse(500, { error: { code: "INTERNAL_ERROR", message: "boom" } }),
      async () => makeFetchResponse(200, { matched: true, complete: false, segment: null, total: 1, remaining: 1 }),
      async () => makeFetchResponse(200, { matched: true, complete: false, segment: { title: "" }, total: 1, remaining: 1 }),
    ];
    for (const impl of cases) {
      vi.unstubAllGlobals();
      stubFetch(impl);
      const recordHintUsed = vi.fn(() => true);
      const decision = await resolveWalkthroughCode("暗号：今天几号", makeProgress("chapter-03"), {
        recordHintUsed,
      });
      expect(decision.handled).toBe(true);
      expect(decision.kind).toBe("error");
      expect(decision.messages).toEqual([WALKTHROUGH_ERROR_TEXT]);
      expect(recordHintUsed).not.toHaveBeenCalled();
    }
  });

  it("非暗号输入不调 fetch、不计数，返回 handled=false", async () => {
    const fetchMock = stubFetch(async () => makeFetchResponse(200, FAKE_RESPONSE));
    const recordHintUsed = vi.fn(() => true);
    for (const input of ["周一是谁", "我在楼下", "口令是什么", "今天周三", "你好"]) {
      const decision = await resolveWalkthroughCode(input, makeProgress("chapter-02"), { recordHintUsed });
      expect(decision).toEqual({ handled: false, messages: [] });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(recordHintUsed).not.toHaveBeenCalled();
  });

  it("注入 resolve 时同样不抛错、不真实联网；recordHintUsed 抛错也不影响回复", async () => {
    const resolve = vi.fn(async () => ({
      matched: true as const,
      chapterId: "chapter-01",
      complete: false,
      segment: FAKE_SEGMENT,
      total: 1,
      remaining: 1,
    }));
    const decision = await resolveWalkthroughCode("今天是周一", makeProgress("chapter-01"), {
      resolve,
      recordHintUsed: () => {
        throw new Error("store unavailable");
      },
    });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(decision.kind).toBe("segment");
    expect(decision.hintCounted).toBe(false);
    expect(decision.messages[0]).toContain(FAKE_SEGMENT.answer);
  });

  it("formatWalkthroughSegment 只引用传入 segment 字段；无解析时不出现空的“为什么”", () => {
    const text = formatWalkthroughSegment({ ...FAKE_SEGMENT, explanation: [] });
    expect(text).toContain(FAKE_SEGMENT.title);
    expect(text).not.toContain("为什么：");
    expect(text).toContain("这一条我记一次提示哦，喵。");
  });
});

describe("暗号文案安全扫描", () => {
  it("错误/完成/暗示文案均为煤球口吻且不含红线词与答案明文", () => {
    const texts = [
      WALKTHROUGH_INVALID_CODE_TEXT,
      WALKTHROUGH_RATE_LIMITED_TEXT,
      WALKTHROUGH_ERROR_TEXT,
      WALKTHROUGH_COMPLETE_TEXT,
      ...WALKTHROUGH_HINT_LINES,
    ];
    for (const text of texts) {
      expect(text.trim().length).toBeGreaterThan(0);
      expect(text).toContain("喵");
      expect(text).not.toMatch(/第二季|记住她|不要忘记|致敬|英雄|奉献|不会被忘记|国家不会忘记|旗帜|宣誓|敬礼|蜡烛|纪念碑/);
      expect(text).not.toContain("演示答案");
    }
  });

  it("暗示文案提到“今天是周一”、当前环节答案与解析、记一次提示，不写死答案", () => {
    expect(WALKTHROUGH_HINT_LINES.length).toBeGreaterThanOrEqual(2);
    expect(WALKTHROUGH_HINT_LINES.length).toBeLessThanOrEqual(3);
    for (const line of WALKTHROUGH_HINT_LINES) {
      expect(line).toContain("今天是周一");
      expect(line).toContain("答案");
      expect(line).toContain("解析");
      expect(line).toContain("提示");
    }
  });
});

describe("闲聊偶尔暗示暗号：轮换规则（§21.4）", () => {
  it("每 4 次闲聊中的第 4 次（loreIndex % 4 === 3）追加，其它次数不追加", () => {
    expect(shouldAppendWalkthroughHint(0)).toBe(false);
    expect(shouldAppendWalkthroughHint(1)).toBe(false);
    expect(shouldAppendWalkthroughHint(2)).toBe(false);
    expect(shouldAppendWalkthroughHint(3)).toBe(true);
    expect(shouldAppendWalkthroughHint(4)).toBe(false);
    expect(shouldAppendWalkthroughHint(7)).toBe(true);
    expect(shouldAppendWalkthroughHint(11)).toBe(true);
    expect(shouldAppendWalkthroughHint(Number.NaN)).toBe(false);
    expect(shouldAppendWalkthroughHint(-1)).toBe(false);

    expect(appendWalkthroughHint("闲聊一句", 0)).toBe("闲聊一句");
    expect(appendWalkthroughHint("闲聊一句", 3)).toBe(`闲聊一句\n${WALKTHROUGH_HINT_LINES[0]}`);
    expect(appendWalkthroughHint("闲聊一句", 7)).toBe(`闲聊一句\n${WALKTHROUGH_HINT_LINES[1]}`);
    expect(appendWalkthroughHint("闲聊一句", 11)).toBe(`闲聊一句\n${WALKTHROUGH_HINT_LINES[2]}`);
    expect(pickWalkthroughHint(15)).toBe(WALKTHROUGH_HINT_LINES[0]);
  });
});

// ---------- 模拟 BlackCatAgent.handleSubmit 的自由输入顺序 ----------
// 沉默判断 → 暗号拦截 → 第二章 2026 口令 → 普通规则/LLM
interface SimulateOptions {
  progress: AgentProgress;
  walkthroughResolve: (payload: unknown) => Promise<unknown>;
  passphraseDeps: PassphraseStoreDeps;
  recordHintUsed?: () => boolean;
  silenceDeps?: SilenceStoreDeps;
  loreIndex?: number;
}

interface SimulateResult {
  branch: "silent" | "walkthrough" | "passphrase" | "engine";
  messages: string[];
  decision?: WalkthroughDecision;
  intent?: string;
  llmEligible?: boolean;
}

async function simulateSubmit(rawInput: string, options: SimulateOptions): Promise<SimulateResult> {
  const silence = resolveSilenceFreeInput(rawInput, options.progress, options.silenceDeps);
  if (silence.silent) return { branch: "silent", messages: [] };

  if (isWalkthroughCodeAttempt(rawInput)) {
    const decision = await resolveWalkthroughCode(rawInput, options.progress, {
      resolve: options.walkthroughResolve as WalkthroughDeps["resolve"],
      recordHintUsed: options.recordHintUsed,
    });
    return { branch: "walkthrough", messages: decision.messages, decision };
  }

  if (isChapter02Progress(options.progress)) {
    const result = await resolvePassphraseFreeInput(rawInput, options.progress, FAKE_CONTENT, options.passphraseDeps);
    if (result.handled) return { branch: "passphrase", messages: result.messages };
  }

  const reply = handleFreeInput(
    rawInput,
    options.progress,
    HINTS,
    { revealHint: vi.fn(() => true) },
    options.loreIndex ?? 0,
  );
  return {
    branch: "engine",
    messages: reply.messages,
    intent: reply.intent,
    llmEligible: reply.llmEligible,
  };
}

function makePassphraseDeps(overrides: Partial<PassphraseStoreDeps> = {}): {
  deps: PassphraseStoreDeps;
  state: { flags: Record<string, unknown>; wrong: number };
  validate: ReturnType<typeof vi.fn>;
  probe: ReturnType<typeof vi.fn>;
  setFlag: ReturnType<typeof vi.fn>;
  recordWrongAttempt: ReturnType<typeof vi.fn>;
} {
  const state = { flags: {} as Record<string, unknown>, wrong: 0 };
  const validate = vi.fn(async () => ({ ok: false }));
  const probe = vi.fn(async () => false);
  const setFlag = vi.fn((key: string, value: unknown) => {
    state.flags[key] = value;
  });
  const recordWrongAttempt = vi.fn(() => {
    state.wrong += 1;
  });
  const deps: PassphraseStoreDeps = {
    validate,
    setFlag,
    recordWrongAttempt,
    getWrongAttempts: () => state.wrong,
    probe,
    ...overrides,
  };
  return {
    deps,
    state,
    validate: deps.validate as ReturnType<typeof vi.fn>,
    probe: deps.probe as ReturnType<typeof vi.fn>,
    setFlag: deps.setFlag as ReturnType<typeof vi.fn>,
    recordWrongAttempt: deps.recordWrongAttempt as ReturnType<typeof vi.fn>,
  };
}

function setupStore(chapterId: string, flags: Record<string, unknown> = {}): void {
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: chapterId,
    settings: { volume: 0.5, muted: false },
    chapters: {
      [chapterId]: {
        unlockedAccounts: ["guest"],
        solvedPuzzles: [],
        currentAccountId: chapterId === "chapter-03" ? null : "guest",
        readEmails: [],
        flags,
        notes: "玩家记事本",
        stats: { wrongAttempts: 0, hintsUsed: 0 },
      },
    },
  };
  useGameStore.setState({
    chapters: CHAPTERS,
    content: FAKE_CONTENT,
    state,
    chapterId,
    player: null,
    phase: "desktop",
    saveStatus: "idle",
  });
}

describe("暗号拦截优先级（三章通用）", () => {
  it.each(["chapter-01", "chapter-02", "chapter-03"])(
    "%s：输入“暗号：今天是周一”只走攻略接口，不调口令/规则/LLM，不写 flags/wrongAttempts",
    async (chapterId) => {
      const progress = makeProgress(chapterId, { ownerUnlocked: true });
      const walkthroughResolve = vi.fn(async () => ({ ...FAKE_RESPONSE, chapterId }));
      const passphrase = makePassphraseDeps();
      const recordHintUsed = vi.fn(() => true);

      const result = await simulateSubmit("暗号：今天是周一", {
        progress,
        walkthroughResolve,
        passphraseDeps: passphrase.deps,
        recordHintUsed,
      });

      expect(result.branch).toBe("walkthrough");
      expect(walkthroughResolve).toHaveBeenCalledTimes(1);
      expect(walkthroughResolve).toHaveBeenCalledWith({
        chapterId,
        code: "暗号：今天是周一",
        progress: { solvedPuzzles: [], flags: { ownerUnlocked: true } },
      });
      expect(recordHintUsed).toHaveBeenCalledTimes(1);
      expect(result.messages[0]).toContain(FAKE_SEGMENT.title);
      expect(result.messages[0]).toContain(FAKE_SEGMENT.answer);
      expect(passphrase.validate).not.toHaveBeenCalled();
      expect(passphrase.probe).not.toHaveBeenCalled();
      expect(passphrase.setFlag).not.toHaveBeenCalled();
      expect(passphrase.recordWrongAttempt).not.toHaveBeenCalled();
      expect(progress.flags).toEqual({ ownerUnlocked: true });
    },
  );

  it("第二章 2026 场景：“今天是周一”走暗号，不被当成口令扣错；之后“我在楼下”仍正常走口令流程", async () => {
    setupStore("chapter-02", { on2026: true, activeScene: "2026" });
    const progress = makeProgress("chapter-02", { on2026: true, activeScene: "2026" });
    const walkthroughResolve = vi.fn(async () => ({ ...FAKE_RESPONSE, chapterId: "chapter-02" }));
    const passphrase = makePassphraseDeps({
      getProgress: () => progress,
      validate: vi.fn(async () => ({ ok: true })),
    });
    const recordHintUsed = vi.fn(() => useGameStore.getState().recordHintUsed());

    const codeResult = await simulateSubmit("今天是周一", {
      progress,
      walkthroughResolve,
      passphraseDeps: passphrase.deps,
      recordHintUsed,
    });
    expect(codeResult.branch).toBe("walkthrough");
    expect(passphrase.validate).not.toHaveBeenCalled();
    expect(passphrase.setFlag).not.toHaveBeenCalled();
    expect(passphrase.recordWrongAttempt).not.toHaveBeenCalled();
    expect(passphrase.state.wrong).toBe(0);
    expect(passphrase.state.flags).toEqual({});
    // 成功返回 segment：真实调用 store.recordHintUsed → 当前章节 hintsUsed +1，不碰 flags/wrongAttempts
    const chapterAfterCode = useGameStore.getState().state?.chapters["chapter-02"];
    expect(chapterAfterCode?.stats).toEqual({ wrongAttempts: 0, hintsUsed: 1 });
    expect(chapterAfterCode?.flags).toEqual({ on2026: true, activeScene: "2026" });
    expect(recordHintUsed).toHaveBeenCalledTimes(1);

    // 暗号之后，普通输入仍按原逻辑进入 2026 口令流程
    const next = await simulateSubmit(FAKE_PASSPHRASE_INPUT, {
      progress,
      walkthroughResolve,
      passphraseDeps: passphrase.deps,
    });
    expect(next.branch).toBe("passphrase");
    expect(walkthroughResolve).toHaveBeenCalledTimes(1);
    expect(passphrase.validate).toHaveBeenCalledTimes(1);
    expect(passphrase.validate).toHaveBeenCalledWith("pz2-passphrase", FAKE_PASSPHRASE_INPUT);
    expect(passphrase.setFlag).toHaveBeenCalledWith("passphraseAccepted", true, { immediate: true });
  });

  it("第二章 2026 场景：错暗号（403）不计数、不扣 wrongAttempts、不写 flags，也不回落口令/LLM", async () => {
    setupStore("chapter-02", { on2026: true, activeScene: "2026" });
    const progress = makeProgress("chapter-02", { on2026: true, activeScene: "2026" });
    const walkthroughResolve = vi.fn(async () => {
      throw { status: 403, code: "INVALID_CODE", message: "暗号不对。再想想，喵。" };
    });
    const passphrase = makePassphraseDeps({ getProgress: () => progress });
    const recordHintUsed = vi.fn(() => true);

    const result = await simulateSubmit("暗号：今天周二", {
      progress,
      walkthroughResolve,
      passphraseDeps: passphrase.deps,
      recordHintUsed,
    });
    expect(result.branch).toBe("walkthrough");
    expect(result.decision?.kind).toBe("invalid-code");
    expect(result.messages[0]).toContain("不对");
    expect(recordHintUsed).not.toHaveBeenCalled();
    expect(passphrase.validate).not.toHaveBeenCalled();
    expect(passphrase.probe).not.toHaveBeenCalled();
    expect(passphrase.setFlag).not.toHaveBeenCalled();
    expect(passphrase.recordWrongAttempt).not.toHaveBeenCalled();
    expect(passphrase.state.wrong).toBe(0);
    expect(passphrase.state.flags).toEqual({});
    expect(useGameStore.getState().state?.chapters["chapter-02"]?.stats).toEqual({
      wrongAttempts: 0,
      hintsUsed: 0,
    });
  });

  it("第二章首次问“周一是谁”仍沉默：不调暗号、不调口令、不写任何东西；第二次才走口令逻辑", async () => {
    const asked = new Set<string>();
    let walkthroughCalls = 0;
    const walkthroughResolve = vi.fn(async () => {
      walkthroughCalls += 1;
      return { ...FAKE_RESPONSE, chapterId: "chapter-02" };
    });
    const passphrase = makePassphraseDeps();
    const silenceDeps: SilenceStoreDeps = {
      wasAsked: () => asked.has("ch2"),
      markAsked: () => asked.add("ch2"),
    };
    const progress = makeProgress("chapter-02");
    expect(isWalkthroughCodeAttempt("周一是谁")).toBe(false);

    const first = await simulateSubmit("周一是谁？", {
      progress,
      walkthroughResolve,
      passphraseDeps: passphrase.deps,
      silenceDeps,
    });
    expect(first).toEqual({ branch: "silent", messages: [] });
    expect(walkthroughCalls).toBe(0);
    expect(passphrase.validate).not.toHaveBeenCalled();
    expect(passphrase.probe).not.toHaveBeenCalled();
    expect(passphrase.setFlag).not.toHaveBeenCalled();
    expect(passphrase.recordWrongAttempt).not.toHaveBeenCalled();
    expect(asked.has("ch2")).toBe(true);

    const second = await simulateSubmit("周一是谁？", {
      progress,
      walkthroughResolve,
      passphraseDeps: passphrase.deps,
      silenceDeps,
    });
    // 第二次不沉默也不属于暗号：周工场景口令只做无副作用探测，未命中继续普通规则回复
    expect(second.branch).toBe("engine");
    expect(walkthroughCalls).toBe(0);
    expect(passphrase.probe).toHaveBeenCalledTimes(1);
    expect(passphrase.validate).not.toHaveBeenCalled();
  });

  it("“口令是什么”不触发暗号；三章里普通输入仍按原逻辑处理", async () => {
    const walkthroughResolve = vi.fn(async () => ({ ...FAKE_RESPONSE, chapterId: "chapter-01" }));
    const passphrase = makePassphraseDeps();
    const ch1 = await simulateSubmit("口令是什么", {
      progress: makeProgress("chapter-01"),
      walkthroughResolve,
      passphraseDeps: passphrase.deps,
    });
    expect(ch1.branch).toBe("engine");
    expect(ch1.intent).toBe("answer");
    expect(walkthroughResolve).not.toHaveBeenCalled();

    const ch3 = await simulateSubmit("口令是什么", {
      progress: makeProgress("chapter-03"),
      walkthroughResolve,
      passphraseDeps: passphrase.deps,
    });
    expect(ch3.branch).toBe("engine");
    expect(walkthroughResolve).not.toHaveBeenCalled();
  });

  it("暗号请求 429/网络失败后，下次普通对话仍正常进行", async () => {
    for (const error of [
      { status: 429, code: "RATE_LIMITED" },
      { status: 0, code: "NETWORK_ERROR" },
    ]) {
      const asked = new Set<string>();
      const silenceDeps: SilenceStoreDeps = {
        wasAsked: () => asked.has("ch2"),
        markAsked: () => asked.add("ch2"),
      };
      const passphrase = makePassphraseDeps();
      const walkthroughResolve = vi.fn(async () => {
        throw error;
      });
      const progress = makeProgress("chapter-02", { memoRestored: true });
      const failed = await simulateSubmit("今天是周一", {
        progress,
        walkthroughResolve,
        passphraseDeps: passphrase.deps,
        silenceDeps,
      });
      expect(failed.branch).toBe("walkthrough");
      expect(failed.decision?.kind).toBe(error.code === "RATE_LIMITED" ? "rate-limited" : "error");
      expect(passphrase.validate).not.toHaveBeenCalled();
      expect(passphrase.probe).not.toHaveBeenCalled();
      expect(passphrase.setFlag).not.toHaveBeenCalled();
      expect(passphrase.recordWrongAttempt).not.toHaveBeenCalled();

      const normal = await simulateSubmit("你好", {
        progress,
        walkthroughResolve,
        passphraseDeps: passphrase.deps,
        silenceDeps,
      });
      expect(normal.branch).toBe("engine");
      expect(normal.intent).toBe("greeting");
      expect(walkthroughResolve).toHaveBeenCalledTimes(1);
    }
  });
});
