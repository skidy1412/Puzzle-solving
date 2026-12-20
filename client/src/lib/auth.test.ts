import { describe, expect, it } from "vitest";
import {
  ANONYMOUS_USERNAME,
  AUTH_ERROR_TEXT,
  AUTH_RULES_TEXT,
  authErrorMessage,
  resolveDisplayUsername,
  validatePassword,
  validatePasswordConfirm,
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
