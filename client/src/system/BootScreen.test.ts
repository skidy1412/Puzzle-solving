import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent } from "../api/types";
import { useGameStore } from "../state/gameStore";
import { BootScreen } from "./BootScreen";

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-01",
  title: "测试章节",
  boot: { lines: [{ text: "BIOS v1.0" }, { text: "Memory OK" }] },
  accounts: [],
  files: [],
  puzzles: [],
  database: { name: "db", databases: ["db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
};

beforeEach(() => {
  useGameStore.setState({ content, bootReturnTo: "login" });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("T-455 开机画面触屏适配（SSR）", () => {
  it("桌面端（无触屏）渲染与之前一致：不带触屏 class", () => {
    const html = renderToStaticMarkup(createElement(BootScreen));
    expect(html).toContain('class="xp-boot "');
    expect(html).toContain('role="application"');
    expect(html).not.toContain("is-touch-boot");
  });

  it("触屏环境渲染 is-touch-boot（点击画面任意位置逐行推进，鼠标点击被忽略）", () => {
    vi.stubGlobal("window", {
      innerWidth: 844,
      innerHeight: 390,
      matchMedia: (query: string) => ({ matches: query === "(pointer: coarse)" }),
    });
    vi.stubGlobal("navigator", { maxTouchPoints: 5 });
    const html = renderToStaticMarkup(createElement(BootScreen));
    expect(html).toContain("xp-boot");
    expect(html).toContain("is-touch-boot");
    expect(html).toContain("xp-boot-hint");
  });
});
