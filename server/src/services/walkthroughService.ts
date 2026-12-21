/**
 * 暗号「今天是周一」攻略答案与解析（ARCHITECTURE §21，纯函数便于单测）。
 *
 *  - 暗号校验：NFKC → trim → 去空白与中英文标点 → 允许可选前缀 暗号/口令/暗语 及冒号
 *    → 允许句末语气词（喵/啦/呀/吧/啊/嘛/哦 等）→ 必须等于「今天是周一」。
 *  - 请求校验：JSON ≤ 8KB、solvedPuzzles ≤ 200 项且每项 ≤ 64 字符、flags 为 plain object ≤ 100 键。
 *  - 完成判定：按 chapter.walkthrough 数组顺序取第一条尚未完成的环节返回；
 *    与客户端进度谓词等价，特殊条目见 §21.2。
 *  - 本模块不记录/打印 code 或 progress，不调用 LLM 或外部请求。
 */
import type { Chapter, WalkthroughEntry } from "../types.js";
import { isPlainObject } from "./validateService.js";

export const WALKTHROUGH_CODE = "今天是周一";
export const WALKTHROUGH_INVALID_CODE_MESSAGE = "暗号不对。再想想，喵。";
export const MAX_WALKTHROUGH_BODY_BYTES = 8 * 1024;
export const MAX_WALKTHROUGH_SOLVED_PUZZLES = 200;
export const MAX_WALKTHROUGH_PUZZLE_ID_LENGTH = 64;
export const MAX_WALKTHROUGH_FLAGS_KEYS = 100;
export const DEFAULT_REQUIRED_NEWS_COUNT = 4;

export interface WalkthroughProgress {
  solvedPuzzles: string[];
  flags: Record<string, unknown>;
}

export interface WalkthroughRequest {
  chapterId: string;
  code: string;
  progress: WalkthroughProgress;
}

export interface WalkthroughSegment {
  id: string;
  title: string;
  where: string;
  answer: string;
  explanation: string[];
}

export interface WalkthroughResult {
  matched: true;
  chapterId: string;
  complete: boolean;
  segment: WalkthroughSegment | null;
  total: number;
  remaining: number;
}

export type WalkthroughValidationResult =
  | { ok: true; request: WalkthroughRequest }
  | { ok: false; message: string };

const CODE_PREFIX_PATTERN = /^(?:暗号|口令|暗语)[:：,，、.\-—]*/u;
const PUNCTUATION_PATTERN = /\p{P}+/gu;
const TRAILING_PARTICLES_PATTERN = /(?:喵|啦|呀|吧|啊|嘛|哦|呢|呐|咯|哟|呗)+$/u;

/**
 * 归一化暗号输入：NFKC → trim → 去空白 → 去可选前缀 → 去中英文标点 → 去句末语气词。
 * 例：「暗号：今天是周一喵！」「口令 今天是周一」「今 天 是 周 一」→「今天是周一」。
 */
export function normalizeWalkthroughCode(input: string): string {
  let text = input.normalize("NFKC").trim();
  text = text.replace(/[\s\u3000]+/gu, "");
  text = text.replace(CODE_PREFIX_PATTERN, "");
  // 前缀与标点顺序：先去掉前缀（含其后的冒号），再去掉全部中英文标点
  text = text.replace(PUNCTUATION_PATTERN, "");
  text = text.replace(CODE_PREFIX_PATTERN, "");
  text = text.replace(TRAILING_PARTICLES_PATTERN, "");
  return text;
}

export function isValidWalkthroughCode(input: string): boolean {
  return normalizeWalkthroughCode(input) === WALKTHROUGH_CODE;
}

function jsonByteLength(value: unknown): number {
  try {
    const serialized = JSON.stringify(value);
    return serialized === undefined ? Number.POSITIVE_INFINITY : Buffer.byteLength(serialized, "utf8");
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/**
 * 校验 POST /api/agent/walkthrough 请求体（§21.1）。
 * progress.solvedPuzzles / progress.flags 缺省按空处理（§21.2 注）；类型/超限非法 → 400。
 */
export function validateWalkthroughRequest(body: unknown): WalkthroughValidationResult {
  if (!isPlainObject(body)) {
    return { ok: false, message: "请求体必须是 JSON 对象" };
  }
  if (jsonByteLength(body) > MAX_WALKTHROUGH_BODY_BYTES) {
    return { ok: false, message: "请求体 JSON 不能超过 8KB" };
  }
  if (typeof body.chapterId !== "string" || body.chapterId.trim().length === 0) {
    return { ok: false, message: "chapterId 必须是非空字符串" };
  }
  if (typeof body.code !== "string") {
    return { ok: false, message: "code 必须是字符串" };
  }
  if (!isPlainObject(body.progress)) {
    return { ok: false, message: "progress 必须是对象" };
  }

  const rawSolved = body.progress.solvedPuzzles;
  let solvedPuzzles: string[] = [];
  if (rawSolved !== undefined) {
    if (!Array.isArray(rawSolved)) {
      return { ok: false, message: "progress.solvedPuzzles 必须是字符串数组" };
    }
    if (rawSolved.length > MAX_WALKTHROUGH_SOLVED_PUZZLES) {
      return { ok: false, message: `progress.solvedPuzzles 最多 ${MAX_WALKTHROUGH_SOLVED_PUZZLES} 项` };
    }
    for (const item of rawSolved) {
      if (typeof item !== "string") {
        return { ok: false, message: "progress.solvedPuzzles 必须是字符串数组" };
      }
      if (item.length > MAX_WALKTHROUGH_PUZZLE_ID_LENGTH) {
        return {
          ok: false,
          message: `progress.solvedPuzzles 每项不能超过 ${MAX_WALKTHROUGH_PUZZLE_ID_LENGTH} 字符`,
        };
      }
    }
    solvedPuzzles = [...(rawSolved as string[])];
  }

  const rawFlags = body.progress.flags;
  let flags: Record<string, unknown> = {};
  if (rawFlags !== undefined) {
    if (!isPlainObject(rawFlags)) {
      return { ok: false, message: "progress.flags 必须是对象" };
    }
    if (Object.keys(rawFlags).length > MAX_WALKTHROUGH_FLAGS_KEYS) {
      return { ok: false, message: `progress.flags 最多 ${MAX_WALKTHROUGH_FLAGS_KEYS} 个键` };
    }
    flags = { ...rawFlags };
  }

  return {
    ok: true,
    request: {
      chapterId: body.chapterId.trim(),
      code: body.code,
      progress: { solvedPuzzles, flags },
    },
  };
}

function flagTrue(progress: WalkthroughProgress, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(progress.flags, key) && progress.flags[key] === true;
}

function puzzleSolved(progress: WalkthroughProgress, puzzleId: string): boolean {
  return progress.solvedPuzzles.includes(puzzleId);
}

function flagOrPuzzle(progress: WalkthroughProgress, flagKey: string, puzzleId: string): boolean {
  return flagTrue(progress, flagKey) || puzzleSolved(progress, puzzleId);
}

/** 兼容对象 { "news-1": true } 与数组 ["news-1"]（与客户端 countNewsClues 一致） */
export function countNewsClues(progress: WalkthroughProgress): number {
  const raw = progress.flags.newsClues;
  if (Array.isArray(raw)) {
    return raw.filter((item) => typeof item === "string" && item.length > 0).length;
  }
  if (isPlainObject(raw)) {
    return Object.values(raw).filter((value) => value === true).length;
  }
  return 0;
}

/** 旧闻收集目标数：webSearch.gate.requiresCollected 长度，缺省 4（§21.2） */
export function requiredNewsCount(chapter: Chapter): number {
  const requires = chapter.webSearch?.gate?.requiresCollected;
  if (Array.isArray(requires) && requires.length > 0) {
    return requires.length;
  }
  return DEFAULT_REQUIRED_NEWS_COUNT;
}

type CompletionCheck = (progress: WalkthroughProgress, chapter: Chapter) => boolean;

const COMPLETION_CHECKS: Record<string, CompletionCheck> = {
  // ---- chapter-01 ----
  "wt-owner-password": (p) => flagOrPuzzle(p, "ownerUnlocked", "pz-owner-password"),
  "wt-mysql-login": (p) => flagOrPuzzle(p, "mysqlLoggedIn", "pz-mysql-login"),
  "wt-mail-login": (p) => flagOrPuzzle(p, "mailBoxOpened", "pz-mail-login"),
  "wt-encrypted-memo": (p) => flagOrPuzzle(p, "encryptedMemoUnlocked", "pz-encrypted-memo"),
  "wt-mail-send": (p) => flagOrPuzzle(p, "mailReplySent", "pz-mail-send"),
  "wt-site-login": (p) =>
    (flagTrue(p, "siteAdminLoggedIn") || puzzleSolved(p, "pz-site-admin-login")) &&
    (flagTrue(p, "siteZhouLoggedIn") || puzzleSolved(p, "pz-site-zhou-login")),
  "wt-ddos": (p) => flagOrPuzzle(p, "ddosStopped", "pz-ddos-stop"),
  "wt-capture": (p) => flagTrue(p, "packetCaptured"),
  "wt-zhou-mail": (p) => flagOrPuzzle(p, "zhouMailOpened", "pz-zhou-mail-login"),
  "wt-commit-forge": (p) => flagOrPuzzle(p, "commitForgedFound", "pz-commit-forge"),

  // ---- chapter-02 ----
  "wt-recycle": (p) => flagOrPuzzle(p, "memoRestored", "pz2-recycle-name"),
  "wt-zip": (p) => flagOrPuzzle(p, "zipOpened", "pz2-zip-password"),
  "wt-log-gap": (p) => flagOrPuzzle(p, "logGapSolved", "pz2-log-gap"),
  "wt-ghost-entry": (p) => flagOrPuzzle(p, "ghostEntryFound", "pz2-ghost-entry"),
  "wt-duty": (p) => flagOrPuzzle(p, "dutySolved", "pz2-duty-table"),
  "wt-2026-search": (p, chapter) =>
    countNewsClues(p) >= requiredNewsCount(chapter) ||
    flagTrue(p, "passphraseAccepted") ||
    flagTrue(p, "returnedToZhou"),
  "wt-2026-source": (p) =>
    flagTrue(p, "viewedZhouyiLog") ||
    flagTrue(p, "passphraseAccepted") ||
    flagTrue(p, "returnedToZhou"),
  "wt-passphrase": (p) =>
    flagTrue(p, "passphraseAccepted") ||
    puzzleSolved(p, "pz2-passphrase") ||
    flagTrue(p, "returnedToZhou"),
  "wt-shadow": (p) =>
    flagTrue(p, "shadowLoggedIn") ||
    puzzleSolved(p, "pz2-shadow-account") ||
    flagTrue(p, "downloaded:handover.part1"),
  "wt-access-card": (p) => flagOrPuzzle(p, "cardIdentified", "pz2-access-card"),
  "wt-merge": (p) => flagTrue(p, "handoverMerged"),
  "wt-cleanup": (p) => flagTrue(p, "filesRescued"),

  // ---- chapter-03 ----
  "wt3-login": (p) => flagOrPuzzle(p, "chenLoggedIn", "pz3-boot"),
  "wt3-zip-session": (p) => flagOrPuzzle(p, "sessionOpened", "pz3-zip-session"),
  "wt3-vss": (p) => flagOrPuzzle(p, "vssRestored", "pz3-vss"),
  "wt3-diff": (p) => flagOrPuzzle(p, "filterDiffed", "pz3-diff"),
  "wt3-pivot": (p) => flagOrPuzzle(p, "pivotFound", "pz3-pivot"),
  "wt3-forgery": (p) => flagOrPuzzle(p, "forgeryFound", "pz3-forgery"),
  "wt3-receipt": (p) => flagOrPuzzle(p, "realExportFound", "pz3-receipt"),
  "wt3-signature": (p) => flagOrPuzzle(p, "signatureFound", "pz3-signature"),
  "wt3-outlook": (p) => flagTrue(p, "outlookRepaired"),
  "wt3-drawer": (p) => flagTrue(p, "drawerOpened"),
  "wt3-audit": (p) => flagOrPuzzle(p, "chainBuilt", "pz3-audit"),
  "wt3-bridge": (p) => flagOrPuzzle(p, "submitted", "pz3-bridge"),
};

/** 判定单个 walkthrough 环节是否已完成（未知 id 视为未完成） */
export function isWalkthroughEntryComplete(
  entryId: string,
  progress: WalkthroughProgress,
  chapter: Chapter,
): boolean {
  const check = COMPLETION_CHECKS[entryId];
  return check ? check(progress, chapter) : false;
}

function toSegment(entry: WalkthroughEntry): WalkthroughSegment {
  return {
    id: entry.id,
    title: entry.title,
    where: entry.where,
    answer: entry.answer,
    explanation: [...entry.explanation],
  };
}

/**
 * 按 chapter.walkthrough 顺序返回第一条尚未完成的环节；全都完成返回 complete:true。
 * remaining = 含当前在内尚未完成的条数；total = 总条数。
 */
export function resolveWalkthrough(
  chapter: Chapter,
  progress: WalkthroughProgress,
): WalkthroughResult {
  const entries = chapter.walkthrough ?? [];
  const pending = entries.filter((entry) => !isWalkthroughEntryComplete(entry.id, progress, chapter));
  const total = entries.length;
  if (pending.length === 0) {
    return {
      matched: true,
      chapterId: chapter.id,
      complete: true,
      segment: null,
      total,
      remaining: 0,
    };
  }
  return {
    matched: true,
    chapterId: chapter.id,
    complete: false,
    segment: toSegment(pending[0]),
    total,
    remaining: pending.length,
  };
}
