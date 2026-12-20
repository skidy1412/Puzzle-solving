import { useEffect, useMemo, useRef, useState, type FormEvent, type MutableRefObject, type ReactElement } from "react";
import type {
  ChapterContent,
  DiffConfig,
  DrawerConfig,
  Flags,
  GameFile,
  IomegaConfig,
  PhotoCompareConfig,
  VssCommit,
  VssConfig,
} from "../api/types";
import { PixelIcon } from "../components/PixelIcon";
import { AuditExeWindow, CatExeWindow } from "./Chapter3Audit";
import { AuditLogWindow, CsvTableWindow, OutlookWindow, PdfScanWindow, ScanpstWindow } from "./Chapter3Apps";
import {
  DEFAULT_DIFF_FLAG,
  DEFAULT_DRAWER_FLAG,
  DEFAULT_IOMEGA_FLAG,
  DEFAULT_PROGRAM_SOLVED_TEXT,
  DEFAULT_VSS_FLAG,
  VSS_FAIL_COUNT_FLAG,
  computeDiffRows,
  findVisibleProgramFile,
  formatVssCheckoutStatus,
  isDrawerCodeMatch,
  isFlagSolved,
  programWrongText,
  resolvePhotoCompareOtherSrc,
  resolveVssRestoredLabel,
  sourceDiffCellClass,
} from "../lib/chapter3";
import { findAccountFile } from "../lib/files";
import { getStateEpoch, useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";
import type { AppProps } from "./types";

const EMPTY_FLAGS: Flags = {};
const NETWORK_ERROR_TEXT = "无法连接服务器，请稍后重试";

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

// ---------- Iomega 工具（pz3-zip-session） ----------

function IomegaApp({ config }: { config: IomegaConfig }): ReactElement {
  const flags = useFlags();
  const validate = useGameStore((s) => s.validate);
  const setFlag = useGameStore((s) => s.setFlag);
  const mountedRef = useMountedRef();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const flag = config.flag?.trim() || DEFAULT_IOMEGA_FLAG;
  const solved = isFlagSolved(flags, flag);
  const progress =
    typeof config.progressPercent === "number" && Number.isFinite(config.progressPercent)
      ? Math.max(0, Math.min(100, config.progressPercent))
      : 0;
  const writtenFiles = Array.isArray(config.writtenFiles) ? config.writtenFiles : [];
  const driveLabel = config.driveLabel?.trim() || "Iomega ZIP 100（E:）";
  const statusText = config.statusText?.trim() || "写入会话：已中断";
  const listTitle = config.listTitle?.trim() || "已写入文件：";
  const disabledButtons =
    Array.isArray(config.disabledButtons) && config.disabledButtons.length > 0
      ? config.disabledButtons
      : ["继续写入", "暂停"];
  const solvedText = config.successText?.trim() || DEFAULT_PROGRAM_SOLVED_TEXT;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy || solved) return;
    const value = input;
    if (value.trim().length === 0) return;
    const puzzleId = typeof config.puzzleId === "string" ? config.puzzleId.trim() : "";
    if (!puzzleId) return;
    const startChapterId = useGameStore.getState().chapterId;
    const startEpoch = getStateEpoch();
    setBusy(true);
    setError(null);
    const result = await validate(puzzleId, value);
    if (isStaleResponse(mountedRef.current, startChapterId, startEpoch)) return;
    setBusy(false);
    if (result.ok) {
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
    <div className="xp-program xp-iomega">
      <div className="xp-iomega-head">
        <div className="xp-iomega-title">{driveLabel}</div>
        <div className="xp-iomega-state">{statusText}</div>
      </div>
      <div className="xp-iomega-meta">
        <span>进度：{progress}%</span>
        <span>剩余空间：{config.remainingLabel ?? "—"}</span>
      </div>
      <div
        className="xp-iomega-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress}
        aria-label="写入进度"
      >
        <div className="xp-iomega-bar-fill" style={{ width: `${progress}%` }} />
      </div>
      <div className="xp-iomega-list-title">{listTitle}</div>
      <div className="xp-iomega-list" role="table" aria-label="已写入文件">
        {writtenFiles.map((item, index) => (
          <div key={`${item.name}-${index}`} className="xp-iomega-row" role="row">
            <span className="xp-iomega-name" role="cell">
              {item.name}
            </span>
            <span className="xp-iomega-size" role="cell">
              {item.size ?? ""}
            </span>
            <span className="xp-iomega-status" role="cell">
              {item.status ?? ""}
            </span>
          </div>
        ))}
      </div>
      <div className="xp-iomega-actions">
        {disabledButtons.map((label) => (
          <button key={label} type="button" className="xp-btn xp-btn-small" disabled>
            {label}
          </button>
        ))}
      </div>
      <form className="xp-program-form" onSubmit={(event) => void handleSubmit(event)}>
        <label className="xp-program-prompt" htmlFor="xp-iomega-input">
          {config.prompt ?? ""}
        </label>
        {solved ? (
          <div className="xp-program-solved" role="status">
            {solvedText}
          </div>
        ) : (
          <div className="xp-program-inputrow">
            <input
              id="xp-iomega-input"
              className="xp-input xp-program-input"
              type="text"
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                if (error) setError(null);
              }}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={busy}
              aria-label={config.prompt ?? "输入"}
            />
            <button type="submit" className="xp-btn xp-btn-primary" disabled={busy || input.trim().length === 0}>
              {busy ? "…" : "确定"}
            </button>
          </div>
        )}
        {error && (
          <div className="xp-program-error" role="alert">
            {error}
          </div>
        )}
      </form>
    </div>
  );
}

// ---------- VSS 工作副本（pz3-vss） ----------

/** BUG-416-09：短 hash 展示（超过 7 位截断，内容本身已是短 hash 时原样显示）。 */
function formatVssCommitHash(hash: unknown): string {
  const value = typeof hash === "string" ? hash.trim() : "";
  return value.length > 7 ? value.slice(0, 7) : value;
}

/** BUG-416-09：VSS 提交记录只读列表（全部来自 content.vss.commits，不参与校验）。 */
function VssCommits({ commits }: { commits: VssCommit[] | undefined }): ReactElement | null {
  const list = Array.isArray(commits)
    ? commits.filter((commit): commit is VssCommit => Boolean(commit && typeof commit === "object"))
    : [];
  if (list.length === 0) return null;
  return (
    <section className="xp-vss-commits" aria-label="提交记录">
      <div className="xp-vss-commits-title">提交记录</div>
      <ul className="xp-vss-commits-list">
        {list.map((commit, index) => (
          <li key={`${formatVssCommitHash(commit.hash)}-${index}`} className="xp-vss-commit" role="listitem">
            <span className="xp-vss-commit-hash">{formatVssCommitHash(commit.hash)}</span>
            <span className="xp-vss-commit-author">{typeof commit.author === "string" ? commit.author : ""}</span>
            <span className="xp-vss-commit-message">{typeof commit.message === "string" ? commit.message : ""}</span>
            <span className="xp-vss-commit-time">{typeof commit.time === "string" ? commit.time : ""}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function VssApp({
  config,
  content,
}: {
  config: VssConfig;
  content: ChapterContent;
}): ReactElement {
  const flags = useFlags();
  const validate = useGameStore((s) => s.validate);
  const setFlag = useGameStore((s) => s.setFlag);
  const incrementFlagCount = useGameStore((s) => s.incrementFlagCount);
  const openFile = useUiStore((s) => s.openFile);
  const mountedRef = useMountedRef();
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [promptOpen, setPromptOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const flag = config.flag?.trim() || DEFAULT_VSS_FLAG;
  const failCountFlag = config.failCountFlag?.trim() || VSS_FAIL_COUNT_FLAG;
  const restored = isFlagSolved(flags, flag);
  const fileName = config.fileName?.trim() || "文件";

  useEffect(() => {
    if (promptOpen) inputRef.current?.focus();
  }, [promptOpen]);

  const closePrompt = (): void => {
    if (busy) return;
    setPromptOpen(false);
    setPassword("");
    setError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    const value = password;
    if (value.trim().length === 0) return;
    const puzzleId = typeof config.puzzleId === "string" ? config.puzzleId.trim() : "";
    if (!puzzleId) return;
    const startChapterId = useGameStore.getState().chapterId;
    const startEpoch = getStateEpoch();
    setBusy(true);
    setError(null);
    const result = await validate(puzzleId, value);
    if (isStaleResponse(mountedRef.current, startChapterId, startEpoch)) return;
    setBusy(false);
    if (result.ok) {
      setFlag(flag, true, { immediate: true });
      setPromptOpen(false);
      setPassword("");
      setError(null);
      return;
    }
    if (result.error) {
      setError(NETWORK_ERROR_TEXT);
      return;
    }
    // 失败：累计失败次数（immediate；供黑猫第 N 次提示），显示 wrongText。
    incrementFlagCount(failCountFlag);
    setPassword("");
    setError(programWrongText(config.wrongText));
    inputRef.current?.focus();
  };

  /** 恢复后进入源码对比：在可见文件中查找 diff-view 程序文件（diffFileId / diff.fileId / programId）。 */
  const openDiffView = (): void => {
    const game = useGameStore.getState();
    const chapterState = game.state?.chapters[game.chapterId];
    const accountId = chapterState?.currentAccountId;
    if (!accountId) return;
    const flagsNow = chapterState?.flags ?? flags;
    const candidates = [config.diffFileId?.trim(), content.diff?.fileId?.trim(), "diff-view"].filter(
      (id): id is string => typeof id === "string" && id.length > 0,
    );
    for (const candidate of candidates) {
      const target = findVisibleProgramFile(content, accountId, flagsNow, candidate);
      if (target) {
        openFile(target);
        return;
      }
    }
  };

  const filesList = Array.isArray(config.files) && config.files.length > 0 ? config.files : null;
  const checkoutStatus = config.statusText?.trim() || formatVssCheckoutStatus(config);
  const undoLabel = config.undoCheckoutLabel?.trim() || "撤销签出";
  const dialogTitle = config.dialogTitle?.trim() || undoLabel;

  if (restored) {
    return (
      <div className="xp-program xp-vss">
        <div className="xp-vss-head">工作副本 · 已撤销签出</div>
        <div className="xp-vss-row is-restored">
          <PixelIcon name="text" size={20} />
          <span className="xp-vss-name">{resolveVssRestoredLabel(content)}</span>
          <span className="xp-vss-status is-restored">已恢复</span>
        </div>
        <div className="xp-vss-note" role="status">
          {config.successText?.trim() || "已撤销签出。"}
        </div>
        <div className="xp-vss-actions">
          <button type="button" className="xp-btn xp-btn-primary" onClick={openDiffView}>
            打开源码对比
          </button>
        </div>
        <VssCommits commits={config.commits} />
      </div>
    );
  }

  return (
    <div className="xp-program xp-vss">
      <div className="xp-vss-head">工作副本 · {fileName}</div>
      {filesList ? (
        <div className="xp-vss-files" role="table" aria-label="工作副本文件">
          {filesList.map((entry, index) => {
            const isCheckedOut = entry.name === fileName;
            return (
              <div key={`${entry.name}-${index}`} className={`xp-vss-row ${isCheckedOut ? "is-checkedout" : ""}`} role="row">
                <PixelIcon name="text" size={20} />
                <span className="xp-vss-name" role="cell">
                  {entry.name}
                </span>
                <span className={`xp-vss-status ${isCheckedOut ? "" : "is-clean"}`} role="cell">
                  {entry.status ?? ""}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="xp-vss-row is-checkedout">
          <PixelIcon name="text" size={20} />
          <span className="xp-vss-name">{fileName}</span>
          <span className="xp-vss-status">{checkoutStatus}</span>
        </div>
      )}
      <div className="xp-vss-actions">
        <button
          type="button"
          className="xp-btn"
          onClick={() => {
            setPromptOpen(true);
            setPassword("");
            setError(null);
          }}
        >
          {undoLabel}
        </button>
      </div>
      {promptOpen && (
        <form className="xp-program-form xp-vss-prompt" onSubmit={(event) => void handleSubmit(event)}>
          <div className="xp-program-prompt">{dialogTitle}</div>
          <label className="xp-program-prompt" htmlFor="xp-vss-password">
            {config.prompt ?? "VSS 密码："}
          </label>
          <div className="xp-program-inputrow">
            <input
              id="xp-vss-password"
              ref={inputRef}
              className="xp-input xp-program-input"
              type="password"
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                if (error) setError(null);
              }}
              autoComplete="off"
              disabled={busy}
              aria-label={config.prompt ?? "VSS 密码"}
            />
            <button type="submit" className="xp-btn xp-btn-primary" disabled={busy || password.trim().length === 0}>
              {busy ? "…" : "确定"}
            </button>
            <button type="button" className="xp-btn" disabled={busy} onClick={closePrompt}>
              取消
            </button>
          </div>
          {error && (
            <div className="xp-program-error" role="alert">
              {error}
            </div>
          )}
        </form>
      )}
      <VssCommits commits={config.commits} />
    </div>
  );
}

// ---------- 源码对比（pz3-diff） ----------

function DiffViewApp({ config }: { config: DiffConfig }): ReactElement {
  const flags = useFlags();
  const validate = useGameStore((s) => s.validate);
  const setFlag = useGameStore((s) => s.setFlag);
  const mountedRef = useMountedRef();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const flag = config.flag?.trim() || DEFAULT_DIFF_FLAG;
  const solved = isFlagSolved(flags, flag);
  const solvedText = config.successText?.trim() || DEFAULT_PROGRAM_SOLVED_TEXT;
  const rows = useMemo(() => computeDiffRows(config.left ?? "", config.right ?? ""), [config.left, config.right]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy || solved) return;
    const value = input;
    if (value.trim().length === 0) return;
    const puzzleId = typeof config.puzzleId === "string" ? config.puzzleId.trim() : "";
    if (!puzzleId) return;
    const startChapterId = useGameStore.getState().chapterId;
    const startEpoch = getStateEpoch();
    setBusy(true);
    setError(null);
    const result = await validate(puzzleId, value);
    if (isStaleResponse(mountedRef.current, startChapterId, startEpoch)) return;
    setBusy(false);
    if (result.ok) {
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
    <div className="xp-program xp-diffview">
      <div className="xp-diff-head">
        <span className="xp-diff-collabel">{config.leftLabel ?? ""}</span>
        <span className="xp-diff-collabel">{config.rightLabel ?? ""}</span>
      </div>
      <div className="xp-diff-scroll" role="region" aria-label="源码对比">
        {rows.length === 0 ? (
          <div className="xp-app-empty">（无差异内容）</div>
        ) : (
          <div className="xp-diff-grid">
            {rows.map((row, index) => (
              <div key={index} className="xp-diff-row">
                <pre className={`xp-diff-cell ${row.left ? sourceDiffCellClass(row.left.kind) : "is-empty"}`}>
                  {row.left ? `${row.left.kind === "removed" ? "− " : "  "}${row.left.text}` : ""}
                </pre>
                <pre className={`xp-diff-cell ${row.right ? sourceDiffCellClass(row.right.kind) : "is-empty"}`}>
                  {row.right ? `${row.right.kind === "added" ? "+ " : "  "}${row.right.text}` : ""}
                </pre>
              </div>
            ))}
          </div>
        )}
      </div>
      <form className="xp-program-form" onSubmit={(event) => void handleSubmit(event)}>
        <label className="xp-program-prompt" htmlFor="xp-diff-input">
          {config.prompt ?? ""}
        </label>
        {solved ? (
          <div className="xp-program-solved" role="status">
            {solvedText}
          </div>
        ) : (
          <div className="xp-program-inputrow">
            <input
              id="xp-diff-input"
              className="xp-input xp-program-input"
              type="text"
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                if (error) setError(null);
              }}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={busy}
              aria-label={config.prompt ?? "输入"}
            />
            <button type="submit" className="xp-btn xp-btn-primary" disabled={busy || input.trim().length === 0}>
              {busy ? "…" : "确定"}
            </button>
          </div>
        )}
        {error && (
          <div className="xp-program-error" role="alert">
            {error}
          </div>
        )}
      </form>
    </div>
  );
}

// ---------- 上锁抽屉（drawer；客户端比对 content.drawer.code） ----------

function DrawerApp({ config }: { config: DrawerConfig }): ReactElement {
  const flags = useFlags();
  const setFlag = useGameStore((s) => s.setFlag);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);

  const flag = config.flag?.trim() || DEFAULT_DRAWER_FLAG;
  const opened = isFlagSolved(flags, flag);

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (opened) return;
    if (isDrawerCodeMatch(config, input)) {
      setInput("");
      setError(null);
      setFlag(flag, true, { immediate: true });
      return;
    }
    setError(programWrongText(config.wrongText));
  };

  const title = config.title?.trim() || "";
  const solvedText = config.successText?.trim() || "抽屉已打开。";

  if (opened) {
    return (
      <div className="xp-program xp-drawer">
        {title && <div className="xp-drawer-title">{title}</div>}
        <div className="xp-program-solved" role="status">
          {solvedText}
        </div>
      </div>
    );
  }

  return (
    <div className="xp-program xp-drawer">
      {title && <div className="xp-drawer-title">{title}</div>}
      <div className="xp-drawer-lock">
        <PixelIcon name="lock" size={28} />
      </div>
      <form className="xp-program-form" onSubmit={handleSubmit}>
        <label className="xp-program-prompt" htmlFor="xp-drawer-input">
          {config.prompt ?? ""}
        </label>
        <div className="xp-program-inputrow">
          <input
            id="xp-drawer-input"
            className="xp-input xp-program-input"
            type="text"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              if (error) setError(null);
            }}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            aria-label={config.prompt ?? "密码"}
          />
          <button type="submit" className="xp-btn xp-btn-primary" disabled={input.trim().length === 0}>
            确定
          </button>
        </div>
        {error && (
          <div className="xp-program-error" role="alert">
            {error}
          </div>
        )}
      </form>
    </div>
  );
}

// ---------- 与第一章合影对照（image-compare / photoCompare） ----------

function PhotoCompareApp({ config, file }: { config: PhotoCompareConfig; file: GameFile | null }): ReactElement {
  const [otherError, setOtherError] = useState(false);
  const [selfError, setSelfError] = useState(false);
  const otherSrc = resolvePhotoCompareOtherSrc(config);
  const selfSrc = file?.src ?? "";
  const otherCaption = config.otherChapterId === "chapter-01" ? "第一章" : (config.otherChapterId ?? "");

  return (
    <div className="xp-program xp-photocompare">
      <div className="xp-photocompare-pair">
        <figure className="xp-photocompare-fig">
          <div className="xp-photocompare-frame">
            {otherSrc && !otherError ? (
              <img
                className="xp-photocompare-img"
                src={otherSrc}
                alt={otherCaption}
                draggable={false}
                onError={() => setOtherError(true)}
              />
            ) : (
              <div className="xp-photocompare-fallback">
                <PixelIcon name="image" size={48} />
                <span>图片无法加载</span>
              </div>
            )}
          </div>
          <figcaption className="xp-photocompare-caption">{otherCaption}</figcaption>
        </figure>
        <figure className="xp-photocompare-fig">
          <div className="xp-photocompare-frame">
            {selfSrc && !selfError ? (
              <img
                className="xp-photocompare-img"
                src={selfSrc}
                alt={file?.name ?? ""}
                draggable={false}
                onError={() => setSelfError(true)}
              />
            ) : (
              <div className="xp-photocompare-fallback">
                <PixelIcon name="image" size={48} />
                <span>图片无法加载</span>
              </div>
            )}
          </div>
          <figcaption className="xp-photocompare-caption">{file?.name ?? ""}</figcaption>
        </figure>
      </div>
      <div className="xp-photocompare-line" role="note">
        {config.line ?? ""}
      </div>
    </div>
  );
}

// ---------- 兜底占位（配置缺失/未知 programId） ----------

function ProgramPlaceholder({ file }: { file: GameFile | null }): ReactElement {
  // T-414：第三章全部 programId 均已实现；此占位仅在配置缺失或未知 programId 时兜底（不崩溃）。
  return (
    <div className="xp-program xp-program-placeholder">
      <PixelIcon name="program" size={48} />
      <div className="xp-program-placeholder-title">{file?.name ?? "程序"}</div>
      <div className="xp-program-placeholder-text">此程序暂未响应。</div>
    </div>
  );
}

/**
 * 第三章（§13.2）内置程序窗口：按 programId 分发到
 * Iomega / VSS / 源码对比 / 抽屉 / 合影对照 / csv-table / audit-log / pdf-scan / outlook / scanpst /
 * audit-exe / cat-exe；未知 programId 或配置缺失走兜底占位（不崩溃）。
 */
export function ProgramWindow({ payload, windowId }: AppProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);

  if (!content || !chapter) {
    return <div className="xp-app-empty">程序无法运行。</div>;
  }
  const accountId = chapter.currentAccountId ?? "";
  const file = payload.fileId
    ? (findAccountFile(content, accountId, chapter.flags, payload.fileId) ??
      content.files.find((item) => item.id === payload.fileId) ??
      null)
    : null;
  const programId = (payload.programId ?? file?.programId ?? "").trim();

  switch (programId) {
    case "iomega":
      return content.iomega ? <IomegaApp config={content.iomega} /> : <ProgramPlaceholder file={file} />;
    case "vss":
      return content.vss ? <VssApp config={content.vss} content={content} /> : <ProgramPlaceholder file={file} />;
    case "diff-view":
      return content.diff ? <DiffViewApp config={content.diff} /> : <ProgramPlaceholder file={file} />;
    case "drawer":
      return content.drawer ? <DrawerApp config={content.drawer} /> : <ProgramPlaceholder file={file} />;
    case "image-compare":
      return content.photoCompare ? (
        <PhotoCompareApp config={content.photoCompare} file={file} />
      ) : (
        <ProgramPlaceholder file={file} />
      );
    case "csv-table":
      return content.csvTable ? <CsvTableWindow config={content.csvTable} file={file} /> : <ProgramPlaceholder file={file} />;
    case "audit-log":
      return content.auditLog ? <AuditLogWindow config={content.auditLog} /> : <ProgramPlaceholder file={file} />;
    case "pdf-scan":
      return content.signature ? (
        <PdfScanWindow config={content.signature} file={file} />
      ) : (
        <ProgramPlaceholder file={file} />
      );
    case "outlook":
      return content.outlook ? <OutlookWindow config={content.outlook} /> : <ProgramPlaceholder file={file} />;
    case "scanpst":
      return content.outlook ? <ScanpstWindow config={content.outlook} /> : <ProgramPlaceholder file={file} />;
    case "audit-exe":
      return content.auditExe ? (
        <AuditExeWindow config={content.auditExe} windowId={windowId} />
      ) : (
        <ProgramPlaceholder file={file} />
      );
    case "cat-exe":
      return <CatExeWindow file={file} />;
    default:
      return <ProgramPlaceholder file={file} />;
  }
}
