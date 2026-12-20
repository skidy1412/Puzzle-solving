import type { Flags, WhiteCatConfig } from "../api/types";

/**
 * M2（8.3.2）：白猫（小猫.exe）脚本判定纯逻辑。
 * - openingLines：双击小猫.exe 时展示/重看；
 * - twistLines：合并名单完成后自动播放一次；空字符串视为段落停顿，不作为句子显示；
 * - 播放完成写 twistSeenFlag（立即保存），此后刷新不自动重播，仅可“重看”。
 */

/** 规范化台词：去除空字符串（段落停顿）与首尾空白，只保留要显示/朗读的句子。 */
export function getWhiteCatScriptLines(lines: readonly unknown[] | null | undefined): string[] {
  if (!Array.isArray(lines)) return [];
  const result: string[] = [];
  for (const line of lines) {
    if (typeof line !== "string") continue;
    const trimmed = line.replace(/\r\n?/g, "\n").trim();
    if (trimmed.length > 0) result.push(trimmed);
  }
  return result;
}

export function getWhiteCatOpeningLines(config: WhiteCatConfig | null | undefined): string[] {
  return getWhiteCatScriptLines(config?.openingLines);
}

export function getWhiteCatTwistLines(config: WhiteCatConfig | null | undefined): string[] {
  return getWhiteCatScriptLines(config?.twistLines);
}

/** 是否应在进入桌面/合并动画结束后自动播放反转台词（twistTriggerFlag 为 true 且 twistSeenFlag 未 true）。 */
export function shouldAutoPlayTwist(config: WhiteCatConfig | null | undefined, flags: Flags | undefined | null): boolean {
  if (!config) return false;
  const triggerFlag = config.twistTriggerFlag;
  if (typeof triggerFlag !== "string" || triggerFlag.trim().length === 0) return false;
  if (flags?.[triggerFlag] !== true) return false;
  const seenFlag = config.twistSeenFlag;
  if (typeof seenFlag === "string" && seenFlag.trim().length > 0 && flags?.[seenFlag] === true) return false;
  return getWhiteCatTwistLines(config).length > 0;
}

/**
 * BUG-306-02：玩家双击小猫.exe / 请求以 idle 打开时的实际窗口模式。
 * 反转尚未看完（shouldAutoPlayTwist 为真）时必须进入 "twist" 继续播放，
 * 避免把自动反转中的窗口切回 idle 导致 twistSeen 永不写入、主线卡死。
 */
export function resolveWhiteCatOpenMode(
  config: WhiteCatConfig | null | undefined,
  flags: Flags | undefined | null,
): "idle" | "twist" {
  return shouldAutoPlayTwist(config, flags) ? "twist" : "idle";
}

/** 反转台词播放完成时应写入的 flag 键；配置缺失返回 null。 */
export function twistSeenFlagKey(config: WhiteCatConfig | null | undefined): string | null {
  const seenFlag = config?.twistSeenFlag;
  return typeof seenFlag === "string" && seenFlag.trim().length > 0 ? seenFlag : null;
}

/** 把台词按空行分段（保留段落停顿），用于“已播放完成”的静态文本展示。 */
export function toWhiteCatParagraphs(lines: readonly unknown[] | null | undefined): string[][] {
  if (!Array.isArray(lines)) return [];
  const paragraphs: string[][] = [];
  let current: string[] = [];
  for (const line of lines) {
    if (typeof line !== "string") continue;
    const trimmed = line.replace(/\r\n?/g, "\n").trim();
    if (trimmed.length === 0) {
      if (current.length > 0) {
        paragraphs.push(current);
        current = [];
      }
      continue;
    }
    current.push(trimmed);
  }
  if (current.length > 0) paragraphs.push(current);
  return paragraphs;
}
