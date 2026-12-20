import { describe, expect, it } from "vitest";
import type { Account, ChapterSummary, PlayerState } from "../api/types";
import {
  canSwitchChapter,
  findAutoLoginAccount,
  isChapterUnlocked,
  resolveBootstrapChapterId,
  sortChapters,
} from "./chapters";

const chaptersUnsorted: ChapterSummary[] = [
  { id: "chapter-02", title: "第二章", description: "", order: 2 },
  { id: "chapter-03", title: "第三章", description: "", order: 3 },
  { id: "chapter-01", title: "第一章", description: "", order: 1 },
];

function makeState(partial: Partial<PlayerState> = {}): PlayerState {
  return {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: {},
    ...partial,
  };
}

describe("sortChapters", () => {
  it("按 order 升序排列且不修改原数组", () => {
    const sorted = sortChapters(chaptersUnsorted);
    expect(sorted.map((c) => c.id)).toEqual(["chapter-01", "chapter-02", "chapter-03"]);
    expect(chaptersUnsorted[0]?.id).toBe("chapter-02");
    expect(sortChapters(undefined)).toEqual([]);
  });
});

describe("resolveBootstrapChapterId", () => {
  it("state.currentChapterId 在章节列表中时直接使用", () => {
    expect(resolveBootstrapChapterId(chaptersUnsorted, "chapter-02")).toBe("chapter-02");
  });

  it("缺失或不在列表中时回退 chapter-01", () => {
    expect(resolveBootstrapChapterId(chaptersUnsorted, null)).toBe("chapter-01");
    expect(resolveBootstrapChapterId(chaptersUnsorted, "")).toBe("chapter-01");
    expect(resolveBootstrapChapterId(chaptersUnsorted, "chapter-99")).toBe("chapter-01");
  });

  it("没有 chapter-01 时回退首个章节（按 order）", () => {
    const onlyOthers: ChapterSummary[] = [
      { id: "chapter-03", title: "", description: "", order: 3 },
      { id: "chapter-02", title: "", description: "", order: 2 },
    ];
    expect(resolveBootstrapChapterId(onlyOthers, "chapter-99")).toBe("chapter-02");
  });
});

describe("isChapterUnlocked / canSwitchChapter（契约 8.1）", () => {
  const state = makeState({ currentChapterId: "chapter-01", chapters: { "chapter-01": {} as never } });

  it("chapter-01 永远可切（即使 state 缺失）", () => {
    expect(isChapterUnlocked(state, "chapter-01")).toBe(true);
    expect(isChapterUnlocked(null, "chapter-01")).toBe(true);
    expect(canSwitchChapter(chaptersUnsorted, state, "chapter-01")).toBe(true);
  });

  it("未创建 state 的其他章节不可切", () => {
    expect(isChapterUnlocked(state, "chapter-02")).toBe(false);
    expect(canSwitchChapter(chaptersUnsorted, state, "chapter-02")).toBe(false);
  });

  it("state.chapters 已存在时可切", () => {
    const withCh2 = makeState({
      currentChapterId: "chapter-01",
      chapters: { "chapter-01": {} as never, "chapter-02": {} as never },
    });
    expect(isChapterUnlocked(withCh2, "chapter-02")).toBe(true);
    expect(canSwitchChapter(chaptersUnsorted, withCh2, "chapter-02")).toBe(true);
    expect(canSwitchChapter(chaptersUnsorted, withCh2, "chapter-03")).toBe(false);
  });

  it("当前章节即使 chapters 中缺失也视为可切", () => {
    const st = makeState({ currentChapterId: "chapter-02", chapters: {} });
    expect(isChapterUnlocked(st, "chapter-02")).toBe(true);
    expect(isChapterUnlocked(st, "chapter-02", "chapter-02")).toBe(true);
  });

  it("不在章节列表中的目标不可切", () => {
    expect(canSwitchChapter(chaptersUnsorted, state, "chapter-99")).toBe(false);
    expect(canSwitchChapter([], state, "chapter-01")).toBe(false);
  });
});

describe("findAutoLoginAccount", () => {
  const base: Omit<Account, "id"> = {
    displayName: "测试账户",
    avatar: "guest",
    isGuest: true,
    loginPuzzleId: null,
  };

  it("找到 autoLogin === true 的账户（优先 isGuest）", () => {
    const accounts: Account[] = [
      { ...base, id: "plain" },
      { ...base, id: "guest-auto", autoLogin: true },
      { ...base, id: "owner-auto", isGuest: false, loginPuzzleId: "pz-demo", autoLogin: true },
    ];
    expect(findAutoLoginAccount(accounts)?.id).toBe("guest-auto");
  });

  it("仅非 guest 账户标记 autoLogin 时仍返回该账户", () => {
    const accounts: Account[] = [
      { ...base, id: "plain" },
      { ...base, id: "only-auto", isGuest: false, loginPuzzleId: "pz-demo", autoLogin: true },
    ];
    expect(findAutoLoginAccount(accounts)?.id).toBe("only-auto");
  });

  it("没有 autoLogin 账户时返回 null", () => {
    expect(findAutoLoginAccount([{ ...base, id: "plain" }])).toBeNull();
    expect(findAutoLoginAccount([])).toBeNull();
    expect(findAutoLoginAccount(undefined)).toBeNull();
  });
});
