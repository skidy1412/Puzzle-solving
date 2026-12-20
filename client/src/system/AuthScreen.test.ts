import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_REMINDER_STORAGE_KEY,
  hasSeenAuthReminder,
  markAuthReminderSeen,
  resetAuthReminderSession,
  resolveAuthReminderChoice,
} from "../lib/authReminder";

const storeMock = vi.hoisted(() => {
  const state = {
    registerAccount: vi.fn().mockResolvedValue({ ok: false }),
    loginAccount: vi.fn().mockResolvedValue({ ok: false }),
  };
  const select = (selector: (s: typeof state) => unknown): unknown => selector(state);
  return { state, useGameStore: select };
});

vi.mock("../state/gameStore", () => ({
  useGameStore: storeMock.useGameStore,
}));

import { AuthScreen } from "./AuthScreen";

function installStorage(initial: Record<string, string> = {}): Map<string, string> {
  const map = new Map<string, string>(Object.entries(initial));
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
    },
  });
  return map;
}

function renderAuth(): string {
  return renderToStaticMarkup(createElement(AuthScreen));
}

/** 截取提醒弹窗自身的 HTML 片段，便于断言弹窗内容不混入底层登录页。 */
function extractReminder(html: string): string {
  const start = html.indexOf("xp-auth-reminder-backdrop");
  if (start < 0) return "";
  return html.slice(start);
}

beforeEach(() => {
  resetAuthReminderSession();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetAuthReminderSession();
});

describe("AuthScreen 启动首屏注册提醒（T-444 / §20）", () => {
  it("首次进入（无本地标记）：在注册/登录页之上显示提醒弹窗，SSR 不报错", () => {
    installStorage();
    const html = renderAuth();
    const reminder = extractReminder(html);
    expect(reminder).not.toBe("");

    // 复古系统提示弹窗 + 无障碍角色
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("首次游玩提醒");
    expect(html).toContain("首次游玩请先注册账号");
    expect(reminder).toContain("云端");
    expect(reminder).toContain("章节结算");
    expect(reminder).toContain("排行榜");
    expect(reminder).toContain("已有账号可直接登录");

    // 两个按钮：主按钮【去注册】在次按钮之前
    const registerIndex = reminder.indexOf(">去注册<");
    const loginIndex = reminder.indexOf(">已有账号，去登录<");
    expect(registerIndex).toBeGreaterThan(-1);
    expect(loginIndex).toBeGreaterThan(registerIndex);

    // 不提供匿名/跳过入口
    expect(reminder).not.toMatch(/跳过|匿名|稍后|暂不/);

    // 弹窗打开时底层注册/登录窗口对辅助技术隐藏
    expect(html).toContain('<div class="xp-login-window xp-auth-window xp-raised" aria-hidden="true">');
  });

  it("已看过提醒（localStorage 标记存在）：不再显示弹窗，直接显示注册/登录页", () => {
    installStorage({ [AUTH_REMINDER_STORAGE_KEY]: "1" });
    const html = renderAuth();
    expect(html).toContain("xp-auth-screen");
    expect(html).toContain("注册账号 - DEV-LIN 工作站");
    expect(html).not.toContain("xp-auth-reminder");
    expect(html).not.toContain('role="alertdialog"');
    expect(html).toContain('<div class="xp-login-window xp-auth-window xp-raised">');
  });

  it("localStorage 不可用（访问/读取抛错）：降级仍显示提醒且不报错；关闭后内存标记生效不再弹", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new Error("SecurityError");
      },
    });
    expect(() => renderAuth()).not.toThrow();
    const first = renderAuth();
    expect(first).toContain("xp-auth-reminder");
    expect(first).toContain("首次游玩请先注册账号");

    // 关闭提醒（标记写入失败时降级为内存标记）
    expect(() => markAuthReminderSeen()).not.toThrow();
    expect(hasSeenAuthReminder()).toBe(true);
    const second = renderAuth();
    expect(second).not.toContain("xp-auth-reminder");
    expect(second).toContain("xp-auth-screen");
  });

  it("SSR（无 window）：不报错并显示提醒", () => {
    // node 测试环境默认无 window
    const html = renderAuth();
    expect(html).toContain("xp-auth-reminder");
    expect(html).toContain('role="alertdialog"');
  });

  it("点击【去注册】/【已有账号，去登录】的关闭与页签去向；关闭写标记后刷新不再弹", () => {
    const map = installStorage();

    // 【去注册】：关闭提醒，确保处于注册页签
    const toRegister = resolveAuthReminderChoice("register");
    expect(toRegister).toEqual({ tab: "register", close: true });
    markAuthReminderSeen();
    expect(map.get(AUTH_REMINDER_STORAGE_KEY)).toBe("1");
    expect(renderAuth()).not.toContain("xp-auth-reminder");

    // 模拟“刷新”：清空内存降级标记，仍凭 localStorage 标记不再弹
    resetAuthReminderSession();
    expect(renderAuth()).not.toContain("xp-auth-reminder");

    // 【已有账号，去登录】：关闭提醒并切到登录页签
    const toLogin = resolveAuthReminderChoice("login");
    expect(toLogin).toEqual({ tab: "login", close: true });
  });
});
