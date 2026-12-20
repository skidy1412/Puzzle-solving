import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, ChapterState } from "../api/types";

// SSR（renderToStaticMarkup）下 zustand 只读 initial state，这里用可变假 store 验证渲染分支。
const storeMock = vi.hoisted(() => {
  interface MockChapter {
    unlockedAccounts?: string[];
    solvedPuzzles?: string[];
    flags?: Record<string, unknown>;
  }
  interface MockState {
    content: unknown;
    state: { chapters: Record<string, MockChapter> } | null;
    chapterId: string;
    validate: (puzzleId: string, input: string) => Promise<{ ok: boolean }>;
    completeCharacterLogin: (account: unknown, flagKey?: string | null) => void;
    incrementFlagCount: (key: string) => number;
  }
  const holder: { current: MockState } = {
    current: {
      content: null,
      state: null,
      chapterId: "chapter-03",
      validate: vi.fn().mockResolvedValue({ ok: false }),
      completeCharacterLogin: vi.fn(),
      incrementFlagCount: vi.fn(),
    },
  };
  const select = (selector: (s: MockState) => unknown): unknown => selector(holder.current);
  const useGameStore = Object.assign(select, {
    getState: () => holder.current,
    setState: (next: Partial<MockState>) => {
      holder.current = { ...holder.current, ...next };
    },
  });
  return { holder, useGameStore };
});

vi.mock("../state/gameStore", () => ({
  useGameStore: storeMock.useGameStore,
}));

import { ChenLoginScreen } from "./ChenLoginScreen";

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-03",
  title: "测试第三章",
  boot: { lines: [] },
  accounts: [
    { id: "chenhao", displayName: "陈浩", avatar: "owner", isGuest: false, loginPuzzleId: "pz-test-boot" },
  ],
  files: [],
  puzzles: [],
  database: { name: "db", databases: ["db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  login: { fixedUsername: "chenhao", hintText: "提示文案", flag: "chenLoggedIn", maxFailuresHint: 5 },
  scenes: [
    {
      id: "chen",
      taskbarLabel: "2003 · 工位机",
      wallpaper: "desk-frozen",
      icons: [],
    },
  ],
};

function setChapter(chapter: Pick<ChapterState, "flags"> & Partial<ChapterState>): void {
  storeMock.useGameStore.setState({
    content,
    chapterId: "chapter-03",
    state: { chapters: { "chapter-03": { unlockedAccounts: [], solvedPuzzles: [], ...chapter } } },
  });
}

beforeEach(() => {
  storeMock.holder.current.validate = vi.fn().mockResolvedValue({ ok: false });
  storeMock.holder.current.completeCharacterLogin = vi.fn();
  storeMock.holder.current.incrementFlagCount = vi.fn();
  setChapter({ flags: {} });
});

describe("BUG-416-07 第三章登录页免密进入", () => {
  it("未登录：显示用户名/密码输入与登录按钮，不显示自动进入提示", () => {
    const html = renderToStaticMarkup(createElement(ChenLoginScreen));
    expect(html).toContain("陈浩");
    expect(html).toContain("chenhao");
    expect(html).toContain('type="password"');
    expect(html).toContain("登录");
    expect(html).toContain("提示文案");
    expect(html).not.toContain("正在进入");
  });

  it("登录 flag 已为 true：不弹密码界面（无密码输入/表单），显示正在进入", () => {
    setChapter({ flags: { chenLoggedIn: true } });
    const html = renderToStaticMarkup(createElement(ChenLoginScreen));
    expect(html).toContain("正在进入");
    expect(html).toContain("陈浩");
    expect(html).not.toContain('type="password"');
    expect(html).not.toContain("<form");
    expect(storeMock.holder.current.validate).not.toHaveBeenCalled();
    expect(storeMock.holder.current.completeCharacterLogin).not.toHaveBeenCalled();
  });

  it("账户已解锁或登录谜题已解出：同样不弹密码界面", () => {
    setChapter({ flags: {}, unlockedAccounts: ["chenhao"] });
    const unlockedHtml = renderToStaticMarkup(createElement(ChenLoginScreen));
    expect(unlockedHtml).toContain("正在进入");
    expect(unlockedHtml).not.toContain('type="password"');

    setChapter({ flags: {}, solvedPuzzles: ["pz-test-boot"] });
    const solvedHtml = renderToStaticMarkup(createElement(ChenLoginScreen));
    expect(solvedHtml).toContain("正在进入");
    expect(solvedHtml).not.toContain('type="password"');
  });
});
