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

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

/** 把当前位置夹在视口内（保证整只猫可见）。 */
export function clampAgentPosition(x: number, y: number, viewport: ViewportSize): AgentPosition {
  const safeX = Number.isFinite(x) ? x : 0;
  const safeY = Number.isFinite(y) ? y : 0;
  const maxX = Math.max(0, viewport.width - CAT_WIDTH);
  const maxY = Math.max(0, viewport.height - CAT_HEIGHT);
  return { x: clamp(safeX, 0, maxX), y: clamp(safeY, 0, maxY) };
}

/** 默认位置：右下角、任务栏上方。 */
export function defaultAgentPosition(
  viewport: ViewportSize,
  taskbarHeight: number = TASKBAR_HEIGHT_FALLBACK,
): AgentPosition {
  const x = viewport.width - CAT_WIDTH - 16;
  const y = viewport.height - taskbarHeight - CAT_HEIGHT - 12;
  return clampAgentPosition(x, y, viewport);
}

/**
 * 对话面板位置：始终避免与猫的 64×64 矩形重叠，并夹在视口内（保证面板右上角关闭按钮可见）。
 * 优先级：猫的上方 → 左侧 → 右侧 → 下方；空间不足（极小视口）时退回左上角边距。
 */
export function computePanelPosition(
  cat: AgentPosition,
  viewport: ViewportSize,
  panelWidth: number = PANEL_WIDTH,
  panelHeight: number = PANEL_HEIGHT,
): AgentPosition {
  const gap = AGENT_MARGIN;
  const maxLeft = Math.max(AGENT_MARGIN, viewport.width - panelWidth - AGENT_MARGIN);
  const maxTop = Math.max(AGENT_MARGIN, viewport.height - panelHeight - AGENT_MARGIN);
  const clampLeft = (value: number): number => clamp(value, AGENT_MARGIN, maxLeft);
  const clampTop = (value: number): number => clamp(value, AGENT_MARGIN, maxTop);
  // 上下放置时面板水平居中于猫（夹在视口内），左右放置时垂直居中于猫（夹在视口内）。
  const centeredLeft = clampLeft(cat.x + CAT_WIDTH / 2 - panelWidth / 2);
  const centeredTop = clampTop(cat.y + CAT_HEIGHT / 2 - panelHeight / 2);

  // 1) 上方（首选）：面板底边在猫头顶上方 gap 处。
  const aboveTop = cat.y - panelHeight - gap;
  if (aboveTop >= AGENT_MARGIN && aboveTop <= maxTop) {
    return { x: Math.round(centeredLeft), y: Math.round(aboveTop) };
  }

  // 2) 左侧：面板右边在猫左侧 gap 处。
  const leftLeft = cat.x - panelWidth - gap;
  if (leftLeft >= AGENT_MARGIN && leftLeft <= maxLeft) {
    return { x: Math.round(leftLeft), y: Math.round(centeredTop) };
  }

  // 3) 右侧：面板左边在猫右侧 gap 处。
  const rightLeft = cat.x + CAT_WIDTH + gap;
  if (rightLeft >= AGENT_MARGIN && rightLeft <= maxLeft) {
    return { x: Math.round(rightLeft), y: Math.round(centeredTop) };
  }

  // 4) 下方：面板顶边在猫脚下 gap 处。
  const belowTop = cat.y + CAT_HEIGHT + gap;
  if (belowTop >= AGENT_MARGIN && belowTop <= maxTop) {
    return { x: Math.round(centeredLeft), y: Math.round(belowTop) };
  }

  // 空间不足（视口比面板还小）：退回左上角边距，保持非负且尽量可见。
  return { x: Math.round(clampLeft(centeredLeft)), y: Math.round(clampTop(aboveTop)) };
}

/** 头顶气泡位置：优先在猫上方，顶部空间不足时放到下方，并夹在视口内。 */
export function computeBubblePosition(
  cat: AgentPosition,
  viewport: ViewportSize,
  bubbleWidth: number = BUBBLE_WIDTH,
  bubbleHeight: number = BUBBLE_HEIGHT,
): AgentPosition {
  const rawLeft = cat.x + CAT_WIDTH / 2 - bubbleWidth / 2;
  const left = clamp(rawLeft, AGENT_MARGIN, Math.max(AGENT_MARGIN, viewport.width - bubbleWidth - AGENT_MARGIN));
  let top = cat.y - bubbleHeight - AGENT_MARGIN;
  if (top < AGENT_MARGIN) top = cat.y + CAT_HEIGHT + AGENT_MARGIN;
  top = clamp(top, AGENT_MARGIN, Math.max(AGENT_MARGIN, viewport.height - bubbleHeight - AGENT_MARGIN));
  return { x: Math.round(left), y: Math.round(top) };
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
