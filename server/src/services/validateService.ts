/**
 * 谜题校验纯函数模块（不依赖 Express / 数据库 / 文件系统，便于单元测试）。
 * 规则见 docs/ARCHITECTURE.md 3.7 与 13.3：
 *  - 对 input 与答案值先做 trim()
 *  - exact：区分大小写精确比较
 *  - ci-exact：转小写后比较
 *  - oneOf：命中任一值即成功；ignoreCase 默认 true
 *  - regex：new RegExp(pattern, flags).test(input)
 *  - cardSet（§13.3）：input 解析为卡号集合（1..99），包含全部 required 且不含任何 forbidden（多余卡号允许）
 *  - choiceSet（§13.3）：input 规范化为 `X+Y`（两个不同字母 A-D，忽略大小写/空白），命中 values 任一即成功
 */
import type { PuzzleAnswer } from "../types.js";

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** cardSet 卡号范围与运行期 parseCardSetInput 保持一致：1..99 的整数（BUG-416-11） */
function isCardNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 99;
}

/** 全角数字/字母/加号转半角，便于容忍中文输入法 */
function toHalfWidthInput(raw: string): string {
  return raw
    .replace(/[０-９Ａ-Ｚａ-ｚ＋]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
}

/** 卡号集合输入可容忍的成对包裹符：`[2,3,5]`、`{2,3,5}`、`（2,3,5）` 等 */
const CARD_SET_WRAPPERS: ReadonlyArray<readonly [string, string]> = [
  ["[", "]"],
  ["{", "}"],
  ["(", ")"],
  ["【", "】"],
  ["（", "）"],
  ["［", "］"],
  ["｛", "｝"],
];

/**
 * 解析 cardSet 的 input 为卡号集合。
 * 接受 `2,3,5` / `2 3 5` / `[2,3,5]` / `{2,3,5}` / 中文逗号、顿号、分号分隔等；
 * 每项必须为 1..99 的正整数；忽略重复；空或非法格式返回 null。
 */
export function parseCardSetInput(rawInput: string): Set<number> | null {
  let body = toHalfWidthInput(rawInput).trim();
  if (body.length === 0) return null;
  for (const [open, close] of CARD_SET_WRAPPERS) {
    if (body.startsWith(open) && body.endsWith(close)) {
      body = body.slice(open.length, body.length - close.length).trim();
      break;
    }
  }
  if (body.length === 0) return null;
  // 统一中文逗号/顿号/分号为英文逗号；无逗号类分隔符时以任意空白分隔
  const normalized = body.replace(/[，、;；]/g, ",");
  const rawTokens = normalized.includes(",")
    ? normalized.split(",").map((token) => token.trim())
    : normalized.split(/\s+/);
  const cards = new Set<number>();
  for (const token of rawTokens) {
    if (!/^\d+$/.test(token)) return null;
    const card = Number(token);
    if (!Number.isInteger(card) || card < 1 || card > 99) return null;
    cards.add(card);
  }
  return cards.size > 0 ? cards : null;
}

/**
 * 将 choiceSet 的输入规范化为 `X+Y`（X、Y 为 A-D 且不相同）。
 * 接受 `A+B` / `A + B` / `AB`（忽略大小写与空白）；非法格式或相同字母返回 null。
 */
export function normalizeChoicePair(raw: string): string | null {
  const compact = toHalfWidthInput(raw).replace(/\s+/g, "").toUpperCase();
  const match = /^([A-D])\+?([A-D])$/.exec(compact);
  if (!match) return null;
  const [, first, second] = match;
  if (first === second) return null;
  return `${first}+${second}`;
}

/** 运行时校验一个 answer 配置是否合法（内容加载时使用） */
export function isValidAnswer(value: unknown): value is PuzzleAnswer {
  if (!isPlainObject(value)) return false;
  switch (value.type) {
    case "exact":
    case "ci-exact":
      return typeof value.value === "string" && value.value.trim().length > 0;
    case "oneOf":
      return (
        Array.isArray(value.values) &&
        value.values.length > 0 &&
        value.values.every((item) => typeof item === "string" && item.trim().length > 0) &&
        (value.ignoreCase === undefined || typeof value.ignoreCase === "boolean")
      );
    case "regex": {
      if (typeof value.pattern !== "string" || value.pattern.length === 0) return false;
      if (value.flags !== undefined && typeof value.flags !== "string") return false;
      try {
        // 仅验证正则是否可编译；不使用 g/y 造成跨请求状态问题（每次校验都会新建 RegExp）
        new RegExp(value.pattern, value.flags);
        return true;
      } catch {
        return false;
      }
    }
    case "cardSet":
      return (
        Array.isArray(value.required) &&
        value.required.length > 0 &&
        value.required.every(isCardNumber) &&
        (value.forbidden === undefined ||
          (Array.isArray(value.forbidden) && value.forbidden.every(isCardNumber)))
      );
    case "choiceSet":
      return (
        Array.isArray(value.values) &&
        value.values.length > 0 &&
        value.values.every((item) => typeof item === "string" && item.trim().length > 0) &&
        (value.canonical === undefined || typeof value.canonical === "string")
      );
    default:
      return false;
  }
}

/**
 * 执行答案校验。纯函数：相同输入始终返回相同结果，不修改入参，不泄露答案。
 */
export function validateAnswer(answer: PuzzleAnswer, rawInput: string): boolean {
  const input = rawInput.trim();

  switch (answer.type) {
    case "exact":
      return input === answer.value.trim();

    case "ci-exact":
      return input.toLowerCase() === answer.value.trim().toLowerCase();

    case "oneOf": {
      const ignoreCase = answer.ignoreCase !== false;
      const target = ignoreCase ? input.toLowerCase() : input;
      return answer.values.some((rawValue) => {
        const candidate = rawValue.trim();
        return (ignoreCase ? candidate.toLowerCase() : candidate) === target;
      });
    }

    case "regex": {
      try {
        // 每次新建正则对象，避免 g/y 标志的 lastIndex 状态污染
        const pattern = new RegExp(answer.pattern, answer.flags ?? "");
        return pattern.test(input);
      } catch {
        return false;
      }
    }

    case "cardSet": {
      const cards = parseCardSetInput(rawInput);
      if (!cards) return false;
      const required = answer.required ?? [];
      const forbidden = answer.forbidden ?? [];
      if (required.length === 0) return false;
      if (required.some((card) => !cards.has(card))) return false;
      if (forbidden.some((card) => cards.has(card))) return false;
      return true;
    }

    case "choiceSet": {
      const choice = normalizeChoicePair(rawInput);
      if (!choice) return false;
      return answer.values.some((rawValue) => normalizeChoicePair(rawValue) === choice);
    }

    default:
      return false;
  }
}

export interface ValidateRequestPayload {
  puzzleId: string;
  input: string;
}

/**
 * 解析并校验 POST /api/chapters/:chapterId/validate 请求体。
 * puzzleId 缺失/非字符串/空白 → null（400 INVALID_REQUEST）
 * input 缺失/非字符串 → null（400 INVALID_REQUEST）；input 允许为空字符串（交由校验返回 false）
 */
export function parseValidateRequest(body: unknown): ValidateRequestPayload | null {
  if (!isPlainObject(body)) return null;
  const { puzzleId, input } = body;
  if (typeof puzzleId !== "string") return null;
  const normalizedPuzzleId = puzzleId.trim();
  if (normalizedPuzzleId.length === 0) return null;
  if (typeof input !== "string") return null;
  return { puzzleId: normalizedPuzzleId, input };
}
