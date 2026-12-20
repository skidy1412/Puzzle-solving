/**
 * 提示选择（纯逻辑）：基于 chapter.json 的 hints 数据 + 只读进度，
 * 按主线顺序挑选“当前最相关且还有下一级”的提示；不直接贴答案。
 */
import type { Hint } from "../api/types";
import { getHintLevel } from "../lib/flags";
import {
  CH2_HINT_ORDER,
  isCh2HintPending,
  isChapter02Progress,
} from "./chapter02";
import {
  isDdosStopped,
  isDdosTriggered,
  isEncryptedMemoUnlocked,
  isMailBoxOpened,
  isMailReplySent,
  isMysqlLoggedIn,
  isOwnerUnlocked,
  isPacketCaptured,
  isSiteAdminLoggedIn,
  isSiteZhouLoggedIn,
  isZhouMailOpened,
} from "./progress";
import type { AgentProgress } from "./types";

/** 第一章 9 条提示 + 第二章 11 条提示（v0.3 追加 hint-log-gap / hint-access-card / hint-cleanup；id 契约见 ARCHITECTURE 8.3.10/8.3.11 与 §10）。 */
export const HINT_ORDER = [
  "hint-owner-password",
  "hint-mysql-login",
  "hint-mail-login",
  "hint-encrypted-memo",
  "hint-mail-send",
  "hint-site-login",
  "hint-ddos",
  "hint-capture",
  "hint-zhou-mail",
  ...CH2_HINT_ORDER,
] as const;

const HINT_RANK: Record<string, number> = HINT_ORDER.reduce<Record<string, number>>((acc, id, index) => {
  acc[id] = index;
  return acc;
}, {});

export function hintRank(hintId: string): number {
  const rank = HINT_RANK[hintId];
  return rank === undefined ? Number.MAX_SAFE_INTEGER : rank;
}

/** 某条提示当前是否与玩家的待办相关（未解决/尚未到阶段则不相关）。 */
export function isHintPending(hintId: string, p: AgentProgress, newsTotal?: number): boolean {
  if (isChapter02Progress(p)) return isCh2HintPending(hintId, p, newsTotal);
  switch (hintId) {
    case "hint-owner-password":
      return !isOwnerUnlocked(p);
    case "hint-mysql-login":
      return isOwnerUnlocked(p) && !isMysqlLoggedIn(p);
    case "hint-mail-login":
      return isOwnerUnlocked(p) && !isMailBoxOpened(p);
    case "hint-encrypted-memo":
      return isOwnerUnlocked(p) && !isEncryptedMemoUnlocked(p);
    case "hint-mail-send":
      return isMailBoxOpened(p) && !isMailReplySent(p);
    case "hint-site-login":
      return isMailReplySent(p) && !(isSiteAdminLoggedIn(p) && isSiteZhouLoggedIn(p));
    case "hint-ddos":
      return isDdosTriggered(p) && !isDdosStopped(p);
    case "hint-capture":
    case "hint-zhou-mail":
      return isPacketCaptured(p) && !isZhouMailOpened(p);
    default:
      return false;
  }
}

/** 当前已揭示的提示级数（读取 flags.hintLevels，越界夹到 steps 长度以内）。 */
export function hintLevelForProgress(p: AgentProgress, hintId: string, totalSteps?: number): number {
  const raw = getHintLevel({ hintLevels: p.hintLevels }, hintId);
  if (totalSteps === undefined) return raw;
  return Math.min(Math.max(0, Math.floor(totalSteps)), raw);
}

export function getActiveHints(p: AgentProgress, hints: Hint[], newsTotal?: number): Hint[] {
  return hints
    .filter((hint) => isHintPending(hint.id, p, newsTotal))
    .sort((a, b) => hintRank(a.id) - hintRank(b.id));
}

export interface HintSelection {
  /** 可揭示下一级的提示；没有则为 null。 */
  hint: Hint | null;
  /** 当前已显示级数（也是将要揭示的步骤下标）。 */
  level: number;
  total: number;
  /** 当前待办中已经全部看完的提示（用于“换方向/下一目标”文案）。 */
  exhaustedActive: Hint[];
  activeHints: Hint[];
}

/**
 * 选择下一条要揭示的提示：
 *  - 按主线顺序遍历当前待办提示，取第一条“还有下一级”的；
 *  - 同一级不重复（已显示级数来自 flags.hintLevels）；
 *  - 所有待办提示都看完后 hint 为 null，但返回 exhaustedActive 供文案换方向。
 */
export function chooseNextHint(
  p: AgentProgress,
  hints: Hint[],
  newsTotal?: number,
): HintSelection {
  const activeHints = getActiveHints(p, hints, newsTotal);
  const exhaustedActive: Hint[] = [];
  for (const hint of activeHints) {
    const total = hint.steps.length;
    const level = hintLevelForProgress(p, hint.id, total);
    if (total > 0 && level < total) {
      return { hint, level, total, exhaustedActive, activeHints };
    }
    if (total > 0 && level >= total) {
      exhaustedActive.push(hint);
    }
  }
  return { hint: null, level: 0, total: 0, exhaustedActive, activeHints };
}

/** 把提示步骤格式化为黑猫的回复文案（提示内容只来自 chapter.json，不自行拼接答案）。 */
export function formatHintStep(hint: Hint, stepIndex: number, level: number, total: number): string {
  const stepText = hint.steps[stepIndex] ?? "";
  return `「${hint.title}」· 提示 ${level + 1}/${total}：\n${stepText}`;
}
