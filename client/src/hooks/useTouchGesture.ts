import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { isTouchPointer } from "../lib/mobile";
import {
  LONG_PRESS_MS,
  idleGesture,
  reduceGesture,
  type GestureEffect,
  type GestureEvent,
  type GestureState,
} from "../lib/touchGestures";

export interface TouchGestureHandlers {
  onTap?: (x: number, y: number) => void;
  onLongPress?: (x: number, y: number) => void;
  onDragStart?: (x: number, y: number) => void;
  onDragMove?: (x: number, y: number) => void;
  onDragEnd?: (x: number, y: number) => void;
  onDragCancel?: () => void;
}

export interface UseTouchGestureOptions {
  sourceId?: string;
  canDrag?: boolean;
  handlers: TouchGestureHandlers;
}

export interface TouchGestureApi {
  /** 绑定到元素的 onPointerDown；仅处理 touch/pen，鼠标事件直接忽略。 */
  onPointerDown: (event: ReactPointerEvent<Element>) => void;
  /** 触摸手势结束后（tap/长按/拖拽）紧随的 click 是否应被吞掉（并消费掉抑制标记）。 */
  consumeClickSuppression: () => boolean;
  /** 长按/拖拽后浏览器补发的 contextmenu 是否应被吞掉。 */
  shouldSuppressContextMenu: () => boolean;
  /** 最近是否发生过触摸手势（用于忽略触摸后的 dblclick，避免重复打开）。 */
  isTouchRecent: () => boolean;
}

const CLICK_SUPPRESS_MS = 600;
const CONTEXT_MENU_SUPPRESS_MS = 1000;
const TOUCH_RECENT_MS = 800;

/**
 * 触屏手势 Hook：把 Pointer Events 接到纯状态机 reduceGesture，
 * 支持单指 tap、长按（约 500ms）与拖拽（阈值 9px），三者互不误触。
 * 拖动/抬起使用 window 级 pointermove/pointerup/pointercancel 监听，结束时完整清理。
 */
export function useTouchGesture(options: UseTouchGestureOptions): TouchGestureApi {
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const stateRef = useRef<GestureState>(idleGesture());
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const detachRef = useRef<(() => void) | null>(null);
  const suppressClickUntilRef = useRef(0);
  const suppressContextUntilRef = useRef(0);
  const lastTouchAtRef = useRef(0);

  const clearLongPressTimer = useCallback((): void => {
    if (longPressTimerRef.current !== null) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const detachListeners = useCallback((): void => {
    detachRef.current?.();
    detachRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      clearLongPressTimer();
      detachListeners();
      stateRef.current = idleGesture();
    };
  }, [clearLongPressTimer, detachListeners]);

  const dispatch = useCallback((event: GestureEvent): GestureEffect => {
    const transition = reduceGesture(stateRef.current, event);
    stateRef.current = transition.state;
    return transition.effect;
  }, []);

  const runEffect = useCallback((effect: GestureEffect): void => {
    const handlers = optionsRef.current.handlers;
    if (effect.kind === "none") return;
    if (effect.kind === "dragmove") {
      handlers.onDragMove?.(effect.x, effect.y);
      return;
    }
    const now = Date.now();
    lastTouchAtRef.current = now;
    switch (effect.kind) {
      case "tap":
        suppressClickUntilRef.current = now + CLICK_SUPPRESS_MS;
        handlers.onTap?.(effect.x, effect.y);
        break;
      case "longpress":
        suppressClickUntilRef.current = now + CLICK_SUPPRESS_MS;
        suppressContextUntilRef.current = now + CONTEXT_MENU_SUPPRESS_MS;
        handlers.onLongPress?.(effect.x, effect.y);
        break;
      case "dragstart":
        suppressClickUntilRef.current = now + CLICK_SUPPRESS_MS;
        handlers.onDragStart?.(effect.x, effect.y);
        break;
      case "drop":
        suppressClickUntilRef.current = now + CLICK_SUPPRESS_MS;
        handlers.onDragEnd?.(effect.x, effect.y);
        break;
      case "dragcancel":
        suppressClickUntilRef.current = now + CLICK_SUPPRESS_MS;
        handlers.onDragCancel?.();
        break;
      default:
        break;
    }
  }, []);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<Element>): void => {
      if (!isTouchPointer(event.pointerType)) return;
      const currentState: GestureState = stateRef.current;
      if (currentState.kind !== "idle") return;
      const opts = optionsRef.current;
      const pointerId = event.pointerId;
      dispatch({
        kind: "down",
        pointerId,
        x: event.clientX,
        y: event.clientY,
        time: Date.now(),
        sourceId: opts.sourceId,
        canDrag: opts.canDrag === true,
      });
      if (stateRef.current.kind !== "pressing") return;

      clearLongPressTimer();
      longPressTimerRef.current = setTimeout(() => {
        longPressTimerRef.current = null;
        const effect = dispatch({ kind: "longpress", pointerId });
        runEffect(effect);
      }, LONG_PRESS_MS);

      const finish = (): void => {
        clearLongPressTimer();
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        detachRef.current = null;
      };

      const onMove = (ev: PointerEvent): void => {
        if (ev.pointerId !== pointerId) return;
        const effect = dispatch({ kind: "move", pointerId, x: ev.clientX, y: ev.clientY });
        if (effect.kind === "dragstart" || effect.kind === "dragmove") {
          clearLongPressTimer();
          runEffect(effect);
          if (ev.cancelable) ev.preventDefault();
          return;
        }
        if (stateRef.current.kind !== "pressing") clearLongPressTimer();
      };

      const onUp = (ev: PointerEvent): void => {
        if (ev.pointerId !== pointerId) return;
        finish();
        const effect = dispatch({ kind: "up", pointerId, x: ev.clientX, y: ev.clientY });
        runEffect(effect);
      };

      const onCancel = (ev: PointerEvent): void => {
        if (ev.pointerId !== pointerId) return;
        finish();
        const effect = dispatch({ kind: "cancel", pointerId });
        runEffect(effect);
      };

      detachListeners();
      window.addEventListener("pointermove", onMove, { passive: false });
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      detachRef.current = finish;
    },
    [clearLongPressTimer, detachListeners, dispatch, runEffect],
  );

  const consumeClickSuppression = useCallback((): boolean => {
    const now = Date.now();
    if (now < suppressClickUntilRef.current) {
      suppressClickUntilRef.current = 0;
      return true;
    }
    return false;
  }, []);

  const shouldSuppressContextMenu = useCallback((): boolean => {
    const now = Date.now();
    if (now < suppressContextUntilRef.current) {
      suppressContextUntilRef.current = 0;
      return true;
    }
    return false;
  }, []);

  const isTouchRecent = useCallback((): boolean => {
    return Date.now() < lastTouchAtRef.current + TOUCH_RECENT_MS;
  }, []);

  return { onPointerDown, consumeClickSuppression, shouldSuppressContextMenu, isTouchRecent };
}
