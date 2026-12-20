import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import WhiteCatDefault, { WhiteCat } from "./WhiteCat";
import {
  WHITE_CAT_LINE_PAUSE_MS,
  WHITE_CAT_TYPE_MS,
  advancePlaybackByClick,
  isWhiteCatStanding,
  normalizeWhiteCatLines,
  startPlayback,
  tickPlayback,
  visibleWhiteCatLines,
  type WhiteCatPlaybackState,
} from "./whiteCatPlayback";

const LINES = ["第一句。", "第二句。", "第三句。"];

function playAll(lines: readonly string[], timing = { typeMs: 10, linePauseMs: 50 }): WhiteCatPlaybackState {
  let state = startPlayback(lines);
  for (let i = 0; i < 10_000 && !state.done; i += 1) {
    state = tickPlayback(state, lines, 10, timing);
  }
  return state;
}

describe("whiteCat 播放逻辑（纯函数）", () => {
  it("normalizeWhiteCatLines：去除非字符串、统一换行、去空行与首尾空白", () => {
    expect(normalizeWhiteCatLines([" 一 ", "", "  ", "二\r\n三", 123, null])).toEqual(["一", "二\n三"].map((s) => s.trim()));
    expect(normalizeWhiteCatLines([])).toEqual([]);
    expect(normalizeWhiteCatLines(null)).toEqual([]);
    expect(normalizeWhiteCatLines(undefined)).toEqual([]);
  });

  it("空台词：startPlayback 直接完成，tick 保持完成，visible 为空", () => {
    const started = startPlayback([]);
    expect(started.done).toBe(true);
    expect(tickPlayback(started, [], 100)).toEqual(started);
    expect(visibleWhiteCatLines(started, [])).toEqual({ completed: [], current: "" });
    expect(advancePlaybackByClick(started, [])).toEqual(started);
  });

  it("逐字显示 → 句间停顿 → 下一句 → 最后一句显示完即完成", () => {
    const lines = ["ab", "cd"];
    const timing = { typeMs: 10, linePauseMs: 50 };
    let state = startPlayback(lines);
    expect(state).toEqual({ lineIndex: 0, charIndex: 0, waitMs: 0, done: false });
    expect(visibleWhiteCatLines(state, lines)).toEqual({ completed: [], current: "" });

    state = tickPlayback(state, lines, 10, timing);
    expect(state).toMatchObject({ lineIndex: 0, charIndex: 1, done: false });
    expect(visibleWhiteCatLines(state, lines)).toEqual({ completed: [], current: "a" });

    state = tickPlayback(state, lines, 10, timing);
    expect(state).toMatchObject({ lineIndex: 0, charIndex: 2, done: false });
    expect(visibleWhiteCatLines(state, lines)).toEqual({ completed: [], current: "ab" });

    // 句间停顿未满：仍停在第一句
    state = tickPlayback(state, lines, 49, timing);
    expect(state).toMatchObject({ lineIndex: 0, charIndex: 2, waitMs: 49, done: false });
    expect(visibleWhiteCatLines(state, lines)).toEqual({ completed: [], current: "ab" });

    state = tickPlayback(state, lines, 1, timing);
    expect(state).toMatchObject({ lineIndex: 1, charIndex: 0, done: false });
    expect(visibleWhiteCatLines(state, lines)).toEqual({ completed: ["ab"], current: "" });

    state = tickPlayback(state, lines, 10, timing);
    expect(visibleWhiteCatLines(state, lines)).toEqual({ completed: ["ab"], current: "c" });
    state = tickPlayback(state, lines, 10, timing);
    expect(state.done).toBe(true);
    expect(visibleWhiteCatLines(state, lines)).toEqual({ completed: ["ab"], current: "cd" });

    // 完成后 tick 保持不变
    expect(tickPlayback(state, lines, 999, timing)).toEqual(state);
  });

  it("单句：显示完最后一个字即完成（无需等待句间停顿）", () => {
    const lines = ["喵。"];
    let state = startPlayback(lines);
    state = tickPlayback(state, lines, 10, { typeMs: 10, linePauseMs: 500 });
    expect(state.done).toBe(false);
    state = tickPlayback(state, lines, 10, { typeMs: 10, linePauseMs: 500 });
    expect(state.done).toBe(true);
    expect(visibleWhiteCatLines(state, lines)).toEqual({ completed: [], current: "喵。" });
  });

  it("大时间步长可一次推进多句直至完成", () => {
    const lines = ["ab", "cd", "ef"];
    const done = tickPlayback(startPlayback(lines), lines, 100_000);
    expect(done.done).toBe(true);
    expect(visibleWhiteCatLines(done, lines)).toEqual({ completed: ["ab", "cd"], current: "ef" });
    expect(playAll(LINES).done).toBe(true);
  });

  it("默认时间常量合理（单字 55ms、句间停顿 750ms）", () => {
    expect(WHITE_CAT_TYPE_MS).toBe(55);
    expect(WHITE_CAT_LINE_PAUSE_MS).toBe(750);
    const lines = ["ab"];
    let state = startPlayback(lines);
    state = tickPlayback(state, lines, WHITE_CAT_TYPE_MS);
    expect(state.charIndex).toBe(1);
    state = tickPlayback(state, lines, WHITE_CAT_TYPE_MS);
    expect(state.done).toBe(true);
  });

  it("负/非法 deltaMs 不推进", () => {
    const lines = ["ab"];
    const started = startPlayback(lines);
    expect(tickPlayback(started, lines, -100)).toEqual(started);
    expect(tickPlayback(started, lines, Number.NaN)).toEqual(started);
  });

  it("点击推进：先补全当前句，再逐句直接显示完整下一句，最后完成", () => {
    const lines = ["abc", "de", "f"];
    let state = startPlayback(lines);
    state = tickPlayback(state, lines, 10, { typeMs: 10, linePauseMs: 500 });
    expect(visibleWhiteCatLines(state, lines)).toEqual({ completed: [], current: "a" });

    // 第一次点击：补全当前句
    state = advancePlaybackByClick(state, lines);
    expect(state).toMatchObject({ lineIndex: 0, charIndex: 3, done: false });
    expect(visibleWhiteCatLines(state, lines)).toEqual({ completed: [], current: "abc" });

    // 第二次点击：显示下一句完整内容
    state = advancePlaybackByClick(state, lines);
    expect(state).toMatchObject({ lineIndex: 1, charIndex: 2, done: false });
    expect(visibleWhiteCatLines(state, lines)).toEqual({ completed: ["abc"], current: "de" });

    // 第三次点击：最后一句完整显示 → 完成
    state = advancePlaybackByClick(state, lines);
    expect(state.done).toBe(true);
    expect(visibleWhiteCatLines(state, lines)).toEqual({ completed: ["abc", "de"], current: "f" });

    // 完成后点击无变化
    expect(advancePlaybackByClick(state, lines)).toEqual(state);
  });

  it("单句点击：一次补全即完成", () => {
    const lines = ["……我不认识你。"];
    const done = advancePlaybackByClick(startPlayback(lines), lines);
    expect(done.done).toBe(true);
    expect(visibleWhiteCatLines(done, lines)).toEqual({ completed: [], current: "……我不认识你。" });
  });

  it("isWhiteCatStanding：仅 twist 站起", () => {
    expect(isWhiteCatStanding("twist")).toBe(true);
    expect(isWhiteCatStanding("idle")).toBe(false);
    expect(isWhiteCatStanding("replay")).toBe(false);
  });
});

describe("WhiteCat 组件渲染（SSR 静态标记）", () => {
  it("导出 default 与 named WhiteCat 为同一组件", () => {
    expect(WhiteCatDefault).toBe(WhiteCat);
  });

  it("idle：安静坐姿，纯 SVG 绘制，无台词区、无外部图片/网络资源", () => {
    const html = renderToStaticMarkup(createElement(WhiteCat, { lines: LINES, mode: "idle" }));
    expect(html).toContain("xp-white-cat");
    expect(html).toContain("is-idle");
    expect(html).toContain("is-sitting");
    expect(html).toContain("<svg");
    expect(html).toContain('viewBox="0 0 160 160"');
    expect(html).toContain('role="img"');
    expect(html).toContain('data-mode="idle"');
    expect(html).not.toContain("xp-white-cat-lines");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("http");
    expect(html.toLowerCase()).not.toContain("claude");
  });

  it("twist：站起姿态 + 可点击推进（role=button），初始未完成", () => {
    const html = renderToStaticMarkup(createElement(WhiteCat, { lines: LINES, mode: "twist" }));
    expect(html).toContain("is-twist");
    expect(html).toContain("is-standing");
    expect(html).toContain("xp-white-cat-pose is-standing");
    expect(html).toContain('role="button"');
    expect(html).toContain('tabindex="0"');
    expect(html).toContain('data-finished="false"');
    expect(html).toContain("xp-white-cat-lines");
    expect(html).toContain('aria-live="polite"');
    expect(html).not.toContain('role="img"');
  });

  it("replay：坐姿重放 + 逐句区域 + 可点击推进", () => {
    const html = renderToStaticMarkup(createElement(WhiteCat, { lines: LINES, mode: "replay" }));
    expect(html).toContain("is-replay");
    expect(html).toContain("is-sitting");
    expect(html).toContain('role="button"');
    expect(html).toContain("xp-white-cat-lines");
    expect(html).toContain('data-finished="false"');
  });

  it("空台词：twist 直接标记完成；className 透传；不提及 Claude", () => {
    const html = renderToStaticMarkup(
      createElement(WhiteCat, { lines: [], mode: "twist", className: "my-white-cat" }),
    );
    expect(html).toContain("my-white-cat");
    expect(html).toContain('data-finished="true"');
    expect(html.toLowerCase()).not.toContain("claude");
  });

  it("SVG 含白猫特征元素（耳朵/眼睛/尾巴/腮红/项圈/电流装饰）", () => {
    const html = renderToStaticMarkup(createElement(WhiteCat, { lines: LINES, mode: "twist" }));
    expect(html).toContain("xp-white-cat-tail");
    expect(html).toContain("xp-white-cat-head");
    expect(html).toContain("xp-white-cat-eyes");
    expect(html).toContain("xp-white-cat-collar");
    expect(html).toContain("xp-white-cat-sparks");
    expect(html).toContain("xp-white-cat-shadow");
  });
});
