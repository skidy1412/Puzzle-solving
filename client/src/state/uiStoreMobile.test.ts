import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TOUCH_TASKBAR_HEIGHT, computeMobileWindowRect } from "../lib/mobile";
import { useUiStore } from "./uiStore";

function stubViewport(width: number, height: number, opts: { coarse?: boolean; touchPoints?: number } = {}): void {
  const coarse = opts.coarse === true;
  vi.stubGlobal("window", {
    innerWidth: width,
    innerHeight: height,
    matchMedia: (query: string) => ({ matches: coarse && query === "(pointer: coarse)" }),
  });
  vi.stubGlobal("navigator", { maxTouchPoints: opts.touchPoints ?? 0 });
}

beforeEach(() => {
  useUiStore.setState({ windows: [], activeWindowId: null, nextZ: 10 });
});

afterEach(() => {
  vi.unstubAllGlobals();
  useUiStore.setState({ windows: [], activeWindowId: null, nextZ: 10 });
});

describe("T-455 手机横屏窗口策略（§22.1）", () => {
  it("手机横屏（844×390）打开窗口自动最大化，尺寸限制在桌面区域内不超屏", () => {
    stubViewport(844, 390, { coarse: true, touchPoints: 5 });
    useUiStore.getState().openAppWindow({ app: "explorer", title: "文件", icon: "folder" });
    const win = useUiStore.getState().windows[0]!;
    const expected = computeMobileWindowRect({ width: 844, height: 390 }, TOUCH_TASKBAR_HEIGHT, {
      width: 680,
      height: 440,
    });
    expect(win.maximized).toBe(true);
    expect(win.width).toBe(expected.width);
    expect(win.height).toBe(expected.height);
    expect(win.width).toBeLessThanOrEqual(844 - 16);
    expect(win.height).toBeLessThanOrEqual(390 - TOUCH_TASKBAR_HEIGHT - 8);
    expect(win.x).toBeGreaterThanOrEqual(0);
    expect(win.y).toBeGreaterThanOrEqual(0);
    expect(win.x + win.width).toBeLessThanOrEqual(844);
    expect(win.y + win.height).toBeLessThanOrEqual(390 - TOUCH_TASKBAR_HEIGHT);
    expect(useUiStore.getState().activeWindowId).toBe(win.id);
  });

  it("超大默认窗口（浏览器 900×600）在 667×375 横屏下被压缩并最大化", () => {
    stubViewport(667, 375, { coarse: true, touchPoints: 5 });
    useUiStore.getState().openAppWindow({ app: "browser", title: "浏览器", icon: "browser" });
    const win = useUiStore.getState().windows[0]!;
    expect(win.maximized).toBe(true);
    expect(win.width).toBe(667 - 16);
    expect(win.height).toBe(375 - TOUCH_TASKBAR_HEIGHT - 8);
  });

  it("横屏下重复打开同一应用：复用已有窗口并重新最大化（不切回还原态）", () => {
    stubViewport(844, 390, { coarse: true, touchPoints: 5 });
    useUiStore.getState().openAppWindow({ app: "notepad", title: "记事本", icon: "notepad" });
    const id = useUiStore.getState().windows[0]!.id;
    useUiStore.getState().toggleMaximize(id);
    expect(useUiStore.getState().windows[0]!.maximized).toBe(false);
    useUiStore.getState().openAppWindow({ app: "notepad", title: "记事本", icon: "notepad" });
    const wins = useUiStore.getState().windows;
    expect(wins).toHaveLength(1);
    expect(wins[0]!.id).toBe(id);
    expect(wins[0]!.maximized).toBe(true);
  });

  it("桌面端（1280×800 无触屏）行为保持原样：不自动最大化、默认尺寸与偏移不变", () => {
    stubViewport(1280, 800);
    useUiStore.getState().openAppWindow({ app: "explorer", title: "文件", icon: "folder" });
    const win = useUiStore.getState().windows[0]!;
    expect(win.maximized).toBe(false);
    expect(win.width).toBe(680);
    expect(win.height).toBe(440);
    expect(win.x).toBe(56);
    expect(win.y).toBe(28);
  });

  it("触屏竖屏（390×844）：不自动最大化，但窗口宽度不超出视口（避免横向溢出）", () => {
    stubViewport(390, 844, { coarse: true, touchPoints: 5 });
    useUiStore.getState().openAppWindow({ app: "browser", title: "浏览器", icon: "browser" });
    const win = useUiStore.getState().windows[0]!;
    expect(win.maximized).toBe(false);
    expect(win.width).toBeLessThanOrEqual(390 - 16);
    expect(win.x).toBeGreaterThanOrEqual(0);
    expect(win.x + win.width).toBeLessThanOrEqual(390);
    expect(win.y + win.height).toBeLessThanOrEqual(844 - TOUCH_TASKBAR_HEIGHT);
  });
});
