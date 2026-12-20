import type { Flags, MergeConfig } from "../api/types";

/**
 * M2（8.3.8）：桌面文件拖拽合并名单纯逻辑。
 * 把 merge.fileIds 中的一份拖到另一份上触发合并；只持有一份时提示 missingText（不写 flag、不计数）。
 */

export type MergeDropResult = "merge" | "missing" | "none";

export function isMergeDone(merge: MergeConfig | null | undefined, flags: Flags | undefined | null): boolean {
  const flag = merge?.flag;
  if (typeof flag !== "string" || flag.trim().length === 0) return false;
  return flags?.[flag] === true;
}

/** 合并成功写入的 flag 键；配置缺失时返回 null。 */
export function mergeSuccessFlag(merge: MergeConfig | null | undefined): string | null {
  const flag = merge?.flag;
  return typeof flag === "string" && flag.trim().length > 0 ? flag : null;
}

/**
 * 判定一次拖放：
 * - 拖放双方正好是 merge.fileIds 的全部成员（且当前可见）→ "merge"；
 * - 只有一方属于 merge.fileIds（仅持有一份 / 拖到非目标文件）→ "missing"；
 * - 与合并无关（同一图标、无关文件、配置不足）→ "none"。
 */
export function evaluateMergeDrop(
  sourceId: string | null | undefined,
  targetId: string | null | undefined,
  merge: MergeConfig | null | undefined,
  visibleIds?: Iterable<string>,
): MergeDropResult {
  const required = (merge?.fileIds ?? []).filter((id): id is string => typeof id === "string" && id.length > 0);
  if (required.length < 2) return "none";
  if (!sourceId || !targetId || sourceId === targetId) return "none";
  const requiredSet = new Set(required);
  const sourceIn = requiredSet.has(sourceId);
  const targetIn = requiredSet.has(targetId);
  if (!sourceIn && !targetIn) return "none";
  if (!sourceIn || !targetIn) return "missing";
  if (required.length !== 2) return "missing";
  if (visibleIds) {
    const visible = new Set(visibleIds);
    if (!visible.has(sourceId) || !visible.has(targetId)) return "missing";
  }
  return "merge";
}
