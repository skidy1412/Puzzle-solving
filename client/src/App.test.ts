import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent } from "./api/types";
import { AUTH_REMINDER_STORAGE_KEY, resetAuthReminderSession } from "./lib/authReminder";

const storeMock = vi.hoisted(() => {
  interface MockChapter {
    unlockedAccounts: string[];
    solvedPuzzles: string[];
    currentAccountId: string | null;
    flags: Record<string, unknown>;
    notes: string;
    stats: { wrongAttempts: number; hintsUsed: number };
  }
  interface MockState {
    phase: string;
    content: unknown;
    errorMessage: string | null;
    chapterId: string;
    state: { chapters: Record<string, MockChapter> } | null;
    bootstrap: () => Promise<void>;
    validate: (puzzleId: string, input: string) => Promise<{ ok: boolean }>;
    completeCharacterLogin: (account: unknown, flagKey?: string | null) => void;
    incrementFlagCount: (key: string) => number;
    enterAccount: (account: unknown) => void;
    unlockAndEnter: (account: unknown) => void;
    recordWrongAttempt: () => void;
    setFlag: (key: string, value: unknown, opts?: unknown) => void;
  }
  const holder: { current: MockState } = {
    current: {
      phase: "login",
      content: null,
      errorMessage: null,
      chapterId: "chapter-03",
      state: null,
      bootstrap: vi.fn().mockResolvedValue(undefined),
      validate: vi.fn().mockResolvedValue({ ok: false }),
      completeCharacterLogin: vi.fn(),
      incrementFlagCount: vi.fn(),
      enterAccount: vi.fn(),
      unlockAndEnter: vi.fn(),
      recordWrongAttempt: vi.fn(),
      setFlag: vi.fn(),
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

const uiMock = vi.hoisted(() => {
  interface MockUi {
    hackerConsoleOpen: boolean;
    glitchActive: boolean;
    returnTransitionActive: boolean;
    reenterTransition: unknown;
    mountImage: unknown;
    catCrossActive: boolean;
  }
  const holder: { current: MockUi } = {
    current: {
      hackerConsoleOpen: false,
      glitchActive: false,
      returnTransitionActive: false,
      reenterTransition: null,
      mountImage: null,
      catCrossActive: false,
    },
  };
  const select = (selector: (s: MockUi) => unknown): unknown => selector(holder.current);
  const useUiStore = Object.assign(select, {
    getState: () => holder.current,
    setState: (next: Partial<MockUi>) => {
      holder.current = { ...holder.current, ...next };
    },
  });
  return { holder, useUiStore };
});

vi.mock("./state/gameStore", () => ({
  useGameStore: storeMock.useGameStore,
  getStateEpoch: () => 0,
  currentFlags: () => ({}),
}));
vi.mock("./state/uiStore", () => ({ useUiStore: uiMock.useUiStore }));
vi.mock("./hooks/useActiveTimeTracker", () => ({ useActiveTimeTracker: () => undefined }));
vi.mock("./audio/bgm", () => ({ setupBgm: () => undefined }));
vi.mock("./agent/BlackCatAgent", async () => {
  const React = await import("react");
  return {
    BlackCatAgent: () =>
      React.createElement("div", { className: "mock-black-cat", "data-black-cat": "mounted" }, "黑猫占位"),
  };
});

import { App, shouldMountBlackCat } from "./App";

const ch3Content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-03",
  title: "测试第三章",
  boot: { lines: [] },
  accounts: [{ id: "chenhao", displayName: "陈浩", avatar: "owner", isGuest: false, loginPuzzleId: "pz-test-boot" }],
  files: [],
  puzzles: [],
  database: { name: "db", databases: ["db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  login: { fixedUsername: "chenhao", hintText: "提示", flag: "chenLoggedIn", maxFailuresHint: 5 },
  scenes: [{ id: "chen", taskbarLabel: "2003 · 工位机", wallpaper: "desk-frozen", icons: [] }],
};

const ch1Content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-01",
  title: "测试第一章",
  boot: { lines: [] },
  accounts: [{ id: "guest", displayName: "访客", avatar: "guest", isGuest: true, loginPuzzleId: null }],
  files: [],
  puzzles: [],
  database: { name: "db", databases: ["db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
};

function setGame(phase: string, content: ChapterContent): void {
  storeMock.useGameStore.setState({
    phase,
    content,
    chapterId: content.id,
    state: {
      chapters: {
        [content.id]: {
          unlockedAccounts: [],
          solvedPuzzles: [],
          currentAccountId: null,
          flags: {},
          notes: "",
          stats: { wrongAttempts: 0, hintsUsed: 0 },
        },
      },
    },
  });
}

beforeEach(() => {
  setGame("login", ch3Content);
  resetAuthReminderSession();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetAuthReminderSession();
});

describe("BUG-416-01 第三章登录页挂载黑猫", () => {
  it("shouldMountBlackCat：desktop 恒挂载；login 仅 chapter-03；其他阶段/章节不挂载", () => {
    expect(shouldMountBlackCat("desktop", "chapter-01")).toBe(true);
    expect(shouldMountBlackCat("desktop", "chapter-03")).toBe(true);
    expect(shouldMountBlackCat("login", "chapter-03")).toBe(true);
    expect(shouldMountBlackCat("login", "chapter-01")).toBe(false);
    expect(shouldMountBlackCat("login", "chapter-02")).toBe(false);
    expect(shouldMountBlackCat("boot", "chapter-03")).toBe(false);
    expect(shouldMountBlackCat("auth", "chapter-03")).toBe(false);
    expect(shouldMountBlackCat("loading", null)).toBe(false);
  });

  it("第三章登录页渲染 ChenLoginScreen 且挂载 BlackCatAgent；第一章登录页不挂载黑猫", () => {
    const ch3Html = renderToStaticMarkup(createElement(App));
    expect(ch3Html).toContain("xp-chen-login-screen");
    expect(ch3Html).toContain("mock-black-cat");
    expect(ch3Html).toContain('data-black-cat="mounted"');

    setGame("login", ch1Content);
    const ch1Html = renderToStaticMarkup(createElement(App));
    expect(ch1Html).not.toContain("xp-chen-login-screen");
    expect(ch1Html).not.toContain("mock-black-cat");
  });
});

describe("T-444 启动首屏注册提醒（§20）", () => {
  it("仅 phase === auth 且未看过时显示提醒；loading/error/boot/login/desktop 阶段均不显示", () => {
    // 未看过提醒（node 环境无 localStorage 标记）
    setGame("auth", ch1Content);
    const authHtml = renderToStaticMarkup(createElement(App));
    expect(authHtml).toContain("xp-auth-reminder");
    expect(authHtml).toContain("首次游玩请先注册账号");

    for (const phase of ["loading", "error", "boot", "login", "desktop"]) {
      setGame(phase, phase === "login" || phase === "desktop" ? ch3Content : ch1Content);
      const html = renderToStaticMarkup(createElement(App));
      expect(html).not.toContain("xp-auth-reminder");
      expect(html).not.toContain("首次游玩请先注册账号");
    }
  });

  it("auth 阶段但本机已看过提醒（localStorage 标记）→ 不显示，直接显示注册/登录页", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => (key === AUTH_REMINDER_STORAGE_KEY ? "1" : null),
        setItem: () => undefined,
        removeItem: () => undefined,
      },
    });
    setGame("auth", ch1Content);
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain("xp-auth-screen");
    expect(html).not.toContain("xp-auth-reminder");
  });
});

describe("T-459 §23.3 auth 阶段注册页选填邮箱", () => {
  it("auth 阶段（已看过提醒）注册页渲染选填邮箱输入", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (key: string) => (key === AUTH_REMINDER_STORAGE_KEY ? "1" : null),
        setItem: () => undefined,
        removeItem: () => undefined,
      },
    });
    setGame("auth", ch1Content);
    const html = renderToStaticMarkup(createElement(App));
    expect(html).toContain("邮箱（用于找回密码）");
    expect(html).toContain('id="xp-auth-email"');
    expect(html).toContain('type="email"');
  });
});
