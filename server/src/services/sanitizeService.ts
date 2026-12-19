/**
 * 脱敏纯函数模块：下发章节内容前移除所有 puzzles[].answer。
 * 规则见 docs/ARCHITECTURE.md 4.1：
 *  - 深拷贝章节对象
 *  - 删除每个 puzzles[i].answer 字段（保留 id、title）
 *  - 不得出现 "answer" 键、校验规则字段
 *  - 其他字段原样返回，不修改原对象
 */
import type { Chapter, PublicChapter, PublicPuzzle, Puzzle } from "../types.js";

/** 对单个谜题条目脱敏（返回新对象，不修改入参） */
export function sanitizePuzzle(puzzle: Puzzle): PublicPuzzle {
  const clone: Record<string, unknown> = { ...puzzle };
  delete clone.answer;
  return clone as unknown as PublicPuzzle;
}

/** 深拷贝章节内容并移除全部答案/校验规则字段 */
export function sanitizeChapter(chapter: Chapter): PublicChapter {
  const cloned = structuredClone(chapter);
  const puzzles: PublicPuzzle[] = cloned.puzzles.map((puzzle) => sanitizePuzzle(puzzle));
  return { ...cloned, puzzles };
}
