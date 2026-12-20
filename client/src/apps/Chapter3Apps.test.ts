import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, GameFile } from "../api/types";

// SSR（renderToStaticMarkup）下 zustand 的 useSyncExternalStore 只读 initial state，
// 这里用可变的假 store 让 selector 每次读取当前测试状态，仅用于验证渲染输出。
const storeMock = vi.hoisted(() => {
  interface MockState {
    content: unknown;
    state: { chapters: Record<string, { flags: Record<string, unknown>; notes: string; currentAccountId?: string }> } | null;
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

import { TextViewer } from "./TextViewer";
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
  files: [
    {
      id: "sys_events.log",
      accountId: "u1",
      parentId: null,
      type: "text",
      name: "sys_events.log",
      content: "1999-01-01 09:00  测试记录.csv  创建\n1999-02-20 18:03  测试记录.csv  写入完成",
    },
    {
      id: "other.log",
      accountId: "u1",
      parentId: null,
      type: "text",
      name: "other.log",
      content: "其他日志正文",
    },
  ],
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
    sysEventsFileId: "sys_events.log",
    sysEventsLastWriteLabel: "最后写入：1999-02-20 18:03",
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
    trigger: "click",
    confirmHint: "点击确认",
    puzzleId: "pz-test-signature",
    flag: "signatureFound",
    noteLine: "测试提示行",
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
    state: { chapters: { "chapter-03": { flags, notes, currentAccountId: "u1" } } },
    chapterId: "chapter-03",
  });
}

const csvFileWithMeta: GameFile = {
  id: "export.csv",
  accountId: "u1",
  parentId: null,
  type: "program",
  name: "导出记录.csv",
  programId: "csv-table",
  meta: {
    createdAt: "1999-01-01 08:00",
    modifiedAt: "1999-02-21 09:30",
    sizeLabel: "999 KB",
  },
};

beforeEach(() => {
  setChapter();
});

describe("T-413 第二幕下半应用渲染", () => {
  it("csv-table：初始只显示透视输入；透视后出现伪证输入；伪证后标记目标行", () => {
    const initial = renderToStaticMarkup(createElement(CsvTableWindow, { config: content.csvTable! }));
    expect(initial).toContain("原始数据");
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

  it("csv-table §17.1：三页签明显、输入区位于页签下方表格之前，透视成功只显示成功文案无矛盾提示", () => {
    const initial = renderToStaticMarkup(createElement(CsvTableWindow, { config: content.csvTable! }));
    expect(initial).toContain("role=\"tablist\"");
    expect(initial).toContain('aria-selected="true" class="xp-btn xp-csv-viewbtn is-active">原始数据</button>');
    expect(initial).toContain("按目的地汇总</button>");
    expect(initial).toContain("按日期汇总</button>");
    // 输入区位于页签栏之后、数据表格之前
    const topbarIndex = initial.indexOf("xp-csv-topbar");
    const formsIndex = initial.indexOf("xp-csv-forms");
    const tableIndex = initial.indexOf("xp-csv-tablewrap");
    expect(topbarIndex).toBeGreaterThan(-1);
    expect(formsIndex).toBeGreaterThan(topbarIndex);
    expect(tableIndex).toBeGreaterThan(formsIndex);
    expect(initial).toContain('id="xp-csv-pivot-input"');
    expect(initial).toContain("确定");
    // 输入区有透视提示，不含任何矛盾/警告文案
    const formsHtml = initial.slice(formsIndex, tableIndex);
    expect(formsHtml).toContain("异常的那一天：");
    expect(formsHtml).not.toMatch(/矛盾|警告|异常高亮|可疑/);

    setChapter({ pivotFound: true });
    const solved = renderToStaticMarkup(createElement(CsvTableWindow, { config: content.csvTable! }));
    const solvedForms = solved.slice(solved.indexOf("xp-csv-forms"), solved.indexOf("xp-csv-tablewrap"));
    expect(solvedForms).toContain("已标记");
    expect(solvedForms).not.toContain('id="xp-csv-pivot-input"');
    expect(solvedForms).toContain("最后一次改动：");
    expect(solvedForms).not.toMatch(/矛盾|警告|异常高亮|可疑/);
  });

  it("csv-table §17.1：原始数据表头条数可排序按钮初始无箭头；不显示汇总页以外的异常高亮", () => {
    const html = renderToStaticMarkup(createElement(CsvTableWindow, { config: content.csvTable! }));
    expect(html).toContain('aria-label="按条数排序"');
    expect(html).not.toContain("▲");
    expect(html).not.toContain("▼");
    expect(html).not.toContain("is-forged");
    expect(html).not.toContain("40倍");
    // 其余表头不带排序按钮
    expect(html).toContain('scope="col">时间</th>');
    expect(html).toContain('scope="col">操作人</th>');
    expect(html).toContain('scope="col">目的地</th>');
  });

  it("csv-table §17.1：头部信息栏显示文件属性摘要与属性按钮，不提示矛盾/高亮修改时间", () => {
    const withMeta = renderToStaticMarkup(createElement(CsvTableWindow, { config: content.csvTable!, file: csvFileWithMeta }));
    const bar = withMeta.slice(withMeta.indexOf("xp-csv-infobar"), withMeta.indexOf("xp-csv-topbar"));
    expect(bar).toContain("导出记录.csv");
    expect(bar).toContain("创建时间：");
    expect(bar).toContain("1999-01-01 08:00");
    expect(bar).toContain("修改时间：");
    expect(bar).toContain("1999-02-21 09:30");
    expect(bar).toContain("大小：");
    expect(bar).toContain("999 KB");
    expect(bar).toContain(">属性</button>");
    expect(bar).not.toMatch(/矛盾|可疑|被改|异常/);
    // 未打开属性弹窗时页面无弹窗内容（属性按钮按需打开 FilePropertiesDialog）
    expect(withMeta).not.toContain("xp-props-dialog");

    const withoutMeta = renderToStaticMarkup(
      createElement(CsvTableWindow, {
        config: content.csvTable!,
        file: { ...csvFileWithMeta, meta: undefined },
      }),
    );
    const bareBar = withoutMeta.slice(withoutMeta.indexOf("xp-csv-infobar"), withoutMeta.indexOf("xp-csv-topbar"));
    expect(bareBar).toContain("导出记录.csv");
    expect(bareBar).toContain(">属性</button>");
    expect(bareBar).not.toContain("创建时间");
    expect(bareBar).not.toContain("修改时间");
    expect(bareBar).not.toContain("大小");

    const noFile = renderToStaticMarkup(createElement(CsvTableWindow, { config: content.csvTable! }));
    expect(noFile).not.toContain("xp-csv-infobar");
    expect(noFile).not.toContain(">属性</button>");
  });

  it("TextViewer §17.1：打开 sys_events.log 顶部固定显示内容配置的最后写入文案；其他日志不显示", () => {
    const events = renderToStaticMarkup(
      createElement(TextViewer, { windowId: "w1", active: true, payload: { fileId: "sys_events.log" } }),
    );
    expect(events).toContain("xp-textviewer-sys-events");
    expect(events).toContain("最后写入：1999-02-20 18:03");
    // 信息条位于正文之前
    expect(events.indexOf("xp-textviewer-sys-events")).toBeLessThan(events.indexOf("写入完成"));
    // 正文其余行原样渲染，无额外高亮
    expect(events).toContain("1999-01-01 09:00  测试记录.csv  创建");
    expect(events).not.toContain("is-highlight");

    const other = renderToStaticMarkup(
      createElement(TextViewer, { windowId: "w1", active: true, payload: { fileId: "other.log" } }),
    );
    expect(other).toContain("其他日志正文");
    expect(other).not.toContain("xp-textviewer-sys-events");
    expect(other).not.toContain("最后写入：1999-02-20 18:03");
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

  it("pdf-scan §17.2：放大镜位于热点内时 click 模式显示高亮与 confirmHint；解出/换页/移出即清除", () => {
    const file: GameFile = {
      id: "scan.pdf",
      accountId: "u1",
      parentId: null,
      type: "program",
      name: "扫描件.pdf",
      src: "/assets/p2.png",
      programId: "pdf-scan",
    };
    // 初始放大镜位置归一化约 (0.24, 0.22)：把热点放在此处进入高亮态（伪造测试数据）
    const hoverConfig = {
      ...content.signature!,
      hotspot: { x: 0.24, y: 0.22, radius: 0.12 },
      confirmHint: "点这里",
    };
    const hovered = renderToStaticMarkup(createElement(PdfScanWindow, { config: hoverConfig, file }));
    expect(hovered).toContain("xp-pdf-hotspot-highlight");
    expect(hovered).toContain("xp-pdf-confirm-hint");
    expect(hovered).toContain("点这里");
    expect(hovered).not.toContain("已确认。");

    // 缺省 confirmHint 回退“点击确认”
    const defaultHint = renderToStaticMarkup(
      createElement(PdfScanWindow, { config: { ...hoverConfig, confirmHint: undefined }, file }),
    );
    expect(defaultHint).toContain("点击确认");

    // 已解出：不显示高亮/提示，仅保留已确认状态与发现环
    setChapter({ signatureFound: true });
    const solved = renderToStaticMarkup(createElement(PdfScanWindow, { config: hoverConfig, file }));
    expect(solved).not.toContain("xp-pdf-hotspot-highlight");
    expect(solved).not.toContain("xp-pdf-confirm-hint");
    expect(solved).toContain("xp-pdf-found-ring");
    expect(solved).toContain("已确认。");
    setChapter();

    // hold 触发方式：保留旧逻辑，不显示 click 高亮/提示
    const holdHtml = renderToStaticMarkup(
      createElement(PdfScanWindow, { config: { ...hoverConfig, trigger: "hold" }, file }),
    );
    expect(holdHtml).not.toContain("xp-pdf-hotspot-highlight");
    expect(holdHtml).not.toContain("xp-pdf-confirm-hint");

    // 鼠标默认位置在热点外：不显示高亮/提示
    const outside = renderToStaticMarkup(createElement(PdfScanWindow, { config: content.signature!, file }));
    expect(outside).not.toContain("xp-pdf-hotspot-highlight");
    expect(outside).not.toContain("xp-pdf-confirm-hint");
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
