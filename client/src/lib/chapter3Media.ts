import type {
  AuditLogConfig,
  CsvTableConfig,
  CsvTableForgeryConfig,
  CsvTablePivotConfig,
  Flags,
  GameFile,
  OutlookCallLog,
  OutlookConfig,
  OutlookDeletedMail,
  OutlookRepairConfig,
  SignatureConfig,
  SignatureHotspot,
  SignaturePage,
} from "../api/types";
import { DEFAULT_PROGRAM_SOLVED_TEXT, isFlagSolved } from "./chapter3";
import { fileSizeLabel } from "./files";

/**
 * 第三章第二幕下半（T-413）前端纯逻辑：
 * - csv-table：表格行解析（数组 / CSV 文本）、按目的地/日期聚合、诱饵行定位、日期压缩、
 *   条数排序（§17.1）、文件属性摘要、sys_events 最后写入行判定；
 * - audit-log：字节数解析、排序（时间 / 字节数升降序）、表头闪烁计时配置；
 * - pdf-scan：签名日期规范化、热点命中、放大镜缩放/偏移、点击确认触发/高亮状态、hold 计时（兼容）；
 * - outlook / scanpst：修复 flag 门控、修复进度；
 * - 各应用 flag 与缺省文案解析。
 * 所有数据（目的地、日期、字节数、热点、答案输入）均来自内容配置，不在此硬编码。
 */

export const DEFAULT_PIVOT_FLAG = "pivotFound";
export const DEFAULT_FORGERY_FLAG = "forgeryFound";
export const DEFAULT_AUDIT_FLAG = "realExportFound";
export const DEFAULT_SIGNATURE_FLAG = "signatureFound";
export const DEFAULT_OUTLOOK_REPAIR_FLAG = "outlookRepaired";

export const DEFAULT_SIGNATURE_HOLD_MS = 1500;
export const DEFAULT_AUDIT_HEADER_FLASH_MS = 180000;
export const DEFAULT_REPAIR_DURATION_MS = 1500;
/** 审批单找不到时记事本追加 noteLine 前的等待时间。 */
export const DEFAULT_SIGNATURE_NOTE_DELAY_MS = 120000;

export const MIN_MAGNIFIER_ZOOM = 1.5;
export const MAX_MAGNIFIER_ZOOM = 3;
export const DEFAULT_MAGNIFIER_ZOOM = 2;
export const MAGNIFIER_ZOOM_STEP = 0.25;
/** 放大镜初始位置（归一化，页面左上区域，远离内容热点）。 */
export const DEFAULT_MAGNIFIER_POSITION = { x: 0.24, y: 0.22 } as const;

export const DEFAULT_CSV_COLUMNS = ["时间", "操作人", "目的地", "条数"] as const;
export const DEFAULT_AUDIT_COLUMNS = ["时间", "账号", "动作", "字节数"] as const;

/** 内容未提供 hotspot 时的设计兜底（文案草案 §4.5：右下角手写日期区）。 */
const FALLBACK_SIGNATURE_HOTSPOT: SignatureHotspot = { x: 0.74, y: 0.8, radius: 0.09 };

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function toCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value);
}

// ---------- 表格行解析（数组 / CSV 文本） ----------

/** 解析 CSV 文本（支持双引号包裹、转义双引号、逗号/换行，兼容 CRLF；跳过末尾空行）。 */
export function parseCsvText(text: string): string[][] {
  const source = typeof text === "string" ? text : "";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let i = 0;
  const pushRow = (): void => {
    row.push(cell);
    cell = "";
    const isBlankLine = row.length === 1 && row[0] === "";
    if (!isBlankLine) rows.push(row);
    row = [];
  };
  while (i < source.length) {
    const ch = source[i] as string;
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      cell += ch;
      i += 1;
      continue;
    }
    if (ch === '"' && cell.length === 0) {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ",") {
      row.push(cell);
      cell = "";
      i += 1;
      continue;
    }
    if (ch === "\r") {
      if (source[i + 1] === "\n") i += 1;
      pushRow();
      i += 1;
      continue;
    }
    if (ch === "\n") {
      pushRow();
      i += 1;
      continue;
    }
    cell += ch;
    i += 1;
  }
  if (cell.length > 0 || row.length > 0) pushRow();
  return rows;
}

/** 规范化表格行：二维数组（数字转字符串）或 CSV 文本；非法输入返回空数组。 */
export function normalizeTableRows(raw: unknown): string[][] {
  if (Array.isArray(raw)) {
    const rows: string[][] = [];
    for (const entry of raw) {
      if (!Array.isArray(entry)) continue;
      rows.push(entry.map(toCell));
    }
    return rows;
  }
  if (typeof raw === "string") return parseCsvText(raw);
  return [];
}

/** 规范化表头列名：仅保留非空字符串（保留原顺序）。 */
export function normalizeTableColumns(columns: unknown): string[] {
  if (!Array.isArray(columns)) return [];
  return columns.filter((col): col is string => typeof col === "string" && col.trim().length > 0).map((col) => col.trim());
}

// ---------- csv-table（导出记录.csv） ----------

export interface CsvColumnRoles {
  time: number;
  operator: number;
  destination: number;
  count: number;
}

function findColumn(columns: string[], name: string, fallback: number): number {
  const index = columns.findIndex((col) => col.trim() === name);
  return index >= 0 ? index : fallback;
}

/** 按列名定位 时间/操作人/目的地/条数 列下标（缺省回退到位置 0/1/2/3）。 */
export function resolveCsvColumnRoles(columns: string[] | undefined): CsvColumnRoles {
  const list = Array.isArray(columns) ? columns : [];
  return {
    time: findColumn(list, "时间", 0),
    operator: findColumn(list, "操作人", 1),
    destination: findColumn(list, "目的地", 2),
    count: findColumn(list, "条数", 3),
  };
}

/** 解析“条数”数值（去逗号/空白；非法按 0）。 */
export function parseCountValue(value: unknown): number {
  const cleaned = toCell(value).replace(/[,\s]/g, "");
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

/** 提取日期部分（YYYY-MM-DD）；无法识别时返回去空白原文。 */
export function extractRowDate(time: unknown): string {
  const text = toCell(time).trim();
  const match = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(text);
  if (!match) return text;
  const year = match[1] as string;
  const month = (match[2] as string).padStart(2, "0");
  const day = (match[3] as string).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** 日期压缩：取日期部分并去掉非数字（如 `2024-06-30 08:00` → `20240630`）。 */
export function compressDate(value: unknown): string {
  return extractRowDate(value).replace(/\D/g, "");
}

export interface DestinationSummaryRow {
  destination: string;
  rowCount: number;
  totalCount: number;
  operators: string[];
}

/** 按目的地聚合：每个目的地的记录行数、条数合计、涉及操作人（按名称排序）。 */
export function summarizeByDestination(rows: string[][], columns?: string[]): DestinationSummaryRow[] {
  const roles = resolveCsvColumnRoles(columns);
  const groups = new Map<string, { rowCount: number; totalCount: number; operators: Set<string> }>();
  for (const row of rows) {
    const destination = toCell(row[roles.destination]).trim();
    if (!destination) continue;
    const group = groups.get(destination) ?? { rowCount: 0, totalCount: 0, operators: new Set<string>() };
    group.rowCount += 1;
    group.totalCount += parseCountValue(row[roles.count]);
    const operator = toCell(row[roles.operator]).trim();
    if (operator) group.operators.add(operator);
    groups.set(destination, group);
  }
  return [...groups.entries()]
    .map(([destination, group]) => ({
      destination,
      rowCount: group.rowCount,
      totalCount: group.totalCount,
      operators: [...group.operators].sort(),
    }))
    .sort((a, b) => (a.destination < b.destination ? -1 : a.destination > b.destination ? 1 : 0));
}

export interface DateSummaryRow {
  date: string;
  rowCount: number;
  totalCount: number;
  operators: string[];
}

/** 按日期聚合（日期升序）：每天记录行数、条数合计、涉及操作人（按名称排序）。 */
export function summarizeByDate(rows: string[][], columns?: string[]): DateSummaryRow[] {
  const roles = resolveCsvColumnRoles(columns);
  const groups = new Map<string, { rowCount: number; totalCount: number; operators: Set<string> }>();
  for (const row of rows) {
    const date = extractRowDate(row[roles.time]);
    if (!date) continue;
    const group = groups.get(date) ?? { rowCount: 0, totalCount: 0, operators: new Set<string>() };
    group.rowCount += 1;
    group.totalCount += parseCountValue(row[roles.count]);
    const operator = toCell(row[roles.operator]).trim();
    if (operator) group.operators.add(operator);
    groups.set(date, group);
  }
  return [...groups.entries()]
    .map(([date, group]) => ({
      date,
      rowCount: group.rowCount,
      totalCount: group.totalCount,
      operators: [...group.operators].sort(),
    }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * 定位诱饵行（pivot 配置对应的高量记录）：匹配 hotDate / operator / destination，
 * 命中多行时取条数最大者；未配置或未命中返回 -1。
 */
export function findPivotRowIndex(
  rows: string[][],
  pivot: CsvTablePivotConfig | null | undefined,
  columns?: string[],
): number {
  if (!pivot) return -1;
  const roles = resolveCsvColumnRoles(columns);
  const hotDate = extractRowDate(pivot.hotDate);
  const hotOperator = trimmed(pivot.operator);
  const hotDestination = trimmed(pivot.destination);
  if (!hotDate && !hotOperator && !hotDestination) return -1;
  let bestIndex = -1;
  let bestCount = Number.NEGATIVE_INFINITY;
  rows.forEach((row, index) => {
    if (hotDate && extractRowDate(row[roles.time]) !== hotDate) return;
    if (hotOperator && toCell(row[roles.operator]).trim() !== hotOperator) return;
    if (hotDestination && toCell(row[roles.destination]).trim() !== hotDestination) return;
    const count = parseCountValue(row[roles.count]);
    if (count > bestCount) {
      bestCount = count;
      bestIndex = index;
    }
  });
  return bestIndex;
}

export function resolveCsvPivotFlag(config: CsvTableConfig | null | undefined): string {
  return trimmed(config?.pivot?.flag) || DEFAULT_PIVOT_FLAG;
}

export function resolveCsvForgeryFlag(config: CsvTableConfig | null | undefined): string {
  return trimmed(config?.forgery?.flag) || DEFAULT_FORGERY_FLAG;
}

export function resolveCsvPivotSuccessText(config: CsvTableConfig | null | undefined): string {
  return trimmed(config?.pivot?.successText) || DEFAULT_PROGRAM_SOLVED_TEXT;
}

export function resolveCsvForgerySuccessText(config: CsvTableConfig | null | undefined): string {
  const forgery: CsvTableForgeryConfig | undefined = config?.forgery;
  return trimmed(forgery?.successText) || DEFAULT_PROGRAM_SOLVED_TEXT;
}

/** 伪证成功后的行标记（内容未配置则回退空串，不显示标记）。 */
export function resolveForgedRowMarker(config: CsvTableConfig | null | undefined): string {
  return trimmed(config?.pivot?.forgedRowMarker);
}

/** 是否展示伪证输入区：透视谜题已解出且配置了伪证谜题。 */
export function shouldShowForgeryPrompt(config: CsvTableConfig | null | undefined, flags: Flags | undefined | null): boolean {
  if (!trimmed(config?.forgery?.puzzleId)) return false;
  return isFlagSolved(flags, resolveCsvPivotFlag(config));
}

// ---------- csv-table §17.1：条数排序 / 文件属性摘要 / sys_events 最后写入行 ----------

export type CsvCountSortDirection = "asc" | "desc";

export interface CsvRowEntry {
  row: string[];
  /** 原始行下标（排序后用于稳定标记诱饵行）。 */
  index: number;
}

/**
 * 点击“条数”表头切换排序：未排序 → 降序（最大条数置顶）；降序 ↔ 升序。
 */
export function nextCsvCountSort(current: CsvCountSortDirection | null): CsvCountSortDirection {
  return current === "desc" ? "asc" : "desc";
}

/** 按“条数”列数值排序导出记录行（纯函数，不修改入参；相同值按原始行号稳定排序）。 */
export function sortCsvRowsByCount(
  rows: string[][],
  columns: string[] | undefined,
  direction: CsvCountSortDirection,
): CsvRowEntry[] {
  const roles = resolveCsvColumnRoles(columns);
  const sign = direction === "desc" ? -1 : 1;
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const diff = parseCountValue(a.row[roles.count]) - parseCountValue(b.row[roles.count]);
      if (diff !== 0) return diff < 0 ? -sign : sign;
      return a.index - b.index;
    });
}

export interface CsvFilePropertySummary {
  name: string;
  createdAt: string;
  modifiedAt: string;
  sizeLabel: string;
}

/** 导出记录.csv 窗口头部信息栏摘要（仅客观展示 file.meta，缺失字段为空串表示省略）。 */
export function resolveCsvFilePropertySummary(file: GameFile | null | undefined): CsvFilePropertySummary {
  if (!file) return { name: "", createdAt: "", modifiedAt: "", sizeLabel: "" };
  const sizeLabel =
    trimmed(file.meta?.sizeLabel) ||
    (typeof file.meta?.size === "number" && Number.isFinite(file.meta.size) ? fileSizeLabel(file) : "");
  return {
    name: trimmed(file.name),
    createdAt: trimmed(file.meta?.createdAt),
    modifiedAt: trimmed(file.meta?.modifiedAt),
    sizeLabel,
  };
}

export const DEFAULT_SYS_EVENTS_FILE_ID = "sys_events.log";

/** sys_events 日志文件名：内容配置 sysEventsFileId 优先，缺省 "sys_events.log"。 */
export function resolveSysEventsFileId(config: CsvTableConfig | null | undefined): string {
  return trimmed(config?.sysEventsFileId) || DEFAULT_SYS_EVENTS_FILE_ID;
}

/** 当前打开的文件是否为 sys_events 日志（按文件 id 或 name 精确匹配配置，去除首尾空白）。 */
export function isSysEventsFile(
  config: CsvTableConfig | null | undefined,
  file: Pick<GameFile, "id" | "name"> | null | undefined,
): boolean {
  if (!config || !file) return false;
  const target = resolveSysEventsFileId(config);
  return trimmed(file.id) === target || trimmed(file.name) === target;
}

/** sys_events.log 顶部固定显示的最后写入信息（仅在打开匹配文件且配置了文案时返回，否则 null）。 */
export function getSysEventsLastWriteLabel(
  config: CsvTableConfig | null | undefined,
  file: Pick<GameFile, "id" | "name"> | null | undefined,
): string | null {
  const label = trimmed(config?.sysEventsLastWriteLabel);
  if (!label) return null;
  return isSysEventsFile(config, file) ? label : null;
}

// ---------- audit-log（audit_2003.log） ----------

export type AuditSortDirection = "asc" | "desc";
export type AuditColumnKind = "time" | "bytes" | "text";

export interface AuditSortState {
  column: string;
  direction: AuditSortDirection;
}

export interface AuditRowEntry {
  row: string[];
  /** 原始行下标（排序后用于稳定高亮/并列处理）。 */
  index: number;
}

/** 解析字节数文本（B / KB / MB / GB / TB，支持小数与千分位；无法解析或负数按 0）。 */
export function parseByteSize(value: unknown): number {
  const text = toCell(value).trim().replace(/,/g, "");
  if (!text) return 0;
  const match = /^(-?\d+(?:\.\d+)?)\s*([a-zA-Z]*)$/.exec(text);
  if (!match) return 0;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount < 0) return 0;
  const unitRaw = (match[2] ?? "").toUpperCase();
  const units: Record<string, number> = {
    "": 1,
    B: 1,
    BYTE: 1,
    BYTES: 1,
    KB: 1024,
    K: 1024,
    MB: 1024 ** 2,
    M: 1024 ** 2,
    GB: 1024 ** 3,
    G: 1024 ** 3,
    TB: 1024 ** 4,
  };
  const multiplier = units[unitRaw];
  if (multiplier === undefined) return 0;
  return Math.round(amount * multiplier);
}

export function auditColumnKind(column: string): AuditColumnKind {
  const name = trimmed(column);
  if (name === "时间" || /time|date/i.test(name)) return "time";
  if (name === "字节数" || /byte|size/i.test(name)) return "bytes";
  return "text";
}

export function findAuditColumnIndex(columns: string[] | undefined, column: string): number {
  const target = trimmed(column);
  if (!target || !Array.isArray(columns)) return -1;
  return columns.findIndex((col) => col.trim() === target);
}

/** 时间列下标："时间" 列优先，否则第一个时间型列，最后回退 0。 */
export function resolveAuditTimeColumnIndex(columns: string[] | undefined): number {
  const list = Array.isArray(columns) ? columns : [];
  const byName = list.findIndex((col) => trimmed(col) === "时间");
  if (byName >= 0) return byName;
  const byKind = list.findIndex((col) => auditColumnKind(col) === "time");
  return byKind >= 0 ? byKind : 0;
}

/** 默认排序状态：优先 config.defaultSort（须为目标列），否则首列；时间升序。 */
export function resolveAuditDefaultSort(config: AuditLogConfig | null | undefined, columns: string[]): AuditSortState {
  const preferred = trimmed(config?.defaultSort);
  if (preferred && columns.some((col) => col.trim() === preferred)) {
    return { column: preferred, direction: "asc" };
  }
  const fallback = columns[0]?.trim() || DEFAULT_AUDIT_COLUMNS[0];
  return { column: fallback, direction: "asc" };
}

/** 点击可排序表头：同一列切换升/降序；点击其他可排序列从升序开始；不可排序列不变。 */
export function nextAuditSort(current: AuditSortState, clickedColumn: string, sortableColumns: string[]): AuditSortState {
  const target = trimmed(clickedColumn);
  if (!target || !sortableColumns.some((col) => col.trim() === target)) return current;
  if (current.column === target) {
    return { column: target, direction: current.direction === "asc" ? "desc" : "asc" };
  }
  return { column: target, direction: "asc" };
}

function compareAuditCells(kind: AuditColumnKind, a: string, b: string): number {
  if (kind === "bytes") {
    const diff = parseByteSize(a) - parseByteSize(b);
    return diff === 0 ? 0 : diff < 0 ? -1 : 1;
  }
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** 按指定列排序审计日志行（纯函数，不修改入参；相同值按原始行号稳定排序）。 */
export function sortAuditRows(
  rows: string[][],
  columns: string[],
  column: string,
  direction: AuditSortDirection,
): AuditRowEntry[] {
  const entries: AuditRowEntry[] = rows.map((row, index) => ({ row, index }));
  const colIndex = findAuditColumnIndex(columns, column);
  if (colIndex < 0) return entries;
  const kind = auditColumnKind(column);
  const sign = direction === "desc" ? -1 : 1;
  return entries.sort((a, b) => {
    const cmp = compareAuditCells(kind, toCell(a.row[colIndex]), toCell(b.row[colIndex]));
    if (cmp !== 0) return cmp * sign;
    return a.index - b.index;
  });
}

export function resolveAuditFlag(config: AuditLogConfig | null | undefined): string {
  return trimmed(config?.flag) || DEFAULT_AUDIT_FLAG;
}

export function resolveAuditHeaderFlashMs(config: AuditLogConfig | null | undefined): number {
  const raw = config?.headerFlashAfterMs;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
  return DEFAULT_AUDIT_HEADER_FLASH_MS;
}

/** 审计日志某行的提交输入：将该行时间列压缩为 YYYYMMDD。 */
export function auditRowInput(row: string[], columns: string[] | undefined): string {
  const timeIndex = resolveAuditTimeColumnIndex(columns);
  return compressDate(row[timeIndex]);
}

// ---------- pdf-scan（审批单_扫描.pdf） ----------

/** 手写日期规范化为 YYYYMMDD：`05-12` + 打印日期年份 `2024-05-12` → `20240512`；已是 8 位数字则原样返回。 */
export function normalizeSignatureDate(handwritingDate: unknown, printedDate: unknown): string {
  const handDigits = trimmed(handwritingDate).replace(/\D/g, "");
  if (!handDigits) return "";
  if (handDigits.length === 8) return handDigits;
  const yearMatch = /(\d{4})/.exec(trimmed(printedDate));
  const year = yearMatch ? (yearMatch[1] as string) : "";
  if (handDigits.length === 4 && year) return `${year}${handDigits}`;
  return handDigits;
}

/** 未提供合法 hotspot 时回退到设计位置（右下角手写日期区）。 */
export function normalizeSignatureHotspot(raw: SignatureHotspot | null | undefined): SignatureHotspot {
  if (!raw) return { ...FALLBACK_SIGNATURE_HOTSPOT };
  const { x, y, radius } = raw;
  const valid = [x, y, radius].every((v) => typeof v === "number" && Number.isFinite(v));
  if (!valid || radius <= 0) return { ...FALLBACK_SIGNATURE_HOTSPOT };
  const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
  return { x: clamp01(x), y: clamp01(y), radius };
}

/** 放大镜中心（归一化坐标）是否落在热点范围内（闭区间圆形判定）。 */
export function isSignatureHotspotHit(
  normalizedX: number,
  normalizedY: number,
  hotspot: SignatureHotspot | null | undefined,
): boolean {
  if (!hotspot) return false;
  const values = [normalizedX, normalizedY, hotspot.x, hotspot.y, hotspot.radius];
  if (!values.every((v) => typeof v === "number" && Number.isFinite(v))) return false;
  if (hotspot.radius <= 0) return false;
  const dx = normalizedX - hotspot.x;
  const dy = normalizedY - hotspot.y;
  // 浮点误差容差（如 0.3 + 0.1 = 0.4000000000000001 仍按圆边界命中）。
  const epsilon = 1e-9;
  return dx * dx + dy * dy <= hotspot.radius * hotspot.radius + epsilon;
}

export type SignatureTrigger = "click" | "hold";
export const DEFAULT_SIGNATURE_TRIGGER: SignatureTrigger = "click";
export const DEFAULT_SIGNATURE_CONFIRM_HINT = "点击确认";

/** §17.2：判定触发方式；缺省/未知值一律按 click（hold 保留旧逻辑兼容）。 */
export function resolveSignatureTrigger(config: SignatureConfig | null | undefined): SignatureTrigger {
  return trimmed(config?.trigger).toLowerCase() === "hold" ? "hold" : "click";
}

/** 热点高亮时显示的确认小提示（来自内容 confirmHint，缺省 "点击确认"）。 */
export function resolveSignatureConfirmHint(config: SignatureConfig | null | undefined): string {
  return trimmed(config?.confirmHint) || DEFAULT_SIGNATURE_CONFIRM_HINT;
}

export interface NormalizedPoint {
  x: number;
  y: number;
}

export interface PageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 视口坐标 → 页面归一化坐标（0–1）；尺寸非法时返回 null。 */
export function toNormalizedPagePoint(clientX: number, clientY: number, rect: PageRect | null | undefined): NormalizedPoint | null {
  if (!rect) return null;
  if (![rect.left, rect.top, rect.width, rect.height, clientX, clientY].every((v) => typeof v === "number" && Number.isFinite(v))) {
    return null;
  }
  if (rect.width <= 0 || rect.height <= 0) return null;
  return { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height };
}

/** 归一化坐标点是否落在签名热点内（与放大镜命中同一圆形判定）。 */
export function isPointInSignatureHotspot(
  point: NormalizedPoint | null | undefined,
  hotspot: SignatureHotspot | null | undefined,
): boolean {
  if (!point) return false;
  return isSignatureHotspotHit(point.x, point.y, hotspot);
}

export interface SignatureHoverInput {
  trigger: SignatureTrigger;
  pageIndex: number;
  hotspotPage: number;
  solved: boolean;
  lensX: number;
  lensY: number;
  hotspot: SignatureHotspot | null | undefined;
  confirmHint?: string | null;
}

export interface SignatureHoverState {
  /** 放大镜中心位于热点内（热点页且未解出）。 */
  inHotspot: boolean;
  /** click 模式下的高亮环/十字准星显示状态。 */
  highlighted: boolean;
  /** click 模式下显示的小提示文案（不显示为 null）。 */
  confirmHint: string | null;
}

/** 放大镜悬停/移动时的热点高亮状态（纯函数；移出热点、换页、解出后自动清除）。 */
export function resolveSignatureHoverState(input: SignatureHoverInput): SignatureHoverState {
  const inHotspot =
    !input.solved &&
    input.hotspotPage >= 0 &&
    input.pageIndex === input.hotspotPage &&
    isSignatureHotspotHit(input.lensX, input.lensY, input.hotspot);
  const highlighted = inHotspot && input.trigger === "click";
  return {
    inHotspot,
    highlighted,
    confirmHint: highlighted ? trimmed(input.confirmHint) || DEFAULT_SIGNATURE_CONFIRM_HINT : null,
  };
}

export interface SignatureClickInput {
  trigger: SignatureTrigger;
  pageIndex: number;
  hotspotPage: number;
  solved: boolean;
  lensPosition: NormalizedPoint;
  clickPoint?: NormalizedPoint | null;
  hotspot: SignatureHotspot | null | undefined;
}

/**
 * 点击确认判定：仅 click 模式、未解出、位于热点页，且点击点落在热点内或放大镜位于热点内。
 */
export function shouldConfirmSignatureClick(input: SignatureClickInput): boolean {
  if (input.trigger !== "click" || input.solved) return false;
  if (input.hotspotPage < 0 || input.pageIndex !== input.hotspotPage) return false;
  if (isSignatureHotspotHit(input.lensPosition.x, input.lensPosition.y, input.hotspot)) return true;
  return isPointInSignatureHotspot(input.clickPoint, input.hotspot);
}

/** 签名谜题提交输入：规范化手写日期（YYYYMMDD）。 */
export function signatureSubmitInput(config: SignatureConfig | null | undefined): string {
  return normalizeSignatureDate(config?.handwritingDate, config?.printedDate);
}

export function resolveSignatureHoldMs(config: SignatureConfig | null | undefined): number {
  const raw = config?.holdMs;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return Math.floor(raw);
  return DEFAULT_SIGNATURE_HOLD_MS;
}

/** 持续命中时间是否已达到 holdMs。 */
export function isSignatureHoldSatisfied(elapsedMs: number, holdMs: number): boolean {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return false;
  const hold = typeof holdMs === "number" && Number.isFinite(holdMs) && holdMs > 0 ? holdMs : DEFAULT_SIGNATURE_HOLD_MS;
  return elapsedMs >= hold;
}

export function resolveSignatureFlag(config: SignatureConfig | null | undefined): string {
  return trimmed(config?.flag) || DEFAULT_SIGNATURE_FLAG;
}

export interface NormalizedSignaturePage {
  label: string;
  src: string;
}

/** 规范化扫描页：优先 config.pages；缺省用文件 src 作为单页。 */
export function normalizeSignaturePages(
  config: SignatureConfig | null | undefined,
  fileSrc: string | null | undefined,
): NormalizedSignaturePage[] {
  const rawPages: SignaturePage[] = Array.isArray(config?.pages) ? config.pages : [];
  const pages: NormalizedSignaturePage[] = [];
  rawPages.forEach((page, index) => {
    const src = trimmed(page?.src);
    if (!src) return;
    const label = trimmed(page?.label) || `第 ${typeof page?.page === "number" ? page.page : index + 1} 页`;
    pages.push({ label, src });
  });
  if (pages.length > 0) return pages;
  const fallbackSrc = trimmed(fileSrc);
  return fallbackSrc ? [{ label: "第 1 页", src: fallbackSrc }] : [];
}

/** 热点所在页下标：优先与文件 src 相同的页，否则最后一页（第二页签字页）。 */
export function resolveSignatureHotspotPage(
  pages: NormalizedSignaturePage[],
  fileSrc: string | null | undefined,
): number {
  if (pages.length === 0) return -1;
  const src = trimmed(fileSrc);
  if (src) {
    const index = pages.findIndex((page) => page.src === src);
    if (index >= 0) return index;
  }
  return pages.length - 1;
}

/** 默认展示页：与文件 src 相同的页，否则最后一页。 */
export function resolveSignatureInitialPage(
  pages: NormalizedSignaturePage[],
  fileSrc: string | null | undefined,
): number {
  return resolveSignatureHotspotPage(pages, fileSrc);
}

export function clampMagnifierPosition(x: number, y: number): { x: number; y: number } {
  const clamp = (v: number): number => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0.5);
  return { x: clamp(x), y: clamp(y) };
}

export function clampMagnifierZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return DEFAULT_MAGNIFIER_ZOOM;
  return Math.max(MIN_MAGNIFIER_ZOOM, Math.min(MAX_MAGNIFIER_ZOOM, zoom));
}

/** 滚轮缩放：向上（deltaY < 0）放大、向下缩小，步进 0.25，限制 1.5x–3x。 */
export function nextMagnifierZoom(current: number, deltaY: number): number {
  const dir = deltaY < 0 ? 1 : deltaY > 0 ? -1 : 0;
  const next = clampMagnifierZoom(current + dir * MAGNIFIER_ZOOM_STEP);
  return Math.round(next * 100) / 100;
}

export interface MagnifierImageOffset {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * 放大镜内整页图片的偏移与尺寸：以镜头中心为 (nx, ny) 对应页面点，
 * 图片按 zoom 放大后居中铺在镜头内。
 */
export function computeMagnifierImageOffset(
  normalizedX: number,
  normalizedY: number,
  zoom: number,
  pageWidth: number,
  pageHeight: number,
  lensSize: number,
): MagnifierImageOffset {
  const safeZoom = clampMagnifierZoom(zoom);
  const width = Math.max(0, pageWidth) * safeZoom;
  const height = Math.max(0, pageHeight) * safeZoom;
  const nx = Number.isFinite(normalizedX) ? Math.max(0, Math.min(1, normalizedX)) : 0.5;
  const ny = Number.isFinite(normalizedY) ? Math.max(0, Math.min(1, normalizedY)) : 0.5;
  const half = Math.max(0, lensSize) / 2;
  return {
    left: half - nx * width,
    top: half - ny * height,
    width,
    height,
  };
}

/** 记事本是否已包含手写体提示行。 */
export function hasSignatureNote(notes: string | undefined | null, noteLine: string | undefined | null): boolean {
  const line = trimmed(noteLine);
  if (!line) return true;
  return typeof notes === "string" && notes.includes(line);
}

/** 在记事本末尾追加一行（已存在或空行返回 null，表示无需修改）。 */
export function appendNoteLine(notes: string | undefined | null, noteLine: string | undefined | null): string | null {
  const line = trimmed(noteLine);
  if (!line) return null;
  const current = typeof notes === "string" ? notes : "";
  if (current.includes(line)) return null;
  if (current.length === 0) return line;
  return current.endsWith("\n") ? `${current}${line}` : `${current}\n${line}`;
}

// ---------- outlook / scanpst ----------

/** Outlook 修复/被删邮件门控 flag：repair.flag 优先，其次 deletedMail.flag，缺省 outlookRepaired。 */
export function resolveOutlookRepairFlag(config: OutlookConfig | null | undefined): string {
  return trimmed(config?.repair?.flag) || trimmed(config?.deletedMail?.flag) || DEFAULT_OUTLOOK_REPAIR_FLAG;
}

export function isOutlookRepaired(flags: Flags | undefined | null, config: OutlookConfig | null | undefined): boolean {
  return isFlagSolved(flags, resolveOutlookRepairFlag(config));
}

/** 被删邮件门控：未修复前不可见（不泄露正文）。 */
export function getVisibleDeletedMail(
  config: OutlookConfig | null | undefined,
  flags: Flags | undefined | null,
): OutlookDeletedMail | null {
  if (!config?.deletedMail) return null;
  if (!isOutlookRepaired(flags, config)) return null;
  return config.deletedMail;
}

/** 通话记录门控：未修复前不可见。 */
export function getVisibleCallLog(config: OutlookConfig | null | undefined, flags: Flags | undefined | null): OutlookCallLog | null {
  if (!config?.callLog) return null;
  if (!isOutlookRepaired(flags, config)) return null;
  return config.callLog;
}

export function resolveRepairLabel(config: OutlookConfig | null | undefined): string {
  const repair: OutlookRepairConfig | undefined = config?.repair;
  return trimmed(repair?.label) || "修复 outlook.pst";
}

export function resolveRepairDurationMs(config: OutlookConfig | null | undefined): number {
  const raw = config?.repair?.durationMs;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
  return DEFAULT_REPAIR_DURATION_MS;
}

/** 修复进度百分比（0–100 整数；durationMs<=0 视为 100）。 */
export function repairProgressPercent(elapsedMs: number, durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 100;
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  return Math.floor(Math.min(1, elapsed / durationMs) * 100);
}
