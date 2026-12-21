/**
 * 账号服务（契约：docs/ARCHITECTURE.md §9.1）。
 * - 用户名 + 密码注册/登录；密码仅存 scrypt(password, salt, 64) 十六进制与 16 字节随机盐十六进制。
 * - 任何返回值/错误信息都不包含密码、哈希或盐。
 * - 旧匿名玩家（只有 players 行）保持兼容，不强制迁移。
 */
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { PlayerService } from "./playerService.js";
import { EMAIL_PATTERN, MAX_EMAIL_LENGTH } from "./clueMailValidator.js";
import { isPlainObject } from "./validateService.js";

/** 用户名规则（trim 后）：2–20 个字母/数字/下划线（含中文） */
export const USERNAME_PATTERN = /^[\p{L}\p{N}_]{2,20}$/u;
export const USERNAME_MIN_LENGTH = 2;
export const USERNAME_MAX_LENGTH = 20;
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_MAX_LENGTH = 64;
export const INVALID_EMAIL_MESSAGE = "邮箱格式不正确";

/** 校验必填邮箱字符串：trim 后非空、≤254 字符且匹配基本格式；合法返回 trim 后字符串，否则 null */
export function parseRequiredEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim();
  if (email.length === 0 || email.length > MAX_EMAIL_LENGTH) return null;
  if (!EMAIL_PATTERN.test(email)) return null;
  return email;
}

/**
 * 校验注册用可选邮箱：undefined / 空字符串（trim 后为空）→ null；
 * 非字符串或格式非法 → { ok: false }。
 */
export function parseOptionalEmail(
  raw: unknown,
): { ok: true; email: string | null; emailLower: string | null } | { ok: false } {
  if (raw === undefined) return { ok: true, email: null, emailLower: null };
  if (typeof raw !== "string") return { ok: false };
  if (raw.trim().length === 0) return { ok: true, email: null, emailLower: null };
  const email = parseRequiredEmail(raw);
  if (email === null) return { ok: false };
  return { ok: true, email, emailLower: email.toLowerCase() };
}

/** scrypt 派生密钥长度（字节） */
export const SCRYPT_KEY_LENGTH = 64;
/** 随机盐长度（字节） */
export const SCRYPT_SALT_BYTES = 16;

export interface ScryptParams {
  N: number;
  r: number;
  p: number;
}

/**
 * 默认安全参数（与 scryptSync 默认一致：N=16384, r=8, p=1）。
 * 可通过环境变量 SCRYPT_N / SCRYPT_R / SCRYPT_P 覆盖（例如测试时加速）；
 * 非法值回退默认参数。
 */
export const DEFAULT_SCRYPT_PARAMS: ScryptParams = { N: 16384, r: 8, p: 1 };

function parseBoundedInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  if (typeof raw !== "string" || raw.trim() === "") return fallback;
  const value = Number(raw.trim());
  if (!Number.isInteger(value) || value < min || value > max) return fallback;
  return value;
}

/** 解析 scrypt 参数（N 必须为 2 的幂且 >= 1024） */
export function resolveScryptParams(env: NodeJS.ProcessEnv = process.env): ScryptParams {
  let N = parseBoundedInt(env.SCRYPT_N, DEFAULT_SCRYPT_PARAMS.N, 1024, 1 << 20);
  if (N < 1024 || (N & (N - 1)) !== 0) N = DEFAULT_SCRYPT_PARAMS.N;
  const r = parseBoundedInt(env.SCRYPT_R, DEFAULT_SCRYPT_PARAMS.r, 1, 32);
  const p = parseBoundedInt(env.SCRYPT_P, DEFAULT_SCRYPT_PARAMS.p, 1, 16);
  return { N, r, p };
}

function scryptMaxmem(params: ScryptParams): number {
  // 128 * N * r 为 scrypt 主体内存；留出余量（默认上限 32MB 对 N=16384,r=8 足够）
  return Math.max(32 * 1024 * 1024, 256 * params.N * params.r + 1024 * 1024);
}

function deriveKey(password: string, salt: Buffer, params: ScryptParams): Buffer {
  return scryptSync(password, salt, SCRYPT_KEY_LENGTH, {
    N: params.N,
    r: params.r,
    p: params.p,
    maxmem: scryptMaxmem(params),
  });
}

export function hashPassword(
  password: string,
  params: ScryptParams = DEFAULT_SCRYPT_PARAMS,
): { passwordHash: string; passwordSalt: string } {
  const salt = randomBytes(SCRYPT_SALT_BYTES);
  const derived = deriveKey(password, salt, params);
  return {
    passwordHash: derived.toString("hex"),
    passwordSalt: salt.toString("hex"),
  };
}

/** 恒定时间校验密码；任何格式异常均返回 false */
export function verifyPassword(
  password: string,
  passwordSaltHex: string,
  passwordHashHex: string,
  params: ScryptParams = DEFAULT_SCRYPT_PARAMS,
): boolean {
  try {
    const salt = Buffer.from(passwordSaltHex, "hex");
    const expected = Buffer.from(passwordHashHex, "hex");
    if (salt.length === 0 || expected.length !== SCRYPT_KEY_LENGTH) return false;
    const derived = deriveKey(password, salt, params);
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

/** 用户不存在时也执行一次等价的 scrypt 计算，降低按响应时间枚举用户名的风险 */
function dummyVerify(password: string, params: ScryptParams): void {
  try {
    deriveKey(password, Buffer.alloc(SCRYPT_SALT_BYTES, 0x5a), params);
  } catch {
    // 忽略
  }
}

export type AccountErrorCode =
  | "INVALID_REQUEST"
  | "INVALID_USERNAME"
  | "INVALID_PASSWORD"
  | "INVALID_EMAIL"
  | "USERNAME_TAKEN"
  | "INVALID_CREDENTIALS";

export interface AccountSession {
  playerId: string;
  token: string;
  username: string;
}

export interface AccountInfo {
  playerId: string;
  username: string;
}

export interface AccountEmailInfo {
  username: string;
  email: string | null;
}

export type UpdateEmailResult =
  | { ok: true; email: string }
  | { ok: false; code: "INVALID_EMAIL"; message: string }
  | null;

export type AccountResult =
  | { ok: true; session: AccountSession }
  | { ok: false; code: AccountErrorCode; message: string };

export interface AccountService {
  register(body: unknown): AccountResult;
  login(body: unknown): AccountResult;
  /** 按 playerId 查询账号（匿名玩家返回 null；仅返回显示名等非敏感信息） */
  getByPlayerId(playerId: string): AccountInfo | null;
  /** 查询本人账号邮箱（匿名玩家返回 null；仅限鉴权后的本人路由使用） */
  getEmail(playerId: string): AccountEmailInfo | null;
  /**
   * 更新本人账号邮箱（并作废该账号未使用验证码）；匿名玩家返回 null。
   * 不记录/打印邮箱。
   */
  updateEmail(playerId: string, body: unknown): UpdateEmailResult;
}

interface AccountRow {
  player_id: string;
  username: string;
  username_lower: string;
  password_hash: string;
  password_salt: string;
  created_at: string;
  email: string | null;
  email_lower: string | null;
  [key: string]: unknown;
}

export interface AccountServiceOptions {
  scryptParams?: ScryptParams;
}

function parseCredentials(
  body: unknown,
): { ok: true; username: string; password: string } | { ok: false } {
  if (!isPlainObject(body)) return { ok: false };
  const { username, password } = body;
  if (typeof username !== "string" || typeof password !== "string") return { ok: false };
  return { ok: true, username, password };
}

function isUniqueConstraintError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const info = error as { code?: unknown; errcode?: unknown; message?: unknown };
  if (info.errcode === 2067 || info.errcode === 1555) return true;
  return typeof info.message === "string" && /UNIQUE constraint failed/i.test(info.message);
}

export function createAccountService(
  db: DatabaseSync,
  playerService: PlayerService,
  options: AccountServiceOptions = {},
): AccountService {
  const scryptParams = options.scryptParams ?? resolveScryptParams(process.env);

  const selectByLower = db.prepare(
    "SELECT player_id, username, username_lower, password_hash, password_salt, created_at, email, email_lower FROM accounts WHERE username_lower = ?",
  );
  const selectByPlayerId = db.prepare(
    "SELECT player_id, username, username_lower, password_hash, password_salt, created_at, email, email_lower FROM accounts WHERE player_id = ?",
  );
  const insertAccount = db.prepare(
    "INSERT INTO accounts (player_id, username, username_lower, password_hash, password_salt, created_at, email, email_lower) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  );
  const updateEmailByPlayerId = db.prepare(
    "UPDATE accounts SET email = ?, email_lower = ? WHERE player_id = ?",
  );
  const deleteResetCodesByLower = db.prepare(
    "DELETE FROM password_reset_codes WHERE username_lower = ?",
  );

  function findByLower(usernameLower: string): AccountRow | null {
    const row = selectByLower.get(usernameLower) as AccountRow | undefined;
    return row ?? null;
  }

  function register(body: unknown): AccountResult {
    const parsed = parseCredentials(body);
    if (!parsed.ok) {
      return { ok: false, code: "INVALID_REQUEST", message: "请求体必须包含字符串字段 username 与 password" };
    }
    const username = parsed.username.trim();
    if (!USERNAME_PATTERN.test(username)) {
      return {
        ok: false,
        code: "INVALID_USERNAME",
        message: `用户名需为 ${USERNAME_MIN_LENGTH}-${USERNAME_MAX_LENGTH} 个字符，仅允许中文、字母、数字和下划线`,
      };
    }
    const password = parsed.password;
    if (password.length < PASSWORD_MIN_LENGTH || password.length > PASSWORD_MAX_LENGTH) {
      return {
        ok: false,
        code: "INVALID_PASSWORD",
        message: `密码长度需为 ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} 个字符`,
      };
    }
    const emailResult = parseOptionalEmail((body as Record<string, unknown>).email);
    if (!emailResult.ok) {
      return { ok: false, code: "INVALID_EMAIL", message: INVALID_EMAIL_MESSAGE };
    }
    const usernameLower = username.toLowerCase();
    if (findByLower(usernameLower)) {
      return { ok: false, code: "USERNAME_TAKEN", message: "用户名已被使用" };
    }

    const { passwordHash, passwordSalt } = hashPassword(password, scryptParams);
    const createdAt = new Date().toISOString();

    // 事务：同时创建 player 与 account；若并发注册导致唯一约束冲突则回滚，避免留下孤儿 player
    db.exec("BEGIN IMMEDIATE;");
    try {
      const { playerId, token } = playerService.createPlayer();
      insertAccount.run(
        playerId,
        username,
        usernameLower,
        passwordHash,
        passwordSalt,
        createdAt,
        emailResult.email,
        emailResult.emailLower,
      );
      db.exec("COMMIT;");
      return { ok: true, session: { playerId, token, username } };
    } catch (error) {
      try {
        db.exec("ROLLBACK;");
      } catch {
        // 忽略回滚异常
      }
      if (isUniqueConstraintError(error) || findByLower(usernameLower)) {
        return { ok: false, code: "USERNAME_TAKEN", message: "用户名已被使用" };
      }
      throw error;
    }
  }

  function login(body: unknown): AccountResult {
    const parsed = parseCredentials(body);
    if (!parsed.ok) {
      return { ok: false, code: "INVALID_REQUEST", message: "请求体必须包含字符串字段 username 与 password" };
    }
    const usernameLower = parsed.username.trim().toLowerCase();
    const row = findByLower(usernameLower);
    let matched = false;
    if (row) {
      matched = verifyPassword(parsed.password, row.password_salt, row.password_hash, scryptParams);
    } else {
      dummyVerify(parsed.password, scryptParams);
    }
    if (!row || !matched) {
      // 用户不存在与密码错误统一返回，避免枚举
      return { ok: false, code: "INVALID_CREDENTIALS", message: "用户名或密码错误" };
    }
    const player = playerService.findById(row.player_id);
    if (!player) {
      return { ok: false, code: "INVALID_CREDENTIALS", message: "用户名或密码错误" };
    }
    return {
      ok: true,
      session: { playerId: player.id, token: player.token, username: row.username },
    };
  }

  function getByPlayerId(playerId: string): AccountInfo | null {
    const row = selectByPlayerId.get(playerId) as AccountRow | undefined;
    if (!row) return null;
    return { playerId: row.player_id, username: row.username };
  }

  function getEmail(playerId: string): AccountEmailInfo | null {
    const row = selectByPlayerId.get(playerId) as AccountRow | undefined;
    if (!row) return null;
    return { username: row.username, email: row.email ?? null };
  }

  function updateEmail(playerId: string, body: unknown): UpdateEmailResult {
    const row = selectByPlayerId.get(playerId) as AccountRow | undefined;
    if (!row) return null;
    const rawEmail = isPlainObject(body) ? body.email : undefined;
    const email = parseRequiredEmail(rawEmail);
    if (email === null) {
      return { ok: false, code: "INVALID_EMAIL", message: INVALID_EMAIL_MESSAGE };
    }
    db.exec("BEGIN IMMEDIATE;");
    try {
      updateEmailByPlayerId.run(email, email.toLowerCase(), playerId);
      // 邮箱变更后旧验证码立即作废
      deleteResetCodesByLower.run(row.username_lower);
      db.exec("COMMIT;");
      return { ok: true, email };
    } catch (error) {
      try {
        db.exec("ROLLBACK;");
      } catch {
        // 忽略回滚异常
      }
      throw error;
    }
  }

  return { register, login, getByPlayerId, getEmail, updateEmail };
}
