/**
 * 启动首屏注册提醒（ARCHITECTURE §20）。
 * - 仅在 phase === "auth"（无本地账号凭证）且本机未看过提醒时显示；
 * - 关闭后写 localStorage 标记（只存 "1"，不存任何账号/密码/游戏存档）；
 * - localStorage 不可用或读写抛错时降级为内存标记（本次会话只弹一次），不抛错阻断；
 * - 不写入/修改游戏存档 state，不新增 flags，旧存档兼容。
 */

export const AUTH_REMINDER_STORAGE_KEY = "xp-auth-reminder-seen";

export type AuthReminderChoice = "register" | "login";
export type AuthTab = "register" | "login";

/** localStorage 不可用时的内存降级标记：本次页面会话内关闭过一次即不再自动弹。 */
let sessionSeen = false;

function getStorage(): Pick<Storage, "getItem" | "setItem"> | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

/** 纯函数：提醒是否应显示——仅 auth 阶段且尚未看过。 */
export function shouldShowAuthReminder(phase: string, seen: boolean): boolean {
  return phase === "auth" && !seen;
}

/** 本机是否已看过提醒（已写 localStorage 或内存降级标记为已看）。任何读取异常都视为未看过。 */
export function hasSeenAuthReminder(): boolean {
  if (sessionSeen) return true;
  const storage = getStorage();
  if (!storage) return false;
  try {
    return storage.getItem(AUTH_REMINDER_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** 关闭提醒时调用：先置内存标记，再尽力写 localStorage；写入失败静默降级。 */
export function markAuthReminderSeen(): void {
  sessionSeen = true;
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(AUTH_REMINDER_STORAGE_KEY, "1");
  } catch {
    // localStorage 不可用/配额满/隐私模式：保持内存标记（本次会话只弹一次）
  }
}

/**
 * 纯函数：点击提醒按钮后的界面去向。
 * 【去注册】→ 注册页签；【已有账号，去登录】→ 登录页签；两者都关闭提醒。
 */
export function resolveAuthReminderChoice(choice: AuthReminderChoice): { tab: AuthTab; close: boolean } {
  return { tab: choice === "login" ? "login" : "register", close: true };
}

/** 仅测试使用：重置内存降级标记。 */
export function resetAuthReminderSession(): void {
  sessionSeen = false;
}
