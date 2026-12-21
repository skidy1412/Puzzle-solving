/**
 * 触屏手势纯状态机（T-455 / docs/ARCHITECTURE.md §22.2）。
 * 由 useTouchGesture 驱动：down → pressing →（长按 / 拖动）或 tap；tap / 长按 / 拖动互不误触。
 * 仅处理 Pointer Events；鼠标（pointerType = mouse）不走本状态机，桌面交互保持不变。
 */

export const LONG_PRESS_MS = 500;
export const DRAG_THRESHOLD_PX = 9;

export interface GesturePointer {
  pointerId: number;
  x: number;
  y: number;
  /** 手势按下/移动时是否允许拖动（如桌面图标仅在允许合并/拖到软盘时可拖） */
  canDrag?: boolean;
  /** 拖拽源 id（桌面图标 id / 列表行 id） */
  sourceId?: string;
  /** 按下时间戳（ms） */
  time?: number;
}

export type GestureState =
  | { kind: "idle" }
  | {
      kind: "pressing";
      pointerId: number;
      startX: number;
      startY: number;
      startedAt: number;
      sourceId?: string;
      canDrag: boolean;
    }
  | {
      kind: "dragging";
      pointerId: number;
      startX: number;
      startY: number;
      x: number;
      y: number;
      sourceId?: string;
    }
  | { kind: "consumed"; pointerId: number };

export type GestureEvent =
  | { kind: "down"; pointerId: number; x: number; y: number; time?: number; sourceId?: string; canDrag?: boolean }
  | { kind: "move"; pointerId: number; x: number; y: number }
  | { kind: "longpress"; pointerId: number }
  | { kind: "up"; pointerId: number; x: number; y: number }
  | { kind: "cancel"; pointerId: number };

export type GestureEffect =
  | { kind: "none" }
  | { kind: "tap"; sourceId?: string; x: number; y: number }
  | { kind: "longpress"; sourceId?: string; x: number; y: number }
  | { kind: "dragstart"; sourceId?: string; x: number; y: number }
  | { kind: "dragmove"; sourceId?: string; x: number; y: number }
  | { kind: "drop"; sourceId?: string; x: number; y: number }
  | { kind: "dragcancel"; sourceId?: string };

export function idleGesture(): GestureState {
  return { kind: "idle" };
}

export function pointerDistance(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

/** 长按计时器到点时是否仍应触发长按（未移动/未抬起/未取消）。 */
export function isLongPressDue(state: GestureState, now: number, thresholdMs: number = LONG_PRESS_MS): boolean {
  return state.kind === "pressing" && now - state.startedAt >= thresholdMs;
}

export interface GestureTransition {
  state: GestureState;
  effect: GestureEffect;
}

const NO_EFFECT: GestureEffect = { kind: "none" };

/**
 * 手势状态机：
 * - down（idle）→ pressing；
 * - move 超过阈值：可拖动 → dragging + dragstart；不可拖动 → consumed（取消 tap/长按）；
 * - longpress（仍 pressing）→ consumed + longpress（之后 up 不再 tap）；
 * - up：pressing（位移未超阈值）→ tap；dragging → drop；consumed → 无；
 *   up 位移超阈值但未收到 move：可拖动 → drop，否则无；
 * - cancel：dragging → dragcancel，其余回到 idle。
 */
export function reduceGesture(state: GestureState, event: GestureEvent): GestureTransition {
  switch (event.kind) {
    case "down": {
      if (state.kind !== "idle") return { state, effect: NO_EFFECT };
      return {
        state: {
          kind: "pressing",
          pointerId: event.pointerId,
          startX: event.x,
          startY: event.y,
          startedAt: typeof event.time === "number" && Number.isFinite(event.time) ? event.time : 0,
          sourceId: event.sourceId,
          canDrag: event.canDrag === true,
        },
        effect: NO_EFFECT,
      };
    }
    case "move": {
      if (state.kind === "idle" || state.kind === "consumed") return { state, effect: NO_EFFECT };
      if (event.pointerId !== state.pointerId) return { state, effect: NO_EFFECT };
      if (state.kind === "dragging") {
        const next: GestureState = { ...state, x: event.x, y: event.y };
        return {
          state: next,
          effect: { kind: "dragmove", sourceId: state.sourceId, x: event.x, y: event.y },
        };
      }
      // pressing
      if (pointerDistance(state.startX, state.startY, event.x, event.y) < DRAG_THRESHOLD_PX) {
        return { state, effect: NO_EFFECT };
      }
      if (!state.canDrag) {
        return { state: { kind: "consumed", pointerId: state.pointerId }, effect: NO_EFFECT };
      }
      const dragging: GestureState = {
        kind: "dragging",
        pointerId: state.pointerId,
        startX: state.startX,
        startY: state.startY,
        x: event.x,
        y: event.y,
        sourceId: state.sourceId,
      };
      return {
        state: dragging,
        effect: { kind: "dragstart", sourceId: state.sourceId, x: event.x, y: event.y },
      };
    }
    case "longpress": {
      if (state.kind !== "pressing" || event.pointerId !== state.pointerId) {
        return { state, effect: NO_EFFECT };
      }
      return {
        state: { kind: "consumed", pointerId: state.pointerId },
        effect: { kind: "longpress", sourceId: state.sourceId, x: state.startX, y: state.startY },
      };
    }
    case "up": {
      if (state.kind === "idle") return { state, effect: NO_EFFECT };
      if (event.pointerId !== state.pointerId) return { state, effect: NO_EFFECT };
      if (state.kind === "dragging") {
        return {
          state: idleGesture(),
          effect: { kind: "drop", sourceId: state.sourceId, x: event.x, y: event.y },
        };
      }
      if (state.kind === "consumed") {
        return { state: idleGesture(), effect: NO_EFFECT };
      }
      // pressing
      if (pointerDistance(state.startX, state.startY, event.x, event.y) >= DRAG_THRESHOLD_PX) {
        if (state.canDrag) {
          return {
            state: idleGesture(),
            effect: { kind: "drop", sourceId: state.sourceId, x: event.x, y: event.y },
          };
        }
        return { state: idleGesture(), effect: NO_EFFECT };
      }
      return {
        state: idleGesture(),
        effect: { kind: "tap", sourceId: state.sourceId, x: event.x, y: event.y },
      };
    }
    case "cancel": {
      if (state.kind === "idle") return { state, effect: NO_EFFECT };
      if (event.pointerId !== state.pointerId) return { state, effect: NO_EFFECT };
      if (state.kind === "dragging") {
        return {
          state: idleGesture(),
          effect: { kind: "dragcancel", sourceId: state.sourceId },
        };
      }
      return { state: idleGesture(), effect: NO_EFFECT };
    }
  }
}
