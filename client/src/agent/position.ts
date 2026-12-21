/**
 * 小黑猫悬浮位置与面板/气泡布局（纯函数，便于测试）。
 * 位置只保存在 sessionStorage（不涉及任何敏感内容）。
 */

export const CAT_WIDTH = 64;
export const CAT_HEIGHT = 64;
export const AGENT_MARGIN = 8;
export const TASKBAR_HEIGHT_FALLBACK = 38;
export const AGENT_POSITION_STORAGE_KEY = "puzzle-computer:agent-pos";
export const PANEL_WIDTH = 304;
/** 触屏小屏横向空间更宽裕时使用略宽的面板上限（桌面端仍为 PANEL_WIDTH）。 */
export const PANEL_WIDTH_TOUCH = 340;
export const PANEL_HEIGHT = 400;
export const BUBBLE_WIDTH = 220;
export const BUBBLE_HEIGHT = 88;

export interface AgentPosition {
  x: number;
  y: number;
}

export interface ViewportSize {
  width: number;
  height: number;
}

/** 刘海/圆角等安全区留白（CSS env(safe-area-inset-*) 的像素值）。 */
export interface ViewportInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const ZERO_INSETS: ViewportInsets = Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 });

/** visualViewport 中与布局相关的字段（可注入测试）。 */
export interface VisualViewportLike {
  width?: number;
  height?: number;
  offsetTop?: number;
  offsetLeft?: number;
}

/** 解析视口时用到的最小 window 形状（便于纯函数测试与 SSR 安全）。 */
export interface ViewportWindowLike {
  innerWidth?: number;
  innerHeight?: number;
  visualViewport?: VisualViewportLike | null;
  matchMedia?: (query: string) => { matches: boolean } | null;
  navigator?: { maxTouchPoints?: number } | null;
}

/**
 * 渲染层使用的视口信息：
 * - width / height：当前可视区域（优先 visualViewport，虚拟键盘弹出时会变小）；
 * - fullWidth / fullHeight：完整布局视口（window.innerWidth/innerHeight），用于基准位置；
 * - offsetTop / offsetLeft：可视区相对布局视口的偏移（iOS 键盘/缩放平移）；
 * - touch：触屏/粗指针设备（桌面端恒为 false，行为不变）。
 */
export interface AgentViewportState extends ViewportSize {
  fullWidth: number;
  fullHeight: number;
  offsetTop: number;
  offsetLeft: number;
  touch: boolean;
}

export const DESKTOP_FALLBACK_VIEWPORT: AgentViewportState = {
  width: 1280,
  height: 800,
  fullWidth: 1280,
  fullHeight: 800,
  offsetTop: 0,
  offsetLeft: 0,
  touch: false,
};

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

function finiteOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function normalizeInsets(insets?: Partial<ViewportInsets> | null): ViewportInsets {
  if (!insets) return ZERO_INSETS;
  return {
    top: Math.max(0, finiteOrZero(insets.top)),
    right: Math.max(0, finiteOrZero(insets.right)),
    bottom: Math.max(0, finiteOrZero(insets.bottom)),
    left: Math.max(0, finiteOrZero(insets.left)),
  };
}

function positiveDimension(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return fallback;
  return value;
}

function detectTouch(win: ViewportWindowLike): boolean {
  const coarse = typeof win.matchMedia === "function" ? win.matchMedia("(pointer: coarse)")?.matches === true : false;
  const points = win.navigator?.maxTouchPoints;
  return coarse || (typeof points === "number" && Number.isFinite(points) && points > 0);
}

/**
 * 解析当前视口（SSR/无 window 时返回桌面默认值）。
 * 手机横屏小屏优先读取 visualViewport：虚拟键盘弹出时 height 变小、offsetTop/offsetLeft 可能变化；
 * 桌面端 visualViewport 与 innerWidth/innerHeight 一致，结果与旧实现相同。
 */
export function resolveAgentViewport(win: ViewportWindowLike | null | undefined): AgentViewportState {
  if (!win) return { ...DESKTOP_FALLBACK_VIEWPORT };
  const innerWidth = Math.max(1, Math.round(positiveDimension(win.innerWidth, DESKTOP_FALLBACK_VIEWPORT.width)));
  const innerHeight = Math.max(1, Math.round(positiveDimension(win.innerHeight, DESKTOP_FALLBACK_VIEWPORT.height)));
  const vv = win.visualViewport ?? null;
  const vvWidth = Math.max(1, Math.round(positiveDimension(vv?.width, innerWidth)));
  const vvHeight = Math.max(1, Math.round(positiveDimension(vv?.height, innerHeight)));
  const width = Math.min(innerWidth, vvWidth);
  const height = Math.min(innerHeight, vvHeight);
  const offsetTop = Math.max(0, Math.round(finiteOrZero(vv?.offsetTop)));
  const offsetLeft = Math.max(0, Math.round(finiteOrZero(vv?.offsetLeft)));
  return {
    width,
    height,
    fullWidth: innerWidth,
    fullHeight: innerHeight,
    offsetTop,
    offsetLeft,
    touch: detectTouch(win),
  };
}

/** 两次视口解析结果是否一致（避免 visualViewport scroll 高频触发无意义重渲染）。 */
export function viewportsEqual(a: AgentViewportState, b: AgentViewportState): boolean {
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.fullWidth === b.fullWidth &&
    a.fullHeight === b.fullHeight &&
    a.offsetTop === b.offsetTop &&
    a.offsetLeft === b.offsetLeft &&
    a.touch === b.touch
  );
}

/** 把当前位置夹在安全视口内（保证整只猫可见，且不越过安全区）。 */
export function clampAgentPosition(
  x: number,
  y: number,
  viewport: ViewportSize,
  insets?: Partial<ViewportInsets> | null,
): AgentPosition {
  const safe = normalizeInsets(insets);
  const safeX = Number.isFinite(x) ? x : 0;
  const safeY = Number.isFinite(y) ? y : 0;
  const minX = safe.left;
  const minY = safe.top;
  const maxX = Math.max(minX, viewport.width - safe.right - CAT_WIDTH);
  const maxY = Math.max(minY, viewport.height - safe.bottom - CAT_HEIGHT);
  return { x: clamp(safeX, minX, maxX), y: clamp(safeY, minY, maxY) };
}

/** 默认位置：右下角、任务栏上方（考虑安全区）。 */
export function defaultAgentPosition(
  viewport: ViewportSize,
  taskbarHeight: number = TASKBAR_HEIGHT_FALLBACK,
  insets?: Partial<ViewportInsets> | null,
): AgentPosition {
  const safe = normalizeInsets(insets);
  const x = viewport.width - safe.right - CAT_WIDTH - 16;
  const y = viewport.height - safe.bottom - taskbarHeight - CAT_HEIGHT - 12;
  return clampAgentPosition(x, y, viewport, safe);
}

export interface PanelSize {
  width: number;
  height: number;
}

export interface PanelSizeOptions {
  insets?: Partial<ViewportInsets> | null;
  preferredWidth?: number;
  preferredHeight?: number;
}

/** 面板尺寸：不超过视口（扣除安全区与边距），小屏下自动收窄/降低高度。 */
export function computePanelSize(viewport: ViewportSize, options: PanelSizeOptions = {}): PanelSize {
  const safe = normalizeInsets(options.insets);
  const preferredWidth = positiveDimension(options.preferredWidth, PANEL_WIDTH);
  const preferredHeight = positiveDimension(options.preferredHeight, PANEL_HEIGHT);
  const availableWidth = Math.max(0, viewport.width - safe.left - safe.right - AGENT_MARGIN * 2);
  const availableHeight = Math.max(0, viewport.height - safe.top - safe.bottom - AGENT_MARGIN * 2);
  return {
    width: Math.min(preferredWidth, availableWidth),
    height: Math.min(preferredHeight, availableHeight),
  };
}

/** 气泡宽度：不超过视口（扣除安全区与边距），窄屏下自动收窄。 */
export function computeBubbleWidth(
  viewport: ViewportSize,
  insets?: Partial<ViewportInsets> | null,
  maxWidth: number = BUBBLE_WIDTH,
): number {
  const safe = normalizeInsets(insets);
  const availableWidth = Math.max(0, viewport.width - safe.left - safe.right - AGENT_MARGIN * 2);
  return Math.min(positiveDimension(maxWidth, BUBBLE_WIDTH), availableWidth);
}

/** 触屏小屏优先使用略宽面板；桌面端（非触屏或大视口）保持既有 304。 */
export function preferredPanelWidth(
  viewport: Pick<AgentViewportState, "width" | "height" | "touch">,
): number {
  const compact = viewport.touch && (viewport.width <= 1000 || viewport.height <= 600);
  return compact ? PANEL_WIDTH_TOUCH : PANEL_WIDTH;
}

/** 触屏可视高度不超过该值时视为软键盘压缩态（隐藏快捷行，给消息/输入区让位）。 */
export const KEYBOARD_COMPACT_MAX_HEIGHT = 200;

export function isKeyboardCompactViewport(
  viewport: Pick<AgentViewportState, "height" | "touch">,
): boolean {
  return viewport.touch && viewport.height <= KEYBOARD_COMPACT_MAX_HEIGHT;
}

/**
 * 对话面板位置：始终避免与猫的 64×64 矩形重叠，并夹在安全视口内（保证面板右上角关闭按钮可见）。
 * 优先级：猫的上方 → 左侧 → 右侧 → 下方；空间不足（极小视口/键盘弹出）时退回安全区左上角边距。
 */
export function computePanelPosition(
  cat: AgentPosition,
  viewport: ViewportSize,
  panelWidth: number = PANEL_WIDTH,
  panelHeight: number = PANEL_HEIGHT,
  insets?: Partial<ViewportInsets> | null,
): AgentPosition {
  const safe = normalizeInsets(insets);
  const gap = AGENT_MARGIN;
  const minLeft = safe.left + AGENT_MARGIN;
  const minTop = safe.top + AGENT_MARGIN;
  const maxLeft = Math.max(minLeft, viewport.width - safe.right - panelWidth - AGENT_MARGIN);
  const maxTop = Math.max(minTop, viewport.height - safe.bottom - panelHeight - AGENT_MARGIN);
  const clampLeft = (value: number): number => clamp(value, minLeft, maxLeft);
  const clampTop = (value: number): number => clamp(value, minTop, maxTop);
  // 上下放置时面板水平居中于猫（夹在视口内），左右放置时垂直居中于猫（夹在视口内）。
  const centeredLeft = clampLeft(cat.x + CAT_WIDTH / 2 - panelWidth / 2);
  const centeredTop = clampTop(cat.y + CAT_HEIGHT / 2 - panelHeight / 2);

  // 1) 上方（首选）：面板底边在猫头顶上方 gap 处。
  const aboveTop = cat.y - panelHeight - gap;
  if (aboveTop >= minTop && aboveTop <= maxTop) {
    return { x: Math.round(centeredLeft), y: Math.round(aboveTop) };
  }

  // 2) 左侧：面板右边在猫左侧 gap 处。
  const leftLeft = cat.x - panelWidth - gap;
  if (leftLeft >= minLeft && leftLeft <= maxLeft) {
    return { x: Math.round(leftLeft), y: Math.round(centeredTop) };
  }

  // 3) 右侧：面板左边在猫右侧 gap 处。
  const rightLeft = cat.x + CAT_WIDTH + gap;
  if (rightLeft >= minLeft && rightLeft <= maxLeft) {
    return { x: Math.round(rightLeft), y: Math.round(centeredTop) };
  }

  // 4) 下方：面板顶边在猫脚下 gap 处。
  const belowTop = cat.y + CAT_HEIGHT + gap;
  if (belowTop >= minTop && belowTop <= maxTop) {
    return { x: Math.round(centeredLeft), y: Math.round(belowTop) };
  }

  // 空间不足（视口比面板还小）：退回左上角边距，保持非负且尽量可见。
  return { x: Math.round(clampLeft(centeredLeft)), y: Math.round(clampTop(aboveTop)) };
}

/** 头顶气泡位置：优先在猫上方，顶部空间不足时放到下方，并夹在安全视口内。 */
export function computeBubblePosition(
  cat: AgentPosition,
  viewport: ViewportSize,
  bubbleWidth: number = BUBBLE_WIDTH,
  bubbleHeight: number = BUBBLE_HEIGHT,
  insets?: Partial<ViewportInsets> | null,
): AgentPosition {
  const safe = normalizeInsets(insets);
  const minLeft = safe.left + AGENT_MARGIN;
  const minTop = safe.top + AGENT_MARGIN;
  const maxLeft = Math.max(minLeft, viewport.width - safe.right - bubbleWidth - AGENT_MARGIN);
  const maxTop = Math.max(minTop, viewport.height - safe.bottom - bubbleHeight - AGENT_MARGIN);
  const rawLeft = cat.x + CAT_WIDTH / 2 - bubbleWidth / 2;
  const left = clamp(rawLeft, minLeft, maxLeft);
  let top = cat.y - bubbleHeight - AGENT_MARGIN;
  if (top < minTop) top = cat.y + CAT_HEIGHT + AGENT_MARGIN;
  top = clamp(top, minTop, maxTop);
  return { x: Math.round(left), y: Math.round(top) };
}

export interface AgentBubbleLayout {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AgentPanelLayout {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AgentLayout {
  cat: AgentPosition;
  panel: AgentPanelLayout;
  bubble: AgentBubbleLayout;
}

/**
 * 一次性计算猫、面板与气泡在“当前可见视口”内的布局（坐标均相对可见视口）。
 * 虚拟键盘弹出时 visualViewport.height 变小，猫与面板会自动夹进可见区域并把输入区留在键盘上方；
 * 键盘收起后按新的视口重新计算，不残留临时偏移。
 */
export function computeAgentLayout(
  position: AgentPosition,
  viewport: AgentViewportState,
  insets?: Partial<ViewportInsets> | null,
): AgentLayout {
  const safe = normalizeInsets(insets);
  const visible: ViewportSize = { width: viewport.width, height: viewport.height };
  const cat = clampAgentPosition(position.x, position.y, visible, safe);
  const panelSize = computePanelSize(visible, {
    insets: safe,
    preferredWidth: preferredPanelWidth(viewport),
  });
  const panelPos = computePanelPosition(cat, visible, panelSize.width, panelSize.height, safe);
  const bubbleMaxHeight = Math.max(
    0,
    Math.min(BUBBLE_HEIGHT, visible.height - safe.top - safe.bottom - AGENT_MARGIN * 2),
  );
  const bubbleWidth = computeBubbleWidth(visible, safe);
  const bubblePos = computeBubblePosition(cat, visible, bubbleWidth, bubbleMaxHeight, safe);
  return {
    cat,
    panel: {
      x: panelPos.x,
      y: panelPos.y,
      width: panelSize.width,
      height: panelSize.height,
    },
    bubble: {
      x: bubblePos.x,
      y: bubblePos.y,
      width: bubbleWidth,
      height: bubbleMaxHeight,
    },
  };
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

/** 读取会话中保存的位置（非法/缺失返回 null）。 */
export function readStoredAgentPosition(storage: StorageLike | null | undefined): AgentPosition | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(AGENT_POSITION_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (typeof record.x !== "number" || typeof record.y !== "number") return null;
    if (!Number.isFinite(record.x) || !Number.isFinite(record.y)) return null;
    return { x: record.x, y: record.y };
  } catch {
    return null;
  }
}

/** 把位置写入会话存储（失败静默忽略）。 */
export function writeStoredAgentPosition(storage: StorageLike | null | undefined, position: AgentPosition): void {
  if (!storage) return;
  try {
    storage.setItem(AGENT_POSITION_STORAGE_KEY, JSON.stringify({ x: Math.round(position.x), y: Math.round(position.y) }));
  } catch {
    // sessionStorage 不可用时忽略（仅影响刷新后位置恢复）
  }
}
