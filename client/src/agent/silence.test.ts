import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, Hint, PlayerState } from "../api/types";
import { useGameStore } from "../state/gameStore";
import {
  CH2_AFTER_TWIST_LINE,
  CH2_MERGED_LINE,
  CH2_UNDERSTOOD_KEY,
  CH2_UNDERSTOOD_LINE,
  isChapter02Progress,
} from "./chapter02";
import { handleFreeInput } from "./engine";
import { DEFAULT_PASSPHRASE_WRONG_TEXT, resolvePassphraseFreeInput, type PassphraseStoreDeps } from "./passphrase";
import { GREETING_KEY, createProactiveTracker, evaluateProactive } from "./proactive";
import { toAgentProgress } from "./progress";
import { resetAgentSession } from "./session";
import {
  CH2_SILENCE_ASKED_STORAGE_KEY,
  isSilencePhrase,
  normalizeSilenceInput,
  resolveSilenceFreeInput,
  wasCh2SilenceAsked,
  type SilenceStoreDeps,
} from "./silence";
import type { AgentProgress } from "./types";

// 测试用假口令配置（真实答案不得出现在 agent 代码/测试中）
const FAKE_WRONG_TEXT = "不对。再想想。";
const FAKE_CONTENT = {
  id: "chapter-02",
  passphrase: {
    puzzleId: "pz2-passphrase",
    scene: "2026",
    successFlag: "passphraseAccepted",
    programFlag: "returnProgramGiven",
    programFileId: "return-exe",
    successText: "成功第一行",
    wrongText: FAKE_WRONG_TEXT,
    notNowText: "……你在说什么？",
  },
} as unknown as ChapterContent;

const CHAPTERS = [
  { id: "chapter-01", title: "第一章", description: "", order: 1 },
  { id: "chapter-02", title: "第二章", description: "", order: 2 },
];

const HINTS: Hint[] = [{ id: "hint-recycle", title: "回收站里的文件", steps: ["第一级", "第二级", "第三级"] }];

const ALL_NEWS = { "news-1": true, "news-2": true, "news-3": true, "news-4": true };
const RETURNED_FLAGS = {
  memoRestored: true,
  zipOpened: true,
  dutySolved: true,
  glitchedTo2026: true,
  on2026: false,
  activeScene: "zhou",
  returnedToZhou: true,
  newsClues: ALL_NEWS,
  passphraseAccepted: true,
  returnProgramGiven: true,
};

function ch2Progress(flags: Record<string, unknown> = {}, patch: Partial<AgentProgress> = {}): AgentProgress {
  return {
    chapterId: "chapter-02",
    currentAccountId: "zhouyi",
    unlockedAccounts: ["zhouyi"],
    solvedPuzzles: [],
    readEmails: [],
    flags,
    hintLevels: {},
    wrongAttempts: 0,
    hintsUsed: 0,
    ...patch,
  };
}

function ch1Progress(flags: Record<string, unknown> = {}): AgentProgress {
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
  };
}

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

function installFakeWindow(storage: Storage): () => void {
  const globalWithWindow = globalThis as unknown as { window?: unknown };
  const previousWindow = globalWithWindow.window;
  globalWithWindow.window = { sessionStorage: storage };
  return () => {
    if (previousWindow === undefined) delete globalWithWindow.window;
    else globalWithWindow.window = previousWindow;
  };
}

/** 模拟 BlackCatAgent.handleSubmit 的自由输入顺序：沉默判断 → 2026 口令 → 普通规则回复。 */
async function simulateFreeInput(
  rawInput: string,
  options: {
    progress: AgentProgress;
    passphraseDeps: PassphraseStoreDeps;
    silenceDeps?: SilenceStoreDeps;
  },
): Promise<{ silent: boolean; messages: string[] }> {
  const silence = resolveSilenceFreeInput(rawInput, options.progress, options.silenceDeps);
  if (silence.silent) {
    // 与组件一致：直接 return，不追加助手消息、不弹气泡、不进入 busy/loading
    return { silent: true, messages: [] };
  }
  if (isChapter02Progress(options.progress)) {
    const decision = await resolvePassphraseFreeInput(rawInput, options.progress, FAKE_CONTENT, options.passphraseDeps);
    if (decision.handled) return { silent: false, messages: decision.messages };
  }
  const reply = handleFreeInput(rawInput, options.progress, HINTS, { revealHint: vi.fn(() => true) });
  return { silent: false, messages: reply.messages };
}

function makePassphraseDeps(overrides: Partial<PassphraseStoreDeps> = {}): PassphraseStoreDeps {
  let wrong = 0;
  return {
    validate: vi.fn(async () => ({ ok: false })),
    setFlag: vi.fn(),
    recordWrongAttempt: vi.fn(() => {
      wrong += 1;
    }),
    getWrongAttempts: () => wrong,
    probe: vi.fn(async () => false),
    ...overrides,
  };
}

function setupStore(flags: Record<string, unknown> = {}): void {
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: "chapter-02",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-02": {
        unlockedAccounts: ["zhouyi"],
        solvedPuzzles: [],
        currentAccountId: "zhouyi",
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
    chapterId: "chapter-02",
    player: null,
    phase: "desktop",
    saveStatus: "idle",
  });
}

beforeEach(() => {
  resetAgentSession();
});

afterEach(() => {
  vi.restoreAllMocks();
  resetAgentSession();
});

describe("黑猫沉默：输入规范化", () => {
  const variants = [
    "周一是谁",
    "周一是谁？",
    "周一是谁?",
    "周一 是谁？",
    " 周一是谁 ",
    "周一是谁。",
    "周一是谁！",
    "周一是谁……",
    "周一是谁~",
    "周 一 是 谁 ？ ！",
    "\u3000周一是谁\u3000？",
    "「周一是谁」",
  ];

  it.each(variants)("规范化后等于“周一是谁”：%s", (text) => {
    expect(normalizeSilenceInput(text)).toBe("周一是谁");
    expect(isSilencePhrase(text)).toBe(true);
  });

  it.each(["周一是谁啊", "周工是谁", "她是谁", "谁周一", "周一的班表", "", "   ", "？？？"])(
    "非触发词不命中：%s",
    (text) => {
      expect(isSilencePhrase(text)).toBe(false);
    },
  );
});

describe("黑猫沉默：首次静默、仅一次（§10.4）", () => {
  it("第二章首次问（含问号/空格变体）→ silent 结果，无 reply / 无气泡 / 不 loading，只记录已问", () => {
    const asked = new Set<string>();
    const deps: SilenceStoreDeps = {
      wasAsked: () => asked.has("ch2"),
      markAsked: () => asked.add("ch2"),
    };
    for (const text of ["周一是谁", "周一是谁？", "周一 是谁？"]) {
      asked.clear();
      const decision = resolveSilenceFreeInput(text, ch2Progress(), deps);
      expect(decision).toEqual({ silent: true });
      // 返回约定：只有 silent 标记，不含任何回复文本/气泡/loading 字段
      expect(Object.keys(decision)).toEqual(["silent"]);
      expect("messages" in decision).toBe(false);
      expect("bubble" in decision).toBe(false);
      expect("busy" in decision).toBe(false);
      expect(asked.has("ch2")).toBe(true);
    }
  });

  it("同一会话第二次问 → 不再沉默，走普通对话回复", async () => {
    const asked = new Set<string>();
    const deps: SilenceStoreDeps = {
      wasAsked: () => asked.has("ch2"),
      markAsked: () => asked.add("ch2"),
    };
    const first = resolveSilenceFreeInput("周一是谁？", ch2Progress(), deps);
    expect(first.silent).toBe(true);

    const second = resolveSilenceFreeInput("周一是谁？", ch2Progress(), deps);
    expect(second.silent).toBe(false);

    // 完整流程：第二次按普通对话/提示逻辑处理（周工场景口令只做无副作用探测，未命中继续规则回复）
    const progress = ch2Progress();
    const passphraseDeps = makePassphraseDeps();
    const reply = await simulateFreeInput("周一是谁？", { progress, passphraseDeps, silenceDeps: deps });
    expect(reply.silent).toBe(false);
    expect(reply.messages.length).toBeGreaterThan(0);
    expect(passphraseDeps.probe).toHaveBeenCalledTimes(1);
    expect(passphraseDeps.validate).not.toHaveBeenCalled();
    expect(passphraseDeps.setFlag).not.toHaveBeenCalled();
    expect(passphraseDeps.recordWrongAttempt).not.toHaveBeenCalled();
  });

  it("首次沉默：不调口令校验、不写 flags、不计 wrongAttempts、不消耗提示", async () => {
    setupStore({});
    const passphraseDeps = makePassphraseDeps({
      getProgress: () => ch2Progress(),
    });
    const progress = toAgentProgress("chapter-02", useGameStore.getState().state?.chapters["chapter-02"] ?? null);
    const first = await simulateFreeInput("周一 是谁？", { progress, passphraseDeps });
    expect(first).toEqual({ silent: true, messages: [] });
    expect(passphraseDeps.validate).not.toHaveBeenCalled();
    expect(passphraseDeps.probe).not.toHaveBeenCalled();
    expect(passphraseDeps.setFlag).not.toHaveBeenCalled();
    expect(passphraseDeps.recordWrongAttempt).not.toHaveBeenCalled();

    const chapter = useGameStore.getState().state?.chapters["chapter-02"];
    expect(chapter?.flags).toEqual({});
    expect(chapter?.stats).toEqual({ wrongAttempts: 0, hintsUsed: 0 });
    expect(chapter?.solvedPuzzles).toEqual([]);
  });

  it("第一章不触发沉默：正常回复且不占用第二章的沉默机会", async () => {
    const storage = makeFakeStorage();
    const restore = installFakeWindow(storage.storage);
    try {
      resetAgentSession();
      const markAsked = vi.fn();
      const decision = resolveSilenceFreeInput("周一是谁", ch1Progress(), { wasAsked: () => false, markAsked });
      expect(decision.silent).toBe(false);
      expect(markAsked).not.toHaveBeenCalled();
      expect(wasCh2SilenceAsked(storage.storage)).toBe(false);

      const passphraseDeps = makePassphraseDeps();
      const reply = await simulateFreeInput("周一是谁", { progress: ch1Progress(), passphraseDeps });
      expect(reply.silent).toBe(false);
      expect(reply.messages.length).toBeGreaterThan(0);
      expect(passphraseDeps.validate).not.toHaveBeenCalled();
      expect(passphraseDeps.probe).not.toHaveBeenCalled();

      // 之后进入第二章首次问 → 仍然沉默
      const firstInCh2 = resolveSilenceFreeInput("周一是谁", ch2Progress());
      expect(firstInCh2.silent).toBe(true);
      expect(wasCh2SilenceAsked(storage.storage)).toBe(true);
    } finally {
      restore();
    }
  });

  it("2026 场景首次问“周一是谁”优先沉默：不走口令校验、不计错、不写 flag；第二次才按口令逻辑处理", async () => {
    const on2026 = ch2Progress({ on2026: true, activeScene: "2026" });
    const passphraseDeps = makePassphraseDeps();
    const first = await simulateFreeInput("周一是谁？", { progress: on2026, passphraseDeps });
    expect(first).toEqual({ silent: true, messages: [] });
    expect(passphraseDeps.validate).not.toHaveBeenCalled();
    expect(passphraseDeps.setFlag).not.toHaveBeenCalled();
    expect(passphraseDeps.recordWrongAttempt).not.toHaveBeenCalled();
    expect(passphraseDeps.getWrongAttempts()).toBe(0);

    const second = await simulateFreeInput("周一是谁？", { progress: on2026, passphraseDeps });
    expect(second.silent).toBe(false);
    expect(passphraseDeps.validate).toHaveBeenCalledTimes(1);
    expect(passphraseDeps.validate).toHaveBeenCalledWith("pz2-passphrase", "周一是谁？");
    // 第二次已不属于沉默：按口令失败处理（wrongAttempts +1 且不再沉默）
    expect(passphraseDeps.getWrongAttempts()).toBe(1);
    expect(second.messages).toEqual([FAKE_WRONG_TEXT]);
    expect(DEFAULT_PASSPHRASE_WRONG_TEXT.length).toBeGreaterThan(0);
  });

  it("已问标记写入 sessionStorage（ch2:silence-asked），刷新后仍不重复；resetAgentSession 清空后可重新沉默", () => {
    const { storage, dump } = makeFakeStorage();
    const restore = installFakeWindow(storage);
    try {
      resetAgentSession();
      expect(resolveSilenceFreeInput("周一是谁", ch2Progress()).silent).toBe(true);
      expect(dump()[CH2_SILENCE_ASKED_STORAGE_KEY]).toBe("1");
      expect(wasCh2SilenceAsked(storage)).toBe(true);

      // 刷新/再次询问：已问过 → 不再沉默
      expect(resolveSilenceFreeInput("周一是谁？", ch2Progress()).silent).toBe(false);

      // 重置：清空 sessionStorage 中的已问记录 → 首次重新沉默
      resetAgentSession();
      expect(dump()[CH2_SILENCE_ASKED_STORAGE_KEY]).toBeUndefined();
      expect(wasCh2SilenceAsked(storage)).toBe(false);
      expect(resolveSilenceFreeInput("周一 是谁？", ch2Progress()).silent).toBe(true);
    } finally {
      restore();
    }
  });
});

describe("白猫台词后黑猫“……原来是这样。”（§10.4）", () => {
  const MERGED = { ...RETURNED_FLAGS, handoverMerged: true };

  it("未 twistSeen 不触发（即使已合并）", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    tracker = evaluateProactive(ch2Progress({ ...RETURNED_FLAGS }), tracker, { now: 2_000 }).tracker;
    const merged = evaluateProactive(ch2Progress(MERGED), tracker, { now: 3_000 });
    expect(merged.messages.map((m) => m.key)).toEqual(["ch2:merged"]);
    expect(merged.messages[0]?.text).toBe(CH2_MERGED_LINE);
    expect(merged.messages.some((m) => m.key === CH2_UNDERSTOOD_KEY)).toBe(false);
    expect(merged.messages.some((m) => m.text === CH2_UNDERSTOOD_LINE)).toBe(false);
  });

  it("twistSeen 后仅说一次“……原来是这样。”，不重复、不点破 Claude", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    tracker = evaluateProactive(ch2Progress({ ...RETURNED_FLAGS }), tracker, { now: 2_000 }).tracker;
    tracker = evaluateProactive(ch2Progress(MERGED), tracker, { now: 3_000 }).tracker;

    const twisted = evaluateProactive(ch2Progress({ ...MERGED, twistSeen: true }), tracker, { now: 4_000 });
    expect(twisted.messages.map((m) => m.key)).toEqual(["ch2:after-twist", "ch2:understood"]);
    expect(twisted.messages[0]?.text).toBe(CH2_AFTER_TWIST_LINE);
    expect(twisted.messages[1]?.text).toBe(CH2_UNDERSTOOD_LINE);
    expect(CH2_UNDERSTOOD_LINE).toBe("……原来是这样。");
    expect(twisted.messages[1]?.text.toLowerCase()).not.toContain("claude");
    tracker = twisted.tracker;

    // 同一进度再评估不重复
    expect(evaluateProactive(ch2Progress({ ...MERGED, twistSeen: true }), tracker, { now: 5_000 }).messages).toEqual([]);
  });

  it("合并后先“你走到这里了”，twistSeen 后补“……原来是这样。”（顺序与刷新补发）", () => {
    // 合并与 twistSeen 同时满足（刷新后首次评估）：合并先，再补反转台词与“原来是这样”
    const fresh = evaluateProactive(ch2Progress({ ...MERGED, twistSeen: true }), createProactiveTracker(), {
      now: 1_000,
    });
    expect(fresh.messages.map((m) => m.key)).toEqual(["ch2:merged", "ch2:after-twist", "ch2:understood"]);
    expect(fresh.messages[0]?.text).toBe(CH2_MERGED_LINE);
    expect(fresh.messages[2]?.text).toBe(CH2_UNDERSTOOD_LINE);

    // 刷新（seenKeys 带入已持久化记录）：不重复补发
    const persisted = createProactiveTracker();
    persisted.seenKeys = fresh.tracker.seenKeys;
    expect(evaluateProactive(ch2Progress({ ...MERGED, twistSeen: true }), persisted, { now: 2_000 }).messages).toEqual([]);

    // 只差 ch2:understood 未持久化（刚播完白猫台词就刷新）：首次评估补发一次
    const partial = createProactiveTracker();
    partial.seenKeys = fresh.tracker.seenKeys.filter((key) => key !== CH2_UNDERSTOOD_KEY);
    const catchUp = evaluateProactive(ch2Progress({ ...MERGED, twistSeen: true }), partial, { now: 3_000 });
    expect(catchUp.messages.map((m) => m.key)).toEqual(["ch2:understood"]);
    expect(catchUp.messages[0]?.text).toBe(CH2_UNDERSTOOD_LINE);
  });

  it("在 2026 场景时不触发，回到非 2026 后再补发一次", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    tracker = evaluateProactive(ch2Progress({ ...RETURNED_FLAGS }), tracker, { now: 2_000 }).tracker;
    tracker = evaluateProactive(ch2Progress(MERGED), tracker, { now: 3_000 }).tracker;

    const on2026Twist = ch2Progress({ ...MERGED, twistSeen: true, on2026: true, activeScene: "2026" });
    const in2026 = evaluateProactive(on2026Twist, tracker, { now: 4_000 });
    expect(in2026.messages.some((m) => m.key === CH2_UNDERSTOOD_KEY)).toBe(false);
    tracker = in2026.tracker;

    // 同一会话内即使之后离开 2026，也要等非 2026 的评估才补发
    const backToZhou = ch2Progress({ ...MERGED, twistSeen: true, on2026: false, activeScene: "zhou" });
    const back = evaluateProactive(backToZhou, tracker, { now: 5_000 });
    expect(back.messages.map((m) => m.key)).toEqual(["ch2:understood"]);
    expect(back.messages[0]?.text).toBe(CH2_UNDERSTOOD_LINE);
  });

  it("重置进度后可重新触发", () => {
    let tracker = evaluateProactive(ch2Progress(), createProactiveTracker(), { now: 1_000 }).tracker;
    tracker = evaluateProactive(ch2Progress({ ...RETURNED_FLAGS }), tracker, { now: 2_000 }).tracker;
    const twisted = evaluateProactive(ch2Progress({ ...MERGED, twistSeen: true }), tracker, { now: 3_000 });
    expect(twisted.messages.map((m) => m.key)).toEqual(["ch2:merged", "ch2:after-twist", "ch2:understood"]);
    tracker = twisted.tracker;

    // 进度重置（全部归零）：清掉已说记录，从“进入第二章”重新开始
    const reset = evaluateProactive(ch2Progress(), tracker, { now: 4_000 });
    expect(reset.messages.map((m) => m.key)).toEqual(["ch2:enter"]);
    tracker = reset.tracker;

    // 重新合并 → 再触发反转台词 + “原来是这样”
    const reMerged = evaluateProactive(ch2Progress(MERGED), tracker, { now: 5_000 });
    expect(reMerged.messages.map((m) => m.key)).toEqual(["ch2:merged"]);
    tracker = reMerged.tracker;
    const reTwisted = evaluateProactive(ch2Progress({ ...MERGED, twistSeen: true }), tracker, { now: 6_000 });
    expect(reTwisted.messages.map((m) => m.key)).toEqual(["ch2:after-twist", "ch2:understood"]);
  });

  it("切章不串：第一章即使带 twistSeen 也不触发第二章的“……原来是这样。”", () => {
    const ch1Twist = ch1Progress({ twistSeen: true });
    let tracker = createProactiveTracker();
    const first = evaluateProactive(ch1Twist, tracker, { now: 1_000 });
    expect(first.messages.map((m) => m.key)).toEqual([GREETING_KEY]);
    expect(first.messages.some((m) => m.key === CH2_UNDERSTOOD_KEY)).toBe(false);
    tracker = first.tracker;

    const more = evaluateProactive(ch1Progress({ twistSeen: true, ownerUnlocked: true }), tracker, { now: 2_000 });
    expect(more.messages.some((m) => m.key === CH2_UNDERSTOOD_KEY)).toBe(false);
    expect(more.messages.map((m) => m.key)).toEqual(["event:ownerUnlocked"]);
  });
});
