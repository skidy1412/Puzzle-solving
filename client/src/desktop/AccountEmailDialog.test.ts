import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({
  getAccountEmail: vi.fn(),
  updateAccountEmail: vi.fn(),
}));

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    getAccountEmail: apiMock.getAccountEmail,
    updateAccountEmail: apiMock.updateAccountEmail,
  };
});

vi.mock("../state/gameStore", () => ({
  useGameStore: (selector: (s: { player: null }) => unknown) => selector({ player: null }),
}));

import { ApiError } from "../api/client";
import {
  AccountEmailDialogContent,
  loadAccountEmail,
  requestOpenAccountEmailDialog,
  saveAccountEmail,
  subscribeAccountEmailDialogOpen,
  type AccountEmailDialogContentProps,
} from "./AccountEmailDialog";

beforeEach(() => {
  apiMock.getAccountEmail.mockReset();
  apiMock.updateAccountEmail.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function baseContentProps(overrides: Partial<AccountEmailDialogContentProps> = {}): AccountEmailDialogContentProps {
  return {
    username: "Alice",
    email: null,
    loading: false,
    loadError: null,
    input: "",
    busy: false,
    error: null,
    success: null,
    onInputChange: () => undefined,
    onSubmit: () => undefined,
    onClose: () => undefined,
    ...overrides,
  };
}

describe("T-459 §23.3 账号与邮箱弹窗：数据读取/保存逻辑", () => {
  it("loadAccountEmail：成功读取用户名与邮箱（含 null 未绑定）", async () => {
    apiMock.getAccountEmail.mockResolvedValueOnce({ username: "Alice", email: "alice@example.com" });
    await expect(loadAccountEmail("p1", "tok-1")).resolves.toEqual({
      ok: true,
      username: "Alice",
      email: "alice@example.com",
    });
    expect(apiMock.getAccountEmail).toHaveBeenCalledWith("p1", "tok-1");

    apiMock.getAccountEmail.mockResolvedValueOnce({ username: "Alice", email: null });
    await expect(loadAccountEmail("p1", "tok-1")).resolves.toEqual({
      ok: true,
      username: "Alice",
      email: null,
    });
  });

  it("loadAccountEmail：缺少凭证/401/404/网络错误映射中文文案", async () => {
    await expect(loadAccountEmail("", "tok")).resolves.toEqual({
      ok: false,
      error: "登录状态已失效，请重新登录",
    });
    expect(apiMock.getAccountEmail).not.toHaveBeenCalled();

    apiMock.getAccountEmail.mockRejectedValueOnce(new ApiError("身份凭证无效", 401, "UNAUTHORIZED"));
    await expect(loadAccountEmail("p1", "bad")).resolves.toEqual({
      ok: false,
      error: "登录状态已失效，请重新登录",
    });

    apiMock.getAccountEmail.mockRejectedValueOnce(new ApiError("账号不存在", 404, "ACCOUNT_NOT_FOUND"));
    await expect(loadAccountEmail("anon", "tok")).resolves.toEqual({
      ok: false,
      error: "账号不存在",
    });

    apiMock.getAccountEmail.mockRejectedValueOnce(new ApiError("offline", 0, "NETWORK_ERROR"));
    await expect(loadAccountEmail("p1", "tok")).resolves.toEqual({
      ok: false,
      error: "无法连接服务器，请检查网络后重试",
    });
  });

  it("saveAccountEmail：客户端先校验邮箱格式，非法时不调接口", async () => {
    const result = await saveAccountEmail("p1", "tok", "bad-email", null);
    expect(result).toEqual({ ok: false, error: "邮箱格式不正确" });
    expect(apiMock.updateAccountEmail).not.toHaveBeenCalled();

    const empty = await saveAccountEmail("p1", "tok", "   ", null);
    expect(empty).toEqual({ ok: false, error: "邮箱格式不正确" });
    expect(apiMock.updateAccountEmail).not.toHaveBeenCalled();
  });

  it("saveAccountEmail：成功调用 PUT（trim 后邮箱），区分首次绑定与修改文案", async () => {
    apiMock.updateAccountEmail.mockResolvedValueOnce({ ok: true, email: "alice@example.com" });
    const bound = await saveAccountEmail("p1", "tok", "  alice@example.com  ", null);
    expect(apiMock.updateAccountEmail).toHaveBeenCalledWith("p1", "tok", "alice@example.com");
    expect(bound).toEqual({ ok: true, email: "alice@example.com", notice: "邮箱已绑定" });

    apiMock.updateAccountEmail.mockResolvedValueOnce({ ok: true, email: "new@example.com" });
    const updated = await saveAccountEmail("p1", "tok", "new@example.com", "alice@example.com");
    expect(updated).toEqual({ ok: true, email: "new@example.com", notice: "邮箱已修改" });
  });

  it("saveAccountEmail：后端错误映射（INVALID_EMAIL / 429 / 401 / 网络）", async () => {
    apiMock.updateAccountEmail.mockRejectedValueOnce(new ApiError("邮箱格式不正确", 400, "INVALID_EMAIL"));
    await expect(saveAccountEmail("p1", "tok", "alice@example.com", null)).resolves.toEqual({
      ok: false,
      error: "邮箱格式不正确",
    });

    apiMock.updateAccountEmail.mockRejectedValueOnce(new ApiError("频繁", 429, "RATE_LIMITED"));
    await expect(saveAccountEmail("p1", "tok", "alice@example.com", null)).resolves.toEqual({
      ok: false,
      error: "请求过于频繁，请稍后再试",
    });

    apiMock.updateAccountEmail.mockRejectedValueOnce(new ApiError("身份凭证无效", 401, "UNAUTHORIZED"));
    await expect(saveAccountEmail("p1", "tok", "alice@example.com", null)).resolves.toEqual({
      ok: false,
      error: "登录状态已失效，请重新登录",
    });

    apiMock.updateAccountEmail.mockRejectedValueOnce(new ApiError("offline", 0, "NETWORK_ERROR"));
    await expect(saveAccountEmail("p1", "tok", "alice@example.com", null)).resolves.toEqual({
      ok: false,
      error: "无法连接服务器，请检查网络后重试",
    });
  });

  it("隐私：加载/保存逻辑不写本地存储、不打印 console", async () => {
    const setItem = vi.fn();
    vi.stubGlobal("window", {
      localStorage: { getItem: () => null, setItem, removeItem: () => undefined },
      sessionStorage: { getItem: () => null, setItem, removeItem: () => undefined },
    });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      apiMock.updateAccountEmail.mockResolvedValueOnce({ ok: true, email: "alice@example.com" });
      await saveAccountEmail("p1", "tok", "alice@example.com", null);
      expect(setItem).not.toHaveBeenCalled();
      expect(logSpy).not.toHaveBeenCalled();
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      errorSpy.mockRestore();
    }
  });
});

describe("T-459 §23.3 账号与邮箱弹窗：SSR 渲染", () => {
  it("未绑定邮箱：显示用户名、未绑定、绑定说明与【绑定邮箱】按钮；不显示密码字段", () => {
    const html = renderToStaticMarkup(
      createElement(AccountEmailDialogContent, baseContentProps({ email: null })),
    );
    expect(html).toContain("Alice");
    expect(html).toContain("当前绑定邮箱");
    expect(html).toContain("未绑定");
    expect(html).toContain("绑定邮箱后可通过邮箱验证找回密码");
    expect(html).toContain("当前未绑定邮箱，绑定后可通过邮箱验证找回密码");
    expect(html).toContain('id="xp-account-email-input"');
    expect(html).toContain('type="email"');
    expect(html).toContain('inputMode="email"');
    expect(html).toContain('autoComplete="email"');
    expect(html).toContain(">绑定邮箱</button>");
    expect(html).toContain(">关闭</button>");
    expect(html).not.toContain('type="password"');
  });

  it("已绑定邮箱：显示当前邮箱与【修改邮箱】按钮；不回显提示“未绑定”说明", () => {
    const html = renderToStaticMarkup(
      createElement(AccountEmailDialogContent, baseContentProps({ email: "alice@example.com" })),
    );
    expect(html).toContain("alice@example.com");
    expect(html).toContain(">修改邮箱</button>");
    expect(html).not.toContain("当前未绑定邮箱");
    expect(html).not.toContain("type=\"password\"");
  });

  it("读取中/读取失败/保存中/错误/成功提示分支均正确渲染", () => {
    const loading = renderToStaticMarkup(
      createElement(AccountEmailDialogContent, baseContentProps({ loading: true, busy: true })),
    );
    expect(loading).toContain("读取中…");
    expect(loading).toContain("保存中…");

    const loadError = renderToStaticMarkup(
      createElement(AccountEmailDialogContent, baseContentProps({ loadError: "登录状态已失效，请重新登录" })),
    );
    expect(loadError).toContain("登录状态已失效，请重新登录");

    const error = renderToStaticMarkup(
      createElement(AccountEmailDialogContent, baseContentProps({ error: "邮箱格式不正确" })),
    );
    expect(error).toContain("邮箱格式不正确");

    const success = renderToStaticMarkup(
      createElement(AccountEmailDialogContent, baseContentProps({ email: "alice@example.com", success: "邮箱已修改" })),
    );
    expect(success).toContain('role="status"');
    expect(success).toContain("邮箱已修改");
  });

  it("开始菜单打开请求订阅：触发监听；取消订阅后不再触发", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeAccountEmailDialogOpen(listener);
    requestOpenAccountEmailDialog();
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    requestOpenAccountEmailDialog();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
