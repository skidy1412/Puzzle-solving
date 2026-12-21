import type {
  AccountEmailResponse,
  ApiErrorBody,
  AuthCredentials,
  ChapterContent,
  ChaptersResponse,
  ClueEmailRequest,
  ClueEmailResponse,
  HealthResponse,
  LeaderboardsResponse,
  PasswordResetRequestResponse,
  PlayerCredentials,
  PlayerState,
  PutStateResponse,
  SettlementResponse,
  StateResponse,
  UpdateAccountEmailResponse,
  ValidateResponse,
  WalkthroughRequest,
  WalkthroughResponse,
} from "./types";

const API_BASE = "/api";

/** 统一的 API 错误类型（网络错误 code 为 NETWORK_ERROR）。 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

interface RequestOptions {
  method?: "GET" | "POST" | "PUT";
  token?: string;
  body?: unknown;
  signal?: AbortSignal;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", token, body, signal } = options;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch {
    throw new ApiError("无法连接服务器，请检查网络或稍后重试", 0, "NETWORK_ERROR");
  }

  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const errBody = payload as ApiErrorBody | null;
    const code = errBody?.error?.code ?? `HTTP_${response.status}`;
    const message =
      errBody?.error?.message ??
      (response.status >= 500 ? "无法连接服务器，请检查后端服务后重试" : `请求失败（HTTP ${response.status}）`);
    throw new ApiError(message, response.status, code);
  }

  if (payload === null) {
    throw new ApiError("服务器返回了无法解析的数据", response.status, "INVALID_RESPONSE");
  }
  return payload as T;
}

export function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return request<HealthResponse>("/health", { signal });
}

export function createPlayer(): Promise<PlayerCredentials> {
  return request<PlayerCredentials>("/players", { method: "POST", body: {} });
}

export function getPlayerState(
  playerId: string,
  token: string,
): Promise<StateResponse> {
  return request<StateResponse>(`/players/${encodeURIComponent(playerId)}/state`, { token });
}

export function putPlayerState(
  playerId: string,
  token: string,
  state: PlayerState,
): Promise<PutStateResponse> {
  return request<PutStateResponse>(`/players/${encodeURIComponent(playerId)}/state`, {
    method: "PUT",
    token,
    body: { state },
  });
}

export function getChapters(): Promise<ChaptersResponse> {
  return request<ChaptersResponse>("/chapters");
}

export function getChapterContent(chapterId: string): Promise<ChapterContent> {
  return request<ChapterContent>(`/chapters/${encodeURIComponent(chapterId)}/content`);
}

export function validatePuzzle(
  chapterId: string,
  puzzleId: string,
  input: string,
): Promise<ValidateResponse> {
  return request<ValidateResponse>(`/chapters/${encodeURIComponent(chapterId)}/validate`, {
    method: "POST",
    body: { puzzleId, input },
  });
}

/**
 * 发送现实邮箱隐藏线索邮件（POST /api/players/:playerId/clue-email）。
 * 带 Bearer token；body 为 { email, chapterId? }（契约 8.4：chapterId 缺省 chapter-01，每章一次）。
 * 邮箱仅用于本次请求，不得写入存储/日志。
 */
export function sendClueEmail(
  playerId: string,
  token: string,
  email: string,
  chapterId?: string,
): Promise<ClueEmailResponse> {
  const normalizedChapterId = typeof chapterId === "string" ? chapterId.trim() : "";
  const body: ClueEmailRequest = normalizedChapterId ? { email, chapterId: normalizedChapterId } : { email };
  return request<ClueEmailResponse>(`/players/${encodeURIComponent(playerId)}/clue-email`, {
    method: "POST",
    token,
    body,
  });
}

// ---------- M3（契约 9.5）：账号、结算与排行榜 ----------

/**
 * 注册账号：POST /api/accounts/register。请求体含用户名与密码，密码不落盘/不打印。
 * §23.2：email 选填；不传/trim 后为空时请求体不带 email，非空时传 trim 后的邮箱。
 */
export function registerAccount(username: string, password: string, email?: string): Promise<AuthCredentials> {
  const normalizedEmail = typeof email === "string" ? email.trim() : "";
  const body = normalizedEmail ? { username, password, email: normalizedEmail } : { username, password };
  return request<AuthCredentials>("/accounts/register", {
    method: "POST",
    body,
  });
}

/** 登录账号：POST /api/accounts/login（失败统一 401 INVALID_CREDENTIALS）。 */
export function loginAccount(username: string, password: string): Promise<AuthCredentials> {
  return request<AuthCredentials>("/accounts/login", {
    method: "POST",
    body: { username, password },
  });
}

/**
 * 找回密码 Step 1：POST /api/accounts/password-reset/request（§23.2）。
 * 请求体 { username, email }；成功统一返回通用文案，不写本地存储/日志。
 */
export function requestPasswordReset(
  username: string,
  email: string,
): Promise<PasswordResetRequestResponse> {
  return request<PasswordResetRequestResponse>("/accounts/password-reset/request", {
    method: "POST",
    body: { username, email },
  });
}

/**
 * 找回密码 Step 2：POST /api/accounts/password-reset/confirm（§23.2）。
 * 请求体 { username, code, newPassword }；成功返回与登录相同结构的凭证（新 token，供自动登录）。
 */
export function confirmPasswordReset(
  username: string,
  code: string,
  newPassword: string,
): Promise<AuthCredentials> {
  return request<AuthCredentials>("/accounts/password-reset/confirm", {
    method: "POST",
    body: { username, code, newPassword },
  });
}

/** 查询本人当前绑定邮箱：GET /api/accounts/:playerId/email（Bearer 鉴权，§23.2）。 */
export function getAccountEmail(playerId: string, token: string): Promise<AccountEmailResponse> {
  return request<AccountEmailResponse>(`/accounts/${encodeURIComponent(playerId)}/email`, { token });
}

/** 绑定/修改本人邮箱：PUT /api/accounts/:playerId/email（Bearer 鉴权，§23.2）。 */
export function updateAccountEmail(
  playerId: string,
  token: string,
  email: string,
): Promise<UpdateAccountEmailResponse> {
  return request<UpdateAccountEmailResponse>(`/accounts/${encodeURIComponent(playerId)}/email`, {
    method: "PUT",
    token,
    body: { email },
  });
}

/** 提交/刷新通关成绩：POST /api/players/:playerId/settlement（Bearer 鉴权，body {}）。 */
export function submitSettlement(playerId: string, token: string): Promise<SettlementResponse> {
  return request<SettlementResponse>(`/players/${encodeURIComponent(playerId)}/settlement`, {
    method: "POST",
    token,
    body: {},
  });
}

/** 公开排行榜（三榜 Top 50）：GET /api/leaderboards。 */
export function getLeaderboards(): Promise<LeaderboardsResponse> {
  return request<LeaderboardsResponse>("/leaderboards");
}

// ---------- §21.1 煤球暗号攻略 ----------

/**
 * 煤球暗号攻略查询：POST /api/agent/walkthrough（无需玩家 token）。
 * 请求体为 { chapterId, code, progress: { solvedPuzzles, flags } }；
 * 非 2xx 抛出 ApiError（403 INVALID_CODE / 429 RATE_LIMITED / 400 INVALID_REQUEST / 404 CHAPTER_NOT_FOUND）。
 */
export function resolveWalkthrough(
  payload: WalkthroughRequest,
  signal?: AbortSignal,
): Promise<WalkthroughResponse> {
  return request<WalkthroughResponse>("/agent/walkthrough", {
    method: "POST",
    body: payload,
    signal,
  });
}
