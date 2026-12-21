/**
 * 手机端适配基础纯函数（T-455 / docs/ARCHITECTURE.md §22.1）。
 * - 设备判定：触屏（pointer: coarse 或 maxTouchPoints > 0）、手机横屏、手机竖屏；
 * - 视口/安全区/窗口定位/右键菜单定位/拖拽命中判定等布局计算；
 * - 全部函数不直接依赖 React，SSR / node（无 window / document）环境下安全返回桌面默认值。
 */

export const DESKTOP_TASKBAR_HEIGHT = 38;
/** 触屏下任务栏加高（与 CSS html.is-touch 的 --xp-taskbar-h 一致），保证按钮 ≥ 34–36px。 */
export const TOUCH_TASKBAR_HEIGHT = 44;
/** 触屏下标题栏高度（与 CSS html.is-touch 的 --xp-titlebar-h 一致）。 */
export const TOUCH_TITLEBAR_HEIGHT = 38;

export const MOBILE_LANDSCAPE_MAX_HEIGHT = 600;
export const MOBILE_LANDSCAPE_MAX_WIDTH = 1000;
export const TABLET_LANDSCAPE_MAX_WIDTH = 1366;
export const TABLET_LANDSCAPE_MAX_HEIGHT = 1024;

export const MOBILE_WINDOW_MARGIN_X = 8;
export const MOBILE_WINDOW_MARGIN_Y = 4;

export const CONTEXT_MENU_MARGIN = 6;
export const CONTEXT_MENU_WIDTH = 148;
export const CONTEXT_MENU_TOUCH_WIDTH = 168;
export const CONTEXT_MENU_ITEM_HEIGHT = 26;
export const CONTEXT_MENU_TOUCH_ITEM_HEIGHT = 36;

export const MOBILE_CLASS_TOUCH = "is-touch";
export const MOBILE_CLASS_LANDSCAPE = "is-mobile-landscape";
export const MOBILE_CLASS_PORTRAIT = "is-mobile-portrait";

export interface DeviceSnapshot {
  width: number;
  height: number;
  coarsePointer: boolean;
  maxTouchPoints: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

export interface MobileShellFlags {
  touch: boolean;
  landscape: boolean;
  portrait: boolean;
}

function finitePositive(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function finiteNonNegative(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

/** 读取当前设备/窗口快照；SSR / 无 window 时返回桌面默认值（判定均为 false）。 */
export function readDeviceSnapshot(): DeviceSnapshot {
  if (typeof window === "undefined") {
    return { width: 1280, height: 800, coarsePointer: false, maxTouchPoints: 0 };
  }
  let coarsePointer = false;
  try {
    if (typeof window.matchMedia === "function") {
      coarsePointer = window.matchMedia("(pointer: coarse)").matches === true;
    }
  } catch {
    coarsePointer = false;
  }
  let maxTouchPoints = 0;
  try {
    if (typeof navigator !== "undefined" && typeof navigator.maxTouchPoints === "number") {
      maxTouchPoints = finiteNonNegative(navigator.maxTouchPoints, 0);
    }
  } catch {
    maxTouchPoints = 0;
  }
  return {
    width: finitePositive(window.innerWidth, 1280),
    height: finitePositive(window.innerHeight, 800),
    coarsePointer,
    maxTouchPoints,
  };
}

/** 动态视口尺寸（优先 visualViewport，键盘弹出/缩放时随可见区域变化；SSR 安全）。 */
export function getViewportSize(): ViewportSize {
  if (typeof window === "undefined") return { width: 1280, height: 800 };
  let visualWidth: unknown;
  let visualHeight: unknown;
  try {
    const vv = window.visualViewport;
    if (vv) {
      visualWidth = vv.width;
      visualHeight = vv.height;
    }
  } catch {
    visualWidth = undefined;
    visualHeight = undefined;
  }
  return {
    width: finitePositive(visualWidth, finitePositive(window.innerWidth, 1024)),
    height: finitePositive(visualHeight, finitePositive(window.innerHeight, 768)),
  };
}

/** 触屏设备：主指针为粗指针（手机/平板）或存在触摸点（带触摸屏的笔记本等）。 */
export function isTouchDevice(snapshot: DeviceSnapshot): boolean {
  return snapshot.coarsePointer || snapshot.maxTouchPoints > 0;
}

/**
 * 手机横屏：触屏 && 宽 > 高，且满足以下之一：
 * - 高度 ≤ 600（手机横屏）；
 * - 宽度 ≤ 1000（小尺寸横屏设备）；
 * - 粗指针平板（宽 ≤ 1366、高 ≤ 1024，如 iPad 横屏；排除“细指针 + 触摸屏”的触控笔记本）。
 */
export function isMobileLandscape(snapshot: DeviceSnapshot): boolean {
  if (!isTouchDevice(snapshot)) return false;
  if (snapshot.width <= snapshot.height) return false;
  if (snapshot.height <= MOBILE_LANDSCAPE_MAX_HEIGHT || snapshot.width <= MOBILE_LANDSCAPE_MAX_WIDTH) return true;
  return (
    snapshot.coarsePointer &&
    snapshot.width <= TABLET_LANDSCAPE_MAX_WIDTH &&
    snapshot.height <= TABLET_LANDSCAPE_MAX_HEIGHT
  );
}

/** 手机竖屏：触屏 && 高 > 宽（不加旋转遮罩，仅用于保证不横向溢出）。 */
export function isMobilePortrait(snapshot: DeviceSnapshot): boolean {
  return isTouchDevice(snapshot) && snapshot.height > snapshot.width;
}

export function classifyMobileShell(snapshot: DeviceSnapshot): MobileShellFlags {
  return {
    touch: isTouchDevice(snapshot),
    landscape: isMobileLandscape(snapshot),
    portrait: isMobilePortrait(snapshot),
  };
}

export function isTouchPointer(pointerType: string | null | undefined): boolean {
  return pointerType === "touch" || pointerType === "pen";
}

export function getTaskbarHeightForSnapshot(snapshot: DeviceSnapshot): number {
  return isTouchDevice(snapshot) ? TOUCH_TASKBAR_HEIGHT : DESKTOP_TASKBAR_HEIGHT;
}

/** 在 documentElement 上写入外壳 class 与 --xp-vw/--xp-vh；SSR 安全。桌面端（非触屏）不写内联变量。 */
export function applyMobileShellClasses(snapshot: DeviceSnapshot, viewport: ViewportSize): void {
  if (typeof document === "undefined" || !document.documentElement) return;
  const root = document.documentElement;
  const shell = classifyMobileShell(snapshot);
  root.classList.toggle(MOBILE_CLASS_TOUCH, shell.touch);
  root.classList.toggle(MOBILE_CLASS_LANDSCAPE, shell.landscape);
  root.classList.toggle(MOBILE_CLASS_PORTRAIT, shell.portrait);
  if (shell.touch) {
    root.style.setProperty("--xp-vw", `${Math.round(finitePositive(viewport.width, 1024))}px`);
    root.style.setProperty("--xp-vh", `${Math.round(finitePositive(viewport.height, 768))}px`);
    return;
  }
  // BUG-460-05：桌面端不再写入内联 --xp-vw/--xp-vh；若此前由触屏写入过则清理。
  if (root.style.getPropertyValue("--xp-vw") !== "") root.style.removeProperty("--xp-vw");
  if (root.style.getPropertyValue("--xp-vh") !== "") root.style.removeProperty("--xp-vh");
}

/** 从当前环境同步外壳（供 main.tsx 首帧前调用，避免闪动）。 */
export function applyMobileShellFromEnvironment(): void {
  applyMobileShellClasses(readDeviceSnapshot(), getViewportSize());
}

export function clearMobileShellClasses(): void {
  if (typeof document === "undefined" || !document.documentElement) return;
  const root = document.documentElement;
  root.classList.remove(MOBILE_CLASS_TOUCH, MOBILE_CLASS_LANDSCAPE, MOBILE_CLASS_PORTRAIT);
  root.style.removeProperty("--xp-vw");
  root.style.removeProperty("--xp-vh");
}

export interface DesktopAreaSize {
  width: number;
  height: number;
}

/**
 * 读取实际桌面区域（.xp-desktop-area）尺寸：已扣除左右安全区与任务栏（含底部安全区）。
 * SSR / 无 DOM / 节点不存在或尺寸为 0 时返回 null，由调用方回退到视口计算。
 */
export function readDesktopAreaSize(): DesktopAreaSize | null {
  if (typeof document === "undefined") return null;
  try {
    if (typeof document.querySelector !== "function") return null;
    const el = document.querySelector(".xp-desktop-area");
    if (!el || typeof el.getBoundingClientRect !== "function") return null;
    const rect = el.getBoundingClientRect();
    const width = finitePositive(rect.width, 0);
    const height = finitePositive(rect.height, 0);
    if (!(width > 0 && height > 0)) return null;
    return { width, height };
  } catch {
    return null;
  }
}

/** 当前桌面区域尺寸：优先 DOM 实测（扣安全区/任务栏），否则按视口减触屏任务栏回退（SSR/测试）。 */
export function resolveDesktopAreaSize(viewport?: ViewportSize): DesktopAreaSize {
  const measured = readDesktopAreaSize();
  if (measured) return measured;
  const vp = viewport ?? getViewportSize();
  const width = Math.max(1, Math.round(finitePositive(vp.width, 1024)));
  const height = Math.max(1, Math.round(finitePositive(vp.height, 768) - TOUCH_TASKBAR_HEIGHT));
  return { width, height };
}

export interface MobileWindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}

/**
 * 手机横屏窗口矩形：限制在桌面区域（可传入实际桌面区尺寸，已扣安全区/任务栏；缺省按视口高度减任务栏、四周小边距）
 * 内并自动最大化；还原后的矩形也保证不超出桌面区域。
 */
export function computeMobileWindowRect(
  viewport: ViewportSize,
  taskbarHeight: number,
  preferred?: { width?: number; height?: number },
  desktopArea?: DesktopAreaSize | null,
): MobileWindowRect {
  const viewportW = Math.max(1, Math.round(finitePositive(viewport.width, 1)));
  const viewportH = Math.max(1, Math.round(finitePositive(viewport.height, 1)));
  const taskbar = Math.min(viewportH, Math.round(finiteNonNegative(taskbarHeight, DESKTOP_TASKBAR_HEIGHT)));
  const fallbackH = Math.max(1, viewportH - taskbar);
  const areaW = desktopArea ? Math.max(1, Math.round(finitePositive(desktopArea.width, viewportW))) : viewportW;
  const areaH = desktopArea ? Math.max(1, Math.round(finitePositive(desktopArea.height, fallbackH))) : fallbackH;
  const maxWidth = Math.max(1, areaW - MOBILE_WINDOW_MARGIN_X * 2);
  const maxHeight = Math.max(1, areaH - MOBILE_WINDOW_MARGIN_Y * 2);
  const preferW = preferred?.width;
  const preferH = preferred?.height;
  const width = Math.min(
    maxWidth,
    Math.max(1, typeof preferW === "number" && Number.isFinite(preferW) ? Math.round(preferW) : maxWidth),
  );
  const height = Math.min(
    maxHeight,
    Math.max(1, typeof preferH === "number" && Number.isFinite(preferH) ? Math.round(preferH) : maxHeight),
  );
  const x = Math.max(MOBILE_WINDOW_MARGIN_X, Math.round((areaW - width) / 2));
  const y = Math.max(MOBILE_WINDOW_MARGIN_Y, Math.round((areaH - height) / 2));
  return { x, y, width, height, maximized: true };
}

export interface WindowRectInput {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * 将窗口矩形夹入实际桌面区域（触屏横屏还原 / 竖屏旋转后还原）：
 * 宽高不超出桌面区（留边距），位置保证窗口整体位于桌面区内（标题栏按钮可见可点）。
 */
export function clampWindowRectToArea(
  rect: WindowRectInput,
  area: DesktopAreaSize,
  marginX = MOBILE_WINDOW_MARGIN_X,
  marginY = MOBILE_WINDOW_MARGIN_Y,
): WindowRectInput {
  const areaW = Math.max(1, finitePositive(area.width, 1));
  const areaH = Math.max(1, finitePositive(area.height, 1));
  const mx = Math.min(Math.max(0, finiteNonNegative(marginX, 0)), Math.max(0, (areaW - 1) / 2));
  const my = Math.min(Math.max(0, finiteNonNegative(marginY, 0)), Math.max(0, (areaH - 1) / 2));
  const maxW = Math.max(1, areaW - mx * 2);
  const maxH = Math.max(1, areaH - my * 2);
  const preferredW = typeof rect.width === "number" && Number.isFinite(rect.width) ? rect.width : maxW;
  const preferredH = typeof rect.height === "number" && Number.isFinite(rect.height) ? rect.height : maxH;
  const width = Math.min(maxW, Math.max(1, Math.round(preferredW)));
  const height = Math.min(maxH, Math.max(1, Math.round(preferredH)));
  const rawX = typeof rect.x === "number" && Number.isFinite(rect.x) ? Math.round(rect.x) : mx;
  const rawY = typeof rect.y === "number" && Number.isFinite(rect.y) ? Math.round(rect.y) : my;
  const maxX = Math.max(mx, areaW - width - mx);
  const maxY = Math.max(my, areaH - height - my);
  return {
    x: Math.min(maxX, Math.max(mx, rawX)),
    y: Math.min(maxY, Math.max(my, rawY)),
    width,
    height,
  };
}

export interface ClampWindowPositionInput {
  x: number;
  y: number;
  width: number;
  viewport: ViewportSize;
  taskbarHeight: number;
  minVisibleX?: number;
  titlebarHeight?: number;
  /** 触屏实际桌面区域（已扣安全区/任务栏）；提供时以其为边界基准。 */
  desktopArea?: DesktopAreaSize | null;
}

/** 窗口拖动边界钳制（与既有桌面逻辑一致，但视口/任务栏尺寸可动态传入）。 */
export function clampWindowPosition(input: ClampWindowPositionInput): { x: number; y: number } {
  const minVisibleX = finitePositive(input.minVisibleX, 80);
  const titlebarHeight = finitePositive(input.titlebarHeight, 24);
  const viewportW = finitePositive(input.viewport.width, 1024);
  const viewportH = finitePositive(input.viewport.height, 768);
  const taskbar = Math.max(0, finiteNonNegative(input.taskbarHeight, DESKTOP_TASKBAR_HEIGHT));
  const fallbackH = Math.max(1, viewportH - taskbar);
  const areaW = input.desktopArea ? Math.max(1, finitePositive(input.desktopArea.width, viewportW)) : viewportW;
  const desktopH = input.desktopArea ? Math.max(1, finitePositive(input.desktopArea.height, fallbackH)) : fallbackH;
  const clampedX = Math.min(areaW - minVisibleX, Math.max(-(input.width - minVisibleX), input.x));
  const clampedY = Math.min(Math.max(0, desktopH - titlebarHeight), Math.max(0, input.y));
  return { x: clampedX, y: clampedY };
}

export interface ContextMenuLayoutInput {
  x: number;
  y: number;
  itemCount: number;
  viewport: ViewportSize;
  touch?: boolean;
  menuWidth?: number;
  itemHeight?: number;
  margin?: number;
  padding?: number;
}

export interface ContextMenuLayout {
  left: number;
  top: number;
  width: number;
  itemHeight: number;
  maxHeight: number;
  scrollable: boolean;
}

/** 右键菜单按视口适配：宽高/项高随触屏调整，过长时限制 maxHeight 并内部滚动。 */
export function computeContextMenuLayout(input: ContextMenuLayoutInput): ContextMenuLayout {
  const margin = Math.max(0, finiteNonNegative(input.margin, CONTEXT_MENU_MARGIN));
  const touch = input.touch === true;
  const width = Math.max(
    1,
    Math.round(finitePositive(input.menuWidth, touch ? CONTEXT_MENU_TOUCH_WIDTH : CONTEXT_MENU_WIDTH)),
  );
  const itemHeight = Math.max(
    1,
    Math.round(finitePositive(input.itemHeight, touch ? CONTEXT_MENU_TOUCH_ITEM_HEIGHT : CONTEXT_MENU_ITEM_HEIGHT)),
  );
  const padding = Math.max(0, Math.round(finiteNonNegative(input.padding, 8)));
  const count = Math.max(0, Math.floor(finiteNonNegative(input.itemCount, 0)));
  const viewportW = Math.max(1, Math.round(finitePositive(input.viewport.width, 1024)));
  const viewportH = Math.max(1, Math.round(finitePositive(input.viewport.height, 768)));
  const naturalHeight = count * itemHeight + padding;
  const maxHeight = Math.max(1, viewportH - margin * 2);
  const scrollable = naturalHeight > maxHeight;
  const visibleHeight = Math.min(naturalHeight, maxHeight);
  const maxLeft = Math.max(margin, viewportW - width - margin);
  const maxTop = Math.max(margin, viewportH - visibleHeight - margin);
  const left = Math.min(maxLeft, Math.max(margin, Math.round(input.x)));
  const top = Math.min(maxTop, Math.max(margin, Math.round(input.y)));
  return { left, top, width, itemHeight, maxHeight, scrollable };
}

export interface DropRect {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * 触屏拖拽落点命中判定：在候选目标矩形（可外扩 padding 便于手指命中）中选面积最小者，
 * 命中不到或只有拖拽源自身时返回 null。
 */
export function pickDropTarget(
  x: number,
  y: number,
  rects: readonly DropRect[],
  sourceId?: string | null,
  padding = 6,
): string | null {
  const pad = Math.max(0, finiteNonNegative(padding, 0));
  let best: { id: string; area: number } | null = null;
  for (const rect of rects) {
    if (sourceId !== null && sourceId !== undefined && rect.id === sourceId) continue;
    if (x < rect.left - pad || x > rect.right + pad || y < rect.top - pad || y > rect.bottom + pad) continue;
    const area = Math.max(0, rect.right - rect.left) * Math.max(0, rect.bottom - rect.top);
    if (best === null || area < best.area) best = { id: rect.id, area };
  }
  return best ? best.id : null;
}

const NON_TEXT_INPUT_TYPES = new Set([
  "checkbox",
  "radio",
  "range",
  "button",
  "submit",
  "reset",
  "file",
  "color",
  "hidden",
  "image",
]);

/** 是否为需要键盘避让的文本/密码类输入元素（focusin 时 scrollIntoView 用）。 */
export function isTextEntryElement(
  tagName: string,
  inputType?: string | null,
  isContentEditable?: boolean,
): boolean {
  if (isContentEditable === true) return true;
  const tag = tagName.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag !== "INPUT") return false;
  const type = (inputType ?? "text").toLowerCase();
  return !NON_TEXT_INPUT_TYPES.has(type);
}

// ---------- T-456 / ARCHITECTURE §22.2：触屏限时放宽与触屏打开判定 ----------

/** 触屏设备上的限时倍率（用户确认：配置限时 × 1.5）。 */
export const TOUCH_TIME_LIMIT_FACTOR = 1.5;

/**
 * 触屏有效限时（秒）：触屏设备 = 配置 timeLimitSec × 1.5，向上取整到 0.5 秒
 * （如 20→30、30→45、45→67.5）；非触屏保持原值。非法/非正输入返回 0。
 */
export function scaleTimeLimitForTouch(timeLimitSec: number, touch: boolean): number {
  if (typeof timeLimitSec !== "number" || !Number.isFinite(timeLimitSec) || timeLimitSec <= 0) return 0;
  if (touch !== true) return timeLimitSec;
  return Math.ceil(timeLimitSec * TOUCH_TIME_LIMIT_FACTOR * 2) / 2;
}

/** 图标/按钮是否应在触屏上单击即触发（桌面端仍保持双击/原逻辑）。 */
export function shouldOpenIconOnTouchClick(touch: boolean): boolean {
  return touch === true;
}
