/**
 * 开机画面（boot.lines）的纯逻辑状态机：
 * 首行短暂延迟后出现并停住；之后每按一次 Enter 只显示下一行（绝不自动推进、不可一键跳过）；
 * 最后一行按 Enter 才标记完成。组件只负责定时器与键盘事件接线。
 */

export const DEFAULT_BOOT_DELAY_MS = 300;

export const BOOT_HINT_CONTINUE = "按 Enter 继续…";
export const BOOT_HINT_LAST_LOGIN = "按 Enter 进入登录…";
export const BOOT_HINT_LAST_DESKTOP = "按 Enter 返回桌面…";
/** T-455（§22）：触屏设备上的开机画面提示（点击屏幕任意位置逐行推进，与 Enter 等价）。 */
export const BOOT_HINT_TOUCH_CONTINUE = "点击屏幕继续…";
export const BOOT_HINT_TOUCH_LAST_LOGIN = "点击屏幕进入登录…";
export const BOOT_HINT_TOUCH_LAST_DESKTOP = "点击屏幕返回桌面…";

export interface BootLineLike {
  text: string;
  delayMs?: number;
}

export interface BootProgress {
  total: number;
  /** 当前已显示的行数（累积显示） */
  shown: number;
  /** 最后一行上按 Enter 后置为 true */
  completed: boolean;
}

/** 单行显示前延迟：非法/缺省回退 300ms，负值归零。 */
export function resolveBootLineDelayMs(line: { delayMs?: number } | null | undefined): number {
  const raw = line?.delayMs;
  if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_BOOT_DELAY_MS;
  return Math.max(0, raw);
}

/** 初始进度：空 lines 直接视为完成（组件随即结束开机画面）。 */
export function createBootProgress(totalLines: number): BootProgress {
  const total = Number.isFinite(totalLines) ? Math.max(0, Math.floor(totalLines)) : 0;
  return { total, shown: 0, completed: total === 0 };
}

/** 显示首行（只显示一行后停住，等待玩家 Enter）。 */
export function revealBootLine(progress: BootProgress): BootProgress {
  if (progress.completed || progress.total <= 0 || progress.shown > 0) return progress;
  return { ...progress, shown: 1 };
}

/**
 * 玩家按一次 Enter 推进：
 * - 未显示首行（首行延迟尚未结束）或已完成：不变；
 * - 已显示当前行且后面还有行：只多显示一行；
 * - 已显示最后一行：标记完成（由组件触发 finishBoot）。
 */
export function advanceBootProgress(progress: BootProgress): BootProgress {
  if (progress.completed || progress.total <= 0 || progress.shown <= 0) return progress;
  if (progress.shown < progress.total) {
    return { ...progress, shown: progress.shown + 1 };
  }
  return { ...progress, completed: true };
}

/**
 * 底部提示文字：未出现首行或已完成时不显示。
 * touchHint（T-455）：传入时表示触屏设备，末行显示 touchHint、中间行显示“点击屏幕继续…”。
 */
export function getBootHint(
  progress: BootProgress,
  lastHint: string = BOOT_HINT_LAST_LOGIN,
  touchHint?: string,
): string | null {
  if (progress.completed || progress.shown <= 0) return null;
  if (progress.shown >= progress.total) return touchHint ?? lastHint;
  return touchHint ? BOOT_HINT_TOUCH_CONTINUE : BOOT_HINT_CONTINUE;
}

export interface BootKeyEventLike {
  key: string;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

/**
 * 是否应推进开机画面：仅非重复、非输入法组合、无修饰键的 Enter；
 * 空格/点击/其它按键一律忽略。
 */
export function isBootAdvanceKey(event: BootKeyEventLike): boolean {
  if (event.key !== "Enter") return false;
  if (event.repeat === true) return false;
  if (event.isComposing === true || event.keyCode === 229) return false;
  if (event.ctrlKey === true || event.metaKey === true || event.altKey === true) return false;
  return true;
}

export interface BootPointerEventLike {
  pointerType?: string;
  isPrimary?: boolean;
  button?: number;
}

/**
 * T-455（§22）：触屏上点击 BIOS 画面任意位置推进一行。
 * 只接受主触点 touch/pen；鼠标（pointerType = mouse）仍被忽略，桌面行为不变。
 */
export function isBootAdvancePointer(event: BootPointerEventLike): boolean {
  if (event.pointerType !== "touch" && event.pointerType !== "pen") return false;
  if (event.isPrimary === false) return false;
  if (typeof event.button === "number" && event.button !== 0) return false;
  return true;
}
