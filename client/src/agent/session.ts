/**
 * 小黑猫 agent 的页面会话级状态（agent 专属模块）。
 *  - tracker 跨组件挂载保留（切换账户/重播开机/刷新界面不重复问候、不重放事件）；
 *  - resetAllProgress() / resetCurrentChapter() 调用 resetAgentSession() 显式清空 tracker 并递增 generation，
 *    BlackCatAgent 据此按“首次进入桌面”重新初始化并问候；
 *  - generation 用于让仍然挂载的 BlackCatAgent 也能察觉重置并清空本地对话记录；
 *  - 第一章（v1.1，ch1: 前缀）、第二章（ch2: 前缀）与第三章（ch3: 前缀）一次性主动台词
 *    （seenKeys 中 ch1:/ch2:/ch3: 前缀的 key）同步持久化到 sessionStorage：
 *    刷新页面不重复（同标签页），重置进度（resetAgentSession）后清空 → 可重新触发。
 */
import { CH2_SEEN_PREFIX } from "./chapter02";
import { CH3_SEEN_PREFIX } from "./chapter03";
import { createProactiveTracker, noteActivity, type ProactiveTracker } from "./proactive";
import { CH1_SEEN_PREFIX } from "./progress";
import { clearCh2SilenceAsked } from "./silence";

export const AGENT_HEARD_STORAGE_KEY = "puzzle-computer:agent-heard";

let generation = 0;

function getSessionStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function filterPersistedKeys(keys: readonly unknown[]): string[] {
  const unique = new Set<string>();
  for (const key of keys) {
    if (typeof key !== "string") continue;
    if (
      key.startsWith(CH2_SEEN_PREFIX) ||
      key.startsWith(CH1_SEEN_PREFIX) ||
      key.startsWith(CH3_SEEN_PREFIX)
    ) {
      unique.add(key);
    }
  }
  return [...unique];
}

export function loadPersistedAgentKeys(): string[] {
  const storage = getSessionStorage();
  if (!storage) return [];
  try {
    const raw = storage.getItem(AGENT_HEARD_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return filterPersistedKeys(parsed);
  } catch {
    return [];
  }
}

export function savePersistedAgentKeys(keys: readonly unknown[]): void {
  const storage = getSessionStorage();
  if (!storage) return;
  try {
    const persisted = filterPersistedKeys(keys);
    if (persisted.length === 0) storage.removeItem(AGENT_HEARD_STORAGE_KEY);
    else storage.setItem(AGENT_HEARD_STORAGE_KEY, JSON.stringify(persisted));
  } catch {
    // sessionStorage 不可用时忽略（仅影响刷新后的去重）
  }
}

function createSessionTracker(): ProactiveTracker {
  const tracker = createProactiveTracker();
  tracker.seenKeys = loadPersistedAgentKeys();
  return tracker;
}

let tracker: ProactiveTracker = createSessionTracker();

export function getAgentSessionTracker(): ProactiveTracker {
  return tracker;
}

export function setAgentSessionTracker(next: ProactiveTracker): void {
  tracker = next;
  savePersistedAgentKeys(next.seenKeys);
}

/** 玩家有互动（打开面板/发消息/点快捷按钮/拖动结束）时调用：重置“久未进展”计时。 */
export function noteAgentActivity(now: number = Date.now()): void {
  tracker = noteActivity(tracker, now);
}

/** 玩家清空游戏进度时调用：丢弃旧会话的问候/事件/统计记录，下一次评估按首次进入桌面打招呼。 */
export function resetAgentSession(): void {
  tracker = createProactiveTracker();
  generation += 1;
  savePersistedAgentKeys([]);
  // 黑猫第二章“沉默”已问记录一并清空：重置后再问“周一是谁”重新沉默一次
  clearCh2SilenceAsked();
}

/** 重置代数：每次 resetAgentSession() +1，供组件检测重置。 */
export function getAgentSessionGeneration(): number {
  return generation;
}
