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

function stubDesktopArea(width: number, height: number): void {
  vi.stubGlobal("document", {
    querySelector: (selector: string) =>
      selector === ".xp-desktop-area"
        ? { getBoundingClientRect: () => ({ width, height }) }
        : null,
  });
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

describe("BUG-460-02 手机横屏安全区与实际桌面区", () => {
  it("刘海机 812×375（safe-area 44/44/21 → 桌面区 724×310）打开终端：矩形以桌面区为基准，右缘不被裁", () => {
    stubViewport(812, 375, { coarse: true, touchPoints: 5 });
    stubDesktopArea(724, 310);
    useUiStore.getState().openAppWindow({ app: "terminal", title: "终端", icon: "terminal" });
    const win = useUiStore.getState().windows[0]!;
    expect(win.maximized).toBe(true);
    expect(win.width).toBe(700);
    expect(win.height).toBe(302);
    expect(win.x).toBe(12);
    expect(win.y).toBe(4);
    expect(win.x + win.width).toBeLessThanOrEqual(724 - 8);
    expect(win.y + win.height).toBeLessThanOrEqual(310 - 4);
  });

  it("刘海机 844×390（safe-area 44/44/21 → 桌面区 756×325）打开资源管理器：680 宽居中，关闭按钮在屏内", () => {
    stubViewport(844, 390, { coarse: true, touchPoints: 5 });
    stubDesktopArea(756, 325);
    useUiStore.getState().openAppWindow({ app: "explorer", title: "文件", icon: "folder" });
    const win = useUiStore.getState().windows[0]!;
    expect(win.maximized).toBe(true);
    expect(win.width).toBe(680);
    expect(win.height).toBe(317);
    expect(win.x).toBe(38);
    expect(win.y).toBe(4);
    expect(win.x + win.width).toBeLessThanOrEqual(756 - 8);
  });

  it("竖屏 390×844（底部安全区 34 → 桌面区 390×766）：打开窗口不超视口；横屏窗口旋转后还原被夹入竖屏桌面区", () => {
    stubViewport(390, 844, { coarse: true, touchPoints: 5 });
    stubDesktopArea(390, 766);
    useUiStore.getState().openAppWindow({ app: "browser", title: "浏览器", icon: "browser" });
    const win = useUiStore.getState().windows[0]!;
    expect(win.maximized).toBe(false);
    expect(win.width).toBe(374);
    expect(win.height).toBe(600);
    expect(win.x).toBe(8);
    expect(win.y).toBe(16);
    expect(win.x + win.width).toBeLessThanOrEqual(390 - 8);
    expect(win.y + win.height).toBeLessThanOrEqual(766 - 4);

    // 模拟横屏 700×302 最大化窗口旋转到竖屏后点还原
    useUiStore.setState({ windows: [{ ...win, x: 22, y: 4, width: 700, height: 302, maximized: true }] });
    useUiStore.getState().toggleMaximize(win.id);
    const restored = useUiStore.getState().windows[0]!;
    expect(restored.maximized).toBe(false);
    expect(restored.width).toBe(374);
    expect(restored.height).toBe(302);
    expect(restored.x).toBe(8);
    expect(restored.y).toBe(4);
    expect(restored.x + restored.width).toBeLessThanOrEqual(390 - 8);
  });

  it("桌面端（无触屏）还原窗口不读取桌面区、不改变原矩形", () => {
    stubViewport(1280, 800);
    stubDesktopArea(500, 300);
    useUiStore.setState({
      windows: [
        {
          id: "win-desktop",
          app: "explorer",
          title: "文件",
          icon: "folder",
          x: 600,
          y: 100,
          width: 680,
          height: 440,
          minimized: false,
          maximized: true,
          z: 10,
          dedupeKey: "explorer:desktop",
          payload: {},
        },
      ],
      activeWindowId: "win-desktop",
      nextZ: 11,
    });
    useUiStore.getState().toggleMaximize("win-desktop");
    const restored = useUiStore.getState().windows[0]!;
    expect(restored.maximized).toBe(false);
    expect(restored.x).toBe(600);
    expect(restored.y).toBe(100);
    expect(restored.width).toBe(680);
    expect(restored.height).toBe(440);
  });
});
