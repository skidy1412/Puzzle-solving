import { describe, expect, it } from "vitest";
import {
  AGENT_MARGIN,
  AGENT_POSITION_STORAGE_KEY,
  BUBBLE_HEIGHT,
  BUBBLE_WIDTH,
  CAT_HEIGHT,
  CAT_WIDTH,
  PANEL_HEIGHT,
  PANEL_WIDTH,
  PANEL_WIDTH_TOUCH,
  ZERO_INSETS,
  clampAgentPosition,
  computeAgentLayout,
  computeBubblePosition,
  computeBubbleWidth,
  computePanelPosition,
  computePanelSize,
  defaultAgentPosition,
  isKeyboardCompactViewport,
  preferredPanelWidth,
  readStoredAgentPosition,
  resolveAgentViewport,
  viewportsEqual,
  writeStoredAgentPosition,
  type AgentViewportState,
  type ViewportInsets,
} from "./position";

const VIEWPORT = { width: 1280, height: 800 };

function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    getItem: (key: string): string | null => map.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      map.set(key, value);
    },
  };
}

describe("clampAgentPosition", () => {
  it("把位置夹在视口内（整只猫可见）", () => {
    expect(clampAgentPosition(-50, -20, VIEWPORT)).toEqual({ x: 0, y: 0 });
    expect(clampAgentPosition(5000, 5000, VIEWPORT)).toEqual({
      x: VIEWPORT.width - CAT_WIDTH,
      y: VIEWPORT.height - CAT_HEIGHT,
    });
    expect(clampAgentPosition(100, 200, VIEWPORT)).toEqual({ x: 100, y: 200 });
    expect(clampAgentPosition(Number.NaN, Number.POSITIVE_INFINITY, VIEWPORT)).toEqual({ x: 0, y: 0 });
  });

  it("视口比猫还小时夹到 0", () => {
    expect(clampAgentPosition(10, 10, { width: 40, height: 40 })).toEqual({ x: 0, y: 0 });
  });
});

describe("defaultAgentPosition", () => {
  it("默认出现在右下角、任务栏上方", () => {
    const pos = defaultAgentPosition(VIEWPORT, 38);
    expect(pos.x).toBe(VIEWPORT.width - CAT_WIDTH - 16);
    expect(pos.y).toBe(VIEWPORT.height - 38 - CAT_HEIGHT - 12);
    const clamped = clampAgentPosition(pos.x, pos.y, VIEWPORT);
    expect(pos).toEqual(clamped);
  });
});

function panelOverlapsCat(panel: { x: number; y: number }, cat: { x: number; y: number }): boolean {
  return (
    panel.x < cat.x + CAT_WIDTH &&
    panel.x + PANEL_WIDTH > cat.x &&
    panel.y < cat.y + CAT_HEIGHT &&
    panel.y + PANEL_HEIGHT > cat.y
  );
}

function expectPanelInsideViewport(panel: { x: number; y: number }, viewport: { width: number; height: number }): void {
  expect(panel.x).toBeGreaterThanOrEqual(AGENT_MARGIN);
  expect(panel.x + PANEL_WIDTH).toBeLessThanOrEqual(viewport.width - AGENT_MARGIN);
  expect(panel.y).toBeGreaterThanOrEqual(AGENT_MARGIN);
  expect(panel.y + PANEL_HEIGHT).toBeLessThanOrEqual(viewport.height - AGENT_MARGIN);
}

describe("computePanelPosition", () => {
  it("右下角默认位置：面板放在猫的上方，不与猫重叠且关闭按钮可见", () => {
    const cat = defaultAgentPosition(VIEWPORT, 38);
    const panel = computePanelPosition(cat, VIEWPORT);
    expectPanelInsideViewport(panel, VIEWPORT);
    expect(panelOverlapsCat(panel, cat)).toBe(false);
    // 优先在猫上方：面板底边与猫头顶留出 AGENT_MARGIN 间距
    expect(panel.y + PANEL_HEIGHT).toBeLessThanOrEqual(cat.y - AGENT_MARGIN);
    // 关闭按钮位于面板右上角，必须完整落在视口内
    expect(panel.x + PANEL_WIDTH).toBeLessThanOrEqual(VIEWPORT.width - AGENT_MARGIN);
    expect(panel.y).toBeGreaterThanOrEqual(AGENT_MARGIN);
  });

  it("四个角落：面板不与猫重叠、夹在视口内", () => {
    const corners = [
      { x: 0, y: 0 },
      { x: VIEWPORT.width - CAT_WIDTH, y: 0 },
      { x: 0, y: VIEWPORT.height - CAT_HEIGHT },
      { x: VIEWPORT.width - CAT_WIDTH, y: VIEWPORT.height - CAT_HEIGHT },
    ];
    for (const cat of corners) {
      const panel = computePanelPosition(cat, VIEWPORT);
      expectPanelInsideViewport(panel, VIEWPORT);
      expect(panelOverlapsCat(panel, cat), JSON.stringify(cat)).toBe(false);
    }
  });

  it("上方空间不足时改放猫的左侧", () => {
    const cat = { x: 600, y: 0 };
    const panel = computePanelPosition(cat, VIEWPORT);
    expectPanelInsideViewport(panel, VIEWPORT);
    expect(panelOverlapsCat(panel, cat)).toBe(false);
    expect(panel.x + PANEL_WIDTH).toBeLessThanOrEqual(cat.x - AGENT_MARGIN);
  });

  it("左侧也放不下时改放猫的右侧", () => {
    const cat = { x: 0, y: 368 };
    const panel = computePanelPosition(cat, VIEWPORT);
    expectPanelInsideViewport(panel, VIEWPORT);
    expect(panelOverlapsCat(panel, cat)).toBe(false);
    expect(panel.x).toBeGreaterThanOrEqual(cat.x + CAT_WIDTH + AGENT_MARGIN);
  });

  it("上方、左右都放不下时改放猫的下方", () => {
    const narrow = { width: 400, height: 800 };
    const cat = { x: 168, y: 0 };
    const panel = computePanelPosition(cat, narrow);
    expectPanelInsideViewport(panel, narrow);
    expect(panelOverlapsCat(panel, cat)).toBe(false);
    expect(panel.y).toBeGreaterThanOrEqual(cat.y + CAT_HEIGHT + AGENT_MARGIN);
  });

  it("视口较矮时优先放左侧并夹回视口内", () => {
    const short = { width: 900, height: 500 };
    const cat = { x: 418, y: 360 };
    const panel = computePanelPosition(cat, short);
    expectPanelInsideViewport(panel, short);
    expect(panelOverlapsCat(panel, cat)).toBe(false);
    expect(panel.x + PANEL_WIDTH).toBeLessThanOrEqual(cat.x - AGENT_MARGIN);
  });

  it("任意常见位置下猫与面板都不重叠，且面板不超出视口", () => {
    for (let x = 0; x <= VIEWPORT.width - CAT_WIDTH; x += 160) {
      for (let y = 0; y <= VIEWPORT.height - CAT_HEIGHT; y += 140) {
        const cat = { x, y };
        const panel = computePanelPosition(cat, VIEWPORT);
        expectPanelInsideViewport(panel, VIEWPORT);
        expect(panelOverlapsCat(panel, cat), JSON.stringify(cat)).toBe(false);
      }
    }
  });

  it("小视口下退回左上角边距，不出现负数", () => {
    const panel = computePanelPosition({ x: 0, y: 0 }, { width: 200, height: 200 });
    expect(panel).toEqual({ x: AGENT_MARGIN, y: AGENT_MARGIN });
  });
});

describe("computeBubblePosition", () => {
  it("气泡优先在猫上方并夹在视口内", () => {
    const cat = defaultAgentPosition(VIEWPORT, 38);
    const bubble = computeBubblePosition(cat, VIEWPORT);
    expect(bubble.x).toBeGreaterThanOrEqual(AGENT_MARGIN);
    expect(bubble.x + BUBBLE_WIDTH).toBeLessThanOrEqual(VIEWPORT.width - AGENT_MARGIN);
    expect(bubble.y + BUBBLE_HEIGHT).toBeLessThanOrEqual(cat.y);
  });

  it("猫在顶部时气泡放到下方", () => {
    const bubble = computeBubblePosition({ x: 100, y: 0 }, VIEWPORT);
    expect(bubble.y).toBe(CAT_HEIGHT + AGENT_MARGIN);
    expect(bubble.x).toBeGreaterThanOrEqual(AGENT_MARGIN);
  });

  it("小视口下不溢出", () => {
    const bubble = computeBubblePosition({ x: 0, y: 0 }, { width: 120, height: 120 });
    expect(bubble.x).toBeGreaterThanOrEqual(AGENT_MARGIN);
    expect(bubble.y).toBeGreaterThanOrEqual(AGENT_MARGIN);
    expect(bubble.y + BUBBLE_HEIGHT).toBeLessThanOrEqual(120 - AGENT_MARGIN);
  });
});

describe("会话位置存取", () => {
  it("写入后可读取，坐标取整；使用固定 sessionStorage key", () => {
    const storage = fakeStorage();
    writeStoredAgentPosition(storage, { x: 10.6, y: 20.2 });
    expect(storage.map.get(AGENT_POSITION_STORAGE_KEY)).toBe('{"x":11,"y":20}');
    expect(readStoredAgentPosition(storage)).toEqual({ x: 11, y: 20 });
  });

  it("缺失/非法/非有限值返回 null，不抛错", () => {
    expect(readStoredAgentPosition(null)).toBeNull();
    expect(readStoredAgentPosition(fakeStorage())).toBeNull();
    expect(readStoredAgentPosition(fakeStorage({ [AGENT_POSITION_STORAGE_KEY]: "{bad json" }))).toBeNull();
    expect(readStoredAgentPosition(fakeStorage({ [AGENT_POSITION_STORAGE_KEY]: "[]" }))).toBeNull();
    expect(readStoredAgentPosition(fakeStorage({ [AGENT_POSITION_STORAGE_KEY]: '{"x":"1","y":2}' }))).toBeNull();
    expect(readStoredAgentPosition(fakeStorage({ [AGENT_POSITION_STORAGE_KEY]: '{"x":1e999,"y":0}' }))).toBeNull();
    expect(readStoredAgentPosition(fakeStorage({ [AGENT_POSITION_STORAGE_KEY]: '{"x":1}' }))).toBeNull();
  });

  it("存储抛错时静默忽略", () => {
    const throwing = {
      getItem: (): string | null => {
        throw new Error("denied");
      },
      setItem: (): void => {
        throw new Error("denied");
      },
    };
    expect(readStoredAgentPosition(throwing)).toBeNull();
    expect(() => writeStoredAgentPosition(throwing, { x: 1, y: 2 })).not.toThrow();
  });
});

/* ---------- 手机横屏 / 触屏小屏适配（§22） ---------- */

const PHONE_LANDSCAPES = [
  { width: 844, height: 390 },
  { width: 812, height: 375 },
  { width: 667, height: 375 },
];
const IPHONE_LANDSCAPE_INSETS: ViewportInsets = { top: 0, right: 44, bottom: 21, left: 44 };

function phoneViewport(
  width: number,
  height: number,
  extras: Partial<AgentViewportState> = {},
): AgentViewportState {
  return {
    width,
    height,
    fullWidth: width,
    fullHeight: height,
    offsetTop: 0,
    offsetLeft: 0,
    touch: true,
    ...extras,
  };
}

function expectRectInsideSafeBox(
  rect: { x: number; y: number; width: number; height: number },
  viewport: { width: number; height: number },
  insets: ViewportInsets = ZERO_INSETS,
): void {
  expect(rect.x).toBeGreaterThanOrEqual(insets.left + AGENT_MARGIN);
  expect(rect.y).toBeGreaterThanOrEqual(insets.top + AGENT_MARGIN);
  expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width - insets.right - AGENT_MARGIN);
  expect(rect.y + rect.height).toBeLessThanOrEqual(viewport.height - insets.bottom - AGENT_MARGIN);
}

describe("resolveAgentViewport（visualViewport 与触屏判定）", () => {
  it("SSR/无 window 时回退桌面默认值且视为非触屏", () => {
    expect(resolveAgentViewport(null)).toEqual({
      width: 1280,
      height: 800,
      fullWidth: 1280,
      fullHeight: 800,
      offsetTop: 0,
      offsetLeft: 0,
      touch: false,
    });
    expect(resolveAgentViewport(undefined).width).toBe(1280);
  });

  it("桌面端无 visualViewport 时与旧实现一致（innerWidth/innerHeight），非触屏", () => {
    const vp = resolveAgentViewport({ innerWidth: 1440, innerHeight: 900 });
    expect(vp).toEqual({
      width: 1440,
      height: 900,
      fullWidth: 1440,
      fullHeight: 900,
      offsetTop: 0,
      offsetLeft: 0,
      touch: false,
    });
    const withVv = resolveAgentViewport({
      innerWidth: 1440,
      innerHeight: 900,
      visualViewport: { width: 1440, height: 900, offsetTop: 0, offsetLeft: 0 },
      matchMedia: () => ({ matches: false }),
      navigator: { maxTouchPoints: 0 },
    });
    expect(withVv).toEqual(vp);
  });

  it("手机横屏小屏：读取 visualViewport 尺寸并判定触屏（maxTouchPoints 或 coarse 指针）", () => {
    const byPoints = resolveAgentViewport({
      innerWidth: 844,
      innerHeight: 390,
      visualViewport: { width: 844, height: 390, offsetTop: 0, offsetLeft: 0 },
      navigator: { maxTouchPoints: 5 },
    });
    expect(byPoints).toEqual({
      width: 844,
      height: 390,
      fullWidth: 844,
      fullHeight: 390,
      offsetTop: 0,
      offsetLeft: 0,
      touch: true,
    });
    const byCoarse = resolveAgentViewport({
      innerWidth: 667,
      innerHeight: 375,
      visualViewport: { width: 667, height: 375 },
      matchMedia: (query) => ({ matches: query === "(pointer: coarse)" }),
      navigator: { maxTouchPoints: 0 },
    });
    expect(byCoarse.touch).toBe(true);
    const otherQuery = resolveAgentViewport({
      innerWidth: 667,
      innerHeight: 375,
      matchMedia: () => ({ matches: false }),
      navigator: { maxTouchPoints: 0 },
    });
    expect(otherQuery.touch).toBe(false);
  });

  it("虚拟键盘弹出：visualViewport 高度变小，height 跟随可视高度，fullHeight 保留布局视口高度", () => {
    const vp = resolveAgentViewport({
      innerWidth: 844,
      innerHeight: 390,
      visualViewport: { width: 844, height: 196, offsetTop: 0, offsetLeft: 0 },
      navigator: { maxTouchPoints: 5 },
    });
    expect(vp.width).toBe(844);
    expect(vp.height).toBe(196);
    expect(vp.fullWidth).toBe(844);
    expect(vp.fullHeight).toBe(390);
    expect(vp.touch).toBe(true);
  });

  it("记录 visualViewport 偏移（iOS 键盘/缩放导致的平移），负值按 0 处理", () => {
    const shifted = resolveAgentViewport({
      innerWidth: 844,
      innerHeight: 390,
      visualViewport: { width: 844, height: 196, offsetTop: 48, offsetLeft: 12 },
    });
    expect(shifted.offsetTop).toBe(48);
    expect(shifted.offsetLeft).toBe(12);
    const negative = resolveAgentViewport({
      innerWidth: 844,
      innerHeight: 390,
      visualViewport: { width: 844, height: 390, offsetTop: -30, offsetLeft: -5 },
    });
    expect(negative.offsetTop).toBe(0);
    expect(negative.offsetLeft).toBe(0);
  });

  it("visualViewport 异常（0/NaN/非数字）时回退 inner 尺寸；宽高不超出 layout 视口", () => {
    const broken = resolveAgentViewport({
      innerWidth: 844,
      innerHeight: 390,
      visualViewport: { width: 0, height: Number.NaN, offsetTop: Number.NaN, offsetLeft: Number.POSITIVE_INFINITY },
    });
    expect(broken).toMatchObject({ width: 844, height: 390, offsetTop: 0, offsetLeft: 0 });
    const larger = resolveAgentViewport({
      innerWidth: 844,
      innerHeight: 390,
      visualViewport: { width: 1200, height: 900 },
    });
    expect(larger.width).toBe(844);
    expect(larger.height).toBe(390);
  });

  it("viewportsEqual：相同为 true；高度/偏移/触屏标记变化为 false", () => {
    const base = phoneViewport(844, 390);
    expect(viewportsEqual(base, { ...base })).toBe(true);
    expect(viewportsEqual(base, { ...base, height: 196 })).toBe(false);
    expect(viewportsEqual(base, { ...base, offsetTop: 20 })).toBe(false);
    expect(viewportsEqual(base, { ...base, touch: false })).toBe(false);
    expect(viewportsEqual(base, { ...base, fullHeight: 900 })).toBe(false);
  });
});

describe("小屏面板/气泡尺寸计算", () => {
  it("桌面视口保持 304×400", () => {
    expect(computePanelSize(VIEWPORT)).toEqual({ width: PANEL_WIDTH, height: PANEL_HEIGHT });
  });

  it("手机横屏小屏：高度按视口收缩，宽度受视口限制", () => {
    expect(computePanelSize({ width: 844, height: 390 }, { preferredWidth: PANEL_WIDTH_TOUCH })).toEqual({
      width: 340,
      height: 374,
    });
    expect(computePanelSize({ width: 812, height: 375 }, { preferredWidth: PANEL_WIDTH_TOUCH })).toEqual({
      width: 340,
      height: 359,
    });
    expect(computePanelSize({ width: 667, height: 375 }, { preferredWidth: PANEL_WIDTH_TOUCH })).toEqual({
      width: 340,
      height: 359,
    });
  });

  it("极窄视口：宽度不超过视口（扣边距），安全区进一步压缩可用空间", () => {
    expect(computePanelSize({ width: 280, height: 300 }, { preferredWidth: PANEL_WIDTH_TOUCH })).toEqual({
      width: 264,
      height: 284,
    });
    expect(
      computePanelSize(
        { width: 844, height: 390 },
        { insets: IPHONE_LANDSCAPE_INSETS, preferredWidth: PANEL_WIDTH_TOUCH },
      ),
    ).toEqual({ width: 340, height: 353 });
    expect(computePanelSize({ width: 0, height: 0 })).toEqual({ width: 0, height: 0 });
    expect(computePanelSize({ width: 120, height: 90 })).toEqual({ width: 104, height: 74 });
  });

  it("非法首选尺寸回退默认值", () => {
    expect(computePanelSize({ width: 800, height: 600 }, { preferredWidth: 0, preferredHeight: Number.NaN })).toEqual({
      width: PANEL_WIDTH,
      height: PANEL_HEIGHT,
    });
  });

  it("气泡宽度自适应视口与安全区", () => {
    expect(computeBubbleWidth(VIEWPORT)).toBe(BUBBLE_WIDTH);
    expect(computeBubbleWidth({ width: 200, height: 600 })).toBe(184);
    expect(computeBubbleWidth({ width: 250, height: 600 }, { left: 40, right: 40 })).toBe(154);
    expect(computeBubbleWidth({ width: 844, height: 390 }, IPHONE_LANDSCAPE_INSETS)).toBe(BUBBLE_WIDTH);
  });

  it("preferredPanelWidth：仅触屏小屏使用 340，桌面端仍为 304", () => {
    expect(preferredPanelWidth({ ...VIEWPORT, touch: false })).toBe(PANEL_WIDTH);
    expect(preferredPanelWidth({ width: 844, height: 390, touch: true })).toBe(PANEL_WIDTH_TOUCH);
    expect(preferredPanelWidth({ width: 390, height: 844, touch: true })).toBe(PANEL_WIDTH_TOUCH);
    expect(preferredPanelWidth({ width: 1280, height: 800, touch: true })).toBe(PANEL_WIDTH);
    expect(preferredPanelWidth({ width: 1024, height: 768, touch: true })).toBe(PANEL_WIDTH);
  });

  it("isKeyboardCompactViewport：仅触屏可视高度被压缩（≤200）时为 true", () => {
    expect(isKeyboardCompactViewport({ height: 390, touch: true })).toBe(false);
    expect(isKeyboardCompactViewport({ height: 201, touch: true })).toBe(false);
    expect(isKeyboardCompactViewport({ height: 200, touch: true })).toBe(true);
    expect(isKeyboardCompactViewport({ height: 196, touch: true })).toBe(true);
    expect(isKeyboardCompactViewport({ height: 180, touch: false })).toBe(false);
  });
});

describe("安全区 clamp（猫/面板/气泡不越界）", () => {
  it("带安全区的视口：猫被夹在安全区内", () => {
    const viewport = { width: 844, height: 390 };
    expect(clampAgentPosition(-50, -10, viewport, IPHONE_LANDSCAPE_INSETS)).toEqual({ x: 44, y: 0 });
    expect(clampAgentPosition(9999, 9999, viewport, IPHONE_LANDSCAPE_INSETS)).toEqual({
      x: 844 - 44 - CAT_WIDTH,
      y: 390 - 21 - CAT_HEIGHT,
    });
    expect(clampAgentPosition(100, 100, viewport, IPHONE_LANDSCAPE_INSETS)).toEqual({ x: 100, y: 100 });
  });

  it("默认位置考虑安全区，且仍在安全区内", () => {
    const viewport = { width: 844, height: 390 };
    const pos = defaultAgentPosition(viewport, 38, IPHONE_LANDSCAPE_INSETS);
    expect(pos).toEqual({ x: 844 - 44 - CAT_WIDTH - 16, y: 390 - 21 - 38 - CAT_HEIGHT - 12 });
    expect(clampAgentPosition(pos.x, pos.y, viewport, IPHONE_LANDSCAPE_INSETS)).toEqual(pos);
  });

  it("computePanelPosition 在手机横屏小屏下仍将面板完整放在视口内", () => {
    for (const viewport of PHONE_LANDSCAPES) {
      const size = computePanelSize(viewport, { preferredWidth: PANEL_WIDTH_TOUCH });
      const cat = defaultAgentPosition(viewport, 38);
      const panel = computePanelPosition(cat, viewport, size.width, size.height);
      expectRectInsideSafeBox({ ...panel, ...size }, viewport);
      // 默认右下角位置空间足够：面板在猫左侧，不遮挡猫
      expect(panel.x + size.width).toBeLessThanOrEqual(cat.x - AGENT_MARGIN);
      expect(panelOverlapsCat(panel, cat)).toBe(false);
    }
  });

  it("computePanelPosition 考虑刘海/底部安全区", () => {
    const viewport = { width: 667, height: 375 };
    const size = computePanelSize(viewport, { insets: IPHONE_LANDSCAPE_INSETS, preferredWidth: PANEL_WIDTH_TOUCH });
    expect(size).toEqual({ width: 340, height: 338 });
    const cat = defaultAgentPosition(viewport, 38, IPHONE_LANDSCAPE_INSETS);
    const panel = computePanelPosition(cat, viewport, size.width, size.height, IPHONE_LANDSCAPE_INSETS);
    expect(panel).toEqual({ x: cat.x - size.width - AGENT_MARGIN, y: AGENT_MARGIN });
    expectRectInsideSafeBox({ ...panel, ...size }, viewport, IPHONE_LANDSCAPE_INSETS);
  });

  it("小屏横屏任意猫位置：面板始终在安全区内（空间不足时退回安全区左上角）", () => {
    for (const viewport of PHONE_LANDSCAPES) {
      const size = computePanelSize(viewport, { insets: IPHONE_LANDSCAPE_INSETS, preferredWidth: PANEL_WIDTH_TOUCH });
      const maxX = viewport.width - IPHONE_LANDSCAPE_INSETS.left - IPHONE_LANDSCAPE_INSETS.right - CAT_WIDTH;
      const maxY = viewport.height - IPHONE_LANDSCAPE_INSETS.top - IPHONE_LANDSCAPE_INSETS.bottom - CAT_HEIGHT;
      for (let x = IPHONE_LANDSCAPE_INSETS.left; x <= IPHONE_LANDSCAPE_INSETS.left + maxX; x += 70) {
        for (let y = IPHONE_LANDSCAPE_INSETS.top; y <= IPHONE_LANDSCAPE_INSETS.top + maxY; y += 60) {
          const cat = { x, y };
          const panel = computePanelPosition(cat, viewport, size.width, size.height, IPHONE_LANDSCAPE_INSETS);
          expectRectInsideSafeBox({ ...panel, ...size }, viewport, IPHONE_LANDSCAPE_INSETS);
        }
      }
    }
  });

  it("computeBubblePosition 在小屏与安全区下不溢出", () => {
    for (const viewport of PHONE_LANDSCAPES) {
      const cat = defaultAgentPosition(viewport, 38, IPHONE_LANDSCAPE_INSETS);
      const width = computeBubbleWidth(viewport, IPHONE_LANDSCAPE_INSETS);
      const bubble = computeBubblePosition(cat, viewport, width, BUBBLE_HEIGHT, IPHONE_LANDSCAPE_INSETS);
      expectRectInsideSafeBox({ ...bubble, width, height: BUBBLE_HEIGHT }, viewport, IPHONE_LANDSCAPE_INSETS);
    }
    const tiny = { width: 120, height: 120 };
    const tinyInsets: ViewportInsets = { top: 10, right: 10, bottom: 10, left: 10 };
    const tinyWidth = computeBubbleWidth(tiny, tinyInsets);
    const tinyHeight = 120 - 20 - AGENT_MARGIN * 2;
    expect(tinyWidth).toBe(tinyHeight);
    const bubble = computeBubblePosition({ x: 0, y: 0 }, tiny, tinyWidth, tinyHeight, tinyInsets);
    expectRectInsideSafeBox({ ...bubble, width: tinyWidth, height: tinyHeight }, tiny, tinyInsets);
  });
});

describe("computeAgentLayout（组合布局 + 键盘避让）", () => {
  it("桌面端布局与既有规则完全一致", () => {
    const cat = defaultAgentPosition(VIEWPORT, 38);
    const viewport: AgentViewportState = { ...VIEWPORT, fullWidth: 1280, fullHeight: 800, offsetTop: 0, offsetLeft: 0, touch: false };
    const layout = computeAgentLayout(cat, viewport);
    expect(layout.cat).toEqual(cat);
    expect(layout.panel).toEqual({
      ...computePanelPosition(cat, VIEWPORT),
      width: PANEL_WIDTH,
      height: PANEL_HEIGHT,
    });
    expect(layout.bubble).toEqual({
      ...computeBubblePosition(cat, VIEWPORT),
      width: BUBBLE_WIDTH,
      height: BUBBLE_HEIGHT,
    });
  });

  it("手机横屏小屏：猫/面板/气泡都在视口内，面板使用 340 宽", () => {
    for (const dims of PHONE_LANDSCAPES) {
      const viewport = phoneViewport(dims.width, dims.height);
      const catStart = defaultAgentPosition(dims, 38);
      const layout = computeAgentLayout(catStart, viewport);
      expect(layout.cat).toEqual(catStart);
      expect(layout.panel.width).toBe(PANEL_WIDTH_TOUCH);
      expect(layout.panel.height).toBeLessThanOrEqual(dims.height - AGENT_MARGIN * 2);
      expectRectInsideSafeBox(layout.panel, dims);
      expectRectInsideSafeBox(layout.bubble, dims);
      expect(panelOverlapsCat(layout.panel, layout.cat)).toBe(false);
    }
  });

  it("带安全区时布局整体留在安全区内", () => {
    const viewport = phoneViewport(844, 390);
    const layout = computeAgentLayout({ x: 0, y: 0 }, viewport, IPHONE_LANDSCAPE_INSETS);
    expect(layout.cat).toEqual({ x: IPHONE_LANDSCAPE_INSETS.left, y: IPHONE_LANDSCAPE_INSETS.top });
    expectRectInsideSafeBox(layout.panel, viewport, IPHONE_LANDSCAPE_INSETS);
    expectRectInsideSafeBox(layout.bubble, viewport, IPHONE_LANDSCAPE_INSETS);
    expect(layout.panel.y + layout.panel.height).toBeLessThanOrEqual(390 - IPHONE_LANDSCAPE_INSETS.bottom - AGENT_MARGIN);
  });

  it("虚拟键盘弹出（可视高度 196）：猫与面板自动夹进可视区，输入区在键盘上方", () => {
    const fullViewport = phoneViewport(844, 390);
    const original = defaultAgentPosition(fullViewport, 38);
    const keyboardViewport = phoneViewport(844, 390, { height: 196, fullHeight: 390 });
    const layout = computeAgentLayout(original, keyboardViewport);

    // 猫临时上移，仍在可见区域内
    expect(layout.cat.y).toBe(196 - CAT_HEIGHT);
    expect(layout.cat.y + CAT_HEIGHT).toBeLessThanOrEqual(196);
    // 面板整体缩进可视区域，且不贴着键盘上沿
    expect(layout.panel.height).toBe(196 - AGENT_MARGIN * 2);
    expectRectInsideSafeBox(layout.panel, { width: 844, height: 196 });
    expect(layout.panel.y + layout.panel.height).toBeLessThanOrEqual(196 - AGENT_MARGIN);
    // 气泡也不越过可视下沿
    expect(layout.bubble.y + layout.bubble.height).toBeLessThanOrEqual(196 - AGENT_MARGIN);
  });

  it("键盘收起后按原持久位置重新计算，不残留临时偏移", () => {
    const fullViewport = phoneViewport(844, 390);
    const original = defaultAgentPosition(fullViewport, 38);
    const before = computeAgentLayout(original, fullViewport);
    const keyboardViewport = phoneViewport(844, 390, { height: 196, fullHeight: 390 });
    const during = computeAgentLayout(original, keyboardViewport);
    expect(during.cat.y).not.toBe(before.cat.y);
    const after = computeAgentLayout(original, fullViewport);
    expect(after).toEqual(before);
  });

  it("visualViewport.offsetTop 变化时布局坐标仍相对可见视口（渲染层再叠加偏移）", () => {
    const shifted = phoneViewport(844, 390, { height: 196, fullHeight: 390, offsetTop: 60, offsetLeft: 10 });
    const layout = computeAgentLayout({ x: 764, y: 276 }, shifted);
    expect(layout.panel.y).toBe(AGENT_MARGIN);
    expect(layout.panel.height).toBe(196 - AGENT_MARGIN * 2);
    expect(layout.cat.y).toBe(196 - CAT_HEIGHT);
  });

  it("极窄竖屏/极小视口：面板宽度收缩，不出现负尺寸或越界", () => {
    const narrow = phoneViewport(320, 568);
    const narrowLayout = computeAgentLayout(defaultAgentPosition(narrow, 38), narrow);
    expect(narrowLayout.panel.width).toBe(320 - AGENT_MARGIN * 2);
    expectRectInsideSafeBox(narrowLayout.panel, narrow);

    const tiny = phoneViewport(200, 150);
    const tinyLayout = computeAgentLayout(defaultAgentPosition(tiny, 38), tiny);
    expect(tinyLayout.panel.width).toBeGreaterThan(0);
    expect(tinyLayout.panel.height).toBeGreaterThan(0);
    expectRectInsideSafeBox(tinyLayout.panel, tiny);
    expectRectInsideSafeBox(tinyLayout.bubble, tiny);
  });

  it("偏移/异常坐标不会让猫跑出视口", () => {
    const viewport = phoneViewport(844, 390);
    const layout = computeAgentLayout({ x: Number.NaN, y: 99999 }, viewport);
    expect(layout.cat).toEqual({ x: 0, y: 390 - CAT_HEIGHT });
  });
});
