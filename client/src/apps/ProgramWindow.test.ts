import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, VssConfig } from "../api/types";

// SSR 下 zustand 只读 initial state，这里用可变假 store 验证渲染输出。
const storeMock = vi.hoisted(() => {
  interface MockChapter {
    flags: Record<string, unknown>;
    notes: string;
    currentAccountId?: string | null;
  }
  interface MockState {
    content: unknown;
    state: { chapters: Record<string, MockChapter> } | null;
    chapterId: string;
    validate: (puzzleId: string, input: string) => Promise<{ ok: boolean }>;
    setFlag: (key: string, value: unknown, opts?: unknown) => void;
    setFlags: (partial: Record<string, unknown>, opts?: unknown) => void;
    incrementFlagCount: (key: string) => number;
  }
  const holder: { current: MockState } = {
    current: {
      content: null,
      state: null,
      chapterId: "chapter-03",
      validate: vi.fn().mockResolvedValue({ ok: false }),
      setFlag: vi.fn(),
      setFlags: vi.fn(),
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
  getStateEpoch: () => 0,
}));

import { ProgramWindow } from "./ProgramWindow";

// 全部测试数据为伪造（不对应真实章节内容/答案）。
const baseVss: VssConfig = {
  fileId: "vss-file",
  windowTitle: "VSS 测试",
  fileName: "demo.cpp",
  checkedOutBy: "tester",
  checkedOutAt: "2024-01-02 03:04",
  files: [{ name: "demo.cpp", status: "已签出" }],
  undoCheckoutLabel: "撤销签出",
  prompt: "VSS 密码：",
  puzzleId: "pz-test-vss",
  wrongText: "不对。",
  successText: "已恢复。",
  flag: "vssRestored",
};

function makeContent(vss: VssConfig): ChapterContent {
  return {
    schemaVersion: 1,
    id: "chapter-03",
    title: "测试第三章",
    boot: { lines: [] },
    accounts: [{ id: "u1", displayName: "用户", avatar: "owner", isGuest: false, loginPuzzleId: null }],
    files: [],
    puzzles: [],
    database: { name: "db", databases: ["db"], tables: [] },
    emails: [],
    websites: [],
    hints: [],
    vss,
  };
}

function setState(flags: Record<string, unknown>, vss: VssConfig): void {
  storeMock.useGameStore.setState({
    content: makeContent(vss),
    chapterId: "chapter-03",
    state: { chapters: { "chapter-03": { flags, notes: "", currentAccountId: "u1" } } },
  });
}

function renderVss(): string {
  return renderToStaticMarkup(
    createElement(ProgramWindow, { windowId: "w1", active: true, payload: { programId: "vss" } }),
  );
}

beforeEach(() => {
  setState({}, baseVss);
});

describe("BUG-416-09 VSS 窗口展示 commits（只读）", () => {
  it("有 commits 时渲染短 hash / author / message / time（内容来自 content.vss.commits）", () => {
    setState({}, {
      ...baseVss,
      commits: [
        { hash: "abc1234567890", author: "alice (0101)", message: "init: demo", time: "2024-01-01 09:00" },
        { hash: "def5678", author: "bob", message: "update demo (v2.0)", time: "2024-02-02 10:00" },
      ],
    });
    const html = renderVss();
    expect(html).toContain("提交记录");
    expect(html).toContain("xp-vss-commits");
    expect(html).toContain("abc1234");
    expect(html).not.toContain("abc1234567890");
    expect(html).toContain("alice (0101)");
    expect(html).toContain("init: demo");
    expect(html).toContain("2024-01-01 09:00");
    expect(html).toContain("def5678");
    expect(html).toContain("bob");
    expect(html).toContain("update demo (v2.0)");
  });

  it("无 commits / 空数组时安全：不渲染提交记录区", () => {
    const htmlNone = renderVss();
    expect(htmlNone).toContain("xp-vss");
    expect(htmlNone).not.toContain("提交记录");
    expect(htmlNone).not.toContain("xp-vss-commits");

    setState({}, { ...baseVss, commits: [] });
    expect(renderVss()).not.toContain("提交记录");
  });

  it("恢复后（已撤销签出）仍展示 commits，不参与校验", () => {
    setState({ vssRestored: true }, {
      ...baseVss,
      commits: [{ hash: "c0ffee1", author: "carol", message: "fix: demo", time: "2024-03-03 11:00" }],
    });
    const html = renderVss();
    expect(html).toContain("已撤销签出");
    expect(html).toContain("提交记录");
    expect(html).toContain("c0ffee1");
    expect(html).toContain("fix: demo");
    expect(storeMock.holder.current.validate).not.toHaveBeenCalled();
  });
});
