import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const gameMock = vi.hoisted(() => {
  const state = {
    content: { accounts: [] as Array<{ id: string; displayName: string }> },
    state: { chapters: {} as Record<string, unknown> },
    chapters: [] as Array<{ id: string; title: string; order: number }>,
    chapterId: "chapter-01",
    restartBoot: vi.fn(),
  };
  const select = (selector: (s: typeof state) => unknown): unknown => selector(state);
  const useGameStore = Object.assign(select, { getState: () => state });
  return { state, useGameStore };
});

const uiMock = vi.hoisted(() => {
  const state = {
    openAppWindow: vi.fn(),
    openSettlementBoard: vi.fn(),
    closeAllWindows: vi.fn(),
  };
  const select = (selector: (s: typeof state) => unknown): unknown => selector(state);
  const useUiStore = Object.assign(select, { getState: () => state });
  return { state, useUiStore };
});

vi.mock("../state/gameStore", () => ({ useGameStore: gameMock.useGameStore }));
vi.mock("../state/uiStore", () => ({ useUiStore: uiMock.useUiStore }));

import { StartMenu } from "./StartMenu";

describe("T-459 §23.3 开始菜单【账号与邮箱】入口", () => {
  it("渲染【账号与邮箱】菜单项（role=menuitem），既有菜单项保留", () => {
    const html = renderToStaticMarkup(
      createElement(StartMenu, {
        onClose: () => undefined,
        onRequestReset: () => undefined,
        onRequestSwitchAccount: () => undefined,
      }),
    );
    expect(html).toContain("账号与邮箱");
    expect(html).toContain("xp-startmenu-account-email");
    expect(html).toMatch(/role="menuitem"[^>]*class="[^"]*xp-startmenu-account-email[^"]*"|class="[^"]*xp-startmenu-account-email[^"]*"[^>]*role="menuitem"/);
    // 既有入口不回归
    expect(html).toContain("结算与排行榜");
    expect(html).toContain("重新启动");
    expect(html).toContain("切换账号 / 退出登录");
    expect(html).toContain("重置进度");
    // 入口位于结算与排行榜之后
    expect(html.indexOf("账号与邮箱")).toBeGreaterThan(html.indexOf("结算与排行榜"));
  });
});
