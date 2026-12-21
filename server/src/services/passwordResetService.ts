/**
 * 邮箱验证码找回密码服务（契约：docs/ARCHITECTURE.md §23.1–§23.2）。
 * - 验证码：6 位数字（crypto.randomInt），10 分钟有效，同一账号 60 秒冷却；
 *   仅存随机盐 + SHA-256(salt + code) 十六进制，不存明文。
 * - 请求匹配失败/未绑定邮箱/冷却内统一返回通用成功文案，不泄露账号或邮箱是否存在。
 * - 确认成功：新 scrypt 密码哈希 + 新盐、删除验证码记录、轮换 players.token（旧会话失效）。
 * - 任何返回值/错误信息/日志都不包含验证码、邮箱、密码或哈希。
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  hashPassword,
  INVALID_EMAIL_MESSAGE,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  parseRequiredEmail,
  resolveScryptParams,
  type AccountSession,
  type ScryptParams,
} from "./accountService.js";
import type { MailService } from "./mailService.js";
import type { PlayerService } from "./playerService.js";
import { isPlainObject } from "./validateService.js";

export const PASSWORD_RESET_CODE_LENGTH = 6;
export const PASSWORD_RESET_TTL_MS = 10 * 60 * 1000;
export const PASSWORD_RESET_TTL_MINUTES = 10;
export const PASSWORD_RESET_COOLDOWN_MS = 60 * 1000;
export const PASSWORD_RESET_MAX_ATTEMPTS = 5;
export const PASSWORD_RESET_GENERIC_MESSAGE = "如果账号信息匹配，验证码已发送到绑定邮箱";
export const PASSWORD_RESET_INVALID_CODE_MESSAGE = "验证码错误或已过期";

const CODE_PATTERN = /^\d{6}$/;

/** 生成 6 位数字验证码（含前导零） */
export function generateResetCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(PASSWORD_RESET_CODE_LENGTH, "0");
}

/** 生成验证码随机盐（16 字节十六进制） */
export function generateResetCodeSalt(): string {
  return randomBytes(16).toString("hex");
}

/** 计算验证码哈希：sha256(salt + code) 十六进制 */
export function hashResetCode(saltHex: string, code: string): string {
  return createHash("sha256").update(`${saltHex}${code}`, "utf8").digest("hex");
}

/** 恒定时间校验验证码哈希；格式异常返回 false */
export function verifyResetCode(saltHex: string, code: string, expectedHashHex: string): boolean {
  try {
    const computed = createHash("sha256").update(`${saltHex}${code}`, "utf8").digest();
    const expected = Buffer.from(expectedHashHex, "hex");
    if (expected.length !== computed.length) return false;
    return timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}

export type PasswordResetErrorCode =
  | "INVALID_REQUEST"
  | "INVALID_EMAIL"
  | "MAIL_NOT_CONFIGURED"
  | "MAIL_SEND_FAILED"
  | "INVALID_PASSWORD"
  | "INVALID_CODE";

export interface PasswordResetError {
  ok: false;
  status: number;
  code: PasswordResetErrorCode;
  message: string;
}

export type PasswordResetRequestResult = { ok: true; message: string } | PasswordResetError;

export type PasswordResetConfirmResult =
  | { ok: true; session: AccountSession }
  | PasswordResetError;

export interface PasswordResetService {
  requestReset(body: unknown): Promise<PasswordResetRequestResult>;
  confirmReset(body: unknown): PasswordResetConfirmResult;
}

export interface PasswordResetServiceOptions {
  scryptParams?: ScryptParams;
  /** 可注入时钟（毫秒，默认 Date.now），便于测试冷却/过期 */
  now?: () => number;
}

interface AccountMatchRow {
  player_id: string;
  username: string;
  username_lower: string;
  email: string | null;
  email_lower: string | null;
  [key: string]: unknown;
}

interface ResetCodeRow {
  username_lower: string;
  code_salt: string;
  code_hash: string;
  expires_at: number;
  attempts: number;
  created_at: number;
  [key: string]: unknown;
}

function invalidRequest(message = "请求参数不完整或类型错误"): PasswordResetError {
  return { ok: false, status: 400, code: "INVALID_REQUEST", message };
}

function invalidEmail(): PasswordResetError {
  return { ok: false, status: 400, code: "INVALID_EMAIL", message: INVALID_EMAIL_MESSAGE };
}

function invalidCode(): PasswordResetError {
  return {
    ok: false,
    status: 400,
    code: "INVALID_CODE",
    message: PASSWORD_RESET_INVALID_CODE_MESSAGE,
  };
}

export function createPasswordResetService(
  db: DatabaseSync,
  playerService: PlayerService,
  mailService: MailService,
  options: PasswordResetServiceOptions = {},
): PasswordResetService {
  const scryptParams = options.scryptParams ?? resolveScryptParams(process.env);
  const now = options.now ?? Date.now;

  const selectAccountByLower = db.prepare(
    "SELECT player_id, username, username_lower, email, email_lower FROM accounts WHERE username_lower = ?",
  );
  const selectCode = db.prepare(
    "SELECT username_lower, code_salt, code_hash, expires_at, attempts, created_at FROM password_reset_codes WHERE username_lower = ?",
  );
  const upsertCode = db.prepare(`
    INSERT INTO password_reset_codes (username_lower, code_salt, code_hash, expires_at, attempts, created_at)
    VALUES (?, ?, ?, ?, 0, ?)
    ON CONFLICT(username_lower) DO UPDATE SET
      code_salt = excluded.code_salt,
      code_hash = excluded.code_hash,
      expires_at = excluded.expires_at,
      attempts = 0,
      created_at = excluded.created_at
  `);
  const deleteCode = db.prepare("DELETE FROM password_reset_codes WHERE username_lower = ?");
  const deleteSpecificCode = db.prepare(
    "DELETE FROM password_reset_codes WHERE username_lower = ? AND code_hash = ? AND created_at = ?",
  );
  const updateAttempts = db.prepare(
    "UPDATE password_reset_codes SET attempts = ? WHERE username_lower = ?",
  );
  const updatePassword = db.prepare(
    "UPDATE accounts SET password_hash = ?, password_salt = ? WHERE player_id = ?",
  );

  async function requestReset(body: unknown): Promise<PasswordResetRequestResult> {
    if (!isPlainObject(body)) return invalidRequest();
    const { username, email } = body;
    if (typeof username !== "string" || typeof email !== "string") return invalidRequest();
    const usernameLower = username.trim().toLowerCase();
    if (usernameLower.length === 0) return invalidRequest();
    const normalizedEmail = parseRequiredEmail(email);
    if (normalizedEmail === null) return invalidEmail();

    // 先检查 SMTP 是否配置（不依赖账号是否存在）
    if (!mailService.isConfigured()) {
      return {
        ok: false,
        status: 503,
        code: "MAIL_NOT_CONFIGURED",
        message: "邮件服务尚未配置，请稍后重试",
      };
    }

    const account = selectAccountByLower.get(usernameLower) as AccountMatchRow | undefined;
    const emailLower = normalizedEmail.toLowerCase();
    if (
      !account ||
      typeof account.email !== "string" ||
      account.email.length === 0 ||
      typeof account.email_lower !== "string" ||
      account.email_lower !== emailLower
    ) {
      return { ok: true, message: PASSWORD_RESET_GENERIC_MESSAGE };
    }

    const current = now();
    const existing = selectCode.get(usernameLower) as ResetCodeRow | undefined;
    if (existing && current - Number(existing.created_at) < PASSWORD_RESET_COOLDOWN_MS) {
      // 冷却内不重发、不刷新旧验证码
      return { ok: true, message: PASSWORD_RESET_GENERIC_MESSAGE };
    }

    const code = generateResetCode();
    const codeSalt = generateResetCodeSalt();
    const codeHash = hashResetCode(codeSalt, code);
    const expiresAt = current + PASSWORD_RESET_TTL_MS;
    upsertCode.run(usernameLower, codeSalt, codeHash, expiresAt, current);

    try {
      await mailService.sendPasswordResetCode(account.email, {
        username: account.username,
        code,
        expiresMinutes: PASSWORD_RESET_TTL_MINUTES,
      });
    } catch (error) {
      // 发送失败：撤销本次记录（若未被其他请求覆盖），不保留未送达的验证码
      try {
        deleteSpecificCode.run(usernameLower, codeHash, current);
      } catch {
        // 忽略清理异常
      }
      const codeName =
        typeof error === "object" && error !== null && "name" in error
          ? String((error as { name?: unknown }).name)
          : "";
      if (codeName === "MailNotConfiguredError") {
        return {
          ok: false,
          status: 503,
          code: "MAIL_NOT_CONFIGURED",
          message: "邮件服务尚未配置，请稍后重试",
        };
      }
      return {
        ok: false,
        status: 502,
        code: "MAIL_SEND_FAILED",
        message: "邮件发送失败，请稍后重试",
      };
    }

    return { ok: true, message: PASSWORD_RESET_GENERIC_MESSAGE };
  }

  function confirmReset(body: unknown): PasswordResetConfirmResult {
    if (!isPlainObject(body)) return invalidRequest();
    const { username, code, newPassword } = body;
    if (
      typeof username !== "string" ||
      typeof code !== "string" ||
      typeof newPassword !== "string"
    ) {
      return invalidRequest();
    }
    if (newPassword.length < PASSWORD_MIN_LENGTH || newPassword.length > PASSWORD_MAX_LENGTH) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_PASSWORD",
        message: `密码长度需为 ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} 个字符`,
      };
    }

    const usernameLower = username.trim().toLowerCase();
    const record = selectCode.get(usernameLower) as ResetCodeRow | undefined;
    if (!record) return invalidCode();

    const current = now();
    if (current > Number(record.expires_at)) {
      deleteCode.run(usernameLower);
      return invalidCode();
    }
    const attempts = Number(record.attempts);
    if (!Number.isFinite(attempts) || attempts >= PASSWORD_RESET_MAX_ATTEMPTS) {
      deleteCode.run(usernameLower);
      return invalidCode();
    }

    const matched =
      CODE_PATTERN.test(code) && verifyResetCode(record.code_salt, code, record.code_hash);
    if (!matched) {
      const nextAttempts = attempts + 1;
      if (nextAttempts >= PASSWORD_RESET_MAX_ATTEMPTS) {
        deleteCode.run(usernameLower);
      } else {
        updateAttempts.run(nextAttempts, usernameLower);
      }
      return invalidCode();
    }

    const account = selectAccountByLower.get(usernameLower) as AccountMatchRow | undefined;
    if (!account) {
      deleteCode.run(usernameLower);
      return invalidCode();
    }

    const { passwordHash, passwordSalt } = hashPassword(newPassword, scryptParams);

    db.exec("BEGIN IMMEDIATE;");
    try {
      updatePassword.run(passwordHash, passwordSalt, account.player_id);
      deleteCode.run(usernameLower);
      const token = playerService.rotateToken(account.player_id);
      if (token === null) {
        throw new Error("player missing for account");
      }
      db.exec("COMMIT;");
      return {
        ok: true,
        session: { playerId: account.player_id, token, username: account.username },
      };
    } catch (error) {
      try {
        db.exec("ROLLBACK;");
      } catch {
        // 忽略回滚异常
      }
      throw error;
    }
  }

  return { requestReset, confirmReset };
}
