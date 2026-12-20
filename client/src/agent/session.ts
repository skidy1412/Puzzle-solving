/**
 * 小黑猫 agent 的页面会话级状态（agent 专属模块）。
 *  - tracker 跨组件挂载保留（切换账户/重播开机/刷新界面不重复问候、不重放事件）；
 *  - resetAllProgress() 调用 resetAgentSession() 显式清空 tracker 并递增 generation，
 *    BlackCatAgent 据此按“首次进入桌面”重新初始化并问候；
 *  - generation 用于让仍然挂载的 BlackCatAgent 也能察觉重置并清空本地对话记录。
 */
import { createProactiveTracker, noteActivity, type ProactiveTracker } from "./proactive";

let tracker: ProactiveTracker = createProactiveTracker();
let generation = 0;

export function getAgentSessionTracker(): ProactiveTracker {
  return tracker;
}

export function setAgentSessionTracker(next: ProactiveTracker): void {
  tracker = next;
}

/** 玩家有互动（打开面板/发消息/点快捷按钮/拖动结束）时调用：重置“久未进展”计时。 */
export function noteAgentActivity(now: number = Date.now()): void {
  tracker = noteActivity(tracker, now);
}

/** 玩家清空游戏进度时调用：丢弃旧会话的问候/事件/统计记录，下一次评估按首次进入桌面打招呼。 */
export function resetAgentSession(): void {
  tracker = createProactiveTracker();
  generation += 1;
}

/** 重置代数：每次 resetAgentSession() +1，供组件检测重置。 */
export function getAgentSessionGeneration(): number {
  return generation;
}
