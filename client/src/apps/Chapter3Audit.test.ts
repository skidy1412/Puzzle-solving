import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuditExeConfig, ChapterContent, GameFile } from "../api/types";

// SSR（renderToStaticMarkup）下 zustand 的 useSyncExternalStore 只读 initial state，
// 用可变的假 store 让 selector 每次读取当前测试状态，仅用于验证渲染输出。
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
    setFlag: (key: string, value: unknown, opts?: unknown) => void;
    setFlags: (partial: Record<string, unknown>, opts?: unknown) => void;
    validate: (puzzleId: string, input: string) => Promise<{ ok: boolean }>;
  }
  const holder: { current: MockState } = {
    current: {
      content: null,
      state: null,
      chapterId: "chapter-03",
      setFlag: vi.fn(),
      setFlags: vi.fn(),
      validate: vi.fn().mockResolvedValue({ ok: true }),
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

import { TextViewer } from "./TextViewer";
import { AuditExeWindow, CatExeWindow } from "./Chapter3Audit";

// 全部测试数据为伪造（不对应真实章节内容/答案）。

const auditConfig: AuditExeConfig = {
  title: "audit-test.exe",
  versionText: "tool v0.1 (test)",
  prompt: "t>",
  helpText: "h1 / h2 / h3",
  loadedText: "已载入测试卡",
  notLoadedText: "尚未载入",
  unknownText: "不认识",
  invalidCardText: "卡号无效",
  cards: [
    { id: 1, title: "卡一", checkLine: "线一" },
    { id: 9, title: "卡九", content: "原始正文", checkLine: "线九", forgedFlag: "tamperedFlag" },
  ],
  redundant: [1],
  rejections: { missing9: "缺九", has1: "含一" },
  rejectionOrder: ["has1", "missing9"],
  successText: "成立",
  redundantText: "冗余 {n}",
  puzzleId: "pz-test-audit",
  flag: "testChainBuilt",
  card4Back: {
    pencilLine: "铅笔一行",
    ch1Flag: "firstFlag",
    ch1Line: "一章批注",
    ch2Flag: "secondFlag",
    ch2Line: "二章批注",
    bothCatLine: "猫说的一行",
  },
  debug: { trigger: "debug", lines: ["[dbg] 隐藏行"], flag: "testDebugSeen" },
};

const forgedFile: GameFile = {
  id: "evidence-9",
  accountId: "u1",
  parentId: "evidence",
  type: "text",
  name: "卡09_假卡.txt",
  content: "原始正文",
  meta: { description: "证据卡 9 · 假卡" },
};

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-03",
  title: "测试第三章",
  boot: { lines: [] },
  accounts: [{ id: "u1", displayName: "用户", avatar: "owner", isGuest: false, loginPuzzleId: null }],
  files: [forgedFile],
  puzzles: [],
  database: { name: "db", databases: ["db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  auditExe: auditConfig,
};

function setState(
  flags: Record<string, unknown>,
  chaptersExtra: Record<string, { flags: Record<string, unknown>; notes: string }> = {},
): void {
  storeMock.useGameStore.setState({
    content,
    chapterId: "chapter-03",
    state: {
      chapters: {
        "chapter-03": { flags, notes: "", currentAccountId: "u1" },
        ...chaptersExtra,
      },
    },
  });
}

beforeEach(() => {
  setState({});
});

describe("T-414 audit.exe（CRT 命令行）与 猫.exe 渲染", () => {
  it("audit.exe：启动只显示版本行与提示符；help/debug 输出初始不可见", () => {
    const html = renderToStaticMarkup(createElement(AuditExeWindow, { config: auditConfig }));
    expect(html).toContain("xp-auditcrt");
    expect(html).toContain("tool v0.1 (test)");
    expect(html).toContain("t&gt;");
    expect(html).toContain("<input");
    expect(html).toContain("xp-auditcrt-scanlines");
    expect(html).not.toContain("h1 / h2 / h3");
    expect(html).not.toContain("[dbg] 隐藏行");
    expect(html).not.toContain("尚未载入");
  });

  it("猫.exe：显示文件名、描述与运行按钮；已携带后按钮文字变化", () => {
    const file: GameFile = {
      id: "cat.exe",
      accountId: "u1",
      parentId: null,
      type: "program",
      name: "猫.exe",
      programId: "cat-exe",
      meta: { description: "测试描述" },
    };
    const html = renderToStaticMarkup(createElement(CatExeWindow, { file }));
    expect(html).toContain("猫.exe");
    expect(html).toContain("测试描述");
    expect(html).toContain("运行");
    expect(html).not.toContain("再运行一次");

    setState({ catCarried: true });
    const carried = renderToStaticMarkup(createElement(CatExeWindow, { file }));
    expect(carried).toContain("再运行一次");
  });
});

describe("T-414 证据卡背面跨章回收（TextViewer 集成）", () => {
  it("未标记不可信时显示原文，不显示批注", () => {
    const html = renderToStaticMarkup(createElement(TextViewer, { windowId: "w1", active: true, payload: { fileId: "evidence-9" } }));
    expect(html).toContain("原始正文");
    expect(html).not.toContain("[已标记为不可信]");
    expect(html).not.toContain("铅笔一行");
  });

  it("forgeryFound 后追加标记与批注；跨章只读 chapter-01/02 的对应 flag；不含 bothCatLine", () => {
    setState({ tamperedFlag: true }, {
      "chapter-01": { flags: { firstFlag: true }, notes: "" },
      "chapter-02": { flags: { secondFlag: true }, notes: "" },
    });
    const html = renderToStaticMarkup(createElement(TextViewer, { windowId: "w1", active: true, payload: { fileId: "evidence-9" } }));
    expect(html).toContain("原始正文");
    expect(html).toContain("[已标记为不可信]");
    expect(html).toContain("铅笔一行");
    expect(html).toContain("一章批注");
    expect(html).toContain("二章批注");
    expect(html).not.toContain("猫说的一行");

    setState({ tamperedFlag: true }, { "chapter-01": { flags: { firstFlag: false }, notes: "" } });
    const partial = renderToStaticMarkup(createElement(TextViewer, { windowId: "w1", active: true, payload: { fileId: "evidence-9" } }));
    expect(partial).toContain("铅笔一行");
    expect(partial).not.toContain("一章批注");
    expect(partial).not.toContain("二章批注");
  });
});

describe("T-456 触屏适配 SSR：audit.exe 可见执行按钮（§22.2）", () => {
  it("桌面端（无触屏）不渲染执行按钮；触屏设备渲染【↵ 执行】提交按钮", () => {
    const desktopHtml = renderToStaticMarkup(createElement(AuditExeWindow, { config: auditConfig }));
    expect(desktopHtml).not.toContain("xp-auditcrt-submit");
    try {
      vi.stubGlobal("window", {
        innerWidth: 844,
        innerHeight: 390,
        matchMedia: (query: string) => ({ matches: query === "(pointer: coarse)" }),
      });
      vi.stubGlobal("navigator", { maxTouchPoints: 5 });
      const touchHtml = renderToStaticMarkup(createElement(AuditExeWindow, { config: auditConfig }));
      expect(touchHtml).toContain("xp-auditcrt-submit");
      expect(touchHtml).toContain('type="submit"');
      expect(touchHtml).toContain("↵ 执行");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
