import { describe, expect, it } from "vitest";
import {
  ANONYMOUS_USERNAME,
  AUTH_ERROR_TEXT,
  AUTH_RULES_TEXT,
  EMAIL_MAX_LENGTH,
  RESET_CODE_PATTERN,
  authErrorMessage,
  resolveDisplayUsername,
  validateEmail,
  validateOptionalEmail,
  validatePassword,
  validatePasswordConfirm,
  validateResetCode,
  validateUsername,
} from "./auth";

describe("validateUsername", () => {
  it("合法用户名：2–20 个字符，中文/字母/数字/下划线，首尾空白被 trim", () => {
    expect(validateUsername("ab").ok).toBe(true);
    expect(validateUsername("a".repeat(20)).ok).toBe(true);
    expect(validateUsername("玩家_01").ok).toBe(true);
    expect(validateUsername("  Alice_99  ").ok).toBe(true);
    expect(validateUsername("中文名字").ok).toBe(true);
  });

  it("非法用户名：过短、过长、含空白/特殊字符/空串", () => {
    for (const bad of ["", " ", "a", "a".repeat(21), "a b", "bad-name", "bad.name", "bad@name", "名字！"]) {
      const result = validateUsername(bad);
      expect(result.ok).toBe(false);
      expect(result.error).toBe(AUTH_RULES_TEXT.username);
    }
    expect(validateUsername(undefined as unknown as string).ok).toBe(false);
  });
});

describe("validatePassword", () => {
  it("长度 6–64 合法（不 trim，空格计入长度）", () => {
    expect(validatePassword("123456").ok).toBe(true);
    expect(validatePassword("a".repeat(64)).ok).toBe(true);
    expect(validatePassword("      ").ok).toBe(true);
  });

  it("长度 5 / 65 / 空串非法并给出规则提示", () => {
    for (const bad of ["", "12345", "a".repeat(65)]) {
      const result = validatePassword(bad);
      expect(result.ok).toBe(false);
      expect(result.error).toBe(AUTH_RULES_TEXT.password);
    }
  });
});

describe("validatePasswordConfirm", () => {
  it("两次一致通过，不一致返回提示", () => {
    expect(validatePasswordConfirm("abcdef", "abcdef").ok).toBe(true);
    const result = validatePasswordConfirm("abcdef", "abcdeg");
    expect(result.ok).toBe(false);
    expect(result.error).toBe(AUTH_RULES_TEXT.passwordMismatch);
  });
});

describe("authErrorMessage", () => {
  it("常见错误码映射为中文可读文案", () => {
    expect(authErrorMessage("USERNAME_TAKEN", 409)).toBe("用户名已被使用");
    expect(authErrorMessage("INVALID_USERNAME", 400)).toBe(AUTH_RULES_TEXT.username);
    expect(authErrorMessage("INVALID_PASSWORD", 400)).toBe(AUTH_RULES_TEXT.password);
    expect(authErrorMessage("INVALID_CREDENTIALS", 401)).toBe("用户名或密码错误");
    expect(authErrorMessage("INVALID_REQUEST", 400)).toBe(AUTH_ERROR_TEXT.INVALID_REQUEST);
  });

  it("网络错误/服务端 5xx 提示可重试；未知错误给通用提示", () => {
    expect(authErrorMessage("NETWORK_ERROR", 0)).toBe(AUTH_ERROR_TEXT.NETWORK_ERROR);
    expect(authErrorMessage(null, 0)).toBe(AUTH_ERROR_TEXT.NETWORK_ERROR);
    expect(authErrorMessage("HTTP_503", 503)).toBe(AUTH_ERROR_TEXT.NETWORK_ERROR);
    expect(authErrorMessage("SOMETHING_ELSE", 418)).toBe(AUTH_ERROR_TEXT.UNKNOWN);
    expect(authErrorMessage(null)).toBe(AUTH_ERROR_TEXT.UNKNOWN);
  });

  it("429 限流（RATE_LIMITED / HTTP_429 / status 429）提示“请求过于频繁，请稍后再试”", () => {
    expect(AUTH_ERROR_TEXT.RATE_LIMITED).toBe("请求过于频繁，请稍后再试");
    expect(authErrorMessage("RATE_LIMITED", 429)).toBe("请求过于频繁，请稍后再试");
    expect(authErrorMessage("RATE_LIMITED")).toBe("请求过于频繁，请稍后再试");
    expect(authErrorMessage("HTTP_429", 429)).toBe("请求过于频繁，请稍后再试");
    expect(authErrorMessage(null, 429)).toBe("请求过于频繁，请稍后再试");
  });
});

describe("resolveDisplayUsername", () => {
  it("有用户名显示用户名（trim），缺失/空白显示匿名玩家", () => {
    expect(resolveDisplayUsername("Alice")).toBe("Alice");
    expect(resolveDisplayUsername("  Bob  ")).toBe("Bob");
    expect(resolveDisplayUsername(undefined)).toBe(ANONYMOUS_USERNAME);
    expect(resolveDisplayUsername(null)).toBe(ANONYMOUS_USERNAME);
    expect(resolveDisplayUsername("   ")).toBe(ANONYMOUS_USERNAME);
  });
});

describe("T-459 §23 邮箱与验证码校验 / 错误文案", () => {
  it("validateOptionalEmail：空串/空白视为未填写（返回空串）；合法邮箱 trim 后返回", () => {
    expect(validateOptionalEmail(undefined)).toEqual({ ok: true, email: "" });
    expect(validateOptionalEmail(null)).toEqual({ ok: true, email: "" });
    expect(validateOptionalEmail("")).toEqual({ ok: true, email: "" });
    expect(validateOptionalEmail("   ")).toEqual({ ok: true, email: "" });
    expect(validateOptionalEmail("  alice@example.com  ")).toEqual({ ok: true, email: "alice@example.com" });
    expect(validateOptionalEmail("a.b+tag@sub.example.cn")).toEqual({ ok: true, email: "a.b+tag@sub.example.cn" });
  });

  it("validateOptionalEmail：格式非法或超过 254 字符返回中文提示", () => {
    for (const bad of ["abc", "a@b", "a@b.", "@example.com", "a b@example.com", "a@@b.com"]) {
      const result = validateOptionalEmail(bad);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toBe("邮箱格式不正确");
    }
    const tooLong = `${"a".repeat(EMAIL_MAX_LENGTH)}@x.com`;
    expect(validateOptionalEmail(tooLong).ok).toBe(false);
  });

  it("validateEmail：必填，空串同样提示“邮箱格式不正确”", () => {
    expect(validateEmail("alice@example.com")).toEqual({ ok: true, email: "alice@example.com" });
    const empty = validateEmail("   ");
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error).toBe("邮箱格式不正确");
    const bad = validateEmail("not-an-email");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toBe("邮箱格式不正确");
  });

  it("validateResetCode：仅 6 位数字通过（允许前后空白）", () => {
    expect(RESET_CODE_PATTERN.test("000123")).toBe(true);
    expect(validateResetCode("123456")).toEqual({ ok: true });
    expect(validateResetCode(" 654321 ")).toEqual({ ok: true });
    for (const bad of ["", "12345", "1234567", "12a456", "abcdef", "12 456"]) {
      const result = validateResetCode(bad);
      expect(result.ok).toBe(false);
      if (result.ok === false) expect(result.error).toBe(AUTH_RULES_TEXT.resetCode);
    }
  });

  it("authErrorMessage：邮箱/验证码/邮件服务/鉴权错误映射为中文文案", () => {
    expect(authErrorMessage("INVALID_EMAIL", 400)).toBe("邮箱格式不正确");
    expect(authErrorMessage("INVALID_CODE", 400)).toBe("验证码错误或已过期");
    expect(authErrorMessage("MAIL_NOT_CONFIGURED", 503)).toBe("邮件服务未配置，暂时无法通过邮箱找回密码");
    expect(authErrorMessage("MAIL_SEND_FAILED", 502)).toBe("验证码发送失败，请稍后再试");
    expect(authErrorMessage("ACCOUNT_NOT_FOUND", 404)).toBe("账号不存在");
    expect(authErrorMessage("PLAYER_NOT_FOUND", 404)).toBe("账号不存在");
    expect(authErrorMessage("UNAUTHORIZED", 401)).toBe("登录状态已失效，请重新登录");
    expect(authErrorMessage("RATE_LIMITED", 429)).toBe("请求过于频繁，请稍后再试");
  });
});
