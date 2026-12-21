/**
 * 账号认证纯逻辑（M3 契约 9.1.2 / 9.1.3）：
 * 客户端基本校验、错误码到中文文案映射、显示名兜底。
 */

export const ANONYMOUS_USERNAME = "匿名玩家";

export const USERNAME_MIN_LENGTH = 2;
export const USERNAME_MAX_LENGTH = 20;
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 64;
/** 与后端一致：trim 后 ≤254 字符、基本邮箱格式（§23.2）。 */
export const EMAIL_MAX_LENGTH = 254;
export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** 邮箱验证码：6 位数字（§23.2）。 */
export const RESET_CODE_LENGTH = 6;
export const RESET_CODE_PATTERN = /^\d{6}$/;

/** 与后端规则一致：trim 后 2–20 个字符，仅中文/字母/数字/下划线，不含空白与控制字符。 */
export const USERNAME_PATTERN = /^[\p{L}\p{N}_]{2,20}$/u;

export const AUTH_RULES_TEXT = {
  username: "用户名需为 2–20 个字符，仅可包含中文、字母、数字和下划线",
  password: `密码长度需为 ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} 个字符`,
  passwordMismatch: "两次输入的密码不一致",
  email: "邮箱格式不正确",
  resetCode: `请输入 ${RESET_CODE_LENGTH} 位数字验证码`,
} as const;

export const AUTH_ERROR_TEXT = {
  USERNAME_TAKEN: "用户名已被使用",
  INVALID_USERNAME: AUTH_RULES_TEXT.username,
  INVALID_PASSWORD: AUTH_RULES_TEXT.password,
  INVALID_CREDENTIALS: "用户名或密码错误",
  INVALID_REQUEST: "请求内容有误，请检查后重试",
  INVALID_EMAIL: AUTH_RULES_TEXT.email,
  INVALID_CODE: "验证码错误或已过期",
  MAIL_NOT_CONFIGURED: "邮件服务未配置，暂时无法通过邮箱找回密码",
  MAIL_SEND_FAILED: "验证码发送失败，请稍后再试",
  ACCOUNT_NOT_FOUND: "账号不存在",
  UNAUTHORIZED: "登录状态已失效，请重新登录",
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

export type EmailValidationResult =
  | { ok: true; email: string }
  | { ok: false; error: string };

/**
 * 选填邮箱校验（注册页 / §23.3）：trim 后为空视为未填写（email: ""）；
 * 非空时长度 ≤254 且符合基本格式。通过时返回 trim 后的邮箱。
 */
export function validateOptionalEmail(raw: string | undefined | null): EmailValidationResult {
  const email = typeof raw === "string" ? raw.trim() : "";
  if (email.length === 0) return { ok: true, email: "" };
  if (email.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(email)) {
    return { ok: false, error: AUTH_RULES_TEXT.email };
  }
  return { ok: true, email };
}

/** 必填邮箱校验（找回密码 / 绑定邮箱）：为空或格式非法均返回“邮箱格式不正确”。 */
export function validateEmail(raw: string | undefined | null): EmailValidationResult {
  const result = validateOptionalEmail(raw);
  if (!result.ok) return result;
  if (result.email.length === 0) return { ok: false, error: AUTH_RULES_TEXT.email };
  return result;
}

/** 邮箱验证码校验：trim 后必须是 6 位数字。 */
export function validateResetCode(raw: string | undefined | null): AuthValidationResult {
  const code = typeof raw === "string" ? raw.trim() : "";
  if (!RESET_CODE_PATTERN.test(code)) return { ok: false, error: AUTH_RULES_TEXT.resetCode };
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
    case "INVALID_EMAIL":
      return AUTH_ERROR_TEXT.INVALID_EMAIL;
    case "INVALID_CODE":
      return AUTH_ERROR_TEXT.INVALID_CODE;
    case "MAIL_NOT_CONFIGURED":
      return AUTH_ERROR_TEXT.MAIL_NOT_CONFIGURED;
    case "MAIL_SEND_FAILED":
      return AUTH_ERROR_TEXT.MAIL_SEND_FAILED;
    case "ACCOUNT_NOT_FOUND":
    case "PLAYER_NOT_FOUND":
      return AUTH_ERROR_TEXT.ACCOUNT_NOT_FOUND;
    case "UNAUTHORIZED":
      return AUTH_ERROR_TEXT.UNAUTHORIZED;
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
