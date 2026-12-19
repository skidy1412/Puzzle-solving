/**
 * 中奖弹窗「同一会话只自动弹出一次」的会话标记（sessionStorage，仅存布尔标记，不含任何答案或个人信息）。
 */

const AD_AUTO_SHOWN_KEY = "puzzle-computer:ad-auto-shown";

export function hasAutoShownAd(): boolean {
  try {
    return window.sessionStorage.getItem(AD_AUTO_SHOWN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markAutoShownAd(): void {
  try {
    window.sessionStorage.setItem(AD_AUTO_SHOWN_KEY, "1");
  } catch {
    // ignore
  }
}

export function clearAutoShownAd(): void {
  try {
    window.sessionStorage.removeItem(AD_AUTO_SHOWN_KEY);
  } catch {
    // ignore
  }
}
