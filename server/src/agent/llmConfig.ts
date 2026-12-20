/**
 * 可选 LLM 配置（环境变量，契约见 docs/ARCHITECTURE.md 3.10）。
 * 未配置 LLM_API_KEY 时返回 null（/api/agent/chat 返回 503 LLM_NOT_CONFIGURED，前端自动降级到本地规则）。
 * 不打印、不记录 API Key。
 */

export interface LlmConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

export const LLM_TIMEOUT_MS = 12_000;
export const DEFAULT_LLM_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_LLM_MODEL = "gpt-4o-mini";

function readEnvString(env: NodeJS.ProcessEnv, key: string): string {
  const raw = env[key];
  return typeof raw === "string" ? raw.trim() : "";
}

export function parseLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig | null {
  const apiKey = readEnvString(env, "LLM_API_KEY");
  if (apiKey === "") return null;

  const rawBase = readEnvString(env, "LLM_BASE_URL").replace(/\/+$/, "");
  const baseUrl = /^https?:\/\/\S+/i.test(rawBase) ? rawBase : DEFAULT_LLM_BASE_URL;
  const model = readEnvString(env, "LLM_MODEL") || DEFAULT_LLM_MODEL;

  return { apiKey, baseUrl, model, timeoutMs: LLM_TIMEOUT_MS };
}
