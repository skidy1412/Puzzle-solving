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

/** 对话面板位置：优先贴在猫的左侧/上方，空间不足时换边并夹在视口内。 */
export function computePanelPosition(
  cat: AgentPosition,
  viewport: ViewportSize,
  panelWidth: number = PANEL_WIDTH,
  panelHeight: number = PANEL_HEIGHT,
): AgentPosition {
  const maxLeft = viewport.width - panelWidth - AGENT_MARGIN;
  const maxTop = viewport.height - panelHeight - AGENT_MARGIN;

  let left = cat.x + CAT_WIDTH - panelWidth;
  if (left < AGENT_MARGIN) left = cat.x + CAT_WIDTH + AGENT_MARGIN;
  left = clamp(left, AGENT_MARGIN, Math.max(AGENT_MARGIN, maxLeft));

  let top = cat.y + CAT_HEIGHT - panelHeight;
  if (top < AGENT_MARGIN) top = cat.y + CAT_HEIGHT + AGENT_MARGIN;
  top = clamp(top, AGENT_MARGIN, Math.max(AGENT_MARGIN, maxTop));

  return { x: Math.round(left), y: Math.round(top) };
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
