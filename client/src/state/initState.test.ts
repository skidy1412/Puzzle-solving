import { describe, expect, it } from "vitest";
import type { ChapterContent, ChapterSummary } from "../api/types";
import {
  canRestoreAccount,
  clampVolume,
  createInitialState,
  normalizeState,
  normalizeStats,
} from "./initState";

function makeContent(overrides: Partial<ChapterContent> = {}): ChapterContent {
  return {
    schemaVersion: 1,
    id: "chapter-01",
    title: "测试章节",
    boot: { lines: [{ text: "BIOS v1" }] },
    accounts: [
      {
        id: "guest",
        displayName: "访客",
        avatar: "guest",
        isGuest: true,
        loginPuzzleId: null,
        desktop: { wallpaper: "classic-blue", icons: [] },
      },
      {
        id: "owner",
        displayName: "Owner",
        avatar: "owner",
        isGuest: false,
        loginPuzzleId: "pz-owner",
        desktop: { wallpaper: "classic-teal", icons: [] },
      },
    ],
    files: [],
    puzzles: [],
    database: { name: "demo_db", databases: ["demo_db"], tables: [] },
    emails: [],
    websites: [],
    hints: [],
    ...overrides,
  };
}

const chapters: ChapterSummary[] = [
  { id: "chapter-02", title: "第二章", description: "", order: 2 },
  { id: "chapter-01", title: "第一章", description: "", order: 1 },
];

describe("createInitialState", () => {
  it("取章节列表第一个（按 order 排序）并初始化默认字段", () => {
    const state = createInitialState(chapters, makeContent());
    expect(state.schemaVersion).toBe(1);
    expect(state.currentChapterId).toBe("chapter-01");
    expect(state.settings).toEqual({ volume: 0.5, muted: false });
    const chapter = state.chapters["chapter-01"];
    expect(chapter).toBeDefined();
    expect(chapter?.unlockedAccounts).toEqual(["guest"]);
    expect(chapter?.solvedPuzzles).toEqual([]);
    expect(chapter?.currentAccountId).toBeNull();
    expect(chapter?.readEmails).toEqual([]);
    expect(chapter?.flags).toEqual({});
    expect(chapter?.notes).toBe("");
    expect(chapter?.stats).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
  });

  it("只把 isGuest 账户放入初始 unlockedAccounts", () => {
    const state = createInitialState([{ id: "chapter-01", title: "", description: "", order: 1 }], makeContent());
    expect(state.chapters["chapter-01"]?.unlockedAccounts).not.toContain("owner");
  });
});

describe("normalizeState", () => {
  const content = makeContent();
  const single = [chapters[1]!];

  it("raw 为 null 或非对象时返回初始 state", () => {
    expect(normalizeState(null, single, content)).toEqual(createInitialState(single, content));
    expect(normalizeState("bad", single, content)).toEqual(createInitialState(single, content));
    expect(normalizeState([], single, content)).toEqual(createInitialState(single, content));
  });

  it("保留已有进度并补齐缺失字段", () => {
    const raw = {
      schemaVersion: 1,
      currentChapterId: "chapter-01",
      settings: { volume: 0.8, muted: true },
      chapters: {
        "chapter-01": {
          unlockedAccounts: ["owner"],
          solvedPuzzles: ["pz-owner", "pz-owner", 123],
          currentAccountId: "owner",
          readEmails: ["mail-1"],
          flags: { biosSeen: true, mailReplySent: true },
          notes: "我的推理",
        },
      },
    };
    const state = normalizeState(raw, single, content);
    expect(state.settings).toEqual({ volume: 0.8, muted: true });
    const chapter = state.chapters["chapter-01"]!;
    expect(chapter.solvedPuzzles).toEqual(["pz-owner"]);
    expect(chapter.currentAccountId).toBe("owner");
    expect(chapter.readEmails).toEqual(["mail-1"]);
    expect(chapter.flags.biosSeen).toBe(true);
    expect(chapter.flags.mailReplySent).toBe(true);
    expect(chapter.notes).toBe("我的推理");
    // 旧存档缺失 stats 时补默认 0（迁移友好）
    expect(chapter.stats).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
    // 访客账户始终补齐到已解锁列表，且去重
    expect(chapter.unlockedAccounts).toContain("owner");
    expect(chapter.unlockedAccounts).toContain("guest");
    expect(new Set(chapter.unlockedAccounts).size).toBe(chapter.unlockedAccounts.length);
  });

  it("清理非法 hintLevels 并约束音量范围", () => {
    const raw = {
      currentChapterId: "chapter-01",
      settings: { volume: 9, muted: "yes" },
      chapters: {
        "chapter-01": {
          unlockedAccounts: [],
          solvedPuzzles: [],
          currentAccountId: null,
          readEmails: [],
          flags: { hintLevels: { a: 2, b: -1, c: "x", d: 1.9 } },
          notes: 42,
        },
      },
    };
    const state = normalizeState(raw, single, content);
    expect(state.settings.volume).toBe(1);
    expect(state.settings.muted).toBe(false);
    const chapter = state.chapters["chapter-01"]!;
    expect(chapter.flags.hintLevels).toEqual({ a: 2, d: 1 });
    expect(chapter.unlockedAccounts).toEqual(["guest"]);
    expect(chapter.notes).toBe("");
  });

  it("未知 currentChapterId 回退到默认章节", () => {
    const raw = { currentChapterId: "chapter-99", chapters: {} };
    const state = normalizeState(raw, single, content);
    expect(state.currentChapterId).toBe("chapter-01");
    expect(state.chapters["chapter-01"]).toBeDefined();
  });

  it("保留其他章节进度", () => {
    const raw = {
      currentChapterId: "chapter-01",
      chapters: {
        "chapter-02": { unlockedAccounts: ["x"], solvedPuzzles: [], currentAccountId: null, readEmails: [], flags: {}, notes: "n" },
      },
    };
    const state = normalizeState(raw, chapters, content);
    expect(state.chapters["chapter-02"]?.unlockedAccounts).toEqual(["x"]);
    expect(state.chapters["chapter-02"]?.stats).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
  });

  it("旧存档统计：缺失 stats 补 0，字段缺失/脏数据安全归一，合法值保留", () => {
    const raw = {
      currentChapterId: "chapter-01",
      chapters: {
        "chapter-01": {
          unlockedAccounts: [],
          solvedPuzzles: [],
          currentAccountId: null,
          readEmails: [],
          flags: {},
          notes: "",
        },
        "chapter-02": {
          unlockedAccounts: [],
          solvedPuzzles: [],
          currentAccountId: null,
          readEmails: [],
          flags: {},
          notes: "",
          stats: { wrongAttempts: 3, hintsUsed: 5.9 },
        },
        "chapter-03": {
          unlockedAccounts: [],
          solvedPuzzles: [],
          currentAccountId: null,
          readEmails: [],
          flags: {},
          notes: "",
          stats: { wrongAttempts: -2, hintsUsed: "x" },
        },
      },
    };
    const state = normalizeState(raw, chapters, content);
    expect(state.chapters["chapter-01"]?.stats).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
    expect(state.chapters["chapter-02"]?.stats).toEqual({ wrongAttempts: 3, hintsUsed: 5, activeTimeMs: 0 });
    expect(state.chapters["chapter-03"]?.stats).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
  });
});

describe("normalizeStats", () => {
  it("缺失或非法输入按 0 处理", () => {
    expect(normalizeStats(undefined)).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
    expect(normalizeStats(null)).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
    expect(normalizeStats("bad")).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
    expect(normalizeStats({ wrongAttempts: Number.NaN, hintsUsed: -1 })).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
    expect(normalizeStats({ wrongAttempts: 2 })).toEqual({ wrongAttempts: 2, hintsUsed: 0, activeTimeMs: 0 });
  });

  it("M3 activeTimeMs：旧存档缺失补 0，合法值向下取整保留，负数/NaN/字符串归 0", () => {
    expect(normalizeStats({ wrongAttempts: 1, hintsUsed: 2 })).toEqual({ wrongAttempts: 1, hintsUsed: 2, activeTimeMs: 0 });
    expect(normalizeStats({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 12345.9 })).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 12345 });
    expect(normalizeStats({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: -100 })).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
    expect(normalizeStats({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: Number.NaN })).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
    expect(normalizeStats({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: "999" })).toEqual({ wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 });
  });
});

describe("clampVolume", () => {
  it("非法值与越界值安全处理", () => {
    expect(clampVolume(0.3)).toBe(0.3);
    expect(clampVolume(-1)).toBe(0);
    expect(clampVolume(2)).toBe(1);
    expect(clampVolume("x")).toBe(0.5);
    expect(clampVolume(Number.NaN)).toBe(0.5);
  });
});

describe("canRestoreAccount", () => {
  const base = createInitialState([chapters[1]!], makeContent());

  it("已解锁且合法的 currentAccountId 可恢复", () => {
    const state = structuredClone(base);
    state.chapters["chapter-01"]!.unlockedAccounts = ["guest", "owner"];
    state.chapters["chapter-01"]!.currentAccountId = "owner";
    expect(canRestoreAccount(state, "chapter-01", ["guest", "owner"])).toBe("owner");
  });

  it("未解锁、不在账户列表或为 null 时不可恢复", () => {
    const state = structuredClone(base);
    state.chapters["chapter-01"]!.currentAccountId = "owner";
    expect(canRestoreAccount(state, "chapter-01", ["guest", "owner"])).toBeNull();

    state.chapters["chapter-01"]!.unlockedAccounts.push("owner");
    expect(canRestoreAccount(state, "chapter-01", ["guest"])).toBeNull();

    state.chapters["chapter-01"]!.currentAccountId = null;
    expect(canRestoreAccount(state, "chapter-01", ["guest", "owner"])).toBeNull();
  });
});
