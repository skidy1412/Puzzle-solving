import { describe, expect, it } from "vitest";
import type { OutlookConfig } from "../api/types";
import {
  DEFAULT_AUDIT_HEADER_FLASH_MS,
  DEFAULT_MAGNIFIER_ZOOM,
  DEFAULT_OUTLOOK_REPAIR_FLAG,
  DEFAULT_REPAIR_DURATION_MS,
  DEFAULT_SIGNATURE_CONFIRM_HINT,
  DEFAULT_SIGNATURE_HOLD_MS,
  DEFAULT_SYS_EVENTS_FILE_ID,
  appendNoteLine,
  auditColumnKind,
  auditRowInput,
  clampMagnifierPosition,
  clampMagnifierZoom,
  compressDate,
  computeMagnifierImageOffset,
  extractRowDate,
  findPivotRowIndex,
  getVisibleCallLog,
  getVisibleDeletedMail,
  hasSignatureNote,
  isOutlookRepaired,
  isPointInSignatureHotspot,
  isSignatureHoldSatisfied,
  isSignatureHotspotHit,
  isSysEventsFile,
  getSysEventsLastWriteLabel,
  nextAuditSort,
  nextCsvCountSort,
  nextMagnifierZoom,
  normalizeSignatureDate,
  normalizeSignatureHotspot,
  normalizeSignaturePages,
  normalizeTableColumns,
  normalizeTableRows,
  parseByteSize,
  parseCountValue,
  parseCsvText,
  repairProgressPercent,
  resolveAuditDefaultSort,
  resolveAuditFlag,
  resolveAuditHeaderFlashMs,
  resolveAuditTimeColumnIndex,
  resolveCsvForgeryFlag,
  resolveCsvFilePropertySummary,
  resolveCsvForgerySuccessText,
  resolveCsvPivotFlag,
  resolveCsvPivotSuccessText,
  resolveForgedRowMarker,
  resolveOutlookRepairFlag,
  resolveRepairDurationMs,
  resolveRepairLabel,
  resolveSignatureConfirmHint,
  resolveSignatureFlag,
  resolveSignatureHoldMs,
  resolveSignatureHotspotPage,
  resolveSignatureHoverState,
  resolveSignatureInitialPage,
  resolveSignatureTrigger,
  resolveSysEventsFileId,
  shouldConfirmSignatureClick,
  shouldShowForgeryPrompt,
  signatureSubmitInput,
  sortAuditRows,
  sortCsvRowsByCount,
  summarizeByDate,
  summarizeByDestination,
  toNormalizedPagePoint,
  type AuditSortState,
} from "./chapter3Media";

// 全部测试数据均为伪造（不对应真实章节内容）。

describe("表格行解析（数组 / CSV 文本）", () => {
  it("解析 CSV 文本：引号包裹、转义引号、CRLF、末尾空行", () => {
    const text = '时间,操作人,备注\r\n1999-01-05 09:00,alice,"含,逗号"\r\n1999-01-06 10:00,bob,"他说""好"""\r\n\r\n';
    expect(parseCsvText(text)).toEqual([
      ["时间", "操作人", "备注"],
      ["1999-01-05 09:00", "alice", "含,逗号"],
      ["1999-01-06 10:00", "bob", '他说"好"'],
    ]);
  });

  it("解析 CSV 文本：LF 换行、空单元格、无末尾换行", () => {
    expect(parseCsvText("a,b\n,c\n1,")).toEqual([
      ["a", "b"],
      ["", "c"],
      ["1", ""],
    ]);
  });

  it("normalizeTableRows 支持二维数组（数字转字符串）与 CSV 文本，非法输入返回空数组", () => {
    expect(normalizeTableRows([["a", 12], ["b", 0]])).toEqual([["a", "12"], ["b", "0"]]);
    expect(normalizeTableRows('x,y\n1,2')).toEqual([["x", "y"], ["1", "2"]]);
    expect(normalizeTableRows(null)).toEqual([]);
    expect(normalizeTableRows(42)).toEqual([]);
    expect(normalizeTableRows([["a"], "bad", null])).toEqual([["a"]]);
  });

  it("normalizeTableColumns 仅保留非空字符串并去空白", () => {
    expect(normalizeTableColumns([" 时间 ", "", 3, "目的地"])).toEqual(["时间", "目的地"]);
    expect(normalizeTableColumns(undefined)).toEqual([]);
  });
});

describe("导出记录（csv-table）聚合与诱饵行定位", () => {
  const columns = ["时间", "操作人", "目的地", "条数"];
  const rows: string[][] = [
    ["1999-02-19 09:00", "alice", "EXT-A", "1000"],
    ["1999-02-19 10:00", "bob", "INT-1", "200"],
    ["1999-02-20 11:00", "alice", "INT-1", "300"],
    ["1999-02-20 12:00", "bob", "EXT-A", "40000"],
    ["1999-02-20 13:00", "bob", "EXT-A", "1500"],
    ["1999-02-21 08:00", "carol", "INT-2", "50"],
  ];

  it("parseCountValue 去掉逗号/空白；非法按 0", () => {
    expect(parseCountValue("1,234")).toBe(1234);
    expect(parseCountValue(42)).toBe(42);
    expect(parseCountValue(" 7 ")).toBe(7);
    expect(parseCountValue("abc")).toBe(0);
    expect(parseCountValue(null)).toBe(0);
  });

  it("extractRowDate 提取 YYYY-MM-DD（补零）", () => {
    expect(extractRowDate("1999-02-20 12:00")).toBe("1999-02-20");
    expect(extractRowDate("1999/2/5 1:00")).toBe("1999-02-05");
    expect(extractRowDate("无日期")).toBe("无日期");
  });

  it("compressDate 压缩为 YYYYMMDD（丢弃时间部分）", () => {
    expect(compressDate("1999-02-20 12:00")).toBe("19990220");
    expect(compressDate("1999-02-20")).toBe("19990220");
    expect(compressDate("1999/2/5")).toBe("19990205");
    expect(compressDate("0205")).toBe("0205");
    expect(compressDate("")).toBe("");
  });

  it("按目的地聚合：记录数、合计条数、操作人；结果按目的地名称自然排列", () => {
    expect(summarizeByDestination(rows, columns)).toEqual([
      { destination: "EXT-A", rowCount: 3, totalCount: 42500, operators: ["alice", "bob"] },
      { destination: "INT-1", rowCount: 2, totalCount: 500, operators: ["alice", "bob"] },
      { destination: "INT-2", rowCount: 1, totalCount: 50, operators: ["carol"] },
    ]);
  });

  it("按日期聚合：日期升序、每日条数合计与操作人", () => {
    expect(summarizeByDate(rows, columns)).toEqual([
      { date: "1999-02-19", rowCount: 2, totalCount: 1200, operators: ["alice", "bob"] },
      { date: "1999-02-20", rowCount: 3, totalCount: 41800, operators: ["alice", "bob"] },
      { date: "1999-02-21", rowCount: 1, totalCount: 50, operators: ["carol"] },
    ]);
  });

  it("列顺序变化时按列名定位（不依赖固定下标）", () => {
    const reordered = ["条数", "目的地", "时间", "操作人"];
    const reorderedRows = rows.map((item) => [item[3]!, item[2]!, item[0]!, item[1]!]);
    expect(summarizeByDestination(reorderedRows, reordered)[0]).toEqual({
      destination: "EXT-A",
      rowCount: 3,
      totalCount: 42500,
      operators: ["alice", "bob"],
    });
    expect(summarizeByDate(reorderedRows, reordered)[1]?.totalCount).toBe(41800);
  });

  it("findPivotRowIndex 匹配 hotDate/operator/destination 并取条数最大行", () => {
    const pivot = { hotDate: "1999-02-20", operator: "bob", destination: "EXT-A" };
    expect(findPivotRowIndex(rows, pivot, columns)).toBe(3);
    // 仅按日期：多行命中取条数最大者（40000）
    expect(findPivotRowIndex(rows, { hotDate: "1999-02-20" }, columns)).toBe(3);
  });

  it("findPivotRowIndex 未命中或未配置返回 -1", () => {
    expect(findPivotRowIndex(rows, { hotDate: "1999-03-01" }, columns)).toBe(-1);
    expect(findPivotRowIndex(rows, { destination: "NOPE" }, columns)).toBe(-1);
    expect(findPivotRowIndex(rows, {}, columns)).toBe(-1);
    expect(findPivotRowIndex(rows, null, columns)).toBe(-1);
  });

  it("flag / 文案 / 标记解析与伪证输入区显示条件", () => {
    const config = {
      pivot: { flag: " ", successText: "", forgedRowMarker: " [不可信] " },
      forgery: { puzzleId: "pz-x", flag: "customForgery" },
    };
    expect(resolveCsvPivotFlag(config)).toBe("pivotFound");
    expect(resolveCsvPivotFlag({ pivot: { flag: "customPivot" } })).toBe("customPivot");
    expect(resolveCsvForgeryFlag(config)).toBe("customForgery");
    expect(resolveCsvForgeryFlag({})).toBe("forgeryFound");
    expect(resolveCsvPivotSuccessText(config)).not.toBe("");
    expect(resolveCsvPivotSuccessText({ pivot: { successText: " 已标记 " } })).toBe("已标记");
    expect(resolveCsvForgerySuccessText({ forgery: { successText: " 已确认 " } })).toBe("已确认");
    expect(resolveForgedRowMarker(config)).toBe("[不可信]");
    expect(shouldShowForgeryPrompt(config, {})).toBe(false);
    expect(shouldShowForgeryPrompt(config, { pivotFound: true })).toBe(true);
    expect(shouldShowForgeryPrompt({}, { pivotFound: true })).toBe(false);
    expect(shouldShowForgeryPrompt({ forgery: { puzzleId: "" } }, { pivotFound: true })).toBe(false);
  });
});

describe("审计日志（audit-log）字节数解析与排序", () => {
  it("parseByteSize 解析 B/KB/MB/GB/TB（含小数与千分位），非法/负数按 0", () => {
    expect(parseByteSize("0B")).toBe(0);
    expect(parseByteSize("512KB")).toBe(512 * 1024);
    expect(parseByteSize("1.5MB")).toBe(Math.round(1.5 * 1024 * 1024));
    expect(parseByteSize("9MB")).toBe(9 * 1024 * 1024);
    expect(parseByteSize("2GB")).toBe(2 * 1024 ** 3);
    expect(parseByteSize("1TB")).toBe(1024 ** 4);
    expect(parseByteSize("1,024 KB")).toBe(1024 * 1024);
    expect(parseByteSize("2048")).toBe(2048);
    expect(parseByteSize("abc")).toBe(0);
    expect(parseByteSize("-5MB")).toBe(0);
    expect(parseByteSize("5XB")).toBe(0);
    expect(parseByteSize(null)).toBe(0);
    expect(parseByteSize("512KB")).toBeLessThan(parseByteSize("1.5MB"));
    expect(parseByteSize("9MB")).toBeLessThan(parseByteSize("2GB"));
  });

  const columns = ["时间", "账号", "动作", "字节数"];
  const rows: string[][] = [
    ["1999-03-01 01:00", "svc", "READ", "64KB"],
    ["1999-03-02 01:00", "svc", "READ", "64KB"],
    ["1999-03-01 05:00", "bob", "EXPORT", "9MB"],
    ["1999-03-03 02:00", "carol", "DELETE", "1MB"],
    ["1999-03-02 09:00", "bob", "READ", "512KB"],
  ];

  it("auditColumnKind 识别时间/字节数/普通列", () => {
    expect(auditColumnKind("时间")).toBe("time");
    expect(auditColumnKind("Timestamp")).toBe("time");
    expect(auditColumnKind("字节数")).toBe("bytes");
    expect(auditColumnKind("size")).toBe("bytes");
    expect(auditColumnKind("账号")).toBe("text");
  });

  it("resolveAuditTimeColumnIndex 优先时间列，其次时间型列，最后回退 0", () => {
    expect(resolveAuditTimeColumnIndex(["账号", "时间", "动作"])).toBe(1);
    expect(resolveAuditTimeColumnIndex(["账号", "date", "动作"])).toBe(1);
    expect(resolveAuditTimeColumnIndex(["账号", "动作"])).toBe(0);
    expect(resolveAuditTimeColumnIndex(undefined)).toBe(0);
  });

  it("默认按时间升序（不把高字节数行放首位）", () => {
    const sorted = sortAuditRows(rows, columns, "时间", "asc");
    expect(sorted.map((entry) => entry.index)).toEqual([0, 2, 1, 4, 3]);
    expect(sorted[0]?.row[0]).toBe("1999-03-01 01:00");
  });

  it("按字节数降序：高字节数行排首位（9MB > 1MB > 512KB > 64KB）", () => {
    const sorted = sortAuditRows(rows, columns, "字节数", "desc");
    expect(sorted.map((entry) => entry.row[3])).toEqual(["9MB", "1MB", "512KB", "64KB", "64KB"]);
    expect(sorted[0]?.index).toBe(2);
  });

  it("按字节数升序且相同值保持原始相对顺序（稳定排序）", () => {
    const sorted = sortAuditRows(rows, columns, "字节数", "asc");
    expect(sorted.map((entry) => entry.row[3])).toEqual(["64KB", "64KB", "512KB", "1MB", "9MB"]);
    // 两个 64KB 行原始下标 0、1 保持先后
    expect(sorted.map((entry) => entry.index)).toEqual([0, 1, 4, 3, 2]);
  });

  it("不存在的排序列或非法列名返回原顺序（不修改入参）", () => {
    const snapshot = rows.map((row) => [...row]);
    const sorted = sortAuditRows(rows, columns, "不存在", "desc");
    expect(sorted.map((entry) => entry.index)).toEqual([0, 1, 2, 3, 4]);
    expect(rows).toEqual(snapshot);
  });

  it("nextAuditSort：首次点击可排序列升序，再点降序，再点升序；不可排序列不变", () => {
    const initial: AuditSortState = { column: "时间", direction: "asc" };
    const asc = nextAuditSort(initial, "字节数", ["字节数"]);
    expect(asc).toEqual({ column: "字节数", direction: "asc" });
    const desc = nextAuditSort(asc, "字节数", ["字节数"]);
    expect(desc).toEqual({ column: "字节数", direction: "desc" });
    expect(nextAuditSort(desc, "字节数", ["字节数"])).toEqual({ column: "字节数", direction: "asc" });
    expect(nextAuditSort(desc, "账号", ["字节数"])).toBe(desc);
    // 切到另一可排序列：从升序开始
    expect(nextAuditSort(desc, "时间", ["字节数", "时间"])).toEqual({ column: "时间", direction: "asc" });
  });

  it("resolveAuditDefaultSort：使用配置列（须存在于列中），否则首列，方向恒为升序", () => {
    expect(resolveAuditDefaultSort({ defaultSort: "时间" }, columns)).toEqual({ column: "时间", direction: "asc" });
    expect(resolveAuditDefaultSort({ defaultSort: "缺少" }, columns)).toEqual({ column: "时间", direction: "asc" });
    expect(resolveAuditDefaultSort({}, ["账号", "动作"])).toEqual({ column: "账号", direction: "asc" });
    expect(resolveAuditDefaultSort(null, [])).toEqual({ column: "时间", direction: "asc" });
  });

  it("auditRowInput 取时间列压缩为 YYYYMMDD（列顺序无关）", () => {
    expect(auditRowInput(["1999-03-01 05:00", "bob", "EXPORT", "9MB"], columns)).toBe("19990301");
    expect(auditRowInput(["EXPORT", "1999-03-03 02:00", "carol"], ["动作", "时间", "账号"])).toBe("19990303");
  });

  it("表头闪烁计时与 flag 缺省解析", () => {
    expect(resolveAuditHeaderFlashMs({ headerFlashAfterMs: 2500 })).toBe(2500);
    expect(resolveAuditHeaderFlashMs({ headerFlashAfterMs: 0 })).toBe(0);
    expect(resolveAuditHeaderFlashMs({ headerFlashAfterMs: -1 })).toBe(DEFAULT_AUDIT_HEADER_FLASH_MS);
    expect(resolveAuditHeaderFlashMs({})).toBe(180000);
    expect(resolveAuditFlag({ flag: " customFlag " })).toBe("customFlag");
    expect(resolveAuditFlag({})).toBe("realExportFound");
  });
});

describe("审批单扫描件（pdf-scan）几何热点、计时与日期规范化", () => {
  it("normalizeSignatureDate：手写月日 + 打印年份 → YYYYMMDD；8 位数字原样保留", () => {
    expect(normalizeSignatureDate("07-04", "1999-07-04")).toBe("19990704");
    expect(normalizeSignatureDate("07.04", "1999/07/04")).toBe("19990704");
    expect(normalizeSignatureDate("1999-07-04", "1999-07-04")).toBe("19990704");
    expect(normalizeSignatureDate("2000-07-04", "1999-07-04")).toBe("20000704");
    expect(normalizeSignatureDate("0704", "")).toBe("0704");
    expect(normalizeSignatureDate("", "1999-07-04")).toBe("");
    expect(normalizeSignatureDate(undefined, undefined)).toBe("");
  });

  it("isSignatureHotspotHit：中心/边缘命中，外部与非法输入不命中", () => {
    const hotspot = { x: 0.3, y: 0.4, radius: 0.1 };
    expect(isSignatureHotspotHit(0.3, 0.4, hotspot)).toBe(true);
    expect(isSignatureHotspotHit(0.38, 0.4, hotspot)).toBe(true);
    expect(isSignatureHotspotHit(0.3 + 0.1, 0.4, hotspot)).toBe(true);
    expect(isSignatureHotspotHit(0.41, 0.4, hotspot)).toBe(false);
    expect(isSignatureHotspotHit(0.3, 0.51, hotspot)).toBe(false);
    expect(isSignatureHotspotHit(0.3, 0.4, null)).toBe(false);
    expect(isSignatureHotspotHit(Number.NaN, 0.4, hotspot)).toBe(false);
    expect(isSignatureHotspotHit(0.3, 0.4, { x: 0.3, y: 0.4, radius: 0 })).toBe(false);
  });

  it("normalizeSignatureHotspot：合法值裁剪到 0–1；缺失/非法回退设计位置", () => {
    expect(normalizeSignatureHotspot({ x: 0.3, y: 0.4, radius: 0.05 })).toEqual({ x: 0.3, y: 0.4, radius: 0.05 });
    expect(normalizeSignatureHotspot({ x: 1.5, y: -1, radius: 0.05 })).toEqual({ x: 1, y: 0, radius: 0.05 });
    const fallback = normalizeSignatureHotspot(undefined);
    expect(fallback.radius).toBeGreaterThan(0);
    expect(fallback.x).toBeGreaterThanOrEqual(0);
    expect(fallback.x).toBeLessThanOrEqual(1);
    expect(normalizeSignatureHotspot({ x: 0.3, y: 0.4, radius: 0 })).toEqual(fallback);
    expect(normalizeSignatureHotspot({ x: Number.NaN, y: 0.4, radius: 0.1 })).toEqual(fallback);
  });

  it("holdMs 解析与持续命中判定", () => {
    expect(resolveSignatureHoldMs({ holdMs: 800 })).toBe(800);
    expect(resolveSignatureHoldMs({})).toBe(DEFAULT_SIGNATURE_HOLD_MS);
    expect(resolveSignatureHoldMs({ holdMs: 0 })).toBe(DEFAULT_SIGNATURE_HOLD_MS);
    expect(isSignatureHoldSatisfied(1499, 1500)).toBe(false);
    expect(isSignatureHoldSatisfied(1500, 1500)).toBe(true);
    expect(isSignatureHoldSatisfied(0, 1500)).toBe(false);
    expect(isSignatureHoldSatisfied(Number.NaN, 1500)).toBe(false);
    expect(isSignatureHoldSatisfied(1600, 0)).toBe(true);
  });

  it("放大镜位置/倍率限制与滚轮步进（1.5x–3x）", () => {
    expect(clampMagnifierPosition(-1, 2)).toEqual({ x: 0, y: 1 });
    expect(clampMagnifierPosition(Number.NaN, 0.25)).toEqual({ x: 0.5, y: 0.25 });
    expect(clampMagnifierZoom(0.5)).toBe(1.5);
    expect(clampMagnifierZoom(9)).toBe(3);
    expect(clampMagnifierZoom(Number.NaN)).toBe(DEFAULT_MAGNIFIER_ZOOM);
    expect(nextMagnifierZoom(2, -100)).toBe(2.25);
    expect(nextMagnifierZoom(2, 100)).toBe(1.75);
    expect(nextMagnifierZoom(3, -100)).toBe(3);
    expect(nextMagnifierZoom(1.5, 100)).toBe(1.5);
    expect(nextMagnifierZoom(2, 0)).toBe(2);
  });

  it("computeMagnifierImageOffset：镜头中心对应页面 (nx, ny) 放大点", () => {
    expect(computeMagnifierImageOffset(0.5, 0.5, 2, 400, 600, 100)).toEqual({
      left: -350,
      top: -550,
      width: 800,
      height: 1200,
    });
    expect(computeMagnifierImageOffset(0, 0, 2, 400, 600, 100)).toEqual({
      left: 50,
      top: 50,
      width: 800,
      height: 1200,
    });
    // 倍率越界会被限制
    expect(computeMagnifierImageOffset(0.5, 0.5, 99, 400, 600, 100).width).toBe(1200);
  });

  it("扫描页规范化、页码定位与默认页", () => {
    const config = {
      pages: [
        { page: 1, src: "/p1.png", label: "第 1 页" },
        { page: 2, src: "/p2.png" },
        { page: 3, src: "  " },
      ],
    };
    const pages = normalizeSignaturePages(config, "/p2.png");
    expect(pages).toEqual([
      { label: "第 1 页", src: "/p1.png" },
      { label: "第 2 页", src: "/p2.png" },
    ]);
    expect(resolveSignatureHotspotPage(pages, "/p2.png")).toBe(1);
    expect(resolveSignatureHotspotPage(pages, "/unknown.png")).toBe(1);
    expect(resolveSignatureInitialPage(pages, "/p1.png")).toBe(0);
    // 无 pages 时回退文件 src
    expect(normalizeSignaturePages({}, "/only.png")).toEqual([{ label: "第 1 页", src: "/only.png" }]);
    expect(normalizeSignaturePages({}, null)).toEqual([]);
    expect(resolveSignatureHotspotPage([], "/only.png")).toBe(-1);
  });

  it("记事本手写行追加：不重复、保留原内容", () => {
    const line = "测试手写行。";
    expect(hasSignatureNote("", line)).toBe(false);
    expect(hasSignatureNote("已有 " + line, line)).toBe(true);
    expect(hasSignatureNote("", "")).toBe(true);
    expect(appendNoteLine("", line)).toBe(line);
    expect(appendNoteLine("我的推理", line)).toBe(`我的推理\n${line}`);
    expect(appendNoteLine("我的推理\n", line)).toBe(`我的推理\n${line}`);
    expect(appendNoteLine(`我的推理\n${line}`, line)).toBeNull();
    expect(appendNoteLine("我的推理", "")).toBeNull();
    expect(resolveSignatureFlag({ flag: " customSig " })).toBe("customSig");
    expect(resolveSignatureFlag({})).toBe("signatureFound");
  });
});

describe("Outlook / scanpst 修复门控与进度", () => {
  const config: OutlookConfig = {
    inbox: [{ from: "A", subject: "S", time: "t", body: "b", unread: true }],
    deletedMail: { from: "B", time: "t2", subject: "S2", body: "隐藏正文", flag: "mailFlag" },
    repair: { label: " 修复信箱 ", durationMs: 900, flag: "repairFlag", runningText: "运行中", resultText: "已恢复。" },
    callLog: { title: "记录.txt", time: "t3", type: "呼出", duration: "1分", number: "000-***" },
  };

  it("修复 flag 解析：repair.flag 优先，其次 deletedMail.flag，缺省 outlookRepaired", () => {
    expect(resolveOutlookRepairFlag(config)).toBe("repairFlag");
    expect(resolveOutlookRepairFlag({ deletedMail: { from: "x", time: "t", subject: "s", body: "b", flag: "mailFlag" } })).toBe(
      "mailFlag",
    );
    expect(resolveOutlookRepairFlag({})).toBe(DEFAULT_OUTLOOK_REPAIR_FLAG);
    expect(resolveOutlookRepairFlag(null)).toBe(DEFAULT_OUTLOOK_REPAIR_FLAG);
  });

  it("未修复前被删邮件与通话记录不可见（不泄露正文）；写 flag 后可见", () => {
    expect(isOutlookRepaired({}, config)).toBe(false);
    expect(isOutlookRepaired({ repairFlag: "true" }, config)).toBe(false);
    expect(getVisibleDeletedMail(config, {})).toBeNull();
    expect(getVisibleCallLog(config, {})).toBeNull();
    expect(isOutlookRepaired({ repairFlag: true }, config)).toBe(true);
    expect(getVisibleDeletedMail(config, { repairFlag: true })?.body).toBe("隐藏正文");
    expect(getVisibleCallLog(config, { repairFlag: true })?.number).toBe("000-***");
    // 仅 deletedMail.flag 配置时按该 flag 门控
    const mailOnly: OutlookConfig = {
      deletedMail: config.deletedMail,
      callLog: config.callLog,
    };
    expect(getVisibleDeletedMail(mailOnly, { mailFlag: true })?.subject).toBe("S2");
    expect(isOutlookRepaired({ mailFlag: true }, mailOnly)).toBe(true);
  });

  it("修复标签、时长默认值与进度百分比", () => {
    expect(resolveRepairLabel(config)).toBe("修复信箱");
    expect(resolveRepairLabel({})).toBe("修复 outlook.pst");
    expect(resolveRepairDurationMs(config)).toBe(900);
    expect(resolveRepairDurationMs({})).toBe(DEFAULT_REPAIR_DURATION_MS);
    expect(resolveRepairDurationMs({ repair: { durationMs: -5 } })).toBe(DEFAULT_REPAIR_DURATION_MS);
    expect(repairProgressPercent(0, 1000)).toBe(0);
    expect(repairProgressPercent(500, 1000)).toBe(50);
    expect(repairProgressPercent(2000, 1000)).toBe(100);
    expect(repairProgressPercent(10, 0)).toBe(100);
    expect(repairProgressPercent(Number.NaN, 1000)).toBe(0);
  });
});


describe("§17.1 导出记录：条数排序、文件属性摘要、sys_events 最后写入行", () => {
  const columns = ["时间", "操作人", "目的地", "条数"];
  const rows: string[][] = [
    ["1999-02-19 09:00", "alice", "EXT-A", "1,000"],
    ["1999-02-19 10:00", "bob", "INT-1", "200"],
    ["1999-02-20 12:00", "bob", "EXT-A", "40000"],
    ["1999-02-20 13:00", "alice", "INT-1", "1000"],
    ["1999-02-21 08:00", "carol", "INT-2", "50"],
  ];

  it("nextCsvCountSort：未排序 → 降序 → 升序 → 降序", () => {
    expect(nextCsvCountSort(null)).toBe("desc");
    expect(nextCsvCountSort("desc")).toBe("asc");
    expect(nextCsvCountSort("asc")).toBe("desc");
  });

  it("sortCsvRowsByCount 按数值排序（非字典序），相同值稳定，不修改入参；携带原始行号", () => {
    const snapshot = rows.map((row) => [...row]);
    const desc = sortCsvRowsByCount(rows, columns, "desc");
    expect(desc.map((entry) => entry.row[3])).toEqual(["40000", "1,000", "1000", "200", "50"]);
    // 相同数值 1000（原行 0 与行 3）保持原始相对顺序
    expect(desc.map((entry) => entry.index)).toEqual([2, 0, 3, 1, 4]);
    const asc = sortCsvRowsByCount(rows, columns, "asc");
    expect(asc.map((entry) => entry.row[3])).toEqual(["50", "200", "1,000", "1000", "40000"]);
    expect(asc.map((entry) => entry.index)).toEqual([4, 1, 0, 3, 2]);
    expect(rows).toEqual(snapshot);
  });

  it("sortCsvRowsByCount 列顺序变化时仍按“条数”列排序", () => {
    const reorderedColumns = ["条数", "目的地", "时间", "操作人"];
    const reorderedRows = rows.map((row) => [row[3], row[2], row[0], row[1]]);
    const desc = sortCsvRowsByCount(reorderedRows, reorderedColumns, "desc");
    expect(desc[0]?.row[0]).toBe("40000");
    expect(desc[desc.length - 1]?.row[0]).toBe("50");
  });

  it("resolveCsvFilePropertySummary：取 meta 创建/修改时间与大小，缺失字段为空串", () => {
    const full = resolveCsvFilePropertySummary({
      id: "f1",
      accountId: "u1",
      parentId: null,
      type: "program",
      name: "测试记录.csv",
      meta: { createdAt: " 1999-01-01 09:00 ", modifiedAt: "1999-02-02 10:00", sizeLabel: " 12 KB " },
    });
    expect(full).toEqual({
      name: "测试记录.csv",
      createdAt: "1999-01-01 09:00",
      modifiedAt: "1999-02-02 10:00",
      sizeLabel: "12 KB",
    });
    const partial = resolveCsvFilePropertySummary({
      id: "f2",
      accountId: "u1",
      parentId: null,
      type: "program",
      name: "只有名字.csv",
    });
    expect(partial).toEqual({ name: "只有名字.csv", createdAt: "", modifiedAt: "", sizeLabel: "" });
    const sized = resolveCsvFilePropertySummary({
      id: "f3",
      accountId: "u1",
      parentId: null,
      type: "program",
      name: "带字节数.csv",
      meta: { size: 2048 },
    });
    expect(sized.sizeLabel).toBe("2048 字节");
    expect(sized.createdAt).toBe("");
    expect(sized.modifiedAt).toBe("");
    expect(resolveCsvFilePropertySummary(null)).toEqual({ name: "", createdAt: "", modifiedAt: "", sizeLabel: "" });
  });

  it("sys_events 文件名解析与顶部最后写入文案判定", () => {
    expect(DEFAULT_SYS_EVENTS_FILE_ID).toBe("sys_events.log");
    expect(resolveSysEventsFileId(undefined)).toBe("sys_events.log");
    expect(resolveSysEventsFileId({ sysEventsFileId: " custom.log " })).toBe("custom.log");
    const config = { sysEventsLastWriteLabel: " 最后写入：1999-01-01 00:00 " };
    expect(isSysEventsFile(config, { id: "sys_events.log", name: "x.txt" })).toBe(true);
    expect(isSysEventsFile(config, { id: "x", name: "sys_events.log" })).toBe(true);
    expect(isSysEventsFile(config, { id: "other.log", name: "other.log" })).toBe(false);
    expect(isSysEventsFile(config, null)).toBe(false);
    expect(getSysEventsLastWriteLabel(config, { id: "sys_events.log", name: "sys_events.log" })).toBe(
      "最后写入：1999-01-01 00:00",
    );
    expect(getSysEventsLastWriteLabel(config, { id: "other.log", name: "other.log" })).toBeNull();
    expect(getSysEventsLastWriteLabel({}, { id: "sys_events.log", name: "sys_events.log" })).toBeNull();
    expect(
      isSysEventsFile({ sysEventsFileId: "custom.log" }, { id: "sys_events.log", name: "sys_events.log" }),
    ).toBe(false);
    expect(
      getSysEventsLastWriteLabel(
        { sysEventsFileId: "custom.log", sysEventsLastWriteLabel: "L" },
        { id: "custom.log", name: "renamed.log" },
      ),
    ).toBe("L");
  });
});

describe("§17.2 审批单扫描件：点击确认、热点高亮状态与点击命中", () => {
  const hotspot = { x: 0.7, y: 0.8, radius: 0.1 };

  it("触发方式缺省 click；hold 保留兼容；未知值按 click", () => {
    expect(resolveSignatureTrigger(undefined)).toBe("click");
    expect(resolveSignatureTrigger({})).toBe("click");
    expect(resolveSignatureTrigger({ trigger: "click" })).toBe("click");
    expect(resolveSignatureTrigger({ trigger: " HOLD " })).toBe("hold");
    expect(resolveSignatureTrigger({ trigger: "other" })).toBe("click");
  });

  it("confirmHint 取内容配置，缺省“点击确认”", () => {
    expect(DEFAULT_SIGNATURE_CONFIRM_HINT).toBe("点击确认");
    expect(resolveSignatureConfirmHint({})).toBe("点击确认");
    expect(resolveSignatureConfirmHint({ confirmHint: " 点一下 " })).toBe("点一下");
  });

  it("resolveSignatureHoverState：click 模式命中热点 → 高亮 + 确认提示；移出/换页/解出/hold 不显示", () => {
    const base = {
      trigger: "click" as const,
      pageIndex: 1,
      hotspotPage: 1,
      solved: false,
      lensX: 0.72,
      lensY: 0.79,
      hotspot,
      confirmHint: "点击确认",
    };
    expect(resolveSignatureHoverState(base)).toEqual({ inHotspot: true, highlighted: true, confirmHint: "点击确认" });
    expect(resolveSignatureHoverState({ ...base, lensX: 0.2, lensY: 0.2 })).toEqual({
      inHotspot: false,
      highlighted: false,
      confirmHint: null,
    });
    expect(resolveSignatureHoverState({ ...base, pageIndex: 0 })).toEqual({
      inHotspot: false,
      highlighted: false,
      confirmHint: null,
    });
    expect(resolveSignatureHoverState({ ...base, solved: true })).toEqual({
      inHotspot: false,
      highlighted: false,
      confirmHint: null,
    });
    expect(resolveSignatureHoverState({ ...base, trigger: "hold" })).toEqual({
      inHotspot: true,
      highlighted: false,
      confirmHint: null,
    });
    expect(resolveSignatureHoverState({ ...base, confirmHint: " " }).confirmHint).toBe("点击确认");
  });

  it("toNormalizedPagePoint：视口坐标转换为 0–1 归一化坐标；尺寸/坐标非法返回 null", () => {
    const rect = { left: 100, top: 50, width: 400, height: 200 };
    expect(toNormalizedPagePoint(300, 150, rect)).toEqual({ x: 0.5, y: 0.5 });
    expect(toNormalizedPagePoint(100, 50, rect)).toEqual({ x: 0, y: 0 });
    expect(toNormalizedPagePoint(10, 10, { left: 0, top: 0, width: 0, height: 100 })).toBeNull();
    expect(toNormalizedPagePoint(10, 10, null)).toBeNull();
    expect(toNormalizedPagePoint(Number.NaN, 10, rect)).toBeNull();
  });

  it("isPointInSignatureHotspot 命中判定（空点/非法不命中）", () => {
    expect(isPointInSignatureHotspot({ x: 0.7, y: 0.8 }, hotspot)).toBe(true);
    expect(isPointInSignatureHotspot({ x: 0.7 + 0.1, y: 0.8 }, hotspot)).toBe(true);
    expect(isPointInSignatureHotspot({ x: 0.95, y: 0.8 }, hotspot)).toBe(false);
    expect(isPointInSignatureHotspot(null, hotspot)).toBe(false);
    expect(isPointInSignatureHotspot({ x: 0.7, y: 0.8 }, null)).toBe(false);
  });

  it("shouldConfirmSignatureClick：点击点或放大镜在热点内即确认；hold/已解出/换页/外部不确认", () => {
    const base = {
      trigger: "click" as const,
      pageIndex: 1,
      hotspotPage: 1,
      solved: false,
      lensPosition: { x: 0.2, y: 0.2 },
      hotspot,
    };
    // 点击点落在热点内
    expect(shouldConfirmSignatureClick({ ...base, clickPoint: { x: 0.72, y: 0.81 } })).toBe(true);
    // 放大镜位于热点内，点击页面其他位置
    expect(
      shouldConfirmSignatureClick({ ...base, lensPosition: { x: 0.7, y: 0.8 }, clickPoint: { x: 0.1, y: 0.1 } }),
    ).toBe(true);
    // 放大镜位于热点内，无点击坐标（点击放大镜本身）
    expect(shouldConfirmSignatureClick({ ...base, lensPosition: { x: 0.7, y: 0.8 }, clickPoint: null })).toBe(true);
    // 点击点与放大镜均在热点外
    expect(shouldConfirmSignatureClick({ ...base, clickPoint: { x: 0.1, y: 0.1 } })).toBe(false);
    expect(shouldConfirmSignatureClick({ ...base })).toBe(false);
    // hold 模式不走点击确认
    expect(
      shouldConfirmSignatureClick({
        ...base,
        trigger: "hold",
        lensPosition: { x: 0.7, y: 0.8 },
        clickPoint: { x: 0.7, y: 0.8 },
      }),
    ).toBe(false);
    // 已解出 / 非热点页 / 非法热点
    expect(
      shouldConfirmSignatureClick({ ...base, solved: true, clickPoint: { x: 0.7, y: 0.8 }, lensPosition: { x: 0.7, y: 0.8 } }),
    ).toBe(false);
    expect(shouldConfirmSignatureClick({ ...base, pageIndex: 0, clickPoint: { x: 0.7, y: 0.8 } })).toBe(false);
    expect(
      shouldConfirmSignatureClick({ ...base, hotspot: null, lensPosition: { x: 0.7, y: 0.8 }, clickPoint: { x: 0.7, y: 0.8 } }),
    ).toBe(false);
  });

  it("signatureSubmitInput：规范化为 YYYYMMDD 提交输入", () => {
    expect(signatureSubmitInput({ handwritingDate: "07-04", printedDate: "1999-07-04" })).toBe("19990704");
    expect(signatureSubmitInput({ handwritingDate: "1999-07-04" })).toBe("19990704");
    expect(signatureSubmitInput({})).toBe("");
    expect(signatureSubmitInput(null)).toBe("");
  });
});
