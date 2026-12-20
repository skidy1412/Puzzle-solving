import { useBrowserSession } from "./browserSession";
import { useGameStore } from "./gameStore";
import { useMailSession } from "./mailSession";
import { useSettlementStore } from "./settlementStore";
import { useTerminalSession } from "./terminalSession";
import { useUiStore } from "./uiStore";

/** 清空各应用会话状态（注销、切换用户、重置进度时调用）。 */
export function resetAllAppSessions(): void {
  useTerminalSession.getState().reset();
  useMailSession.getState().reset();
  useBrowserSession.getState().reset();
}

/** 注销 / 切换用户：关闭所有窗口、清空会话、置 currentAccountId=null 并保存，回到登录界面。 */
export function logoutToLogin(): void {
  resetAllAppSessions();
  useUiStore.getState().closeAllWindows();
  useGameStore.getState().logout();
}

/** 切换章节：由 gameStore 统一加载目标内容、清理跨章会话态、写存档并播放目标章节 boot。 */
export function switchToChapter(chapterId: string): Promise<boolean> {
  return useGameStore.getState().switchChapter(chapterId);
}

/** 重置当前章节：由 gameStore 仅重置当前章节 state，清理会话与窗口后重播当前章节 boot。 */
export function resetCurrentChapter(): void {
  useGameStore.getState().resetCurrentChapter();
}

/**
 * 重置全部进度：由 gameStore 统一清空会话与窗口、清除弹窗/CodeHub 会话标记、
 * 重置小黑猫会话 tracker、重建初始存档（回到第一章）并重播第一章 boot。
 */
export function resetAllProgress(): void {
  void useGameStore.getState().resetAllProgress();
}

/**
 * M3：切换账号 / 退出登录。
 * 先尽力保存当前进度（由 gameStore.switchAccount 处理），再清除本地凭证、清空会话/窗口/结算面板并回到 auth 界面；
 * 不清除服务端数据，重新登录同一账号可恢复云端存档。
 */
export function switchToAuth(): Promise<void> {
  useSettlementStore.getState().reset();
  useUiStore.getState().closeAllWindows();
  return useGameStore.getState().switchAccount();
}
