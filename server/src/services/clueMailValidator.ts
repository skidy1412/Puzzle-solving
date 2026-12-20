/**
 * 线索邮件接口的纯函数校验模块：
 *  - 请求体 { email, chapterId? } 校验（ARCHITECTURE 3.9 + 8.4）
 *  - 存档前置条件 state.chapters[chapterId].flags[requiredFlag] === true
 *    （requiredFlag 取自该章 clueEmail.requiredFlag，缺省 "keyInfoFound"）
 */
import { isPlainObject } from "./validateService.js";

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const MAX_EMAIL_LENGTH = 254;
export const CHAPTER_ONE_ID = "chapter-01";
/** 未提供 chapterId 时的缺省章节（兼容旧客户端） */
export const DEFAULT_CLUE_CHAPTER_ID = CHAPTER_ONE_ID;
/** clueEmail 未配置 requiredFlag 时的缺省前置 flag（第一章旧规则） */
export const DEFAULT_REQUIRED_FLAG = "keyInfoFound";
/** 章节 id 允许字符（与静态素材路由一致） */
export const CHAPTER_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

export type ClueEmailRequestResult =
  | {
      ok: true;
      email: string;
      /**
       * 规范化后的章节 id；缺省为 "chapter-01"。
       * 若客户端传入了 chapterId 但类型/格式非法，则为 null（路由返回 404 CHAPTER_NOT_FOUND）。
       */
      chapterId: string | null;
    }
  | { ok: false };

/**
 * 校验并规范化 POST /api/players/:playerId/clue-email 请求体。
 * 规则：
 *  - 请求体必须是 JSON 对象，email 必须是字符串；trim 后非空、长度 ≤ 254、匹配基本邮箱正则；否则 { ok: false }（400 INVALID_EMAIL）。
 *  - chapterId 可省略（缺省 "chapter-01"）；若提供则必须是符合 [A-Za-z0-9_-]+ 的非空字符串，否则 chapterId 返回 null（404 CHAPTER_NOT_FOUND）。
 * 返回规范化后的邮箱（trim）与章节 id；失败不包含任何回显。
 */
export function parseClueEmailRequest(body: unknown): ClueEmailRequestResult {
  if (!isPlainObject(body)) return { ok: false };
  const raw = body.email;
  if (typeof raw !== "string") return { ok: false };
  const email = raw.trim();
  if (email.length === 0 || email.length > MAX_EMAIL_LENGTH) return { ok: false };
  if (!EMAIL_PATTERN.test(email)) return { ok: false };

  const rawChapterId = body.chapterId;
  if (rawChapterId === undefined) {
    return { ok: true, email, chapterId: DEFAULT_CLUE_CHAPTER_ID };
  }
  if (typeof rawChapterId !== "string") {
    return { ok: true, email, chapterId: null };
  }
  const chapterId = rawChapterId.trim();
  if (chapterId.length === 0 || !CHAPTER_ID_PATTERN.test(chapterId)) {
    return { ok: true, email, chapterId: null };
  }
  return { ok: true, email, chapterId };
}

/** 判断某章存档中 flags[flagName] === true */
export function hasChapterFlag(
  state: Record<string, unknown> | null,
  chapterId: string,
  flagName: string,
): boolean {
  if (!state || flagName.trim().length === 0) return false;
  const chapters = state.chapters;
  if (!isPlainObject(chapters)) return false;
  const chapter = chapters[chapterId];
  if (!isPlainObject(chapter)) return false;
  const flags = chapter.flags;
  if (!isPlainObject(flags)) return false;
  return flags[flagName] === true;
}

/** 判断玩家存档是否已读到第一章关键信息（chapters["chapter-01"].flags.keyInfoFound === true） */
export function hasKeyInfoFound(state: Record<string, unknown> | null): boolean {
  return hasChapterFlag(state, CHAPTER_ONE_ID, DEFAULT_REQUIRED_FLAG);
}

/**
 * 解析某章 clueEmail 的前置 flag：取 clueEmail.requiredFlag；缺省/空白/非法时回退 "keyInfoFound"。
 */
export function resolveRequiredFlag(clueEmail: unknown): string {
  if (
    isPlainObject(clueEmail) &&
    typeof clueEmail.requiredFlag === "string" &&
    clueEmail.requiredFlag.trim().length > 0
  ) {
    return clueEmail.requiredFlag;
  }
  return DEFAULT_REQUIRED_FLAG;
}
