import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENT_POSITION_STORAGE_KEY } from "./position";

interface MockChapter {
  currentAccountId: string | null;
  unlockedAccounts: string[];
  solvedPuzzles: string[];
  readEmails: string[];
  flags: Record<string, unknown>;
  stats: { wrongAttempts: number; hintsUsed: number };
}

interface MockState {
  content: unknown;
  chapterId: string;
  state: { chapters: Record<string, MockChapter> } | null;
  revealHint: () => boolean;
}

function createActiveState(): MockState {
  return {
    content: { id: "chapter-01", hints: [] },
    chapterId: "chapter-01",
    state: {
      chapters: {
        "chapter-01": {
          currentAccountId: "alice",
          unlockedAccounts: ["alice"],
          solvedPuzzles: [],
          readEmails: [],
          flags: {},
          stats: { wrongAttempts: 0, hintsUsed: 0 },
        },
      },
    },
    revealHint: () => true,
  };
}

const storeMock = vi.hoisted(() => {
  const holder: { current: unknown } = { current: null };
  const useGameStore = (selector: (state: unknown) => unknown): unknown => selector(holder.current);
  return { holder, useGameStore };
});

vi.mock("../state/gameStore", () => ({
  useGameStore: storeMock.useGameStore,
}));

import { BlackCatAgent } from "./BlackCatAgent";

function renderAgent(): string {
  return renderToStaticMarkup(createElement(BlackCatAgent));
}

function fakeSessionStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem: (key: string): string | null => map.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      map.set(key, value);
    },
  };
}

beforeEach(() => {
  storeMock.holder.current = createActiveState();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("BlackCatAgent SSR（不报错、无 window 安全）", () => {
  it("无 window 时渲染桌面默认位置，空对话/不展开面板", () => {
    const html = renderAgent();
    expect(html).toContain("xp-agent-cat");
    expect(html).toMatch(/left:1200px;top:686px/);
    expect(html).not.toContain("xp-agent-panel");
    expect(html).not.toContain("xp-agent-bubble");
  });

  it("进度未激活时返回空内容", () => {
    storeMock.holder.current = {
      ...createActiveState(),
      content: null,
      state: null,
    };
    expect(renderAgent()).toBe("");
  });

  it("手机横屏小屏：初始位置按 visualViewport 读取并落在视口内", () => {
    vi.stubGlobal("window", {
      innerWidth: 844,
      innerHeight: 390,
      visualViewport: { width: 844, height: 390, offsetTop: 0, offsetLeft: 0 },
      navigator: { maxTouchPoints: 5 },
    });
    const html = renderAgent();
    expect(html).toMatch(/left:764px;top:276px/);
  });

  it("存储的桌面位置在小屏上被夹回视口内", () => {
    const storage = fakeSessionStorage({
      [AGENT_POSITION_STORAGE_KEY]: JSON.stringify({ x: 1200, y: 686 }),
    });
    vi.stubGlobal("window", {
      innerWidth: 844,
      innerHeight: 390,
      visualViewport: { width: 844, height: 390, offsetTop: 0, offsetLeft: 0 },
      navigator: { maxTouchPoints: 5 },
      sessionStorage: storage,
    });
    const html = renderAgent();
    expect(html).toMatch(/left:780px;top:326px/);
  });

  it("visualViewport 高度被键盘压缩时：初始位置按可视高度夹取", () => {
    vi.stubGlobal("window", {
      innerWidth: 844,
      innerHeight: 390,
      visualViewport: { width: 844, height: 196, offsetTop: 0, offsetLeft: 0 },
      navigator: { maxTouchPoints: 5 },
    });
    const html = renderAgent();
    expect(html).toMatch(/left:764px;top:82px/);
  });
});
