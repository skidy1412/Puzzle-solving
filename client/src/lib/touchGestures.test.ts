import { describe, expect, it } from "vitest";
import {
  DRAG_THRESHOLD_PX,
  LONG_PRESS_MS,
  idleGesture,
  isLongPressDue,
  pointerDistance,
  reduceGesture,
  type GestureState,
} from "./touchGestures";

function down(pointerId = 1, x = 100, y = 100, opts: { canDrag?: boolean; sourceId?: string; time?: number } = {}) {
  return reduceGesture(idleGesture(), {
    kind: "down",
    pointerId,
    x,
    y,
    canDrag: opts.canDrag,
    sourceId: opts.sourceId,
    time: opts.time ?? 1000,
  });
}

describe("触屏手势状态机（T-455 / §22.2）", () => {
  it("常量符合契约：长按约 500ms、拖拽阈值 8–10px", () => {
    expect(LONG_PRESS_MS).toBe(500);
    expect(DRAG_THRESHOLD_PX).toBeGreaterThanOrEqual(8);
    expect(DRAG_THRESHOLD_PX).toBeLessThanOrEqual(10);
    expect(pointerDistance(0, 0, 3, 4)).toBe(5);
  });

  it("单击（位移小于阈值）抬手触发 tap，不触发长按/拖拽", () => {
    const started = down(1, 100, 100, { canDrag: true, sourceId: "icon" });
    expect(started.state.kind).toBe("pressing");
    const moved = reduceGesture(started.state, { kind: "move", pointerId: 1, x: 104, y: 105 });
    expect(moved.effect.kind).toBe("none");
    expect(moved.state.kind).toBe("pressing");
    const up = reduceGesture(moved.state, { kind: "up", pointerId: 1, x: 104, y: 105 });
    expect(up.state.kind).toBe("idle");
    expect(up.effect).toEqual({ kind: "tap", sourceId: "icon", x: 104, y: 105 });
  });

  it("长按触发后进入 consumed：之后的抬手不产生 tap，重复长按事件被忽略", () => {
    const started = down(1, 120, 140, { canDrag: true, sourceId: "icon" });
    const press = reduceGesture(started.state, { kind: "longpress", pointerId: 1 });
    expect(press.effect).toEqual({ kind: "longpress", sourceId: "icon", x: 120, y: 140 });
    expect(press.state.kind).toBe("consumed");
    const again = reduceGesture(press.state, { kind: "longpress", pointerId: 1 });
    expect(again.effect.kind).toBe("none");
    const up = reduceGesture(again.state, { kind: "up", pointerId: 1, x: 120, y: 140 });
    expect(up.effect.kind).toBe("none");
    expect(up.state.kind).toBe("idle");
  });

  it("长按计时器判定：只有 pressing 且达到 500ms 才到期；移动/抬手后不再到期", () => {
    const started = down(1, 0, 0, { time: 1000 });
    expect(isLongPressDue(started.state, 1499)).toBe(false);
    expect(isLongPressDue(started.state, 1500)).toBe(true);
    const movedFar = reduceGesture(started.state, { kind: "move", pointerId: 1, x: 20, y: 0 });
    expect(movedFar.state.kind).not.toBe("pressing");
    expect(isLongPressDue(movedFar.state, 2000)).toBe(false);
    const up = reduceGesture(started.state, { kind: "up", pointerId: 1, x: 0, y: 0 });
    expect(isLongPressDue(up.state, 2000)).toBe(false);
  });

  it("拖动超过阈值：触发 dragstart → dragmove → 抬手 drop（不再 tap）", () => {
    const started = down(1, 10, 10, { canDrag: true, sourceId: "handover.part1" });
    const threshold = DRAG_THRESHOLD_PX;
    const justBelow = reduceGesture(started.state, { kind: "move", pointerId: 1, x: 10 + threshold - 1, y: 10 });
    expect(justBelow.effect.kind).toBe("none");
    expect(justBelow.state.kind).toBe("pressing");

    const over = reduceGesture(justBelow.state, { kind: "move", pointerId: 1, x: 10 + threshold, y: 10 });
    expect(over.state.kind).toBe("dragging");
    expect(over.effect).toEqual({ kind: "dragstart", sourceId: "handover.part1", x: 10 + threshold, y: 10 });

    const move = reduceGesture(over.state, { kind: "move", pointerId: 1, x: 200, y: 60 });
    expect(move.effect).toEqual({ kind: "dragmove", sourceId: "handover.part1", x: 200, y: 60 });

    // 拖动过程中到达长按时间也不会再触发长按
    const lateLongPress = reduceGesture(move.state, { kind: "longpress", pointerId: 1 });
    expect(lateLongPress.effect.kind).toBe("none");
    expect(lateLongPress.state.kind).toBe("dragging");

    const up = reduceGesture(move.state, { kind: "up", pointerId: 1, x: 205, y: 62 });
    expect(up.state.kind).toBe("idle");
    expect(up.effect).toEqual({ kind: "drop", sourceId: "handover.part1", x: 205, y: 62 });
  });

  it("不可拖动的元素移动超过阈值后取消 tap 与长按（供列表滚动）", () => {
    const started = down(1, 0, 0, { canDrag: false, sourceId: "row" });
    const moved = reduceGesture(started.state, { kind: "move", pointerId: 1, x: 0, y: 30 });
    expect(moved.state.kind).toBe("consumed");
    expect(moved.effect.kind).toBe("none");
    const up = reduceGesture(moved.state, { kind: "up", pointerId: 1, x: 0, y: 30 });
    expect(up.effect.kind).toBe("none");
  });

  it("抬手时位移超阈值但没收到 move：可拖动元素直接 drop，不可拖动则无 tap", () => {
    const draggable = down(1, 0, 0, { canDrag: true, sourceId: "part1" });
    const drop = reduceGesture(draggable.state, { kind: "up", pointerId: 1, x: 50, y: 0 });
    expect(drop.effect).toEqual({ kind: "drop", sourceId: "part1", x: 50, y: 0 });
    expect(drop.state.kind).toBe("idle");

    const fixed = down(1, 0, 0, { canDrag: false });
    const none = reduceGesture(fixed.state, { kind: "up", pointerId: 1, x: 50, y: 0 });
    expect(none.effect.kind).toBe("none");
  });

  it("拖动中 pointercancel 触发 dragcancel；按下取消不产生任何效果", () => {
    const started = down(1, 0, 0, { canDrag: true, sourceId: "part1" });
    const dragging = reduceGesture(started.state, { kind: "move", pointerId: 1, x: 40, y: 0 });
    const cancel = reduceGesture(dragging.state, { kind: "cancel", pointerId: 1 });
    expect(cancel.state.kind).toBe("idle");
    expect(cancel.effect).toEqual({ kind: "dragcancel", sourceId: "part1" });

    const pressing = down(1, 0, 0);
    const cancelPress = reduceGesture(pressing.state, { kind: "cancel", pointerId: 1 });
    expect(cancelPress.state.kind).toBe("idle");
    expect(cancelPress.effect.kind).toBe("none");
  });

  it("多指/错误 pointerId 被忽略，不打断进行中的手势", () => {
    const started = down(1, 0, 0, { canDrag: true, sourceId: "icon" });
    const secondDown = reduceGesture(started.state, { kind: "down", pointerId: 2, x: 0, y: 0 });
    expect(secondDown.state).toBe(started.state);
    expect(secondDown.effect.kind).toBe("none");
    const otherMove = reduceGesture(started.state, { kind: "move", pointerId: 2, x: 100, y: 100 });
    expect(otherMove.state).toBe(started.state);
    const otherUp = reduceGesture(started.state, { kind: "up", pointerId: 2, x: 0, y: 0 });
    expect(otherUp.state).toBe(started.state);
    expect(otherUp.effect.kind).toBe("none");
    // 主触点依然可以正常 tap
    const tap = reduceGesture(started.state, { kind: "up", pointerId: 1, x: 1, y: 1 });
    expect(tap.effect.kind).toBe("tap");
  });

  it("idle 状态下 move/up/cancel 无效果", () => {
    const idle: GestureState = idleGesture();
    expect(reduceGesture(idle, { kind: "move", pointerId: 1, x: 1, y: 1 }).effect.kind).toBe("none");
    expect(reduceGesture(idle, { kind: "up", pointerId: 1, x: 1, y: 1 }).effect.kind).toBe("none");
    expect(reduceGesture(idle, { kind: "cancel", pointerId: 1 }).effect.kind).toBe("none");
    expect(reduceGesture(idle, { kind: "longpress", pointerId: 1 }).effect.kind).toBe("none");
  });
});
