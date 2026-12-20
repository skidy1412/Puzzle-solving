import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_REMINDER_STORAGE_KEY,
  hasSeenAuthReminder,
  markAuthReminderSeen,
  resetAuthReminderSession,
  resolveAuthReminderChoice,
  shouldShowAuthReminder,
} from "./authReminder";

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

beforeEach(() => {
  resetAuthReminderSession();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetAuthReminderSession();
});

describe("authReminder（启动首屏注册提醒，§20）", () => {
  it("标记键为 xp-auth-reminder-seen，未写过时视为未看过", () => {
    expect(AUTH_REMINDER_STORAGE_KEY).toBe("xp-auth-reminder-seen");
    const map = installStorage();
    expect(hasSeenAuthReminder()).toBe(false);
    expect(map.size).toBe(0);
  });

  it("关闭提醒只写入布尔标记 \"1\"，不写入账号/密码等任何其他数据", () => {
    const map = installStorage();
    markAuthReminderSeen();
    expect(map.size).toBe(1);
    expect(map.get(AUTH_REMINDER_STORAGE_KEY)).toBe("1");
    expect(hasSeenAuthReminder()).toBe(true);
  });

  it("已写过标记（跨刷新场景）直接视为看过，无需内存标记", () => {
    installStorage({ [AUTH_REMINDER_STORAGE_KEY]: "1" });
    expect(hasSeenAuthReminder()).toBe(true);
  });

  it("仅 phase === auth 且未看过时显示；其他阶段一律不显示", () => {
    expect(shouldShowAuthReminder("auth", false)).toBe(true);
    expect(shouldShowAuthReminder("auth", true)).toBe(false);
    for (const phase of ["loading", "error", "boot", "login", "desktop", ""]) {
      expect(shouldShowAuthReminder(phase, false)).toBe(false);
      expect(shouldShowAuthReminder(phase, true)).toBe(false);
    }
  });

  it("【去注册】→ 关闭提醒并处于注册页签；【已有账号，去登录】→ 关闭提醒并切到登录页签", () => {
    expect(resolveAuthReminderChoice("register")).toEqual({ tab: "register", close: true });
    expect(resolveAuthReminderChoice("login")).toEqual({ tab: "login", close: true });
  });

  it("无 window / localStorage 时降级为内存标记，不抛错且本次会话只弹一次", () => {
    vi.stubGlobal("window", undefined);
    expect(hasSeenAuthReminder()).toBe(false);
    expect(() => markAuthReminderSeen()).not.toThrow();
    expect(hasSeenAuthReminder()).toBe(true);

    // 即使之后 localStorage 恢复可用，本会话内存标记仍生效
    installStorage();
    expect(hasSeenAuthReminder()).toBe(true);
  });

  it("localStorage 读写抛错（隐私模式/异常）时安全降级为内存标记", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("SecurityError");
        },
        setItem: () => {
          throw new Error("QuotaExceededError");
        },
      },
    });
    expect(hasSeenAuthReminder()).toBe(false);
    expect(() => markAuthReminderSeen()).not.toThrow();
    expect(hasSeenAuthReminder()).toBe(true);
  });

  it("访问 window.localStorage 本身抛错时也不阻断", () => {
    vi.stubGlobal("window", {
      get localStorage(): Storage {
        throw new Error("SecurityError");
      },
    });
    expect(hasSeenAuthReminder()).toBe(false);
    expect(() => markAuthReminderSeen()).not.toThrow();
    expect(hasSeenAuthReminder()).toBe(true);
  });

  it("resetAuthReminderSession 仅重置内存降级标记，不影响 localStorage 标记", () => {
    const map = installStorage();
    markAuthReminderSeen();
    resetAuthReminderSession();
    expect(hasSeenAuthReminder()).toBe(true);
    expect(map.get(AUTH_REMINDER_STORAGE_KEY)).toBe("1");
  });
});
