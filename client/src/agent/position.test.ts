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
  clampAgentPosition,
  computeBubblePosition,
  computePanelPosition,
  defaultAgentPosition,
  readStoredAgentPosition,
  writeStoredAgentPosition,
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
