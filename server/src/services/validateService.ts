/**
 * 谜题校验纯函数模块（不依赖 Express / 数据库 / 文件系统，便于单元测试）。
 * 规则见 docs/ARCHITECTURE.md 3.7：
 *  - 对 input 与答案值先做 trim()
 *  - exact：区分大小写精确比较
 *  - ci-exact：转小写后比较
 *  - oneOf：命中任一值即成功；ignoreCase 默认 true
 *  - regex：new RegExp(pattern, flags).test(input)
 */
import type { PuzzleAnswer } from "../types.js";

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
