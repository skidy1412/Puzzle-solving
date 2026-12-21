/**
 * 应用级 IP 限流（纯内存滑动窗口，单进程）。
 *
 * 规则（默认开启，按“客户端 IP + 路由桶”计数）：
 *  - POST /api/accounts/register                     5 次 / 10 分钟
 *  - POST /api/accounts/login                        10 次 / 10 分钟
 *  - POST /api/players/:playerId/clue-email          3 次 / 10 分钟
 *  - POST /api/agent/chat                            20 次 / 分钟
 *  - POST /api/agent/walkthrough                     20 次 / 分钟（§21）
 *  - POST /api/accounts/password-reset/request       5 次 / 10 分钟（§23）
 *  - POST /api/accounts/password-reset/confirm       10 次 / 10 分钟（§23）
 * 仅上述 POST 路由生效；GET/PUT 邮箱、其他路由、静态素材不限。
 *
 * 超限：HTTP 429，JSON `{ error: { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试" } }`，
 * 带 `Retry-After`（整数秒，向上取整 ≥ 1）与 `RateLimit-Limit/Remaining/Reset` 头。
 * 被限流的请求在进入业务逻辑（解析请求体/鉴权/写库/发信/调用 LLM）之前即被拒绝。
 *
 * 环境变量：
 *  - RATE_LIMIT_DISABLED=1|true（不区分大小写）：关闭全部限流；其余情况默认开启。
 *  - TRUST_PROXY=1|true（不区分大小写）：启用 Express `trust proxy`（信任 1 跳），
 *    按 X-Forwarded-For 中的真实客户端 IP 计数；未设置时不信任 X-Forwarded-For。
 *
 * 日志：仅记录被限流的桶名与方法，不记录请求体、邮箱、密码、IP 或玩家消息。
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";

export type RateLimitBucket =
  | "accounts:register"
  | "accounts:login"
  | "accounts:password-reset-request"
  | "accounts:password-reset-confirm"
  | "players:clue-email"
  | "agent:chat"
  | "agent:walkthrough";

export interface RateLimitRule {
  /** 窗口内允许的最大请求数 */
  limit: number;
  /** 窗口长度（毫秒） */
  windowMs: number;
}

export type RateLimitRules = Record<RateLimitBucket, RateLimitRule>;

export const DEFAULT_RATE_LIMIT_RULES: Readonly<RateLimitRules> = Object.freeze({
  "accounts:register": Object.freeze({ limit: 5, windowMs: 10 * 60 * 1000 }),
  "accounts:login": Object.freeze({ limit: 10, windowMs: 10 * 60 * 1000 }),
  "accounts:password-reset-request": Object.freeze({ limit: 5, windowMs: 10 * 60 * 1000 }),
  "accounts:password-reset-confirm": Object.freeze({ limit: 10, windowMs: 10 * 60 * 1000 }),
  "players:clue-email": Object.freeze({ limit: 3, windowMs: 10 * 60 * 1000 }),
  "agent:chat": Object.freeze({ limit: 20, windowMs: 60 * 1000 }),
  "agent:walkthrough": Object.freeze({ limit: 20, windowMs: 60 * 1000 }),
});

export const RATE_LIMITED_CODE = "RATE_LIMITED";
export const RATE_LIMITED_MESSAGE = "请求过于频繁，请稍后再试";

export interface RateLimitEvent {
  bucket: RateLimitBucket;
  method: string;
}

export interface RateLimitOptions {
  /** true 时完全关闭限流（默认 false：开启） */
  disabled?: boolean;
  /** true 时启用 Express trust proxy（信任 1 跳）；默认 false，不信任 X-Forwarded-For */
  trustProxy?: boolean;
  /** 覆盖默认规则（按桶合并；limit/windowMs 须为正整数，否则回退默认值） */
  rules?: Partial<Record<RateLimitBucket, Partial<RateLimitRule>>>;
  /** 可注入时钟（毫秒，默认 Date.now），便于测试窗口过期 */
  now?: () => number;
  /** 惰性清理过期记录的间隔（毫秒，默认 60000） */
  cleanupIntervalMs?: number;
  /** 内存中最多保留的桶数量（默认 10000；超出时优先清理过期记录，再淘汰最久未访问的桶） */
  maxEntries?: number;
  /** 可选：注入已创建的限流器（便于测试观察内部状态） */
  limiter?: RateLimiter;
  /** 可选：限流事件回调（默认仅 console.warn 桶名与方法，不含敏感内容） */
  onLimit?: (event: RateLimitEvent) => void;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  /** 本次请求后窗口内剩余次数（被限流时为 0） */
  remaining: number;
  /** 被限流时建议等待的秒数（整数，≥ 1）；放行时为 0 */
  retryAfterSeconds: number;
  /** 窗口重置（最早记录过期）的秒数（整数，≥ 1） */
  resetSeconds: number;
}

export interface RateLimiter {
  check(bucket: RateLimitBucket, clientIp: string): RateLimitDecision;
  /** 清空全部计数（测试/维护用） */
  reset(): void;
  /** 立即清理所有已过期记录，返回被清理的桶数量 */
  sweep(): number;
  /** 当前内存中保留的桶数量（测试用） */
  readonly size: number;
}

const KEY_SEPARATOR = "\u0000";

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1;
}

function resolveRules(
  overrides: RateLimitOptions["rules"],
): RateLimitRules {
  const resolved: RateLimitRules = { ...DEFAULT_RATE_LIMIT_RULES };
  if (overrides) {
    for (const bucket of Object.keys(DEFAULT_RATE_LIMIT_RULES) as RateLimitBucket[]) {
      const override = overrides[bucket];
      if (!override) continue;
      const fallback = DEFAULT_RATE_LIMIT_RULES[bucket];
      resolved[bucket] = {
        limit: isPositiveInteger(override.limit) ? override.limit : fallback.limit,
        windowMs: isPositiveInteger(override.windowMs) ? override.windowMs : fallback.windowMs,
      };
    }
  }
  return resolved;
}

/**
 * 创建纯内存滑动窗口限流器。
 * 每个桶保存窗口内的请求时间戳（升序数组）；每次检查时裁剪过期时间戳，
 * 并按 cleanupIntervalMs 惰性清理全部过期桶，避免 Map 无限增长。
 */
export function createRateLimiter(options: RateLimitOptions = {}): RateLimiter {
  const rules = resolveRules(options.rules);
  const now = options.now ?? Date.now;
  const cleanupIntervalMs = isPositiveInteger(options.cleanupIntervalMs)
    ? options.cleanupIntervalMs
    : 60_000;
  const maxEntries = isPositiveInteger(options.maxEntries) ? options.maxEntries : 10_000;
  const windows = new Map<string, number[]>();
  let lastSweepAt = now();

  function ruleWindowFor(key: string): RateLimitRule | null {
    const separatorIndex = key.indexOf(KEY_SEPARATOR);
    if (separatorIndex <= 0) return null;
    const bucket = key.slice(0, separatorIndex) as RateLimitBucket;
    return rules[bucket] ?? null;
  }

  function sweepAt(current: number): number {
    let removed = 0;
    for (const [key, timestamps] of windows) {
      const rule = ruleWindowFor(key);
      if (!rule) {
        windows.delete(key);
        removed += 1;
        continue;
      }
      const threshold = current - rule.windowMs;
      let cut = 0;
      while (cut < timestamps.length && timestamps[cut] <= threshold) cut += 1;
      if (cut > 0) timestamps.splice(0, cut);
      if (timestamps.length === 0) {
        windows.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  function maybeSweep(current: number): void {
    if (current < lastSweepAt || current - lastSweepAt >= cleanupIntervalMs) {
      sweepAt(current);
      lastSweepAt = current;
    }
  }

  function ensureCapacity(current: number): void {
    if (windows.size < maxEntries) return;
    // 先清理过期记录，仍超出上限则淘汰最久未访问（Map 头部）的桶
    sweepAt(current);
    lastSweepAt = current;
    while (windows.size >= maxEntries) {
      const oldestKey = windows.keys().next().value;
      if (oldestKey === undefined) break;
      windows.delete(oldestKey);
    }
  }

  function touch(key: string, timestamps: number[]): void {
    // 删除后重新插入，使 Map 的插入顺序反映最近访问顺序（用于超出容量时的淘汰）
    windows.delete(key);
    windows.set(key, timestamps);
  }

  function check(bucket: RateLimitBucket, clientIp: string): RateLimitDecision {
    const rule = rules[bucket];
    const current = now();
    maybeSweep(current);

    const key = `${bucket}${KEY_SEPARATOR}${clientIp}`;
    const threshold = current - rule.windowMs;
    let timestamps = windows.get(key);
    if (timestamps) {
      let cut = 0;
      while (cut < timestamps.length && timestamps[cut] <= threshold) cut += 1;
      if (cut > 0) timestamps.splice(0, cut);
      if (timestamps.length === 0) {
        windows.delete(key);
        timestamps = undefined;
      }
    }

    if (!timestamps) {
      ensureCapacity(current);
      windows.set(key, [current]);
      return {
        allowed: true,
        limit: rule.limit,
        remaining: rule.limit - 1,
        retryAfterSeconds: 0,
        resetSeconds: Math.max(1, Math.ceil(rule.windowMs / 1000)),
      };
    }

    touch(key, timestamps);

    if (timestamps.length >= rule.limit) {
      // 被拒绝的请求不计入窗口，避免持续请求造成无限期锁定；等待最早一条记录过期即可恢复
      const waitMs = timestamps[0] + rule.windowMs - current;
      const retryAfterSeconds = Math.max(1, Math.ceil(waitMs / 1000));
      return {
        allowed: false,
        limit: rule.limit,
        remaining: 0,
        retryAfterSeconds,
        resetSeconds: retryAfterSeconds,
      };
    }

    timestamps.push(current);
    const resetMs = timestamps[0] + rule.windowMs - current;
    return {
      allowed: true,
      limit: rule.limit,
      remaining: rule.limit - timestamps.length,
      retryAfterSeconds: 0,
      resetSeconds: Math.max(1, Math.ceil(resetMs / 1000)),
    };
  }

  return {
    check,
    reset(): void {
      windows.clear();
      lastSweepAt = now();
    },
    sweep(): number {
      const current = now();
      lastSweepAt = current;
      return sweepAt(current);
    },
    get size(): number {
      return windows.size;
    },
  };
}

/** 解析布尔型环境变量：仅 "1" / "true"（忽略大小写与首尾空白）为 true */
export function parseEnvBoolean(value: string | undefined): boolean {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true";
}

export interface RateLimitEnvConfig {
  disabled: boolean;
  trustProxy: boolean;
}

export function parseRateLimitEnv(env: NodeJS.ProcessEnv): RateLimitEnvConfig {
  return {
    disabled: parseEnvBoolean(env.RATE_LIMIT_DISABLED),
    trustProxy: parseEnvBoolean(env.TRUST_PROXY),
  };
}

/** 根据环境变量生成 AppOptions.rateLimit（index.ts 启动时调用；不输出任何敏感值） */
export function createRateLimitOptionsFromEnv(env: NodeJS.ProcessEnv): RateLimitOptions {
  return parseRateLimitEnv(env);
}

const ROUTE_BUCKETS: ReadonlyArray<{ bucket: RateLimitBucket; pattern: RegExp }> = [
  { bucket: "accounts:register", pattern: /^\/api\/accounts\/register\/?$/i },
  { bucket: "accounts:login", pattern: /^\/api\/accounts\/login\/?$/i },
  {
    bucket: "accounts:password-reset-request",
    pattern: /^\/api\/accounts\/password-reset\/request\/?$/i,
  },
  {
    bucket: "accounts:password-reset-confirm",
    pattern: /^\/api\/accounts\/password-reset\/confirm\/?$/i,
  },
  { bucket: "players:clue-email", pattern: /^\/api\/players\/[^/]+\/clue-email\/?$/i },
  { bucket: "agent:chat", pattern: /^\/api\/agent\/chat\/?$/i },
  { bucket: "agent:walkthrough", pattern: /^\/api\/agent\/walkthrough\/?$/i },
];

/**
 * 判断请求是否属于受限路由（仅 POST；与 Express 默认路由一致：忽略大小写、允许单个末尾斜杠）。
 * 返回对应的限流桶，否则 null。
 */
export function resolveRateLimitBucket(method: string, path: string): RateLimitBucket | null {
  if (method.toUpperCase() !== "POST") return null;
  for (const route of ROUTE_BUCKETS) {
    if (route.pattern.test(path)) return route.bucket;
  }
  return null;
}

/** 取客户端 IP；Express 在 trust proxy 开启时已按 X-Forwarded-For 解析到 req.ip */
export function resolveClientIp(req: Request): string {
  const raw = req.ip ?? req.socket?.remoteAddress ?? "unknown";
  const trimmed = raw.trim();
  return /^::ffff:\d{1,3}(?:\.\d{1,3}){3}$/i.test(trimmed) ? trimmed.slice("::ffff:".length) : trimmed;
}

/** 超限错误：由 app.ts 统一错误处理中间件输出 429 RATE_LIMITED */
export class RateLimitExceededError extends Error {
  readonly status = 429;
  readonly code = RATE_LIMITED_CODE;
  readonly bucket: RateLimitBucket;
  readonly retryAfterSeconds: number;

  constructor(bucket: RateLimitBucket, retryAfterSeconds: number) {
    super(RATE_LIMITED_MESSAGE);
    this.name = "RateLimitExceededError";
    this.bucket = bucket;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface RateLimitMiddlewareOptions {
  /** false 时直接放行（不计数、不加 RateLimit-* 头） */
  enabled: boolean;
  onLimit?: (event: RateLimitEvent) => void;
}

function defaultOnLimit(event: RateLimitEvent): void {
  // 仅记录桶名与方法，不记录请求体/邮箱/密码/玩家消息
  console.warn(`[rate-limit] 429 ${RATE_LIMITED_CODE} bucket=${event.bucket} method=${event.method}`);
}

/**
 * 限流中间件：仅拦截受限 POST 路由；未超限时透传，超限时设置响应头并交由统一错误处理返回 429。
 */
export function createRateLimitMiddleware(
  limiter: RateLimiter,
  options: RateLimitMiddlewareOptions,
): RequestHandler {
  const onLimit = options.onLimit ?? defaultOnLimit;
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!options.enabled) {
      next();
      return;
    }
    const bucket = resolveRateLimitBucket(req.method, req.path);
    if (bucket === null) {
      next();
      return;
    }
    const clientIp = resolveClientIp(req);
    const decision = limiter.check(bucket, clientIp);
    res.setHeader("RateLimit-Limit", String(decision.limit));
    res.setHeader("RateLimit-Remaining", String(decision.remaining));
    res.setHeader("RateLimit-Reset", String(decision.resetSeconds));
    if (decision.allowed) {
      next();
      return;
    }
    res.setHeader("Retry-After", String(decision.retryAfterSeconds));
    try {
      onLimit({ bucket, method: req.method });
    } catch {
      // 日志/回调异常不影响限流响应
    }
    next(new RateLimitExceededError(bucket, decision.retryAfterSeconds));
  };
}
