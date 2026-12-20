/**
 * 账号认证纯逻辑（M3 契约 9.1.2 / 9.1.3）：
 * 客户端基本校验、错误码到中文文案映射、显示名兜底。
 */

export const ANONYMOUS_USERNAME = "匿名玩家";

export const USERNAME_MIN_LENGTH = 2;
export const USERNAME_MAX_LENGTH = 20;
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 64;

/** 与后端规则一致：trim 后 2–20 个字符，仅中文/字母/数字/下划线，不含空白与控制字符。 */
export const USERNAME_PATTERN = /^[\p{L}\p{N}_]{2,20}$/u;

export const AUTH_RULES_TEXT = {
  username: "用户名需为 2–20 个字符，仅可包含中文、字母、数字和下划线",
  password: `密码长度需为 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 个字符`,
  passwordMismatch: "两次输入的密码不一致",
} as const;

export const AUTH_ERROR_TEXT = {
  USERNAME_TAKEN: "用户名已被使用",
  INVALID_USERNAME: AUTH_RULES_TEXT.username,
  INVALID_PASSWORD: AUTH_RULES_TEXT.password,
  INVALID_CREDENTIALS: "用户名或密码错误",
  INVALID_REQUEST: "请求内容有误，请检查后重试",
  RATE_LIMITED: "请求过于频繁，请稍后再试",
  NETWORK_ERROR: "无法连接服务器，请检查网络后重试",
  UNKNOWN: "操作失败，请稍后重试",
} as const;

export interface AuthValidationResult {
  ok: boolean;
  error?: string;
}

/** 用户名校验（先 trim；通过时由调用方传 trim 后的值给接口）。 */
export function validateUsername(raw: string): AuthValidationResult {
  const username = typeof raw === "string" ? raw.trim() : "";
  if (!USERNAME_PATTERN.test(username)) {
    return { ok: false, error: AUTH_RULES_TEXT.username };
  }
  return { ok: true };
}

/** 密码校验：原始长度 6–64（不 trim，不修改密码）。 */
export function validatePassword(raw: string): AuthValidationResult {
  const length = typeof raw === "string" ? raw.length : 0;
  if (length < PASSWORD_MIN_LENGTH || length > PASSWORD_MAX_LENGTH) {
    return { ok: false, error: AUTH_RULES_TEXT.password };
  }
  return { ok: true };
}

/** 注册页：两次密码一致校验。 */
export function validatePasswordConfirm(password: string, confirm: string): AuthValidationResult {
  if (password !== confirm) return { ok: false, error: AUTH_RULES_TEXT.passwordMismatch };
  return { ok: true };
}

/** 将账号接口错误码/状态映射为中文可读信息（不回显服务端原始 message，避免泄露实现细节）。 */
export function authErrorMessage(code: string | null | undefined, status?: number): string {
  switch (code) {
    case "USERNAME_TAKEN":
      return AUTH_ERROR_TEXT.USERNAME_TAKEN;
    case "INVALID_USERNAME":
      return AUTH_ERROR_TEXT.INVALID_USERNAME;
    case "INVALID_PASSWORD":
      return AUTH_ERROR_TEXT.INVALID_PASSWORD;
    case "INVALID_CREDENTIALS":
      return AUTH_ERROR_TEXT.INVALID_CREDENTIALS;
    case "INVALID_REQUEST":
      return AUTH_ERROR_TEXT.INVALID_REQUEST;
    case "RATE_LIMITED":
      return AUTH_ERROR_TEXT.RATE_LIMITED;
    case "NETWORK_ERROR":
      return AUTH_ERROR_TEXT.NETWORK_ERROR;
    default:
      if (code === "HTTP_429" || status === 429) return AUTH_ERROR_TEXT.RATE_LIMITED;
      if (status === 0) return AUTH_ERROR_TEXT.NETWORK_ERROR;
      if (status !== undefined && status >= 500) return AUTH_ERROR_TEXT.NETWORK_ERROR;
      return AUTH_ERROR_TEXT.UNKNOWN;
  }
}

/** 显示用户名：已注册账号显示其用户名，旧匿名凭证/缺失时显示“匿名玩家”。 */
export function resolveDisplayUsername(username?: string | null): string {
  if (typeof username === "string" && username.trim().length > 0) return username.trim();
  return ANONYMOUS_USERNAME;
}
