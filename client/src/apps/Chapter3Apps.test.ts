import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, GameFile } from "../api/types";

// SSR（renderToStaticMarkup）下 zustand 的 useSyncExternalStore 只读 initial state，
// 这里用可变的假 store 让 selector 每次读取当前测试状态，仅用于验证渲染输出。
const storeMock = vi.hoisted(() => {
  interface MockState {
    content: unknown;
    state: { chapters: Record<string, { flags: Record<string, unknown>; notes: string }> } | null;
    chapterId: string;
  }
  const holder: { current: MockState } = { current: { content: null, state: null, chapterId: "chapter-03" } };
  const select = (selector: (s: MockState) => unknown): unknown => selector(holder.current);
  const useGameStore = Object.assign(select, {
    getState: () => holder.current,
    setState: (next: MockState) => {
      holder.current = next;
    },
  });
  return { holder, useGameStore };
});

vi.mock("../state/gameStore", () => ({
  useGameStore: storeMock.useGameStore,
  getStateEpoch: () => 0,
}));

import { AuditLogWindow, CsvTableWindow, OutlookWindow, PdfScanWindow, ScanpstWindow } from "./Chapter3Apps";

// 全部测试数据均为伪造（不对应真实章节内容/答案）。

const csvRows: string[][] = [
  ["1999-02-19 09:00", "alice", "EXT-A", "1000"],
  ["1999-02-19 10:00", "bob", "INT-1", "200"],
  ["1999-02-20 12:00", "bob", "EXT-A", "40000"],
];

const auditRows: string[][] = [
  ["1999-03-02 09:00", "bob", "READ", "512KB"],
  ["1999-03-01 05:00", "bob", "EXPORT", "9MB"],
  ["1999-03-01 01:00", "svc", "READ", "64KB"],
];

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-03",
  title: "测试第三章",
  boot: { lines: [] },
  accounts: [{ id: "u1", displayName: "用户", avatar: "owner", isGuest: false, loginPuzzleId: null }],
  files: [],
  puzzles: [],
  database: { name: "db", databases: ["db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  csvTable: {
    columns: ["时间", "操作人", "目的地", "条数"],
    rows: csvRows,
    pivot: {
      hotDate: "1999-02-20",
      operator: "bob",
      destination: "EXT-A",
      prompt: "异常的那一天：",
      puzzleId: "pz-test-pivot",
      wrongText: "不是这一天。",
      flag: "pivotFound",
      successText: "已标记",
      forgedRowMarker: "[不可信标记]",
    },
    forgery: {
      prompt: "最后一次改动：",
      puzzleId: "pz-test-forgery",
      wrongText: "不对。",
      flag: "forgeryFound",
    },
  },
  auditLog: {
    columns: ["时间", "账号", "动作", "字节数"],
    rows: auditRows,
    defaultSort: "时间",
    sortable: ["字节数"],
    puzzleId: "pz-test-receipt",
    flag: "realExportFound",
    wrongText: "不是这一条。",
    successText: "已确认。",
  },
  signature: {
    title: "扫描件.pdf",
    pages: [
      { page: 1, src: "/assets/p1.png", label: "第 1 页" },
      { page: 2, src: "/assets/p2.png", label: "第 2 页" },
    ],
    printedDate: "1999-07-04",
    handwritingDate: "07-04",
    hotspot: { x: 0.5, y: 0.6, radius: 0.1 },
    holdMs: 1500,
    puzzleId: "pz-test-signature",
    flag: "signatureFound",
  },
  outlook: {
    inbox: [
      { from: "甲", subject: "主题一", time: "1999-03-01 09:00", body: "正文一", unread: true },
      { from: "乙", subject: "主题二", time: "1999-03-02 09:00", body: "正文二", unread: false },
    ],
    deletedMail: {
      from: "丙",
      to: "（未发送）",
      time: "1999-03-03 23:40",
      subject: "被删主题",
      body: "被删正文",
      flag: "outlookRepaired",
    },
    repair: {
      label: "修复 outlook.pst",
      durationMs: 1500,
      flag: "outlookRepaired",
      runningText: "正在检查 …",
      resultText: "已恢复 1 封已删除邮件。",
    },
    callLog: { title: "通话记录.txt", time: "1999-03-04 03:12", type: "呼出", duration: "4分12秒", number: "000-****-***" },
  },
};

function setChapter(flags: Record<string, unknown> = {}, notes = ""): void {
  storeMock.useGameStore.setState({
    content,
    state: { chapters: { "chapter-03": { flags, notes } } },
    chapterId: "chapter-03",
  });
}

beforeEach(() => {
  setChapter();
});

describe("T-413 第二幕下半应用渲染", () => {
  it("csv-table：初始只显示透视输入；透视后出现伪证输入；伪证后标记目标行", () => {
    const initial = renderToStaticMarkup(createElement(CsvTableWindow, { config: content.csvTable! }));
    expect(initial).toContain("全部记录");
    expect(initial).toContain("按目的地汇总");
    expect(initial).toContain("按日期汇总");
    expect(initial).toContain("异常的那一天：");
    expect(initial).toContain("40000");
    expect(initial).not.toContain("最后一次改动：");
    expect(initial).not.toContain("[不可信标记]");

    setChapter({ pivotFound: true });
    const afterPivot = renderToStaticMarkup(createElement(CsvTableWindow, { config: content.csvTable! }));
    expect(afterPivot).toContain("已标记");
    expect(afterPivot).toContain("最后一次改动：");
    expect(afterPivot).not.toContain("[不可信标记]");

    setChapter({ pivotFound: true, forgeryFound: true });
    const afterForgery = renderToStaticMarkup(createElement(CsvTableWindow, { config: content.csvTable! }));
    expect(afterForgery).toContain("[不可信标记]");
    // 标记只出现在目标行（EXT-A / 40000）
    const markerRow = afterForgery.split("<tr").find((chunk) => chunk.includes("[不可信标记]")) ?? "";
    expect(markerRow).toContain("40000");
    expect(markerRow).toContain("EXT-A");
  });

  it("audit-log：默认按时间升序渲染，且无搜索/过滤控件", () => {
    const html = renderToStaticMarkup(createElement(AuditLogWindow, { config: content.auditLog! }));
    expect(html).toContain("字节数");
    const firstTime = html.indexOf("1999-03-01 01:00");
    const midTime = html.indexOf("1999-03-01 05:00");
    const lastTime = html.indexOf("1999-03-02 09:00");
    expect(firstTime).toBeGreaterThan(-1);
    expect(firstTime).toBeLessThan(midTime);
    expect(midTime).toBeLessThan(lastTime);
    expect(html).not.toContain("搜索");
    expect(html).not.toContain("过滤");
    expect(html).not.toContain("已确认。");
  });

  it("audit-log：已解出时显示成功状态", () => {
    setChapter({ realExportFound: true });
    const html = renderToStaticMarkup(createElement(AuditLogWindow, { config: content.auditLog! }));
    expect(html).toContain("已确认。");
  });

  it("pdf-scan：默认展示第二页与缩放倍率，不显示任何输入框/提示文案", () => {
    const file: GameFile = {
      id: "scan.pdf",
      accountId: "u1",
      parentId: null,
      type: "program",
      name: "扫描件.pdf",
      src: "/assets/p2.png",
      programId: "pdf-scan",
    };
    const html = renderToStaticMarkup(createElement(PdfScanWindow, { config: content.signature!, file }));
    expect(html).toContain("第 1 页");
    expect(html).toContain("第 2 页");
    expect(html).toContain("/assets/p2.png");
    expect(html).toContain("×2");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("试试");
    expect(html).not.toContain("拖动");
    expect(html).not.toContain("已确认。");

    setChapter({ signatureFound: true });
    const solvedHtml = renderToStaticMarkup(createElement(PdfScanWindow, { config: content.signature!, file }));
    expect(solvedHtml).toContain("已确认。");
    expect(solvedHtml).toContain("xp-pdf-found-ring");
  });

  it("outlook：未修复时不渲染被删邮件与通话记录；修复后渲染正文", () => {
    const locked = renderToStaticMarkup(createElement(OutlookWindow, { config: content.outlook! }));
    expect(locked).toContain("收件箱");
    expect(locked).toContain("主题一");
    expect(locked).toContain("主题二");
    expect(locked).not.toContain("被删正文");
    expect(locked).not.toContain("被删主题");
    expect(locked).not.toContain("通话记录.txt");
    expect(locked).not.toContain("000-****-***");

    setChapter({ outlookRepaired: true });
    const repaired = renderToStaticMarkup(createElement(OutlookWindow, { config: content.outlook! }));
    expect(repaired).toContain("已删除邮件");
    expect(repaired).toContain("被删主题");
    expect(repaired).toContain("通话记录.txt");
  });

  it("scanpst：未修复显示标签与【开始修复】；已修复显示完成文案", () => {
    const idle = renderToStaticMarkup(createElement(ScanpstWindow, { config: content.outlook! }));
    expect(idle).toContain("修复 outlook.pst");
    expect(idle).toContain("开始修复");
    expect(idle).not.toContain("已恢复 1 封已删除邮件。");

    setChapter({ outlookRepaired: true });
    const done = renderToStaticMarkup(createElement(ScanpstWindow, { config: content.outlook! }));
    expect(done).toContain("已恢复 1 封已删除邮件。");
    expect(done).not.toContain("开始修复");
  });
});
