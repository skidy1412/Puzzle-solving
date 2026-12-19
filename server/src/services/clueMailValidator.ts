/**
 * 线索邮件接口的纯函数校验模块：
 *  - 请求体 { email } 校验（ARCHITECTURE 3.9）
 *  - 存档前置条件 chapters["chapter-01"].flags.keyInfoFound === true
 */
import { isPlainObject } from "./validateService.js";

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_EMAIL_LENGTH = 254;
export const CHAPTER_ONE_ID = "chapter-01";

export type ClueEmailRequestResult = { ok: true; email: string } | { ok: false };

/**
 * 校验并规范化 POST /api/players/:playerId/clue-email 请求体。
 * 规则：请求体必须是 JSON 对象，email 必须是字符串；trim 后非空、长度 ≤ 254、匹配基本邮箱正则。
 * 返回规范化后的邮箱（trim）；失败返回 { ok: false }，不包含任何回显。
 */
export function parseClueEmailRequest(body: unknown): ClueEmailRequestResult {
  if (!isPlainObject(body)) return { ok: false };
  const raw = body.email;
  if (typeof raw !== "string") return { ok: false };
  const email = raw.trim();
  if (email.length === 0 || email.length > MAX_EMAIL_LENGTH) return { ok: false };
  if (!EMAIL_PATTERN.test(email)) return { ok: false };
  return { ok: true, email };
}

/** 判断玩家存档是否已读到关键信息（chapters["chapter-01"].flags.keyInfoFound === true） */
export function hasKeyInfoFound(state: Record<string, unknown> | null): boolean {
  if (!state) return false;
  const chapters = state.chapters;
  if (!isPlainObject(chapters)) return false;
  const chapter = chapters[CHAPTER_ONE_ID];
  if (!isPlainObject(chapter)) return false;
  const flags = chapter.flags;
  if (!isPlainObject(flags)) return false;
  return flags.keyInfoFound === true;
}
