import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, HackerConsoleConfig } from "../api/types";

// SSR 下 zustand 的 useSyncExternalStore 只读 initial state，这里用可变假 store 读取当前测试状态。
const storeMock = vi.hoisted(() => {
  interface MockState {
    content: unknown;
    chapterId: string;
    state: { chapters: Record<string, { flags: Record<string, unknown> }> } | null;
    setFlags: (partial: Record<string, unknown>, opts?: unknown) => void;
  }
  const holder: { current: MockState } = {
    current: {
      content: null,
      chapterId: "chapter-01",
      state: { chapters: { "chapter-01": { flags: {} } } },
      setFlags: vi.fn(),
    },
  };
  const select = (selector: (s: MockState) => unknown): unknown => selector(holder.current);
  const useGameStore = Object.assign(select, {
    getState: () => holder.current,
  });
  return { holder, useGameStore };
});

const uiMock = vi.hoisted(() => {
  const holder: { current: { closeHackerConsole: () => void } } = {
    current: { closeHackerConsole: vi.fn() },
  };
  const select = (selector: (s: typeof holder.current) => unknown): unknown => selector(holder.current);
  const useUiStore = Object.assign(select, {
    getState: () => holder.current,
  });
  return { holder, useUiStore };
});

vi.mock("../state/gameStore", () => ({ useGameStore: storeMock.useGameStore }));
vi.mock("../state/uiStore", () => ({ useUiStore: uiMock.useUiStore }));

import { HackerConsole } from "./HackerConsole";

function setContent(hackerConsole: HackerConsoleConfig | undefined, flags: Record<string, unknown> = {}): void {
  storeMock.holder.current = {
    ...storeMock.holder.current,
    content: (hackerConsole ? { hackerConsole } : {}) as unknown as ChapterContent,
    state: { chapters: { "chapter-01": { flags } } },
  };
}

function render(): string {
  return renderToStaticMarkup(createElement(HackerConsole));
}

describe("HackerConsole SSR 静态渲染（T-423）", () => {
  beforeEach(() => {
    setContent(undefined);
  });

  it("content 无 hackerConsole 时返回空", () => {
    expect(render()).toBe("");
  });

  it("默认（math 启用）：intro 提示四步流程，包含“密钥破解”", () => {
    setContent({ fileId: "wk_backup.img" });
    const html = render();
    expect(html).toContain("黑客控制台 v0.3");
    expect(html).toContain("模拟入侵分四步");
    expect(html).toContain("端口扫描");
    expect(html).toContain("防火墙破解");
    expect(html).toContain("会话注入");
    expect(html).toContain("密钥破解");
    expect(html).toContain("每步限时，失败可无限重试");
    expect(html).toContain("开始");
    expect(html).toContain("退出");
    expect(html).not.toContain("模拟入侵分三步");
  });

  it("math.enabled=false：保持原三阶段文案", () => {
    setContent({ fileId: "wk_backup.img", math: { enabled: false } });
    const html = render();
    expect(html).toContain("模拟入侵分三步");
    expect(html).not.toContain("模拟入侵分四步");
    expect(html).not.toContain("密钥破解");
  });

  it("自定义 math.title 出现在流程说明中", () => {
    setContent({ fileId: "wk_backup.img", math: { title: "解锁口令" } });
    const html = render();
    expect(html).toContain("解锁口令");
  });

  it("已完成（flag 已写入）：显示已接管与进入第二章", () => {
    setContent({ fileId: "wk_backup.img" }, { hackCompleted: true });
    const html = render();
    expect(html).toContain("已接管 zhouyi-laptop");
    expect(html).toContain("进入第二章");
    expect(html).toContain("wk_backup.img");
  });

  it("自定义 flag 名称生效", () => {
    setContent({ fileId: "demo.img", flag: "demoDone", successText: "已接管 demo-host" }, { demoDone: true });
    const html = render();
    expect(html).toContain("已接管 demo-host");
    expect(html).toContain("进入第二章");
  });
});
