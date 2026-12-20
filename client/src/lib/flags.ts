import type { Flags } from "../api/types";

/** 读取布尔 flag（仅严格等于 true 视为已触发）。 */
export function flagIsTrue(flags: Flags | undefined | null, key: string): boolean {
  return flags?.[key] === true;
}

/** 读取渐进提示的已显示级数（非法值按 0 处理）。 */
export function getHintLevel(flags: Flags | undefined | null, hintId: string): number {
  const raw = flags?.hintLevels;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return 0;
  const value = (raw as Record<string, unknown>)[hintId];
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

/** 返回更新后的 hintLevels 对象（不修改原对象）。 */
export function withHintLevel(flags: Flags | undefined | null, hintId: string, level: number): Record<string, number> {
  const base: Record<string, number> = {};
  const raw = flags?.hintLevels;
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
        base[key] = Math.floor(value);
      }
    }
  }
  base[hintId] = Math.max(0, Math.floor(level));
  return base;
}

/**
 * 通用可见条件解析（M2 契约 8.2）：复用邮件 condition 的语法 "flag:<name>"。
 * 条件为空/未知时按可见处理；flag 仅在严格等于 true 时视为满足。
 */
export function matchesCondition(condition: string | null | undefined, flags: Flags | undefined | null): boolean {
  if (!condition) return true;
  if (!condition.startsWith("flag:")) return true;
  const key = condition.slice("flag:".length).trim();
  return flags?.[key] === true;
}
