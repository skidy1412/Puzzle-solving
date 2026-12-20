import type {
  ApiErrorBody,
  ChapterContent,
  ChaptersResponse,
  ClueEmailRequest,
  ClueEmailResponse,
  HealthResponse,
  PlayerCredentials,
  PlayerState,
  PutStateResponse,
  StateResponse,
  ValidateResponse,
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
