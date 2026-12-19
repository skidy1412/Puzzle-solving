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
