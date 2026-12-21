import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DESKTOP_TASKBAR_HEIGHT,
  TOUCH_TASKBAR_HEIGHT,
  TOUCH_TITLEBAR_HEIGHT,
  applyMobileShellClasses,
  clampWindowPosition,
  clampWindowRectToArea,
  classifyMobileShell,
  clearMobileShellClasses,
  computeContextMenuLayout,
  computeMobileWindowRect,
  getTaskbarHeightForSnapshot,
  getViewportSize,
  isMobileLandscape,
  isMobilePortrait,
  isTextEntryElement,
  isTouchDevice,
  isTouchPointer,
  pickDropTarget,
  readDesktopAreaSize,
  readDeviceSnapshot,
  resolveDesktopAreaSize,
  scaleTimeLimitForTouch,
  shouldOpenIconOnTouchClick,
  TOUCH_TIME_LIMIT_FACTOR,
  type DeviceSnapshot,
} from "./mobile";

function snap(partial: Partial<DeviceSnapshot>): DeviceSnapshot {
  return { width: 1280, height: 800, coarsePointer: false, maxTouchPoints: 0, ...partial };
}

describe("设备判定（T-455 / §22.1）", () => {
  it("桌面端（鼠标、无触屏）一律判定为 false，行为不变", () => {
    const desktop = snap({ width: 1920, height: 1080 });
    expect(isTouchDevice(desktop)).toBe(false);
    expect(isMobileLandscape(desktop)).toBe(false);
    expect(isMobilePortrait(desktop)).toBe(false);
    expect(classifyMobileShell(desktop)).toEqual({ touch: false, landscape: false, portrait: false });
    expect(getTaskbarHeightForSnapshot(desktop)).toBe(DESKTOP_TASKBAR_HEIGHT);
  });

  it("带触摸屏但主指针为细指针的笔记本（1366×768）不误判为手机横屏", () => {
    const touchLaptop = snap({ width: 1366, height: 768, coarsePointer: false, maxTouchPoints: 10 });
    expect(isTouchDevice(touchLaptop)).toBe(true);
    expect(isMobileLandscape(touchLaptop)).toBe(false);
    expect(isMobilePortrait(touchLaptop)).toBe(false);
  });

  it("手机横屏：常见尺寸 844×390、812×375、667×375 均命中", () => {
    for (const [width, height] of [
      [844, 390],
      [812, 375],
      [667, 375],
      [915, 412],
    ]) {
      const phone = snap({ width, height, coarsePointer: true, maxTouchPoints: 5 });
      expect(isMobileLandscape(phone)).toBe(true);
      expect(isMobilePortrait(phone)).toBe(false);
      expect(classifyMobileShell(phone)).toEqual({ touch: true, landscape: true, portrait: false });
      expect(getTaskbarHeightForSnapshot(phone)).toBe(TOUCH_TASKBAR_HEIGHT);
    }
  });

  it("平板横屏（粗指针 1024×768 / 1180×820）按横屏适配", () => {
    expect(isMobileLandscape(snap({ width: 1024, height: 768, coarsePointer: true, maxTouchPoints: 5 }))).toBe(true);
    expect(isMobileLandscape(snap({ width: 1180, height: 820, coarsePointer: true, maxTouchPoints: 5 }))).toBe(true);
    // 超大触屏显示器（1920×1080 粗指针）不按手机横屏处理
    expect(isMobileLandscape(snap({ width: 1920, height: 1080, coarsePointer: true, maxTouchPoints: 5 }))).toBe(false);
  });

  it("宽度 ≤ 1000 或高度 ≤ 600 的触屏横屏即使仅 maxTouchPoints > 0 也命中", () => {
    expect(isMobileLandscape(snap({ width: 900, height: 700, maxTouchPoints: 1 }))).toBe(true);
    expect(isMobileLandscape(snap({ width: 1280, height: 580, maxTouchPoints: 1 }))).toBe(true);
    expect(isMobileLandscape(snap({ width: 1000, height: 1000, maxTouchPoints: 1 }))).toBe(false);
  });

  it("手机竖屏：390×844 为竖屏，且不与横屏同时命中", () => {
    const portrait = snap({ width: 390, height: 844, coarsePointer: true, maxTouchPoints: 5 });
    expect(isTouchDevice(portrait)).toBe(true);
    expect(isMobilePortrait(portrait)).toBe(true);
    expect(isMobileLandscape(portrait)).toBe(false);
    expect(classifyMobileShell(portrait)).toEqual({ touch: true, landscape: false, portrait: true });
  });

  it("isTouchPointer 只接受 touch / pen", () => {
    expect(isTouchPointer("touch")).toBe(true);
    expect(isTouchPointer("pen")).toBe(true);
    expect(isTouchPointer("mouse")).toBe(false);
    expect(isTouchPointer("")).toBe(false);
    expect(isTouchPointer(undefined)).toBe(false);
  });
});

describe("环境读取与 SSR 安全", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("无 window 时返回桌面默认快照与视口，不抛错", () => {
    expect(typeof window).toBe("undefined");
    const snapshot = readDeviceSnapshot();
    expect(snapshot).toEqual({ width: 1280, height: 800, coarsePointer: false, maxTouchPoints: 0 });
    expect(getViewportSize()).toEqual({ width: 1280, height: 800 });
    // document 不存在时写入/清理 class 均安全无操作
    expect(() => applyMobileShellClasses(snapshot, { width: 844, height: 390 })).not.toThrow();
    expect(() => clearMobileShellClasses()).not.toThrow();
  });

  it("读取 visualViewport / matchMedia / maxTouchPoints", () => {
    vi.stubGlobal("window", {
      innerWidth: 844,
      innerHeight: 390,
      visualViewport: { width: 844, height: 372 },
      matchMedia: (query: string) => ({ matches: query === "(pointer: coarse)" }),
    });
    vi.stubGlobal("navigator", { maxTouchPoints: 5 });
    const snapshot = readDeviceSnapshot();
    expect(snapshot).toEqual({ width: 844, height: 390, coarsePointer: true, maxTouchPoints: 5 });
    expect(isMobileLandscape(snapshot)).toBe(true);
    expect(getViewportSize()).toEqual({ width: 844, height: 372 });
  });

  it("window 只有部分字段（如测试 stub 只有 localStorage）时不抛错且按桌面处理", () => {
    vi.stubGlobal("window", { localStorage: {} });
    expect(() => readDeviceSnapshot()).not.toThrow();
    expect(isTouchDevice(readDeviceSnapshot())).toBe(false);
  });
});

describe("手机横屏窗口矩形计算", () => {
  it("限制在桌面区域（视口减任务栏、留边距）并自动最大化", () => {
    const rect = computeMobileWindowRect({ width: 844, height: 390 }, TOUCH_TASKBAR_HEIGHT, {
      width: 680,
      height: 440,
    });
    expect(rect.maximized).toBe(true);
    expect(rect.width).toBeLessThanOrEqual(844 - 16);
    expect(rect.height).toBeLessThanOrEqual(390 - TOUCH_TASKBAR_HEIGHT - 8);
    expect(rect.height).toBe(390 - TOUCH_TASKBAR_HEIGHT - 8);
    expect(rect.x).toBeGreaterThanOrEqual(8);
    expect(rect.y).toBeGreaterThanOrEqual(4);
    expect(rect.x + rect.width).toBeLessThanOrEqual(844 - 8);
    expect(rect.y + rect.height).toBeLessThanOrEqual(390 - TOUCH_TASKBAR_HEIGHT - 4);
  });

  it("超大默认尺寸（浏览器 900×600）在 667×375 上被压缩到桌面区域", () => {
    const rect = computeMobileWindowRect({ width: 667, height: 375 }, TOUCH_TASKBAR_HEIGHT, {
      width: 900,
      height: 600,
    });
    expect(rect.width).toBe(667 - 16);
    expect(rect.height).toBe(375 - TOUCH_TASKBAR_HEIGHT - 8);
    expect(rect.x + rect.width).toBeLessThanOrEqual(667);
    expect(rect.y + rect.height).toBeLessThanOrEqual(375 - TOUCH_TASKBAR_HEIGHT);
  });

  it("未给偏好尺寸时铺满桌面区域；极小视口不产生负数/溢出", () => {
    const full = computeMobileWindowRect({ width: 844, height: 390 }, TOUCH_TASKBAR_HEIGHT);
    expect(full.width).toBe(828);
    expect(full.height).toBe(338);
    expect(full.x).toBe(8);
    expect(full.y).toBe(4);
    const tiny = computeMobileWindowRect({ width: 100, height: 50 }, TOUCH_TASKBAR_HEIGHT);
    expect(tiny.width).toBeGreaterThanOrEqual(1);
    expect(tiny.height).toBeGreaterThanOrEqual(1);
    expect(tiny.x + tiny.width).toBeLessThanOrEqual(100);
    expect(tiny.y + tiny.height).toBeLessThanOrEqual(Math.max(1, 50 - TOUCH_TASKBAR_HEIGHT));
  });

  it("BUG-460-02：以实际桌面区（扣左右安全区/任务栏含底部安全区）为基准——812×375 安全区 44/44/21 → 724 宽", () => {
    const rect = computeMobileWindowRect(
      { width: 812, height: 375 },
      TOUCH_TASKBAR_HEIGHT,
      { width: 700, height: 450 },
      { width: 724, height: 310 },
    );
    expect(rect.maximized).toBe(true);
    expect(rect.width).toBe(700);
    expect(rect.height).toBe(302);
    expect(rect.x).toBe(12);
    expect(rect.y).toBe(4);
    expect(rect.x + rect.width).toBeLessThanOrEqual(724 - 8);
    expect(rect.y + rect.height).toBeLessThanOrEqual(310 - 4);
    // 窗口右缘不被右侧安全区裁切（相对桌面区 724）
    expect(rect.x + rect.width).toBeLessThanOrEqual(724);
  });

  it("BUG-460-02：844×390 安全区 44/44/21 → 756 宽桌面区，资源管理器 680 宽居中不溢出", () => {
    const rect = computeMobileWindowRect(
      { width: 844, height: 390 },
      TOUCH_TASKBAR_HEIGHT,
      { width: 680, height: 440 },
      { width: 756, height: 325 },
    );
    expect(rect.width).toBe(680);
    expect(rect.height).toBe(317);
    expect(rect.x).toBe(38);
    expect(rect.y).toBe(4);
    expect(rect.x + rect.width).toBeLessThanOrEqual(756 - 8);
    expect(rect.y + rect.height).toBeLessThanOrEqual(325 - 4);
  });
});

describe("桌面区读取与窗口还原夹取（BUG-460-02）", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("readDesktopAreaSize：无 DOM 返回 null；读取 .xp-desktop-area 实际尺寸", () => {
    expect(readDesktopAreaSize()).toBeNull();
    vi.stubGlobal("document", {
      querySelector: (selector: string) =>
        selector === ".xp-desktop-area"
          ? { getBoundingClientRect: () => ({ width: 724, height: 310 }) }
          : null,
    });
    expect(readDesktopAreaSize()).toEqual({ width: 724, height: 310 });
    expect(resolveDesktopAreaSize({ width: 812, height: 375 })).toEqual({ width: 724, height: 310 });
  });

  it("无 DOM 回退：resolveDesktopAreaSize 按视口减触屏任务栏估算", () => {
    expect(resolveDesktopAreaSize({ width: 844, height: 390 })).toEqual({
      width: 844,
      height: 390 - TOUCH_TASKBAR_HEIGHT,
    });
  });

  it("竖屏旋转后还原：超出竖屏的窗口矩形被夹入桌面区（宽不超视口、按钮在屏内）", () => {
    const clamped = clampWindowRectToArea({ x: 60, y: 30, width: 700, height: 450 }, { width: 390, height: 766 });
    expect(clamped.width).toBe(374);
    expect(clamped.height).toBe(450);
    expect(clamped.x).toBe(8);
    expect(clamped.y).toBe(30);
    expect(clamped.x + clamped.width).toBeLessThanOrEqual(390 - 8);

    const negative = clampWindowRectToArea({ x: -200, y: -50, width: 680, height: 317 }, { width: 390, height: 766 });
    expect(negative.x).toBe(8);
    expect(negative.y).toBe(4);
    expect(negative.width).toBe(374);
  });
});

describe("窗口拖动边界钳制（与既有桌面逻辑一致）", () => {
  it("桌面端保持原公式：左右至少留 80px 可见、标题栏不出任务栏", () => {
    const next = clampWindowPosition({
      x: 5000,
      y: 5000,
      width: 600,
      viewport: { width: 1280, height: 800 },
      taskbarHeight: DESKTOP_TASKBAR_HEIGHT,
    });
    expect(next.x).toBe(1280 - 80);
    expect(next.y).toBe(800 - DESKTOP_TASKBAR_HEIGHT - 24);

    const left = clampWindowPosition({
      x: -5000,
      y: -5000,
      width: 600,
      viewport: { width: 1280, height: 800 },
      taskbarHeight: DESKTOP_TASKBAR_HEIGHT,
    });
    expect(left.x).toBe(-(600 - 80));
    expect(left.y).toBe(0);
  });

  it("触屏动态视口：横屏下按 844×390 与 44px 任务栏钳制", () => {
    const next = clampWindowPosition({
      x: 2000,
      y: 2000,
      width: 600,
      viewport: { width: 844, height: 390 },
      taskbarHeight: TOUCH_TASKBAR_HEIGHT,
    });
    expect(next.x).toBe(844 - 80);
    expect(next.y).toBe(390 - TOUCH_TASKBAR_HEIGHT - 24);
  });

  it("BUG-460-03：触屏横屏按实际桌面区（844×390 安全区 44/44/21 → 756×325）与 38px 标题栏钳制", () => {
    const area = { width: 756, height: 325 };
    const bottomRight = clampWindowPosition({
      x: 5000,
      y: 5000,
      width: 680,
      viewport: { width: 844, height: 390 },
      taskbarHeight: TOUCH_TASKBAR_HEIGHT,
      titlebarHeight: TOUCH_TITLEBAR_HEIGHT,
      desktopArea: area,
    });
    // 至少保留 80px 在桌面区内（不会整窗移出到右侧安全区/不可见）
    expect(bottomRight.x).toBe(756 - 80);
    // 标题栏 38px 完整可见，不被任务栏（含底部安全区）裁切
    expect(bottomRight.y).toBe(325 - 38);
    expect(bottomRight.y + TOUCH_TITLEBAR_HEIGHT).toBeLessThanOrEqual(325);

    const topLeft = clampWindowPosition({
      x: -5000,
      y: -5000,
      width: 680,
      viewport: { width: 844, height: 390 },
      taskbarHeight: TOUCH_TASKBAR_HEIGHT,
      titlebarHeight: TOUCH_TITLEBAR_HEIGHT,
      desktopArea: area,
    });
    expect(topLeft.x).toBe(-(680 - 80));
    expect(topLeft.y).toBe(0);
  });

  it("BUG-460-03：桌面端不传 desktopArea 时公式完全不变（24px 标题栏 + 38px 任务栏）", () => {
    const next = clampWindowPosition({
      x: 5000,
      y: 5000,
      width: 600,
      viewport: { width: 1280, height: 800 },
      taskbarHeight: DESKTOP_TASKBAR_HEIGHT,
      titlebarHeight: 24,
    });
    expect(next).toEqual({ x: 1200, y: 738 });
  });
});

describe("右键菜单视口适配计算", () => {
  it("桌面菜单保持 148×26 与原定位公式", () => {
    const layout = computeContextMenuLayout({
      x: 100,
      y: 100,
      itemCount: 3,
      viewport: { width: 1280, height: 800 },
      touch: false,
    });
    expect(layout.width).toBe(148);
    expect(layout.itemHeight).toBe(26);
    expect(layout.left).toBe(100);
    expect(layout.top).toBe(100);
    expect(layout.scrollable).toBe(false);
  });

  it("触屏项高 ≥36px、宽度加大；靠右/靠下时自动吸回视口内", () => {
    const layout = computeContextMenuLayout({
      x: 660,
      y: 360,
      itemCount: 4,
      viewport: { width: 667, height: 375 },
      touch: true,
    });
    expect(layout.itemHeight).toBeGreaterThanOrEqual(36);
    expect(layout.width).toBe(168);
    expect(layout.left).toBe(667 - 168 - 6);
    expect(layout.top).toBe(375 - (4 * 36 + 8) - 6);
    expect(layout.scrollable).toBe(false);
  });

  it("长菜单在小高度视口下限制 maxHeight 并内部滚动，top 贴边不裁切", () => {
    const layout = computeContextMenuLayout({
      x: 100,
      y: 50,
      itemCount: 20,
      viewport: { width: 812, height: 375 },
      touch: true,
    });
    expect(layout.scrollable).toBe(true);
    expect(layout.maxHeight).toBe(375 - 12);
    expect(layout.top).toBe(6);
    expect(layout.top + layout.maxHeight).toBeLessThanOrEqual(375 - 6);
  });
});

describe("触屏拖拽落点命中判定", () => {
  const rects = [
    { id: "part1", left: 10, top: 10, right: 90, bottom: 80 },
    { id: "part2", left: 100, top: 10, right: 180, bottom: 80 },
    { id: "floppy", left: 10, top: 90, right: 90, bottom: 160 },
  ];

  it("命中目标矩形内部返回对应 id，外扩 padding 内也可命中", () => {
    expect(pickDropTarget(50, 40, rects, "other")).toBe("part1");
    expect(pickDropTarget(50, 40, rects, "part1")).toBeNull();
    expect(pickDropTarget(120, 40, rects, "part1")).toBe("part2");
    expect(pickDropTarget(95, 40, rects, "part1", 6)).toBe("part2");
    expect(pickDropTarget(50, 165, rects, "part1", 8)).toBe("floppy");
  });

  it("排除拖拽源自身；未命中返回 null", () => {
    expect(pickDropTarget(50, 40, rects, "part1", 8)).toBeNull();
    expect(pickDropTarget(400, 300, rects, "part1", 8)).toBeNull();
    expect(pickDropTarget(120, 40, rects, null)).toBe("part2");
  });
});

describe("输入框判定（键盘避让）", () => {
  it("文本/密码/搜索等输入、textarea、select、contenteditable 需要避让", () => {
    expect(isTextEntryElement("INPUT")).toBe(true);
    expect(isTextEntryElement("INPUT", "text")).toBe(true);
    expect(isTextEntryElement("INPUT", "password")).toBe(true);
    expect(isTextEntryElement("INPUT", "search")).toBe(true);
    expect(isTextEntryElement("TEXTAREA")).toBe(true);
    expect(isTextEntryElement("SELECT")).toBe(true);
    expect(isTextEntryElement("DIV", null, true)).toBe(true);
  });

  it("按钮/复选/滑块/div 等不触发滚动避让", () => {
    expect(isTextEntryElement("INPUT", "checkbox")).toBe(false);
    expect(isTextEntryElement("INPUT", "radio")).toBe(false);
    expect(isTextEntryElement("INPUT", "range")).toBe(false);
    expect(isTextEntryElement("INPUT", "submit")).toBe(false);
    expect(isTextEntryElement("BUTTON")).toBe(false);
    expect(isTextEntryElement("DIV")).toBe(false);
  });
});

describe("触屏限时放宽 50% 与触屏单击打开判定（T-456 / §22.2）", () => {
  it("触屏：配置限时 × 1.5，向上取整到 0.5 秒（20→30、30→45、45→67.5）", () => {
    expect(TOUCH_TIME_LIMIT_FACTOR).toBe(1.5);
    expect(scaleTimeLimitForTouch(20, true)).toBe(30);
    expect(scaleTimeLimitForTouch(30, true)).toBe(45);
    expect(scaleTimeLimitForTouch(45, true)).toBe(67.5);
    expect(scaleTimeLimitForTouch(15, true)).toBe(22.5);
    // 12.3 × 1.5 = 18.45 → 向上取整到 18.5
    expect(scaleTimeLimitForTouch(12.3, true)).toBe(18.5);
    expect(scaleTimeLimitForTouch(10, true)).toBe(15);
  });

  it("非触屏（桌面端）保持原配置值", () => {
    expect(scaleTimeLimitForTouch(20, false)).toBe(20);
    expect(scaleTimeLimitForTouch(45, false)).toBe(45);
    expect(scaleTimeLimitForTouch(12.3, false)).toBe(12.3);
  });

  it("非法/非正输入返回 0（不产生 NaN/Infinity）", () => {
    expect(scaleTimeLimitForTouch(0, true)).toBe(0);
    expect(scaleTimeLimitForTouch(-5, true)).toBe(0);
    expect(scaleTimeLimitForTouch(Number.NaN, true)).toBe(0);
    expect(scaleTimeLimitForTouch(Number.POSITIVE_INFINITY, true)).toBe(0);
  });

  it("图标触屏单击打开判定：仅触屏为 true，桌面端仍双击", () => {
    expect(shouldOpenIconOnTouchClick(true)).toBe(true);
    expect(shouldOpenIconOnTouchClick(false)).toBe(false);
  });
});

describe("外壳 DOM 写入（BUG-460-05：桌面端不写内联变量）", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function installRoot() {
    const classes = new Set<string>();
    const values = new Map<string, string>();
    const setProperty = vi.fn((name: string, value: string) => {
      values.set(name, value);
    });
    const removeProperty = vi.fn((name: string) => {
      values.delete(name);
    });
    const root = {
      classList: {
        toggle: (name: string, force?: boolean) => {
          if (force) classes.add(name);
          else classes.delete(name);
          return classes.has(name);
        },
        remove: (...names: string[]) => {
          for (const name of names) classes.delete(name);
        },
      },
      style: {
        setProperty,
        removeProperty,
        getPropertyValue: (name: string) => values.get(name) ?? "",
      },
    };
    vi.stubGlobal("document", { documentElement: root });
    return { classes, values, setProperty, removeProperty };
  }

  it("桌面端（非触屏）不写入 --xp-vw/--xp-vh，不产生内联样式与触屏 class", () => {
    const { classes, values, setProperty, removeProperty } = installRoot();
    applyMobileShellClasses(snap({ width: 1280, height: 800 }), { width: 1280, height: 800 });
    expect(setProperty).not.toHaveBeenCalled();
    expect(removeProperty).not.toHaveBeenCalled();
    expect(values.size).toBe(0);
    expect(classes.size).toBe(0);
  });

  it("触屏端写入 class 与 --xp-vw/--xp-vh（行为保持不变）", () => {
    const { classes, values } = installRoot();
    applyMobileShellClasses(snap({ width: 844, height: 390, coarsePointer: true, maxTouchPoints: 5 }), {
      width: 844,
      height: 390,
    });
    expect(classes.has("is-touch")).toBe(true);
    expect(classes.has("is-mobile-landscape")).toBe(true);
    expect(classes.has("is-mobile-portrait")).toBe(false);
    expect(values.get("--xp-vw")).toBe("844px");
    expect(values.get("--xp-vh")).toBe("390px");
  });

  it("从触屏切换回桌面端时清理已写入的内联变量与 class", () => {
    const { classes, values } = installRoot();
    applyMobileShellClasses(snap({ width: 844, height: 390, coarsePointer: true, maxTouchPoints: 5 }), {
      width: 844,
      height: 390,
    });
    applyMobileShellClasses(snap({ width: 1280, height: 800 }), { width: 1280, height: 800 });
    expect(values.size).toBe(0);
    expect(classes.size).toBe(0);
  });
});
