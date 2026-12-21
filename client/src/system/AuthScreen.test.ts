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
    confirmPasswordReset: vi.fn().mockResolvedValue({ ok: false }),
  };
  const select = (selector: (s: typeof state) => unknown): unknown => selector(state);
  return { state, useGameStore: select };
});

vi.mock("../state/gameStore", () => ({
  useGameStore: storeMock.useGameStore,
}));

import { ApiError } from "../api/client";
import { AUTH_RULES_TEXT } from "../lib/auth";
import {
  AuthScreen,
  ForgotPasswordPanel,
  PASSWORD_RESET_COOLDOWN_SECONDS,
  PASSWORD_RESET_GENERIC_NOTICE,
  beginPasswordResetConfirm,
  beginPasswordResetSend,
  confirmPasswordResetFlow,
  createInitialPasswordResetState,
  executePasswordResetConfirm,
  executePasswordResetSend,
  isPasswordResetLocked,
  sendPasswordResetCode,
  tickPasswordResetCooldown,
  updatePasswordResetField,
  type PasswordResetFlowState,
} from "./AuthScreen";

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

describe("T-459 §23.3 注册选填邮箱与忘记密码", () => {
  it("注册页（默认）：渲染选填邮箱输入（type=email / inputMode=email / autoComplete=email / placeholder 说明选填），且保留确认密码与注册按钮", () => {
    installStorage({ [AUTH_REMINDER_STORAGE_KEY]: "1" });
    const html = renderAuth();
    expect(html).toContain("邮箱（用于找回密码）");
    expect(html).toContain('id="xp-auth-email"');
    expect(html).toContain('type="email"');
    expect(html).toContain('inputMode="email"');
    expect(html).toContain('autoComplete="email"');
    expect(html).toMatch(/placeholder="选填[^"]*"/);
    expect(html).toContain("不填写不影响注册");
    expect(html).toContain("注册并开始");
    expect(html).toContain("确认密码");
  });

  it("登录页签：提供【忘记密码？】入口，且不显示注册邮箱输入", () => {
    installStorage({ [AUTH_REMINDER_STORAGE_KEY]: "1" });
    const html = renderToStaticMarkup(createElement(AuthScreen, { initialTab: "login" }));
    expect(html).toContain("登录账号 - DEV-LIN 工作站");
    expect(html).toContain(">忘记密码？<");
    expect(html).not.toContain('id="xp-auth-email"');
  });

  it("忘记密码视图（Step 1）：渲染用户名 + 绑定邮箱 + 发送验证码 + 返回登录，隐藏注册/登录页签", () => {
    installStorage({ [AUTH_REMINDER_STORAGE_KEY]: "1" });
    const html = renderToStaticMarkup(createElement(AuthScreen, { initialView: "forgot" }));
    expect(html).toContain("找回密码 - DEV-LIN 工作站");
    expect(html).toContain('id="xp-reset-username"');
    expect(html).toContain('id="xp-reset-email"');
    expect(html).toContain("发送验证码");
    expect(html).toContain(">返回登录<");
    expect(html).not.toContain('id="xp-auth-tab-register"');
    expect(html).not.toContain('id="xp-auth-tab-login"');
    // 提示未绑定邮箱的旧账号先去【账号与邮箱】绑定
    expect(html).toContain("账号与邮箱");
  });

  it("忘记密码 Step 2（SSR）：6 位数字验证码/新密码/确认新密码/重置密码并登录/重发倒计时/返回登录", () => {
    const state: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      step: 2,
      username: "Alice",
      email: "secret@example.com",
      notice: PASSWORD_RESET_GENERIC_NOTICE,
      cooldown: 42,
    };
    let saved = 0;
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => null,
        setItem: () => {
          saved += 1;
        },
        removeItem: () => undefined,
      },
    });
    const html = renderToStaticMarkup(
      createElement(ForgotPasswordPanel, {
        state,
        onFieldChange: () => undefined,
        onSendCode: () => undefined,
        onConfirm: () => undefined,
        onBack: () => undefined,
      }),
    );
    expect(html).toContain(PASSWORD_RESET_GENERIC_NOTICE);
    expect(html).toContain('id="xp-reset-code"');
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('maxLength="6"');
    expect(html).toContain('id="xp-reset-new-password"');
    expect(html).toContain('id="xp-reset-confirm-password"');
    expect(html).toContain("重置密码并登录");
    expect(html).toContain("重新发送验证码（42 秒）");
    expect(html).toMatch(/重新发送验证码（42 秒）<\/button>/);
    expect(html).toContain("42 秒后可重新发送验证码");
    expect(html).toContain(">返回登录<");
    // 不在界面回显邮箱；渲染不写本地存储
    expect(html).not.toContain("secret@example.com");
    expect(saved).toBe(0);
  });

  it("发送验证码成功：校验并 trim 输入、显示通用提示、进入 Step 2 并开始 60 秒冷却", async () => {
    const state: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      username: "  Alice  ",
      email: "  alice@example.com  ",
    };
    const requestPasswordReset = vi.fn().mockResolvedValue({
      ok: true,
      message: PASSWORD_RESET_GENERIC_NOTICE,
    });
    const outcome = await sendPasswordResetCode(state, { requestPasswordReset });
    expect(requestPasswordReset).toHaveBeenCalledWith("Alice", "alice@example.com");
    expect(outcome.sent).toBe(true);
    expect(outcome.state.step).toBe(2);
    expect(outcome.state.cooldown).toBe(PASSWORD_RESET_COOLDOWN_SECONDS);
    expect(outcome.state.notice).toBe(PASSWORD_RESET_GENERIC_NOTICE);
    expect(outcome.state.error).toBeNull();
    expect(outcome.state.busy).toBe(false);
  });

  it("发送验证码前客户端校验：用户名/邮箱格式非法时不调接口并提示", async () => {
    const requestPasswordReset = vi.fn();
    const badEmail = await sendPasswordResetCode(
      { ...createInitialPasswordResetState(), username: "Alice", email: "not-an-email" },
      { requestPasswordReset },
    );
    expect(requestPasswordReset).not.toHaveBeenCalled();
    expect(badEmail.sent).toBe(false);
    expect(badEmail.state.error).toBe(AUTH_RULES_TEXT.email);
    expect(badEmail.state.step).toBe(1);

    const badUser = await sendPasswordResetCode(
      { ...createInitialPasswordResetState(), username: "a", email: "alice@example.com" },
      { requestPasswordReset },
    );
    expect(requestPasswordReset).not.toHaveBeenCalled();
    expect(badUser.state.error).toBe(AUTH_RULES_TEXT.username);
  });

  it("发送验证码错误映射：503/502/429/400 中文文案，停留 Step 1，不泄露账号是否存在", async () => {
    const base: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      username: "Alice",
      email: "alice@example.com",
    };
    const cases: Array<[ApiError, string]> = [
      [new ApiError("邮件服务尚未配置", 503, "MAIL_NOT_CONFIGURED"), "邮件服务未配置，暂时无法通过邮箱找回密码"],
      [new ApiError("邮件发送失败", 502, "MAIL_SEND_FAILED"), "验证码发送失败，请稍后再试"],
      [new ApiError("请求过于频繁", 429, "RATE_LIMITED"), "请求过于频繁，请稍后再试"],
      [new ApiError("邮箱格式不正确", 400, "INVALID_EMAIL"), "邮箱格式不正确"],
      [new ApiError("请求参数错误", 400, "INVALID_REQUEST"), "请求内容有误，请检查后重试"],
      [new ApiError("offline", 0, "NETWORK_ERROR"), "无法连接服务器，请检查网络后重试"],
    ];
    for (const [error, expected] of cases) {
      const deps = { requestPasswordReset: vi.fn().mockRejectedValue(error) };
      const outcome = await sendPasswordResetCode(base, deps);
      expect(outcome.sent).toBe(false);
      expect(outcome.state.error).toBe(expected);
      expect(outcome.state.step).toBe(1);
      expect(outcome.state.busy).toBe(false);
      expect(outcome.state.cooldown).toBe(0);
    }
  });

  it("冷却倒计时：每秒减 1 至 0；冷却中/发送中再次发送被忽略（不调接口）", async () => {
    let state: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      step: 2,
      username: "Alice",
      email: "alice@example.com",
      cooldown: 2,
      notice: PASSWORD_RESET_GENERIC_NOTICE,
    };
    const requestPasswordReset = vi.fn().mockResolvedValue({ ok: true, message: PASSWORD_RESET_GENERIC_NOTICE });
    const blocked = await sendPasswordResetCode(state, { requestPasswordReset });
    expect(requestPasswordReset).not.toHaveBeenCalled();
    expect(blocked.sent).toBe(false);

    state = tickPasswordResetCooldown(state);
    expect(state.cooldown).toBe(1);
    state = tickPasswordResetCooldown(state);
    expect(state.cooldown).toBe(0);
    expect(tickPasswordResetCooldown(state)).toBe(state);

    // 冷却结束后可重新发送（Step 2 使用相同用户名+邮箱）
    const resent = await sendPasswordResetCode(state, { requestPasswordReset });
    expect(requestPasswordReset).toHaveBeenCalledWith("Alice", "alice@example.com");
    expect(resent.sent).toBe(true);
    expect(resent.state.step).toBe(2);
    expect(resent.state.cooldown).toBe(PASSWORD_RESET_COOLDOWN_SECONDS);
  });

  it("Step 2 重新发送失败（429）：停留 Step 2 并提示，保留用户名便于重试", async () => {
    const state: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      step: 2,
      username: "Alice",
      email: "alice@example.com",
      notice: PASSWORD_RESET_GENERIC_NOTICE,
      cooldown: 0,
    };
    const outcome = await sendPasswordResetCode(state, {
      requestPasswordReset: vi.fn().mockRejectedValue(new ApiError("频繁", 429, "RATE_LIMITED")),
    });
    expect(outcome.sent).toBe(false);
    expect(outcome.state.step).toBe(2);
    expect(outcome.state.username).toBe("Alice");
    expect(outcome.state.error).toBe("请求过于频繁，请稍后再试");
    expect(outcome.state.notice).toBeNull();
  });

  it("确认重置前校验：验证码非 6 位数字 / 密码规则 / 两次不一致均不调用 store", async () => {
    const confirmPasswordReset = vi.fn();
    const base: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      step: 2,
      username: "Alice",
      email: "alice@example.com",
    };
    const badCode = await confirmPasswordResetFlow(
      { ...base, code: "12345", newPassword: "newpass1", confirmPassword: "newpass1" },
      { confirmPasswordReset },
    );
    expect(confirmPasswordReset).not.toHaveBeenCalled();
    expect(badCode.result.ok).toBe(false);
    expect(badCode.state.error).toBe(AUTH_RULES_TEXT.resetCode);

    const badPassword = await confirmPasswordResetFlow(
      { ...base, code: "123456", newPassword: "123", confirmPassword: "123" },
      { confirmPasswordReset },
    );
    expect(confirmPasswordReset).not.toHaveBeenCalled();
    expect(badPassword.state.error).toBe(AUTH_RULES_TEXT.password);

    const mismatch = await confirmPasswordResetFlow(
      { ...base, code: "123456", newPassword: "newpass1", confirmPassword: "newpass2" },
      { confirmPasswordReset },
    );
    expect(confirmPasswordReset).not.toHaveBeenCalled();
    expect(mismatch.state.error).toBe(AUTH_RULES_TEXT.passwordMismatch);
  });

  it("确认重置成功：调用 store.confirmPasswordReset（trim 用户名）并清空表单内存（邮箱/验证码/新密码）", async () => {
    const setItem = vi.fn();
    vi.stubGlobal("window", { localStorage: { getItem: () => null, setItem, removeItem: () => undefined } });
    const confirmPasswordReset = vi.fn().mockResolvedValue({ ok: true });
    const state: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      step: 2,
      username: "  Alice  ",
      email: "alice@example.com",
      code: "123456",
      newPassword: "newpass1",
      confirmPassword: "newpass1",
      notice: PASSWORD_RESET_GENERIC_NOTICE,
      cooldown: 30,
    };
    const outcome = await confirmPasswordResetFlow(state, { confirmPasswordReset });
    expect(confirmPasswordReset).toHaveBeenCalledWith("Alice", "123456", "newpass1");
    expect(outcome.result).toEqual({ ok: true });
    expect(outcome.state).toEqual(createInitialPasswordResetState());
    expect(JSON.stringify(outcome.state)).not.toContain("alice@example.com");
    expect(JSON.stringify(outcome.state)).not.toContain("123456");
    expect(JSON.stringify(outcome.state)).not.toContain("newpass1");
    expect(setItem).not.toHaveBeenCalled();
  });

  it("确认重置失败 INVALID_CODE：提示“验证码错误或已过期”，不清空用户名/邮箱，可重试", async () => {
    const confirmPasswordReset = vi.fn().mockResolvedValue({ ok: false, error: "验证码错误或已过期" });
    const state: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      step: 2,
      username: "Alice",
      email: "alice@example.com",
      code: "000000",
      newPassword: "newpass1",
      confirmPassword: "newpass1",
      notice: PASSWORD_RESET_GENERIC_NOTICE,
      cooldown: 15,
    };
    const outcome = await confirmPasswordResetFlow(state, { confirmPasswordReset });
    expect(outcome.result).toEqual({ ok: false, error: "验证码错误或已过期" });
    expect(outcome.state.error).toBe("验证码错误或已过期");
    expect(outcome.state.username).toBe("Alice");
    expect(outcome.state.email).toBe("alice@example.com");
    expect(outcome.state.step).toBe(2);
    expect(outcome.state.busy).toBe(false);
  });

  it("确认重置：store 抛异常时兜底提示，不泄露内容", async () => {
    const confirmPasswordReset = vi.fn().mockRejectedValue(new Error("boom"));
    const state: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      step: 2,
      username: "Alice",
      email: "alice@example.com",
      code: "123456",
      newPassword: "newpass1",
      confirmPassword: "newpass1",
    };
    const outcome = await confirmPasswordResetFlow(state, { confirmPasswordReset });
    expect(outcome.result.ok).toBe(false);
    expect(outcome.state.error).toBe("操作失败，请稍后重试");
  });

  it("字段更新清除错误；隐私：流程函数不写 localStorage/sessionStorage，不打印 console", async () => {
    const state = updatePasswordResetField(
      { ...createInitialPasswordResetState(), error: "旧错误" },
      "email",
      "alice@example.com",
    );
    expect(state.error).toBeNull();
    expect(state.email).toBe("alice@example.com");

    const setItem = vi.fn();
    const sessionSetItem = vi.fn();
    vi.stubGlobal("window", {
      localStorage: { getItem: () => null, setItem, removeItem: () => undefined },
      sessionStorage: { getItem: () => null, setItem: sessionSetItem, removeItem: () => undefined },
    });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const confirmPasswordReset = vi.fn().mockResolvedValue({ ok: true });
      await confirmPasswordResetFlow(
        {
          ...createInitialPasswordResetState(),
          step: 2,
          username: "Alice",
          email: "alice@example.com",
          code: "123456",
          newPassword: "newpass1",
          confirmPassword: "newpass1",
        },
        { confirmPasswordReset },
      );
      expect(setItem).not.toHaveBeenCalled();
      expect(sessionSetItem).not.toHaveBeenCalled();
      expect(logSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});

describe("BUG-460-01 忘记密码 busy 同步生效（防连点/返回被拦/卸载不回写）", () => {
  it("发送验证码：调用前同步进入 busy，连点只发一次请求，完成后恢复 busy=false 进入 Step 2", async () => {
    let resolveRequest!: (value: { ok: boolean; message?: string }) => void;
    const requestPasswordReset = vi.fn(
      () =>
        new Promise<{ ok: boolean; message?: string }>((resolve) => {
          resolveRequest = resolve;
        }),
    );
    const base: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      username: "Alice",
      email: "alice@example.com",
      error: "旧错误",
    };
    let current = base;
    const applied: PasswordResetFlowState[] = [];
    const controller = {
      apply: (next: PasswordResetFlowState) => {
        current = next;
        applied.push(next);
      },
      isMounted: () => true,
    };

    const first = executePasswordResetSend(base, { requestPasswordReset }, controller);
    expect(applied).toHaveLength(1);
    expect(current.busy).toBe(true);
    expect(current.error).toBeNull();
    // 返回登录/再次提交/修改字段在此状态下被拦截
    expect(isPasswordResetLocked(current)).toBe(true);

    const duplicate = await executePasswordResetSend(current, { requestPasswordReset }, controller);
    expect(duplicate.sent).toBe(false);
    expect(requestPasswordReset).toHaveBeenCalledTimes(1);

    resolveRequest({ ok: true, message: PASSWORD_RESET_GENERIC_NOTICE });
    const outcome = await first;
    expect(outcome.sent).toBe(true);
    expect(current.busy).toBe(false);
    expect(isPasswordResetLocked(current)).toBe(false);
    expect(current.step).toBe(2);
    expect(current.cooldown).toBe(PASSWORD_RESET_COOLDOWN_SECONDS);
    expect(current.notice).toBe(PASSWORD_RESET_GENERIC_NOTICE);
  });

  it("发送验证码失败：busy 恢复 false 并应用错误提示", async () => {
    const requestPasswordReset = vi.fn().mockRejectedValue(new ApiError("频繁", 429, "RATE_LIMITED"));
    const base: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      username: "Alice",
      email: "alice@example.com",
    };
    let current = base;
    const outcome = await executePasswordResetSend(
      base,
      { requestPasswordReset },
      {
        apply: (next) => {
          current = next;
        },
        isMounted: () => true,
      },
    );
    expect(outcome.sent).toBe(false);
    expect(current.busy).toBe(false);
    expect(current.step).toBe(1);
    expect(current.error).toBe("请求过于频繁，请稍后再试");
  });

  it("确认重置：调用前同步进入 busy，重复提交只调一次 store；卸载后不再回写", async () => {
    let resolveConfirm!: (value: { ok: boolean }) => void;
    const confirmPasswordReset = vi.fn(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveConfirm = resolve;
        }),
    );
    const base: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      step: 2,
      username: "Alice",
      email: "alice@example.com",
      code: "123456",
      newPassword: "newpass1",
      confirmPassword: "newpass1",
    };
    let current = base;
    const applied: PasswordResetFlowState[] = [];
    let mounted = true;
    const controller = {
      apply: (next: PasswordResetFlowState) => {
        current = next;
        applied.push(next);
      },
      isMounted: () => mounted,
    };

    const first = executePasswordResetConfirm(base, { confirmPasswordReset }, controller);
    expect(current.busy).toBe(true);
    expect(applied).toHaveLength(1);
    expect(isPasswordResetLocked(current)).toBe(true);

    const duplicate = await executePasswordResetConfirm(current, { confirmPasswordReset }, controller);
    expect(duplicate.result.ok).toBe(false);
    expect(confirmPasswordReset).toHaveBeenCalledTimes(1);

    mounted = false;
    resolveConfirm({ ok: true });
    await first;
    // 卸载后不再回写（不把 busy 回退为 false / 清空表单）
    expect(applied).toHaveLength(1);
    expect(current.busy).toBe(true);
  });

  it("确认重置失败恢复 busy=false；begin 在 busy/冷却中返回原状态", async () => {
    const busyState: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      step: 2,
      username: "Alice",
      email: "alice@example.com",
      code: "123456",
      newPassword: "newpass1",
      confirmPassword: "newpass1",
      busy: true,
      error: "旧错误",
    };
    expect(beginPasswordResetSend(busyState)).toBe(busyState);
    expect(beginPasswordResetConfirm(busyState)).toBe(busyState);
    const cooling: PasswordResetFlowState = {
      ...createInitialPasswordResetState(),
      username: "Alice",
      email: "alice@example.com",
      cooldown: 10,
    };
    expect(beginPasswordResetSend(cooling)).toBe(cooling);

    const confirmPasswordReset = vi.fn().mockResolvedValue({ ok: false, error: "验证码错误或已过期" });
    const base: PasswordResetFlowState = { ...busyState, busy: false, error: null };
    let current = base;
    await executePasswordResetConfirm(
      base,
      { confirmPasswordReset },
      {
        apply: (next) => {
          current = next;
        },
        isMounted: () => true,
      },
    );
    expect(current.busy).toBe(false);
    expect(current.error).toBe("验证码错误或已过期");
  });

  it("SSR：busy 时展示进行中文案，发送/重置/重发/返回登录与输入框禁用", () => {
    const step1 = renderToStaticMarkup(
      createElement(ForgotPasswordPanel, {
        state: {
          ...createInitialPasswordResetState(),
          username: "Alice",
          email: "alice@example.com",
          busy: true,
        },
        onFieldChange: () => undefined,
        onSendCode: () => undefined,
        onConfirm: () => undefined,
        onBack: () => undefined,
      }),
    );
    expect(step1).toContain("发送中…");
    expect(step1).toMatch(/id="xp-reset-username"[^>]*disabled/);
    expect(step1).toMatch(/id="xp-reset-email"[^>]*disabled/);
    expect(step1).toMatch(/xp-auth-submit[^>]*disabled/);
    expect(step1).toMatch(/xp-auth-back[^>]*disabled/);

    const step2 = renderToStaticMarkup(
      createElement(ForgotPasswordPanel, {
        state: {
          ...createInitialPasswordResetState(),
          step: 2,
          username: "Alice",
          email: "alice@example.com",
          code: "123456",
          newPassword: "newpass1",
          confirmPassword: "newpass1",
          busy: true,
        },
        onFieldChange: () => undefined,
        onSendCode: () => undefined,
        onConfirm: () => undefined,
        onBack: () => undefined,
      }),
    );
    expect(step2).toContain("正在重置…");
    expect(step2).toContain("发送中…");
    expect(step2).toMatch(/id="xp-reset-code"[^>]*disabled/);
    expect(step2).toMatch(/id="xp-reset-new-password"[^>]*disabled/);
    expect(step2).toMatch(/id="xp-reset-confirm-password"[^>]*disabled/);
    expect(step2).toMatch(/xp-auth-submit[^>]*disabled/);
    expect(step2).toMatch(/<button type="button" class="xp-btn" disabled="">发送中…<\/button>/);
    expect(step2).toMatch(/xp-auth-back[^>]*disabled/);
  });
});
