import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

interface MockTerminalSession {
  mode: "shell" | "password" | "mysql";
  lines: { kind: string; text: string }[];
  busy: boolean;
  history: string[];
  init: () => void;
  submit: (raw: string) => Promise<void>;
}

const sessionMock = vi.hoisted(() => {
  const holder: { current: MockTerminalSession } = {
    current: {
      mode: "shell",
      lines: [],
      busy: false,
      history: [],
      init: () => undefined,
      submit: async () => undefined,
    },
  };
  const select = (selector: (s: MockTerminalSession) => unknown): unknown => selector(holder.current);
  const useTerminalSession = Object.assign(select, {
    getState: () => holder.current,
    setState: (next: Partial<MockTerminalSession>) => {
      holder.current = { ...holder.current, ...next };
    },
  });
  return { holder, useTerminalSession };
});

vi.mock("../state/terminalSession", () => ({ useTerminalSession: sessionMock.useTerminalSession }));

import { Terminal, shouldAutoFocusTerminalOnStateChange, shouldFocusTerminalInputOnPointer } from "./Terminal";

const props = { windowId: "win-terminal", active: true, payload: {} };

beforeEach(() => {
  sessionMock.holder.current = {
    mode: "shell",
    lines: [],
    busy: false,
    history: [],
    init: () => undefined,
    submit: async () => undefined,
  };
});

describe("T-455 终端触屏可用性（SSR 断言）", () => {
  it("渲染可见的【↵ 执行】按钮与 ↑/↓ 历史按钮（触屏 CSS 显示、桌面隐藏）", () => {
    const html = renderToStaticMarkup(createElement(Terminal, props));
    expect(html).toContain("xp-term-controls");
    expect(html).toContain("xp-term-execbtn");
    expect(html).toContain("↵ 执行");
    expect(html).toContain('aria-label="执行当前命令"');
    expect(html).toContain('aria-label="上一条历史命令"');
    expect(html).toContain('aria-label="下一条历史命令"');
    // 输入框带 enterKeyHint，便于手机软键盘显示“发送/执行”键
    expect(html.toLowerCase()).toContain('enterkeyhint="send"');
    expect(html).toContain("xp-term-input");
  });

  it("历史非空时触屏 ↑ 按钮可用、↓ 按钮在未浏览历史时禁用", () => {
    sessionMock.holder.current = { ...sessionMock.holder.current, history: ["help"] };
    const html = renderToStaticMarkup(createElement(Terminal, props));
    const upMatch = /aria-label="上一条历史命令"[^>]*/.exec(html);
    const downMatch = /aria-label="下一条历史命令"[^>]*/.exec(html);
    expect(upMatch?.[0]).not.toContain("disabled");
    expect(downMatch?.[0]).toContain("disabled");
  });

  it("密码模式：保留隐藏输入框并给出触屏输入提示，点击整行可聚焦", () => {
    sessionMock.holder.current = {
      ...sessionMock.holder.current,
      mode: "password",
      lines: [{ kind: "cmd", text: "C:\\>mysql -u root -p" }],
    };
    const html = renderToStaticMarkup(createElement(Terminal, props));
    expect(html).toContain('data-testid="password-mask"');
    expect(html).toContain("xp-term-input-hidden");
    expect(html).toContain("点击本行输入密码");
    expect(html).toContain("Enter password: ");
  });

  it("忙碌时显示验证中且不渲染输入行/执行按钮", () => {
    sessionMock.holder.current = { ...sessionMock.holder.current, busy: true };
    const html = renderToStaticMarkup(createElement(Terminal, props));
    expect(html).toContain("正在验证…");
    expect(html).not.toContain("xp-term-execbtn");
  });

  it("输出行使用 xp-term-line 以支持触屏下等宽横向滚动", () => {
    sessionMock.holder.current = {
      ...sessionMock.holder.current,
      mode: "mysql",
      lines: [
        { kind: "out", text: "+----+------+" },
        { kind: "out", text: "| id | name |" },
      ],
    };
    const html = renderToStaticMarkup(createElement(Terminal, props));
    expect(html).toContain("xp-terminal-output");
    expect(html).toContain("xp-term-line xp-term-out");
    expect(html).toContain("mysql&gt; ");
  });
});

describe("T-461 终端触屏聚焦：点/滑输出区不弹软键盘", () => {
  it("触屏（touch/pen）仅输入行/密码行聚焦，输出区不聚焦；按钮不抢焦点", () => {
    expect(
      shouldFocusTerminalInputOnPointer({
        pointerType: "touch",
        touchDevice: true,
        inButton: false,
        inInputRow: true,
      }),
    ).toBe(true);
    expect(
      shouldFocusTerminalInputOnPointer({
        pointerType: "touch",
        touchDevice: true,
        inButton: false,
        inInputRow: false,
      }),
    ).toBe(false);
    expect(
      shouldFocusTerminalInputOnPointer({
        pointerType: "pen",
        touchDevice: true,
        inButton: false,
        inInputRow: false,
      }),
    ).toBe(false);
    expect(
      shouldFocusTerminalInputOnPointer({
        pointerType: "touch",
        touchDevice: true,
        inButton: true,
        inInputRow: true,
      }),
    ).toBe(false);
  });

  it("指针类型缺失且为触屏设备时按触屏规则；鼠标/桌面端点击任意区域聚焦（行为不变）", () => {
    expect(
      shouldFocusTerminalInputOnPointer({
        pointerType: "",
        touchDevice: true,
        inButton: false,
        inInputRow: false,
      }),
    ).toBe(false);
    expect(
      shouldFocusTerminalInputOnPointer({
        pointerType: "",
        touchDevice: true,
        inButton: false,
        inInputRow: true,
      }),
    ).toBe(true);
    expect(
      shouldFocusTerminalInputOnPointer({
        pointerType: "mouse",
        touchDevice: false,
        inButton: false,
        inInputRow: false,
      }),
    ).toBe(true);
    expect(
      shouldFocusTerminalInputOnPointer({
        pointerType: "mouse",
        touchDevice: true,
        inButton: false,
        inInputRow: false,
      }),
    ).toBe(true);
    expect(
      shouldFocusTerminalInputOnPointer({
        pointerType: undefined,
        touchDevice: false,
        inButton: false,
        inInputRow: false,
      }),
    ).toBe(true);
    expect(
      shouldFocusTerminalInputOnPointer({
        pointerType: "mouse",
        touchDevice: false,
        inButton: true,
        inInputRow: false,
      }),
    ).toBe(false);
  });
});

describe("T-462 BUG-462-02 触屏不自动聚焦终端输入框", () => {
  it("触屏设备激活/模式变化不自动聚焦；桌面端保持自动聚焦", () => {
    expect(shouldAutoFocusTerminalOnStateChange(true)).toBe(false);
    expect(shouldAutoFocusTerminalOnStateChange(false)).toBe(true);
  });

  it("SSR/无 window 环境渲染安全（判定按桌面默认值，不抛错）", () => {
    expect(typeof window).toBe("undefined");
    expect(shouldAutoFocusTerminalOnStateChange(false)).toBe(true);
    const html = renderToStaticMarkup(createElement(Terminal, props));
    expect(html).toContain("xp-terminal");
    expect(html).toContain("终端输入");
  });
});
