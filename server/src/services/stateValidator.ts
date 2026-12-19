/**
 * 玩家存档 state 校验纯函数模块。
 * 规则见 docs/ARCHITECTURE.md 3.4：
 *  - state 必须是 JSON 对象（非数组/null）
 *  - 序列化后 UTF-8 字节数 ≤ 256KB
 */
import { isPlainObject } from "./validateService.js";

export const MAX_STATE_BYTES = 256 * 1024;

export type StateValidationResult =
  | { ok: true; state: Record<string, unknown>; bytes: number }
  | { ok: false; reason: string };

/** 校验 PUT /api/players/:playerId/state 的请求体 */
export function validateStatePayload(body: unknown): StateValidationResult {
  if (!isPlainObject(body)) {
    return { ok: false, reason: "请求体必须是 JSON 对象" };
  }
  const state = body.state;
  if (!isPlainObject(state)) {
    return { ok: false, reason: "state 必须是 JSON 对象（不能为数组或 null）" };
  }

  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(state);
  } catch {
    return { ok: false, reason: "state 无法序列化为 JSON" };
  }
  if (typeof serialized !== "string") {
    return { ok: false, reason: "state 无法序列化为 JSON" };
  }

  const bytes = Buffer.byteLength(serialized, "utf8");
  if (bytes > MAX_STATE_BYTES) {
    return { ok: false, reason: "state 序列化后超过 256KB 限制" };
  }

  return { ok: true, state, bytes };
}
