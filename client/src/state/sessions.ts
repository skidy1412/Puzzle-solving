import { resetAgentSession } from "../agent/session";
import { clearAutoShownAd } from "../lib/adMarker";
import { clearCodehubSessionMarker, useBrowserSession } from "./browserSession";
import { useGameStore } from "./gameStore";
import { useMailSession } from "./mailSession";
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

/** 重置进度：清空会话与窗口、清除弹窗会话标记、重置小黑猫会话 tracker、重建初始存档并重播开机画面。 */
export function resetAllProgress(): void {
  resetAllAppSessions();
  resetAgentSession();
  clearAutoShownAd();
  clearCodehubSessionMarker();
  useUiStore.getState().closeAllWindows();
  useGameStore.getState().resetProgress();
}
