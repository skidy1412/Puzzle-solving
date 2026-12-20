import { beforeEach, describe, expect, it, vi } from "vitest";
import { putPlayerState, validatePuzzle } from "../api/client";
import type { ChapterContent, PlayerState } from "../api/types";
import { useGameStore } from "../state/gameStore";
import {
  DEFAULT_PASSPHRASE_NOT_NOW_TEXT,
  DEFAULT_PASSPHRASE_SUCCESS_TEXT,
  DEFAULT_PASSPHRASE_WRONG_TEXT,
  PASSPHRASE_NETWORK_LINE,
  readPassphraseConfig,
  resolvePassphraseFreeInput,
  splitDialogLines,
  type PassphraseStoreDeps,
} from "./passphrase";
import { toAgentProgress } from "./progress";
import type { AgentProgress } from "./types";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    validatePuzzle: vi.fn(),
    putPlayerState: vi.fn().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" }),
    getChapters: vi.fn(),
    getChapterContent: vi.fn(),
    getPlayerState: vi.fn(),
    createPlayer: vi.fn(),
    sendClueEmail: vi.fn(),
  };
});

const mockedValidateApi = vi.mocked(validatePuzzle);
const mockedPut = vi.mocked(putPlayerState);

// 假口令（仅测试用；真实口令答案不得出现在前端代码/测试中）
const FAKE_PASSPHRASE = ["测试", "口令"].join("");
const FAKE_WRONG_TEXT = "不对。再想想看。";
const FAKE_NOT_NOW_TEXT = "……你在说什么？";
const FAKE_SUCCESS_TEXT = ["成功第一行。", "", "这是回程程序。收好。", "双击它，就能回去。"].join("\n");

const REAL_ANSWER_FRAGMENTS = [
  ["我在", "楼下"].join(""),
  ["记", "忆"].join(""),
  ["19", "02"].join(""),
  ["赵", "明"].join(""),
  ["matchday", "99"].join(""),
  "claude",
];

const FAKE_PASSPHRASE_CONFIG = {
  puzzleId: "pz2-passphrase",
  scene: "2026",
  successFlag: "passphraseAccepted",
  programFlag: "returnProgramGiven",
  programFileId: "return-exe",
  successText: FAKE_SUCCESS_TEXT,
  wrongText: FAKE_WRONG_TEXT,
  notNowText: FAKE_NOT_NOW_TEXT,
};

const FAKE_CONTENT = { id: "chapter-02", passphrase: FAKE_PASSPHRASE_CONFIG };

function ch2Progress(
  flags: Record<string, unknown> = {},
  patch: Partial<AgentProgress> = {},
): AgentProgress {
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

const ON_2026 = { on2026: true, activeScene: "2026", memoRestored: true, zipOpened: true, dutySolved: true, glitchedTo2026: true };

function makeMockDeps(overrides: Partial<PassphraseStoreDeps> = {}): {
  deps: PassphraseStoreDeps;
  state: { flags: Record<string, unknown>; wrong: number };
  setFlag: ReturnType<typeof vi.fn>;
  recordWrongAttempt: ReturnType<typeof vi.fn>;
  validate: ReturnType<typeof vi.fn>;
  probe: ReturnType<typeof vi.fn>;
} {
  const state = { flags: {} as Record<string, unknown>, wrong: 0 };
  const setFlag = vi.fn((key: string, value: unknown) => {
    state.flags[key] = value;
  });
  const recordWrongAttempt = vi.fn(() => {
    state.wrong += 1;
  });
  const validate = vi.fn(async () => ({ ok: true }));
  const probe = vi.fn(async () => false);
  const deps: PassphraseStoreDeps = {
    validate,
    setFlag,
    recordWrongAttempt,
    getWrongAttempts: () => state.wrong,
    probe,
    ...overrides,
  };
  return { deps, state, setFlag, recordWrongAttempt, validate, probe };
}

describe("readPassphraseConfig / splitDialogLines", () => {
  it("读取 content.passphrase 并补全缺省字段；缺失/非法返回 null", () => {
    expect(readPassphraseConfig(FAKE_CONTENT)).toEqual(FAKE_PASSPHRASE_CONFIG);
    expect(readPassphraseConfig({
      passphrase: { puzzleId: "pz2-passphrase", successText: "  ", successFlag: "" },
    })).toEqual({
      puzzleId: "pz2-passphrase",
      scene: "2026",
      successFlag: "passphraseAccepted",
      programFlag: "returnProgramGiven",
      programFileId: "return-exe",
      successText: DEFAULT_PASSPHRASE_SUCCESS_TEXT,
      wrongText: DEFAULT_PASSPHRASE_WRONG_TEXT,
      notNowText: DEFAULT_PASSPHRASE_NOT_NOW_TEXT,
    });
    expect(readPassphraseConfig(null)).toBeNull();
    expect(readPassphraseConfig({})).toBeNull();
    expect(readPassphraseConfig({ passphrase: null })).toBeNull();
    expect(readPassphraseConfig({ passphrase: "x" })).toBeNull();
    expect(readPassphraseConfig({ passphrase: [] })).toBeNull();
  });

  it("splitDialogLines 按行/段落拆分并去空行", () => {
    expect(splitDialogLines(FAKE_SUCCESS_TEXT)).toEqual([
      "成功第一行。",
      "这是回程程序。收好。",
      "双击它，就能回去。",
    ]);
    expect(splitDialogLines("一\r\n\r\n二  \n ")).toEqual(["一", "二"]);
    expect(splitDialogLines("")).toEqual([]);
    expect(splitDialogLines(null)).toEqual([]);
    expect(splitDialogLines(123)).toEqual([]);
  });

  it("默认文案不含任何真实答案片段或 Claude", () => {
    for (const text of [
      DEFAULT_PASSPHRASE_SUCCESS_TEXT,
      DEFAULT_PASSPHRASE_WRONG_TEXT,
      DEFAULT_PASSPHRASE_NOT_NOW_TEXT,
      PASSPHRASE_NETWORK_LINE,
    ]) {
      const lower = text.toLowerCase();
      for (const fragment of REAL_ANSWER_FRAGMENTS) {
        expect(lower, text).not.toContain(fragment.toLowerCase());
      }
    }
  });
});

describe("2026 段口令校验（mock deps）", () => {
  it("成功：调用 validate(puzzleId, trim 后输入)，立即写两个 flag，回 successText 分行，不计错", async () => {
    const { deps, setFlag, recordWrongAttempt, validate, probe, state } = makeMockDeps();
    validate.mockResolvedValue({ ok: true });

    const result = await resolvePassphraseFreeInput(
      `  ${FAKE_PASSPHRASE}  `,
      ch2Progress(ON_2026),
      FAKE_CONTENT,
      deps,
    );

    expect(validate).toHaveBeenCalledTimes(1);
    expect(validate).toHaveBeenCalledWith("pz2-passphrase", FAKE_PASSPHRASE);
    expect(result).toEqual({
      handled: true,
      kind: "success",
      messages: ["成功第一行。", "这是回程程序。收好。", "双击它，就能回去。"],
    });
    expect(setFlag).toHaveBeenCalledTimes(2);
    expect(setFlag).toHaveBeenNthCalledWith(1, "passphraseAccepted", true, { immediate: true });
    expect(setFlag).toHaveBeenNthCalledWith(2, "returnProgramGiven", true, { immediate: true });
    expect(state.flags).toEqual({ passphraseAccepted: true, returnProgramGiven: true });
    expect(recordWrongAttempt).not.toHaveBeenCalled();
    expect(probe).not.toHaveBeenCalled();
  });

  it("成功：content 字段缺省时用默认 puzzleId / flag 名 / 默认台词；successFlag 与 programFlag 相同只写一次", async () => {
    const { deps, setFlag, validate } = makeMockDeps();
    validate.mockResolvedValue({ ok: true });
    const result = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, ch2Progress(ON_2026), { passphrase: {} }, deps);
    expect(validate).toHaveBeenCalledWith("pz2-passphrase", FAKE_PASSPHRASE);
    expect(setFlag).toHaveBeenNthCalledWith(1, "passphraseAccepted", true, { immediate: true });
    expect(setFlag).toHaveBeenNthCalledWith(2, "returnProgramGiven", true, { immediate: true });
    expect(result.messages).toEqual(splitDialogLines(DEFAULT_PASSPHRASE_SUCCESS_TEXT));

    const sameFlag = makeMockDeps();
    sameFlag.validate.mockResolvedValue({ ok: true });
    await resolvePassphraseFreeInput(
      FAKE_PASSPHRASE,
      ch2Progress(ON_2026),
      { passphrase: { successFlag: "bothFlags", programFlag: "bothFlags" } },
      sameFlag.deps,
    );
    expect(sameFlag.setFlag).toHaveBeenCalledTimes(1);
    expect(sameFlag.setFlag).toHaveBeenCalledWith("bothFlags", true, { immediate: true });
  });

  it("失败：回 wrongText，不走 LLM，调用一次 recordWrongAttempt（validate 未自增时）", async () => {
    const { deps, setFlag, recordWrongAttempt, validate, probe, state } = makeMockDeps();
    validate.mockResolvedValue({ ok: false });

    const result = await resolvePassphraseFreeInput("随便说点什么", ch2Progress(ON_2026), FAKE_CONTENT, deps);

    expect(result).toEqual({ handled: true, kind: "wrong", messages: [FAKE_WRONG_TEXT] });
    expect(result.messages.join("\n")).not.toContain(FAKE_PASSPHRASE);
    expect(recordWrongAttempt).toHaveBeenCalledTimes(1);
    expect(state.wrong).toBe(1);
    expect(setFlag).not.toHaveBeenCalled();
    expect(probe).not.toHaveBeenCalled();
  });

  it("失败：gameStore.validate 已经自增 wrongAttempts 时不重复计数（仍只 +1）", async () => {
    const { deps, state, recordWrongAttempt } = makeMockDeps();
    const validate = vi.fn(async () => {
      state.wrong += 1; // 模拟 gameStore.validate 的失败计数
      return { ok: false };
    });
    const withStoreLike = { ...deps, validate };

    const result = await resolvePassphraseFreeInput("又错了", ch2Progress(ON_2026), FAKE_CONTENT, withStoreLike);

    expect(result.kind).toBe("wrong");
    expect(recordWrongAttempt).not.toHaveBeenCalled();
    expect(state.wrong).toBe(1);
  });

  it("网络错误（error === 'request'）或抛错：不计数、不写 flag，回网络提示", async () => {
    const network = makeMockDeps();
    network.validate.mockResolvedValue({ ok: false, error: "request" });
    const r1 = await resolvePassphraseFreeInput("随便", ch2Progress(ON_2026), FAKE_CONTENT, network.deps);
    expect(r1).toEqual({ handled: true, kind: "network", messages: [PASSPHRASE_NETWORK_LINE] });
    expect(network.recordWrongAttempt).not.toHaveBeenCalled();
    expect(network.setFlag).not.toHaveBeenCalled();
    expect(network.state.wrong).toBe(0);

    const thrown = makeMockDeps();
    thrown.validate.mockRejectedValue(new Error("offline"));
    const r2 = await resolvePassphraseFreeInput("随便", ch2Progress(ON_2026), FAKE_CONTENT, thrown.deps);
    expect(r2).toEqual({ handled: true, kind: "network", messages: [PASSPHRASE_NETWORK_LINE] });
    expect(thrown.recordWrongAttempt).not.toHaveBeenCalled();
    expect(thrown.setFlag).not.toHaveBeenCalled();
  });

  it("成功返回但等待期间已切章（chapterId 变为 chapter-01）：不写任何 flag、不计错、不回成功台词", async () => {
    let current = ch2Progress(ON_2026);
    const { deps, setFlag, recordWrongAttempt, validate } = makeMockDeps({
      getProgress: () => current,
    });
    validate.mockImplementation(async () => {
      current = { ...ch2Progress(ON_2026), chapterId: "chapter-01" };
      return { ok: true };
    });

    const result = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, ch2Progress(ON_2026), FAKE_CONTENT, deps);

    expect(result.kind).not.toBe("success");
    expect(result.messages.join("\n")).not.toContain("成功第一行");
    expect(setFlag).not.toHaveBeenCalled();
    expect(recordWrongAttempt).not.toHaveBeenCalled();
  });

  it("成功返回但等待期间已离开 2026（on2026/activeScene 变化）：不写任何 flag、不计错", async () => {
    let current = ch2Progress(ON_2026);
    const { deps, setFlag, recordWrongAttempt, validate } = makeMockDeps({
      getProgress: () => current,
    });
    validate.mockImplementation(async () => {
      current = ch2Progress({ ...ON_2026, on2026: false, activeScene: "zhou" });
      return { ok: true };
    });

    const result = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, ch2Progress(ON_2026), FAKE_CONTENT, deps);

    expect(result.kind).not.toBe("success");
    expect(setFlag).not.toHaveBeenCalled();
    expect(recordWrongAttempt).not.toHaveBeenCalled();
  });

  it("成功返回但等待期间口令已接受：不重复写 flag、不计错", async () => {
    let current = ch2Progress(ON_2026);
    const { deps, setFlag, recordWrongAttempt, validate } = makeMockDeps({
      getProgress: () => current,
    });
    validate.mockImplementation(async () => {
      current = ch2Progress({ ...ON_2026, passphraseAccepted: true });
      return { ok: true };
    });

    const result = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, ch2Progress(ON_2026), FAKE_CONTENT, deps);

    expect(result.kind).not.toBe("success");
    expect(setFlag).not.toHaveBeenCalled();
    expect(recordWrongAttempt).not.toHaveBeenCalled();
  });

  it("过期请求错误（error === 'request'）即使计数变化也不补调 recordWrongAttempt", async () => {
    const { deps, setFlag, recordWrongAttempt, validate } = makeMockDeps();
    validate.mockResolvedValue({ ok: false, error: "request" });

    const result = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, ch2Progress(ON_2026), FAKE_CONTENT, deps);

    expect(result.kind).toBe("network");
    expect(recordWrongAttempt).not.toHaveBeenCalled();
    expect(setFlag).not.toHaveBeenCalled();
  });

  it("空输入 / 纯空白：不处理、不校验、不计数", async () => {
    for (const input of ["", "   ", "\t\n "]) {
      const { deps, validate, probe, setFlag, recordWrongAttempt } = makeMockDeps();
      const result = await resolvePassphraseFreeInput(input, ch2Progress(ON_2026), FAKE_CONTENT, deps);
      expect(result, JSON.stringify(input)).toEqual({ handled: false, messages: [] });
      expect(validate).not.toHaveBeenCalled();
      expect(probe).not.toHaveBeenCalled();
      expect(setFlag).not.toHaveBeenCalled();
      expect(recordWrongAttempt).not.toHaveBeenCalled();
    }
  });

  it("已接受过口令（flag 或 solvedPuzzles）：不再校验，交回普通对话", async () => {
    const byFlag = makeMockDeps();
    const r1 = await resolvePassphraseFreeInput(
      "今天天气",
      ch2Progress({ ...ON_2026, passphraseAccepted: true }),
      FAKE_CONTENT,
      byFlag.deps,
    );
    expect(r1.handled).toBe(false);
    expect(byFlag.validate).not.toHaveBeenCalled();
    expect(byFlag.probe).not.toHaveBeenCalled();

    const bySolved = makeMockDeps();
    const r2 = await resolvePassphraseFreeInput(
      "今天天气",
      ch2Progress(ON_2026, { solvedPuzzles: ["pz2-passphrase"] }),
      FAKE_CONTENT,
      bySolved.deps,
    );
    expect(r2.handled).toBe(false);
    expect(bySolved.validate).not.toHaveBeenCalled();
  });

  it("第一章即使带着 on2026 flag 也不探测口令", async () => {
    const { deps, validate, probe } = makeMockDeps();
    const ch1 = { ...ch2Progress(ON_2026), chapterId: "chapter-01" };
    const result = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, ch1, FAKE_CONTENT, deps);
    expect(result.handled).toBe(false);
    expect(validate).not.toHaveBeenCalled();
    expect(probe).not.toHaveBeenCalled();
  });

  it("content 没有 passphrase 配置：不处理", async () => {
    const { deps, validate, probe } = makeMockDeps();
    const r1 = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, ch2Progress(ON_2026), { id: "chapter-02" }, deps);
    expect(r1.handled).toBe(false);
    const r2 = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, ch2Progress(), null, deps);
    expect(r2.handled).toBe(false);
    expect(validate).not.toHaveBeenCalled();
    expect(probe).not.toHaveBeenCalled();
  });
});

describe("非 2026（周工笔记本）口令探测", () => {
  const ZHOU_FLAGS = { on2026: false, activeScene: "zhou", memoRestored: true, zipOpened: true, dutySolved: true, glitchedTo2026: true };

  it("命中口令：只回 notNowText，不校验（写 flag/solved）也不计数", async () => {
    const { deps, probe, validate, setFlag, recordWrongAttempt } = makeMockDeps();
    probe.mockResolvedValue(true);

    const result = await resolvePassphraseFreeInput(
      `  ${FAKE_PASSPHRASE} `,
      ch2Progress(ZHOU_FLAGS),
      FAKE_CONTENT,
      deps,
    );

    expect(result).toEqual({ handled: true, kind: "not-now", messages: [FAKE_NOT_NOW_TEXT] });
    expect(result.messages.join("")).not.toContain(FAKE_PASSPHRASE);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledWith("pz2-passphrase", FAKE_PASSPHRASE);
    expect(validate).not.toHaveBeenCalled();
    expect(setFlag).not.toHaveBeenCalled();
    expect(recordWrongAttempt).not.toHaveBeenCalled();
  });

  it("未命中：交回普通对话，无副作用、不计数", async () => {
    const { deps, probe, validate, setFlag, recordWrongAttempt } = makeMockDeps();
    probe.mockResolvedValue(false);

    const result = await resolvePassphraseFreeInput("今天天气怎么样", ch2Progress(ZHOU_FLAGS), FAKE_CONTENT, deps);

    expect(result).toEqual({ handled: false, messages: [] });
    expect(probe).toHaveBeenCalledWith("pz2-passphrase", "今天天气怎么样");
    expect(validate).not.toHaveBeenCalled();
    expect(setFlag).not.toHaveBeenCalled();
    expect(recordWrongAttempt).not.toHaveBeenCalled();
  });

  it("探测失败/抛错/未提供 probe：按普通对话处理，不计数", async () => {
    const thrown = makeMockDeps();
    thrown.probe.mockRejectedValue(new Error("offline"));
    const r1 = await resolvePassphraseFreeInput("你好", ch2Progress(ZHOU_FLAGS), FAKE_CONTENT, thrown.deps);
    expect(r1.handled).toBe(false);
    expect(thrown.recordWrongAttempt).not.toHaveBeenCalled();

    const noProbe = makeMockDeps({ probe: undefined });
    const r2 = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, ch2Progress(ZHOU_FLAGS), FAKE_CONTENT, noProbe.deps);
    expect(r2.handled).toBe(false);
    expect(noProbe.validate).not.toHaveBeenCalled();
  });

  it("notNowText 缺省时使用默认文案", async () => {
    const { deps, probe } = makeMockDeps();
    probe.mockResolvedValue(true);
    const result = await resolvePassphraseFreeInput(
      FAKE_PASSPHRASE,
      ch2Progress(ZHOU_FLAGS),
      { passphrase: { puzzleId: "pz2-passphrase" } },
      deps,
    );
    expect(result).toEqual({ handled: true, kind: "not-now", messages: [DEFAULT_PASSPHRASE_NOT_NOW_TEXT] });
  });
});

describe("与真实 gameStore 集成（validate / setFlag / recordWrongAttempt，mock 后端）", () => {
  const CHAPTERS = [
    { id: "chapter-01", title: "第一章", description: "", order: 1 },
    { id: "chapter-02", title: "第二章", description: "", order: 2 },
  ];
  const CONTENT = {
    schemaVersion: 1,
    id: "chapter-02",
    title: "第二章测试",
    boot: { lines: [] },
    accounts: [],
    files: [],
    puzzles: [],
    database: { name: "db", databases: ["db"], tables: [] },
    emails: [],
    websites: [],
    hints: [],
    passphrase: FAKE_PASSPHRASE_CONFIG,
  } as unknown as ChapterContent;

  function setupStore(flags: Record<string, unknown>, solvedPuzzles: string[] = []): void {
    const state: PlayerState = {
      schemaVersion: 1,
      currentChapterId: "chapter-02",
      settings: { volume: 0.5, muted: false },
      chapters: {
        "chapter-02": {
          unlockedAccounts: ["zhouyi"],
          solvedPuzzles,
          currentAccountId: "zhouyi",
          readEmails: [],
          flags,
          notes: "",
          stats: { wrongAttempts: 0, hintsUsed: 0 },
        },
      },
    };
    useGameStore.setState({
      chapters: CHAPTERS,
      content: CONTENT,
      state,
      chapterId: "chapter-02",
      player: { playerId: "p1", token: "t1" },
      phase: "desktop",
      saveStatus: "idle",
    });
  }

  function storeProgress(): AgentProgress {
    const s = useGameStore.getState();
    return toAgentProgress(s.chapterId, s.state?.chapters[s.chapterId] ?? null);
  }

  function storeChapter() {
    return useGameStore.getState().state!.chapters["chapter-02"]!;
  }

  const storeDeps: PassphraseStoreDeps = {
    validate: (puzzleId, input) => useGameStore.getState().validate(puzzleId, input),
    setFlag: (key, value, opts) => useGameStore.getState().setFlag(key, value, opts),
    recordWrongAttempt: () => useGameStore.getState().recordWrongAttempt(),
    getWrongAttempts: () => useGameStore.getState().state?.chapters["chapter-02"]?.stats?.wrongAttempts ?? 0,
    probe: async (puzzleId, input) => {
      const res = await validatePuzzle("chapter-02", puzzleId, input);
      return res.success === true;
    },
    getProgress: () => storeProgress(),
  };

  beforeEach(() => {
    mockedValidateApi.mockReset();
    mockedPut.mockReset();
    mockedPut.mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
    setupStore({ ...ON_2026, newsClues: {} });
  });

  it("成功：写入 passphraseAccepted / returnProgramGiven 并立即保存，solvedPuzzles 记录 pz2-passphrase，不计错", async () => {
    mockedValidateApi.mockResolvedValue({ success: true });

    const result = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, storeProgress(), useGameStore.getState().content, storeDeps);

    expect(result).toEqual({
      handled: true,
      kind: "success",
      messages: ["成功第一行。", "这是回程程序。收好。", "双击它，就能回去。"],
    });
    const chapter = storeChapter();
    expect(chapter.flags.passphraseAccepted).toBe(true);
    expect(chapter.flags.returnProgramGiven).toBe(true);
    expect(chapter.solvedPuzzles).toContain("pz2-passphrase");
    expect(chapter.stats.wrongAttempts).toBe(0);
    expect(mockedValidateApi).toHaveBeenCalledWith("chapter-02", "pz2-passphrase", FAKE_PASSPHRASE);
    // setFlag(..., { immediate: true }) 触发立即保存
    expect(mockedPut).toHaveBeenCalled();

    // 成功后再输入不会重复校验（flag 已写入）
    mockedValidateApi.mockClear();
    const again = await resolvePassphraseFreeInput("你好", storeProgress(), useGameStore.getState().content, storeDeps);
    expect(again.handled).toBe(false);
    expect(mockedValidateApi).not.toHaveBeenCalled();
  });

  it("失败：wrongAttempts 只 +1（不被 validate 与 recordWrongAttempt 双计），不写 flag", async () => {
    mockedValidateApi.mockResolvedValue({ success: false });

    const result = await resolvePassphraseFreeInput("说错了", storeProgress(), useGameStore.getState().content, storeDeps);

    expect(result).toEqual({ handled: true, kind: "wrong", messages: [FAKE_WRONG_TEXT] });
    const chapter = storeChapter();
    expect(chapter.stats.wrongAttempts).toBe(1);
    expect(chapter.flags.passphraseAccepted).not.toBe(true);
    expect(chapter.flags.returnProgramGiven).not.toBe(true);
    expect(chapter.solvedPuzzles).toEqual([]);

    // 再错一次：累计到 2，每次恰好 +1
    await resolvePassphraseFreeInput("又说错了", storeProgress(), useGameStore.getState().content, storeDeps);
    expect(storeChapter().stats.wrongAttempts).toBe(2);
  });

  it("网络错误：不计错、不写 flag", async () => {
    mockedValidateApi.mockRejectedValue(new Error("network down"));

    const result = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, storeProgress(), useGameStore.getState().content, storeDeps);

    expect(result.kind).toBe("network");
    expect(storeChapter().stats.wrongAttempts).toBe(0);
    expect(storeChapter().flags.passphraseAccepted).not.toBe(true);
    expect(storeChapter().solvedPuzzles).toEqual([]);
  });

  it("请求在途期间切章（store chapterId 变为 chapter-01）：agent 侧不写第二章口令 flag、不回成功台词", async () => {
    mockedValidateApi.mockImplementation(async () => {
      useGameStore.setState({ chapterId: "chapter-01" });
      return { success: true };
    });

    const result = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, storeProgress(), useGameStore.getState().content, storeDeps);

    // store.validate 自身也会丢弃该写入并返回 error: "request"；agent 侧二次确认同样不写 flag
    expect(result.kind).not.toBe("success");
    expect(result.messages.join("\n")).not.toContain("成功第一行");
    const chapters = useGameStore.getState().state!.chapters;
    expect(chapters["chapter-02"]?.flags.passphraseAccepted).not.toBe(true);
    expect(chapters["chapter-02"]?.flags.returnProgramGiven).not.toBe(true);
    expect(chapters["chapter-02"]?.solvedPuzzles ?? []).not.toContain("pz2-passphrase");
  });

  it("请求在途期间离开 2026（store 中 on2026 变 false）：agent 侧不写口令 flag", async () => {
    mockedValidateApi.mockImplementation(async () => {
      const s = useGameStore.getState();
      const ch = s.state!.chapters["chapter-02"]!;
      useGameStore.setState({
        state: {
          ...s.state!,
          chapters: {
            ...s.state!.chapters,
            "chapter-02": { ...ch, flags: { ...ch.flags, on2026: false, activeScene: "zhou" } },
          },
        },
      });
      return { success: true };
    });

    const result = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, storeProgress(), useGameStore.getState().content, storeDeps);

    expect(result.kind).not.toBe("success");
    expect(storeChapter().flags.passphraseAccepted).not.toBe(true);
    expect(storeChapter().flags.returnProgramGiven).not.toBe(true);
    expect(storeChapter().stats.wrongAttempts).toBe(0);
  });

  it("非 2026 命中：探测不写 flag、不记 solvedPuzzles、不计数", async () => {
    setupStore({ on2026: false, activeScene: "zhou", memoRestored: true, zipOpened: true, dutySolved: true, glitchedTo2026: true });
    mockedValidateApi.mockResolvedValue({ success: true });

    const result = await resolvePassphraseFreeInput(FAKE_PASSPHRASE, storeProgress(), useGameStore.getState().content, storeDeps);

    expect(result).toEqual({ handled: true, kind: "not-now", messages: [FAKE_NOT_NOW_TEXT] });
    const chapter = storeChapter();
    expect(chapter.flags.passphraseAccepted).not.toBe(true);
    expect(chapter.flags.returnProgramGiven).not.toBe(true);
    expect(chapter.solvedPuzzles).toEqual([]);
    expect(chapter.stats.wrongAttempts).toBe(0);
    expect(mockedValidateApi).toHaveBeenCalledWith("chapter-02", "pz2-passphrase", FAKE_PASSPHRASE);
  });

  it("非 2026 未命中：无副作用，交回普通对话", async () => {
    setupStore({ on2026: false, activeScene: "zhou", memoRestored: true, zipOpened: true, dutySolved: true, glitchedTo2026: true });
    mockedValidateApi.mockResolvedValue({ success: false });

    const result = await resolvePassphraseFreeInput("随便聊聊", storeProgress(), useGameStore.getState().content, storeDeps);

    expect(result.handled).toBe(false);
    const chapter = storeChapter();
    expect(chapter.stats.wrongAttempts).toBe(0);
    expect(chapter.flags.passphraseAccepted).not.toBe(true);
    expect(chapter.solvedPuzzles).toEqual([]);
  });
});
