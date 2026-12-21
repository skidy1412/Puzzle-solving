import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from "react";
import type {
  AuditLogConfig,
  CsvTableConfig,
  CsvTableForgeryConfig,
  CsvTablePivotConfig,
  Flags,
  GameFile,
  OutlookConfig,
  SignatureConfig,
} from "../api/types";
import { FilePropertiesDialog } from "../components/FilePropertiesDialog";
import { DEFAULT_PROGRAM_SOLVED_TEXT, isFlagSolved, programWrongText } from "../lib/chapter3";
import {
  DEFAULT_AUDIT_COLUMNS,
  DEFAULT_CSV_COLUMNS,
  DEFAULT_MAGNIFIER_POSITION,
  DEFAULT_MAGNIFIER_ZOOM,
  DEFAULT_SIGNATURE_NOTE_DELAY_MS,
  appendNoteLine,
  auditRowInput,
  clampMagnifierPosition,
  computeMagnifierImageOffset,
  findPivotRowIndex,
  getVisibleCallLog,
  getVisibleDeletedMail,
  hasSignatureNote,
  isOutlookRepaired,
  isSignatureHoldSatisfied,
  nextAuditSort,
  nextMagnifierZoom,
  normalizeSignatureDate,
  normalizeSignatureHotspot,
  normalizeSignaturePages,
  normalizeTableColumns,
  normalizeTableRows,
  repairProgressPercent,
  resolveAuditDefaultSort,
  resolveAuditFlag,
  resolveAuditHeaderFlashMs,
  resolveCsvForgeryFlag,
  resolveCsvForgerySuccessText,
  resolveCsvColumnRoles,
  resolveCsvFilePropertySummary,
  resolveCsvPivotFlag,
  resolveCsvPivotSuccessText,
  resolveForgedRowMarker,
  resolveOutlookRepairFlag,
  resolveRepairDurationMs,
  resolveRepairLabel,
  resolveSignatureFlag,
  resolveSignatureHoldMs,
  resolveSignatureConfirmHint,
  resolveSignatureHotspotPage,
  resolveSignatureHoverState,
  resolveSignatureInitialPage,
  resolveSignatureTrigger,
  shouldConfirmSignatureClick,
  shouldShowForgeryPrompt,
  sortAuditRows,
  sortCsvRowsByCount,
  summarizeByDate,
  summarizeByDestination,
  toNormalizedPagePoint,
  nextCsvCountSort,
  type AuditRowEntry,
  type AuditSortState,
  type CsvCountSortDirection,
  type CsvRowEntry,
  type DestinationSummaryRow,
  type DateSummaryRow,
  type NormalizedPoint,
} from "../lib/chapter3Media";
import { getStateEpoch, useGameStore } from "../state/gameStore";

const EMPTY_FLAGS: Flags = {};
const EMPTY_PIVOT: CsvTablePivotConfig = {};
const EMPTY_FORGERY: CsvTableForgeryConfig = {};
const NETWORK_ERROR_TEXT = "无法连接服务器，请稍后重试";
const MAGNIFIER_LENS_SIZE = 132;

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function useFlags(): Flags {
  return useGameStore((s) => s.state?.chapters[s.chapterId]?.flags ?? EMPTY_FLAGS);
}

function useMountedRef(): MutableRefObject<boolean> {
  const ref = useRef(true);
  useEffect(() => {
    ref.current = true;
    return () => {
      ref.current = false;
    };
  }, []);
  return ref;
}

/** 等待校验返回后是否已过期（切章/重置/卸载）：过期则静默丢弃结果。 */
function isStaleResponse(mounted: boolean, startChapterId: string, startEpoch: number): boolean {
  return !mounted || useGameStore.getState().chapterId !== startChapterId || getStateEpoch() !== startEpoch;
}

// ---------- 导出记录.csv（csv-table：pz3-pivot 诱饵 + pz3-forgery 伪证） ----------

type CsvView = "all" | "destination" | "date";

function CsvTableApp({ config, file }: { config: CsvTableConfig; file?: GameFile | null }): ReactElement {
  const flags = useFlags();
  const validate = useGameStore((s) => s.validate);
  const setFlag = useGameStore((s) => s.setFlag);
  const mountedRef = useMountedRef();

  const [view, setView] = useState<CsvView>("all");
  const [countSort, setCountSort] = useState<CsvCountSortDirection | null>(null);
  const [showProperties, setShowProperties] = useState(false);
  const [pivotInput, setPivotInput] = useState("");
  const [pivotBusy, setPivotBusy] = useState(false);
  const [pivotError, setPivotError] = useState<string | null>(null);
  const [forgeryInput, setForgeryInput] = useState("");
  const [forgeryBusy, setForgeryBusy] = useState(false);
  const [forgeryError, setForgeryError] = useState<string | null>(null);

  const columns = useMemo(() => {
    const list = normalizeTableColumns(config.columns);
    return list.length > 0 ? list : [...DEFAULT_CSV_COLUMNS];
  }, [config.columns]);
  const rows = useMemo(() => normalizeTableRows(config.rows), [config.rows]);
  const countColumnIndex = useMemo(() => resolveCsvColumnRoles(columns).count, [columns]);
  const pivot = config.pivot ?? EMPTY_PIVOT;
  const forgery = config.forgery ?? EMPTY_FORGERY;
  const propertySummary = useMemo(() => resolveCsvFilePropertySummary(file), [file]);

  const destinationSummary = useMemo<DestinationSummaryRow[]>(
    () => summarizeByDestination(rows, columns),
    [rows, columns],
  );
  const dateSummary = useMemo<DateSummaryRow[]>(() => summarizeByDate(rows, columns), [rows, columns]);
  const pivotRowIndex = useMemo(() => findPivotRowIndex(rows, pivot, columns), [rows, pivot, columns]);
  const allEntries = useMemo<CsvRowEntry[]>(() => {
    if (countSort !== null) return sortCsvRowsByCount(rows, columns, countSort);
    return rows.map((row, index) => ({ row, index }));
  }, [rows, columns, countSort]);

  const pivotFlag = resolveCsvPivotFlag(config);
  const forgeryFlag = resolveCsvForgeryFlag(config);
  const pivotSolved = isFlagSolved(flags, pivotFlag);
  const forgerySolved = isFlagSolved(flags, forgeryFlag);
  const pivotSuccessText = resolveCsvPivotSuccessText(config);
  const forgerySuccessText = resolveCsvForgerySuccessText(config);
  const forgedRowMarker = resolveForgedRowMarker(config);
  const showForgery = shouldShowForgeryPrompt(config, flags);

  const handlePivotSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (pivotBusy || pivotSolved) return;
    const value = pivotInput;
    if (value.trim().length === 0) return;
    const puzzleId = trimmed(pivot.puzzleId);
    if (!puzzleId) return;
    const startChapterId = useGameStore.getState().chapterId;
    const startEpoch = getStateEpoch();
    setPivotBusy(true);
    setPivotError(null);
    const result = await validate(puzzleId, value);
    if (isStaleResponse(mountedRef.current, startChapterId, startEpoch)) return;
    setPivotBusy(false);
    if (result.ok) {
      setPivotInput("");
      // 诱饵设计：只写 flag 并显示 successText，不输出任何矛盾提示/警告。
      setFlag(pivotFlag, true, { immediate: true });
      return;
    }
    if (result.error) {
      setPivotError(NETWORK_ERROR_TEXT);
      return;
    }
    setPivotError(programWrongText(pivot.wrongText));
  };

  const handleForgerySubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (forgeryBusy || forgerySolved) return;
    const value = forgeryInput;
    if (value.trim().length === 0) return;
    const puzzleId = trimmed(forgery.puzzleId);
    if (!puzzleId) return;
    const startChapterId = useGameStore.getState().chapterId;
    const startEpoch = getStateEpoch();
    setForgeryBusy(true);
    setForgeryError(null);
    const result = await validate(puzzleId, value);
    if (isStaleResponse(mountedRef.current, startChapterId, startEpoch)) return;
    setForgeryBusy(false);
    if (result.ok) {
      setForgeryInput("");
      setView("all");
      setFlag(forgeryFlag, true, { immediate: true });
      return;
    }
    if (result.error) {
      setForgeryError(NETWORK_ERROR_TEXT);
      return;
    }
    setForgeryError(programWrongText(forgery.wrongText));
  };

  const renderAllTable = (): ReactElement => {
    if (rows.length === 0) return <div className="xp-app-empty">（无记录）</div>;
    return (
      <table className="xp-csv-table">
        <thead>
          <tr>
            {columns.map((col, index) => {
              const isCountColumn = index === countColumnIndex;
              const activeSort = isCountColumn && countSort !== null;
              return (
                <th
                  key={`${col}-${index}`}
                  scope="col"
                  className={isCountColumn ? "is-num" : undefined}
                  aria-sort={activeSort ? (countSort === "asc" ? "ascending" : "descending") : undefined}
                >
                  {isCountColumn ? (
                    <button
                      type="button"
                      className="xp-csv-sortbtn"
                      onClick={() => setCountSort((current) => nextCsvCountSort(current))}
                      aria-label={`按${col}排序`}
                    >
                      {col}
                      {activeSort && (
                        <span className="xp-csv-sort-arrow" aria-hidden="true">
                          {countSort === "asc" ? " ▲" : " ▼"}
                        </span>
                      )}
                    </button>
                  ) : (
                    col
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {allEntries.map((entry) => {
            const marked = forgerySolved && entry.index === pivotRowIndex && forgedRowMarker.length > 0;
            return (
              <tr key={entry.index} className={marked ? "is-forged" : undefined}>
                {columns.map((_, colIndex) => (
                  <td key={colIndex} className={colIndex === countColumnIndex ? "is-num" : undefined}>
                    {entry.row[colIndex] ?? ""}
                    {marked && colIndex === countColumnIndex && (
                      <span className="xp-csv-forged-marker" role="note">
                        {" "}
                        {forgedRowMarker}
                      </span>
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  };

  const renderDestinationTable = (): ReactElement => {
    if (destinationSummary.length === 0) return <div className="xp-app-empty">（无记录）</div>;
    return (
      <table className="xp-csv-table">
        <thead>
          <tr>
            <th scope="col">目的地</th>
            <th scope="col">记录数</th>
            <th scope="col">总条数</th>
            <th scope="col">操作人</th>
          </tr>
        </thead>
        <tbody>
          {destinationSummary.map((item) => (
            <tr key={item.destination}>
              <td>{item.destination}</td>
              <td className="is-num">{item.rowCount}</td>
              <td className="is-num">{item.totalCount}</td>
              <td>{item.operators.join("、")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const renderDateTable = (): ReactElement => {
    if (dateSummary.length === 0) return <div className="xp-app-empty">（无记录）</div>;
    return (
      <table className="xp-csv-table">
        <thead>
          <tr>
            <th scope="col">日期</th>
            <th scope="col">记录数</th>
            <th scope="col">总条数</th>
            <th scope="col">操作人</th>
          </tr>
        </thead>
        <tbody>
          {dateSummary.map((item) => (
            <tr key={item.date}>
              <td>{item.date}</td>
              <td className="is-num">{item.rowCount}</td>
              <td className="is-num">{item.totalCount}</td>
              <td>{item.operators.join("、")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  return (
    <div className="xp-program xp-csv">
      {file && (
        <div className="xp-csv-infobar" aria-label="文件信息">
          <span className="xp-csv-infobar-name">{propertySummary.name}</span>
          {propertySummary.createdAt && (
            <span className="xp-csv-infobar-item">
              创建时间：<span className="xp-csv-infobar-val">{propertySummary.createdAt}</span>
            </span>
          )}
          {propertySummary.modifiedAt && (
            <span className="xp-csv-infobar-item">
              修改时间：<span className="xp-csv-infobar-val">{propertySummary.modifiedAt}</span>
            </span>
          )}
          {propertySummary.sizeLabel && (
            <span className="xp-csv-infobar-item">
              大小：<span className="xp-csv-infobar-val">{propertySummary.sizeLabel}</span>
            </span>
          )}
          <button
            type="button"
            className="xp-btn xp-btn-small xp-csv-propsbtn"
            onClick={() => setShowProperties(true)}
          >
            属性
          </button>
        </div>
      )}
      {showProperties && file && <FilePropertiesDialog file={file} onClose={() => setShowProperties(false)} />}
      <div className="xp-csv-topbar">
        <div className="xp-csv-views" role="tablist" aria-label="表格视图">
          <button
            type="button"
            role="tab"
            aria-selected={view === "all"}
            className={`xp-btn xp-csv-viewbtn ${view === "all" ? "is-active" : ""}`}
            onClick={() => setView("all")}
          >
            原始数据
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "destination"}
            className={`xp-btn xp-csv-viewbtn ${view === "destination" ? "is-active" : ""}`}
            onClick={() => setView("destination")}
          >
            按目的地汇总
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "date"}
            className={`xp-btn xp-csv-viewbtn ${view === "date" ? "is-active" : ""}`}
            onClick={() => setView("date")}
          >
            按日期汇总
          </button>
        </div>
        <span className="xp-csv-rowcount">
          {view === "all" ? `显示 ${rows.length} 行` : view === "destination" ? `${destinationSummary.length} 个目的地` : `${dateSummary.length} 天`}
        </span>
      </div>
      <div className="xp-csv-forms">
        <form className="xp-program-form xp-csv-form" onSubmit={(event) => void handlePivotSubmit(event)}>
          <label className="xp-program-prompt" htmlFor="xp-csv-pivot-input">
            {pivot.prompt ?? ""}
          </label>
          {pivotSolved ? (
            <div className="xp-program-solved" role="status">
              {pivotSuccessText}
            </div>
          ) : (
            <div className="xp-program-inputrow">
              <input
                id="xp-csv-pivot-input"
                className="xp-input xp-program-input"
                type="text"
                value={pivotInput}
                onChange={(event) => {
                  setPivotInput(event.target.value);
                  if (pivotError) setPivotError(null);
                }}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={pivotBusy}
                aria-label={pivot.prompt ?? "输入"}
              />
              <button type="submit" className="xp-btn xp-btn-primary" disabled={pivotBusy || pivotInput.trim().length === 0}>
                {pivotBusy ? "…" : "确定"}
              </button>
            </div>
          )}
          {pivotError && (
            <div className="xp-program-error" role="alert">
              {pivotError}
            </div>
          )}
        </form>
        {showForgery && (
          <form className="xp-program-form xp-csv-form xp-csv-forgery" onSubmit={(event) => void handleForgerySubmit(event)}>
            <label className="xp-program-prompt" htmlFor="xp-csv-forgery-input">
              {forgery.prompt ?? ""}
            </label>
            {forgerySolved ? (
              <div className="xp-program-solved" role="status">
                {forgerySuccessText}
              </div>
            ) : (
              <div className="xp-program-inputrow">
                <input
                  id="xp-csv-forgery-input"
                  className="xp-input xp-program-input"
                  type="text"
                  value={forgeryInput}
                  onChange={(event) => {
                    setForgeryInput(event.target.value);
                    if (forgeryError) setForgeryError(null);
                  }}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  disabled={forgeryBusy}
                  aria-label={forgery.prompt ?? "输入"}
                />
                <button
                  type="submit"
                  className="xp-btn xp-btn-primary"
                  disabled={forgeryBusy || forgeryInput.trim().length === 0}
                >
                  {forgeryBusy ? "…" : "确定"}
                </button>
              </div>
            )}
            {forgeryError && (
              <div className="xp-program-error" role="alert">
                {forgeryError}
              </div>
            )}
          </form>
        )}
      </div>
      <div className="xp-csv-tablewrap" role="region" aria-label="导出记录表">
        {view === "all" ? renderAllTable() : view === "destination" ? renderDestinationTable() : renderDateTable()}
      </div>
    </div>
  );
}

// ---------- audit_2003.log（audit-log：排序点选 pz3-receipt） ----------

function AuditLogApp({ config }: { config: AuditLogConfig }): ReactElement {
  const flags = useFlags();
  const validate = useGameStore((s) => s.validate);
  const setFlag = useGameStore((s) => s.setFlag);
  const mountedRef = useMountedRef();

  const columns = useMemo(() => {
    const list = normalizeTableColumns(config.columns);
    return list.length > 0 ? list : [...DEFAULT_AUDIT_COLUMNS];
  }, [config.columns]);
  const rows = useMemo(() => normalizeTableRows(config.rows), [config.rows]);
  const sortableColumns = useMemo(() => {
    if (!Array.isArray(config.sortable)) return [];
    return config.sortable.filter((col): col is string => typeof col === "string" && col.trim().length > 0).map((col) => col.trim());
  }, [config.sortable]);

  const [sort, setSort] = useState<AuditSortState>(() => resolveAuditDefaultSort(config, columns));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [solvedRowIndex, setSolvedRowIndex] = useState<number | null>(null);
  const [flashHeader, setFlashHeader] = useState(false);

  const flag = resolveAuditFlag(config);
  const solved = isFlagSolved(flags, flag);
  const successText = trimmed(config.successText) || DEFAULT_PROGRAM_SOLVED_TEXT;
  const headerFlashMs = resolveAuditHeaderFlashMs(config);

  const sortedEntries = useMemo<AuditRowEntry[]>(
    () => sortAuditRows(rows, columns, sort.column, sort.direction),
    [rows, columns, sort],
  );

  // 卡住提示：窗口打开后经过 headerFlashAfterMs 仍未解出 → 可排序列表头轻微闪烁一次；解出/卸载时清理计时器。
  useEffect(() => {
    if (solved) return;
    const timer = setTimeout(() => {
      if (mountedRef.current) setFlashHeader(true);
    }, headerFlashMs);
    return () => clearTimeout(timer);
  }, [solved, headerFlashMs, mountedRef]);

  const handleRowClick = async (entry: AuditRowEntry): Promise<void> => {
    if (busy || solved) return;
    const puzzleId = trimmed(config.puzzleId);
    const input = auditRowInput(entry.row, columns);
    if (!puzzleId || !input) return;
    const startChapterId = useGameStore.getState().chapterId;
    const startEpoch = getStateEpoch();
    setBusy(true);
    setError(null);
    const result = await validate(puzzleId, input);
    if (isStaleResponse(mountedRef.current, startChapterId, startEpoch)) return;
    setBusy(false);
    if (result.ok) {
      setSolvedRowIndex(entry.index);
      setFlag(flag, true, { immediate: true });
      return;
    }
    if (result.error) {
      setError(NETWORK_ERROR_TEXT);
      return;
    }
    setError(programWrongText(config.wrongText));
  };

  return (
    <div className="xp-program xp-audit">
      <div className="xp-audit-tablewrap" role="region" aria-label="审计日志">
        {rows.length === 0 ? (
          <div className="xp-app-empty">（无记录）</div>
        ) : (
          <table className="xp-csv-table xp-audit-table">
            <thead>
              <tr>
                {columns.map((col, colIndex) => {
                  const isSortable = sortableColumns.includes(col);
                  const isActiveSort = sort.column === col;
                  const ariaSort = isActiveSort ? (sort.direction === "asc" ? "ascending" : "descending") : undefined;
                  return (
                    <th
                      key={`${col}-${colIndex}`}
                      scope="col"
                      className={`${isSortable ? "is-sortable" : ""} ${flashHeader && isSortable ? "is-flash" : ""}`}
                      aria-sort={ariaSort}
                      onAnimationEnd={() => {
                        if (flashHeader) setFlashHeader(false);
                      }}
                    >
                      {isSortable ? (
                        <button
                          type="button"
                          className="xp-audit-sortbtn"
                          onClick={() => setSort((current) => nextAuditSort(current, col, sortableColumns))}
                        >
                          {col}
                          {isActiveSort && (
                            <span className="xp-audit-sort-arrow" aria-hidden="true">
                              {sort.direction === "asc" ? " ▲" : " ▼"}
                            </span>
                          )}
                        </button>
                      ) : (
                        col
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {sortedEntries.map((entry) => {
                const isFound = solved && solvedRowIndex === entry.index;
                return (
                  <tr
                    key={entry.index}
                    className={`${solved ? "" : "is-clickable"} ${isFound ? "is-found" : ""}`}
                    onClick={() => void handleRowClick(entry)}
                  >
                    {columns.map((_, colIndex) => (
                      <td key={colIndex} className={colIndex === columns.length - 1 ? "is-num" : undefined}>
                        {entry.row[colIndex] ?? ""}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <div className="xp-audit-footer">
        {solved && (
          <div className="xp-program-solved" role="status">
            {successText}
          </div>
        )}
        {error && !solved && (
          <div className="xp-program-error" role="alert">
            {error}
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- 审批单_扫描.pdf（pdf-scan：放大镜找手写日期 pz3-signature） ----------

function PdfScanApp({ config, file }: { config: SignatureConfig; file: GameFile | null }): ReactElement {
  const flags = useFlags();
  const validate = useGameStore((s) => s.validate);
  const setFlag = useGameStore((s) => s.setFlag);
  const mountedRef = useMountedRef();

  const pages = useMemo(() => normalizeSignaturePages(config, file?.src), [config, file?.src]);
  const hotspot = useMemo(() => normalizeSignatureHotspot(config.hotspot), [config.hotspot]);
  const hotspotPage = useMemo(() => resolveSignatureHotspotPage(pages, file?.src), [pages, file?.src]);
  const trigger = resolveSignatureTrigger(config);
  const confirmHint = resolveSignatureConfirmHint(config);

  const [pageIndex, setPageIndex] = useState<number>(() => resolveSignatureInitialPage(pages, file?.src));
  const [lensPos, setLensPos] = useState<{ x: number; y: number }>({ ...DEFAULT_MAGNIFIER_POSITION });
  const [zoom, setZoom] = useState(DEFAULT_MAGNIFIER_ZOOM);
  const [pageSize, setPageSize] = useState({ width: 0, height: 0 });
  const [dragging, setDragging] = useState(false);
  const [attempting, setAttempting] = useState(false);
  const [holdBlocked, setHoldBlocked] = useState(false);
  const [networkError, setNetworkError] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const confirmBusyRef = useRef(false);

  const currentPage = pages[pageIndex] ?? pages[0] ?? null;
  const signatureFlag = resolveSignatureFlag(config);
  const solved = isFlagSolved(flags, signatureFlag);
  const holdMs = resolveSignatureHoldMs(config);
  const onHotspotPage = hotspotPage >= 0 && pageIndex === hotspotPage;
  const hover = resolveSignatureHoverState({
    trigger,
    pageIndex,
    hotspotPage,
    solved,
    lensX: lensPos.x,
    lensY: lensPos.y,
    hotspot,
    confirmHint,
  });
  const hit = hover.inHotspot;

  const measurePage = useCallback((): void => {
    const el = pageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setPageSize((prev) =>
      Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5
        ? prev
        : { width: rect.width, height: rect.height },
    );
  }, []);

  // 页面尺寸测量（镜头内放大图依赖当前显示尺寸）；页面切换/窗口尺寸变化时重测。
  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    measurePage();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(measurePage);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", measurePage);
    return () => window.removeEventListener("resize", measurePage);
  }, [measurePage, pageIndex, currentPage?.src]);

  // 滚轮缩放镜头倍率（1.5x–3x）；非被动监听以阻止页面滚动。
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      setZoom((current) => nextMagnifierZoom(current, event.deltaY));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // 卸载时清理拖动监听。
  useEffect(
    () => () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    },
    [],
  );

  // 离开热点后解除失败锁定，允许再次停留触发（仅 hold 模式使用）。
  useEffect(() => {
    if (!hit) setHoldBlocked(false);
  }, [hit]);

  // hold 模式兼容（旧内容 trigger 为 "hold" 时）：持续停在热点 holdMs 后自动提交；click 模式不启用。
  useEffect(() => {
    if (trigger !== "hold") return;
    if (!hit || solved || attempting || holdBlocked) return;
    const puzzleId = trimmed(config.puzzleId);
    const input = normalizeSignatureDate(config.handwritingDate, config.printedDate);
    if (!puzzleId || !input) return;
    const startedAt = Date.now();
    let cancelled = false;
    const timer = setTimeout(() => {
      if (cancelled || !mountedRef.current) return;
      if (!isSignatureHoldSatisfied(Date.now() - startedAt, holdMs)) return;
      const startChapterId = useGameStore.getState().chapterId;
      const startEpoch = getStateEpoch();
      setAttempting(true);
      void (async () => {
        const result = await validate(puzzleId, input);
        if (isStaleResponse(mountedRef.current, startChapterId, startEpoch)) return;
        setAttempting(false);
        if (result.ok) {
          setFlag(signatureFlag, true, { immediate: true });
        } else {
          // 理论上不会失败；不弹错误、不重复自动触发，离开热点后重新停留可再试。
          setHoldBlocked(true);
        }
      })();
    }, holdMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    trigger,
    hit,
    solved,
    attempting,
    holdBlocked,
    holdMs,
    config.puzzleId,
    config.handwritingDate,
    config.printedDate,
    signatureFlag,
    validate,
    setFlag,
    mountedRef,
  ]);

  // 极隐蔽辅助：窗口打开一段时间仍未解出 → 记事本末尾追加 noteLine（一次；已存在不重复）。
  useEffect(() => {
    if (solved) return;
    const noteLine = trimmed(config.noteLine);
    if (!noteLine) return;
    const readNotes = (): string => {
      const game = useGameStore.getState();
      return game.state?.chapters[game.chapterId]?.notes ?? "";
    };
    if (hasSignatureNote(readNotes(), noteLine)) return;
    const timer = setTimeout(() => {
      if (!mountedRef.current) return;
      const game = useGameStore.getState();
      const chapter = game.state?.chapters[game.chapterId];
      const next = appendNoteLine(chapter?.notes, noteLine);
      if (!chapter || next === null) return;
      game.setNotes(next);
      void game.saveNow();
    }, DEFAULT_SIGNATURE_NOTE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [solved, config.noteLine, mountedRef]);

  /** click 模式：热点高亮状态下点击 → 立即以规范化手写日期校验。失败静默可再点；网络错误提示不判错。 */
  const confirmClick = async (clickPoint: NormalizedPoint | null): Promise<void> => {
    if (trigger !== "click" || solved || confirmBusyRef.current) return;
    const accepted = shouldConfirmSignatureClick({
      trigger,
      pageIndex,
      hotspotPage,
      solved,
      lensPosition: lensPos,
      clickPoint,
      hotspot,
    });
    if (!accepted) return;
    const puzzleId = trimmed(config.puzzleId);
    const input = normalizeSignatureDate(config.handwritingDate, config.printedDate);
    if (!puzzleId || !input) return;
    confirmBusyRef.current = true;
    setNetworkError(null);
    const startChapterId = useGameStore.getState().chapterId;
    const startEpoch = getStateEpoch();
    const result = await validate(puzzleId, input);
    if (isStaleResponse(mountedRef.current, startChapterId, startEpoch)) {
      confirmBusyRef.current = false;
      return;
    }
    if (result.ok) {
      // 成功后保持禁用（flag 重渲染前也不重复提交）。
      confirmBusyRef.current = true;
      setFlag(signatureFlag, true, { immediate: true });
      return;
    }
    confirmBusyRef.current = false;
    if (result.error) {
      setNetworkError(NETWORK_ERROR_TEXT);
      return;
    }
    // 校验失败：静默，不提示对错，可再次点击。
  };

  const handlePageClick = (event: ReactMouseEvent<HTMLDivElement>): void => {
    if (trigger !== "click" || solved) return;
    const pageEl = pageRef.current;
    if (!pageEl) return;
    const rect = pageEl.getBoundingClientRect();
    const clickPoint = toNormalizedPagePoint(event.clientX, event.clientY, rect);
    void confirmClick(clickPoint);
  };

  const handleLensPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const pageEl = pageRef.current;
    if (!pageEl) return;
    dragCleanupRef.current?.();
    const rect = pageEl.getBoundingClientRect();
    const startX = event.clientX;
    const startY = event.clientY;
    const originX = lensPos.x;
    const originY = lensPos.y;
    const pointerId = event.pointerId;
    let moved = false;
    setDragging(true);
    const onMove = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointerId) return;
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 4) moved = true;
      const nx = originX + (ev.clientX - startX) / Math.max(1, rect.width);
      const ny = originY + (ev.clientY - startY) / Math.max(1, rect.height);
      setLensPos(clampMagnifierPosition(nx, ny));
      // 触屏拖动放大镜时不滚动页面（配合 CSS touch-action: none）。
      if (ev.cancelable) ev.preventDefault();
    };
    const cleanup = (): void => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      dragCleanupRef.current = null;
      setDragging(false);
    };
    const onPointerUp = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointerId) return;
      const wasClick = !moved;
      cleanup();
      // 点击放大镜（未拖动）：放大镜位于热点内时立即确认。
      if (wasClick) void confirmClick(toNormalizedPagePoint(ev.clientX, ev.clientY, rect));
    };
    const onPointerCancel = (ev: PointerEvent): void => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
    };
    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", onMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
  };

  if (!currentPage) {
    return <div className="xp-program xp-pdfscan xp-app-empty">（无法显示扫描件）</div>;
  }

  const lensVisible = pageSize.width > 0 && pageSize.height > 0;
  const lensLeft = lensPos.x * pageSize.width - MAGNIFIER_LENS_SIZE / 2;
  const lensTop = lensPos.y * pageSize.height - MAGNIFIER_LENS_SIZE / 2;
  const lensImg = computeMagnifierImageOffset(
    lensPos.x,
    lensPos.y,
    zoom,
    pageSize.width,
    pageSize.height,
    MAGNIFIER_LENS_SIZE,
  );

  return (
    <div className="xp-program xp-pdfscan">
      <div className="xp-pdf-toolbar">
        <div className="xp-pdf-pages" role="tablist" aria-label="扫描页">
          {pages.map((page, index) => (
            <button
              key={`${page.src}-${index}`}
              type="button"
              role="tab"
              aria-selected={index === pageIndex}
              className={`xp-btn xp-btn-small xp-pdf-pagebtn ${index === pageIndex ? "is-active" : ""}`}
              onClick={() => {
                if (index !== pageIndex) {
                  // 换页即清除热点高亮（放大镜复位，避免跨页残留高亮）。
                  setPageIndex(index);
                  setLensPos({ ...DEFAULT_MAGNIFIER_POSITION });
                }
                setNetworkError(null);
              }}
            >
              {page.label}
            </button>
          ))}
        </div>
        <span className="xp-pdf-zoom" aria-label="放大镜倍率">
          {`×${Number(zoom.toFixed(2))}`}
        </span>
      </div>
      <div className="xp-pdf-stage" ref={stageRef}>
        <div className="xp-pdf-page" ref={pageRef} onClick={handlePageClick}>
          <img
            key={currentPage.src}
            className="xp-pdf-page-img"
            src={currentPage.src}
            alt={currentPage.label}
            draggable={false}
            onLoad={measurePage}
          />
          {solved && onHotspotPage && (
            <span
              className="xp-pdf-found-ring"
              aria-hidden="true"
              style={{
                left: `${(hotspot.x - hotspot.radius) * 100}%`,
                top: `${(hotspot.y - hotspot.radius) * 100}%`,
                width: `${hotspot.radius * 2 * 100}%`,
                height: `${hotspot.radius * 2 * 100}%`,
              }}
            />
          )}
          {hover.highlighted && (
            <span
              className="xp-pdf-hotspot-highlight"
              aria-hidden="true"
              style={{
                left: `${(hotspot.x - hotspot.radius) * 100}%`,
                top: `${(hotspot.y - hotspot.radius) * 100}%`,
                width: `${hotspot.radius * 2 * 100}%`,
                height: `${hotspot.radius * 2 * 100}%`,
              }}
            />
          )}
          {hover.confirmHint && (
            <span
              className="xp-pdf-confirm-hint"
              role="status"
              style={{
                left: `${hotspot.x * 100}%`,
                top: `${(hotspot.y - hotspot.radius) * 100}%`,
              }}
            >
              {hover.confirmHint}
            </span>
          )}
          {lensVisible && (
            <div
              className={`xp-pdf-lens ${dragging ? "is-dragging" : ""} ${hover.highlighted ? "is-hit" : ""}`}
              role="img"
              aria-label="放大镜"
              style={{
                left: lensLeft,
                top: lensTop,
                width: MAGNIFIER_LENS_SIZE,
                height: MAGNIFIER_LENS_SIZE,
              }}
              onPointerDown={handleLensPointerDown}
              onClick={(event) => event.stopPropagation()}
            >
              <img
                className="xp-pdf-lens-img"
                src={currentPage.src}
                alt=""
                draggable={false}
                style={{ left: lensImg.left, top: lensImg.top, width: lensImg.width, height: lensImg.height }}
              />
            </div>
          )}
        </div>
      </div>
      {networkError && !solved && (
        <div className="xp-program-error xp-pdf-network-error" role="alert">
          {networkError}
        </div>
      )}
      {solved && (
        <div className="xp-program-solved xp-pdf-solved" role="status">
          {DEFAULT_PROGRAM_SOLVED_TEXT}
        </div>
      )}
    </div>
  );
}

// ---------- Outlook Express（outlook） ----------

function OutlookApp({ config }: { config: OutlookConfig }): ReactElement {
  const flags = useFlags();
  const inbox = useMemo(
    () => (Array.isArray(config.inbox) ? config.inbox.filter((mail) => mail && typeof mail === "object") : []),
    [config.inbox],
  );
  const repaired = isOutlookRepaired(flags, config);
  const deletedMail = getVisibleDeletedMail(config, flags);
  const callLog = getVisibleCallLog(config, flags);

  const [selected, setSelected] = useState<string | null>(null);
  const [readKeys, setReadKeys] = useState<Record<string, boolean>>({});

  const openInbox = (key: string): void => {
    setSelected(key);
    setReadKeys((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const selectedInboxIndex = selected && selected.startsWith("inbox:") ? Number(selected.slice("inbox:".length)) : -1;
  const selectedInbox = selectedInboxIndex >= 0 ? inbox[selectedInboxIndex] : undefined;

  return (
    <div className="xp-program xp-outlook">
      <div className="xp-outlook-body">
        <div className="xp-outlook-list" role="list" aria-label="邮件列表">
          <div className="xp-outlook-section">收件箱</div>
          {inbox.length === 0 ? (
            <div className="xp-outlook-list-empty">收件箱是空的。</div>
          ) : (
            inbox.map((mail, index) => {
              const key = `inbox:${index}`;
              const unread = mail.unread === true && !readKeys[key];
              return (
                <button
                  key={key}
                  type="button"
                  className={`xp-outlook-item ${selected === key ? "is-selected" : ""} ${unread ? "is-unread" : ""}`}
                  onClick={() => openInbox(key)}
                >
                  <span className="xp-outlook-item-dot" aria-hidden="true">
                    {unread ? "●" : ""}
                  </span>
                  <span className="xp-outlook-item-main">
                    <span className="xp-outlook-item-top">
                      <span className="xp-outlook-item-from">{mail.from}</span>
                      <span className="xp-outlook-item-time">{mail.time}</span>
                    </span>
                    <span className="xp-outlook-item-subject">{mail.subject}</span>
                  </span>
                </button>
              );
            })
          )}
          {repaired && (deletedMail || callLog) && (
            <>
              <div className="xp-outlook-section">已删除邮件</div>
              {deletedMail && (
                <button
                  type="button"
                  className={`xp-outlook-item ${selected === "deleted" ? "is-selected" : ""}`}
                  onClick={() => setSelected("deleted")}
                >
                  <span className="xp-outlook-item-dot" aria-hidden="true">
                    {selected === "deleted" ? "" : "●"}
                  </span>
                  <span className="xp-outlook-item-main">
                    <span className="xp-outlook-item-top">
                      <span className="xp-outlook-item-from">{deletedMail.from}</span>
                      <span className="xp-outlook-item-time">{deletedMail.time}</span>
                    </span>
                    <span className="xp-outlook-item-subject">{deletedMail.subject}</span>
                  </span>
                </button>
              )}
              {callLog && (
                <button
                  type="button"
                  className={`xp-outlook-item ${selected === "calllog" ? "is-selected" : ""}`}
                  onClick={() => setSelected("calllog")}
                >
                  <span className="xp-outlook-item-dot" aria-hidden="true" />
                  <span className="xp-outlook-item-main">
                    <span className="xp-outlook-item-top">
                      <span className="xp-outlook-item-from">{callLog.title ?? "通话记录.txt"}</span>
                      <span className="xp-outlook-item-time">{callLog.time}</span>
                    </span>
                  </span>
                </button>
              )}
            </>
          )}
        </div>
        <div className="xp-outlook-read" role="region" aria-label="邮件正文">
          {selected === "deleted" && deletedMail ? (
            <div className="xp-outlook-read-inner">
              <div className="xp-outlook-read-subject">{deletedMail.subject}</div>
              <div className="xp-outlook-read-meta">
                <div>发件人：{deletedMail.from}</div>
                {deletedMail.to && <div>收件人：{deletedMail.to}</div>}
                <div>时间：{deletedMail.time}</div>
              </div>
              <pre className="xp-outlook-read-body">{deletedMail.body}</pre>
            </div>
          ) : selected === "calllog" && callLog ? (
            <div className="xp-outlook-read-inner">
              <div className="xp-outlook-read-subject">{callLog.title ?? "通话记录.txt"}</div>
              <pre className="xp-outlook-calllog">{`${callLog.time}  ${callLog.type}  ${callLog.duration}  对方号码：${callLog.number}`}</pre>
            </div>
          ) : selectedInbox ? (
            <div className="xp-outlook-read-inner">
              <div className="xp-outlook-read-subject">{selectedInbox.subject}</div>
              <div className="xp-outlook-read-meta">
                <div>发件人：{selectedInbox.from}</div>
                {selectedInbox.to && <div>收件人：{selectedInbox.to}</div>}
                <div>时间：{selectedInbox.time}</div>
              </div>
              <pre className="xp-outlook-read-body">{selectedInbox.body}</pre>
            </div>
          ) : (
            <div className="xp-outlook-empty">选择一封邮件查看。</div>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- scanpst.exe（修复 outlook.pst → outlookRepaired） ----------

function ScanpstApp({ config }: { config: OutlookConfig }): ReactElement {
  const flags = useFlags();
  const setFlag = useGameStore((s) => s.setFlag);
  const mountedRef = useMountedRef();

  const repair = config.repair ?? {};
  const repairFlag = resolveOutlookRepairFlag(config);
  const repaired = isFlagSolved(flags, repairFlag);
  const durationMs = resolveRepairDurationMs(config);
  const label = resolveRepairLabel(config);
  const runningText = trimmed(repair.runningText) || "正在检查 outlook.pst …";
  const resultText = trimmed(repair.resultText) || "已完成。";

  const [status, setStatus] = useState<"idle" | "running" | "done">("idle");
  const [progress, setProgress] = useState(0);
  const done = repaired || status === "done";

  const complete = useCallback((): void => {
    if (!mountedRef.current) return;
    setProgress(100);
    setStatus("done");
    const game = useGameStore.getState();
    const chapter = game.state?.chapters[game.chapterId];
    if (!isFlagSolved(chapter?.flags, repairFlag)) {
      setFlag(repairFlag, true, { immediate: true });
    }
  }, [mountedRef, repairFlag, setFlag]);

  // 修复进度（durationMs；卸载时清理计时器，不写 flag）。
  useEffect(() => {
    if (status !== "running") return;
    if (durationMs <= 0) {
      complete();
      return;
    }
    const startedAt = Date.now();
    const tick = (): void => {
      if (!mountedRef.current) return;
      setProgress(repairProgressPercent(Date.now() - startedAt, durationMs));
    };
    tick();
    const interval = setInterval(tick, 50);
    const timer = setTimeout(() => {
      clearInterval(interval);
      complete();
    }, durationMs);
    return () => {
      clearInterval(interval);
      clearTimeout(timer);
    };
  }, [status, durationMs, complete, mountedRef]);

  return (
    <div className="xp-program xp-scanpst">
      <div className="xp-scanpst-title">{label}</div>
      {done ? (
        <div className="xp-scanpst-result" role="status">
          {resultText}
        </div>
      ) : status === "running" ? (
        <div className="xp-scanpst-running">
          <div className="xp-scanpst-running-text">{runningText}</div>
          <div
            className="xp-scanpst-bar"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            aria-label="修复进度"
          >
            <div className="xp-scanpst-bar-fill" style={{ width: `${progress}%` }} />
          </div>
          <div className="xp-scanpst-progressrow">
            <span className="xp-scanpst-percent">{progress}%</span>
            <button type="button" className="xp-btn xp-btn-small" onClick={complete}>
              跳过
            </button>
          </div>
        </div>
      ) : (
        <div className="xp-scanpst-actions">
          <button
            type="button"
            className="xp-btn xp-btn-primary"
            onClick={() => {
              setProgress(0);
              setStatus("running");
            }}
          >
            开始修复
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * 第三章程序窗口分发（T-413）：csv-table / audit-log / pdf-scan / outlook / scanpst。
 * 由 ProgramWindow 按 programId 调用；配置缺失时由调用方回退占位。
 */
export function CsvTableWindow({ config, file }: { config: CsvTableConfig; file?: GameFile | null }): ReactElement {
  return <CsvTableApp config={config} file={file} />;
}

export function AuditLogWindow({ config }: { config: AuditLogConfig }): ReactElement {
  return <AuditLogApp config={config} />;
}

export function PdfScanWindow({ config, file }: { config: SignatureConfig; file: GameFile | null }): ReactElement {
  return <PdfScanApp config={config} file={file} />;
}

export function OutlookWindow({ config }: { config: OutlookConfig }): ReactElement {
  return <OutlookApp config={config} />;
}

export function ScanpstWindow({ config }: { config: OutlookConfig }): ReactElement {
  return <ScanpstApp config={config} />;
}
