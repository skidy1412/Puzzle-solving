import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import type {
  BridgeConfig,
  ChapterContent,
  ChapterStats,
  EndingConfig,
  EndingSearchPage,
  Flags,
} from "../api/types";
import { Chapter3CatArt } from "../components/Chapter3CatArt";
import { Wallpaper } from "../components/Wallpaper";
import {
  CH3_CLUE_EMAIL_SENT_FLAG,
  CLAUDE_SEEN_FLAG,
  CLOSING_SEEN_FLAG,
  COMMIT_SEEN_FLAG,
  ENDING_SEEN_FLAG,
  NEWS_SEARCHED_FLAG,
  canReviseBridge,
  computeChapter3Achievements,
  computeEndingScore,
  computeEndingTier,
  readSeenEndings,
  recordEndingSeen,
  resolveArchiveFlag,
  resolveBridgeChoiceFlag,
  resolveBridgeChoiceFlagName,
  resolveEndingTierConfig,
  resolveEndingTierIds,
  type EndingDiscoveryId,
  type NewsRenderContext,
} from "../lib/chapter3Ending";
import {
  buildCommitEntries,
  deriveClaudeExtraLines,
  formatResultCount,
  hasDiscoveredAll,
  initialHookCatLineCount,
  isSeasonTwoHookSeen,
  isZhougongMilestoneQuery,
  milestoneForOpenedPage,
  readNewsSearched,
  resolveDesktopConfig,
  resolveEndingPageDisplay,
  resolveSeasonTwoHook,
  searchEndingPages,
  shouldAutoOpenSeasonTwoHook,
  splitHighlightSegments,
  withNewsSearched,
  type DesktopIconId,
  type DesktopIconView,
  type EndingCommitView,
  type EndingSearchHit,
  type ResolvedDesktopConfig,
  type ResolvedSeasonTwoHook,
} from "../lib/endingSearch";
import { isTouchDevice, readDeviceSnapshot, shouldOpenIconOnTouchClick } from "../lib/mobile";
import { useGameStore } from "../state/gameStore";
import { useMailSession } from "../state/mailSession";
import { useUiStore } from "../state/uiStore";

export type FlowStage = "desktop" | "ending" | "closing";
type WindowId = DesktopIconId;

const SEARCH_HOME_ADDRESS = "search://旧闻";

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function formatClock(date: Date): string {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function kindLabel(kind: string | undefined): string {
  switch (kind) {
    case "main":
      return "报道";
    case "notice":
      return "通报";
    case "forum":
    case "forum_post":
      return "论坛帖";
    case "brief":
      return "简讯";
    case "comment":
      return "评论";
    case "news":
      return "新闻";
    case "ad":
      return "广告";
    case "page":
      return "页面";
    default:
      return "";
  }
}

/** 收束/刷新恢复：commitSeen 已写但 closingSeen 未写 → 回到结局末屏；否则现代桌面。 */
function resolveInitialStage(flags: Flags): FlowStage {
  if (flags[COMMIT_SEEN_FLAG] === true && flags[CLOSING_SEEN_FLAG] !== true) return "ending";
  return "desktop";
}

/**
 * 初始打开的窗口（刷新恢复）：
 * - closingSeen 且邮箱未寄出 → 自动打开邮件窗口；
 * - closingSeen 且黑猫引子尚未看过 → 自动弹出引子窗口（只一次，关闭写 flag）。
 */
function resolveInitialWindows(flags: Flags, ending: EndingConfig | null | undefined): WindowId[] {
  const out: WindowId[] = [];
  if (flags[CLOSING_SEEN_FLAG] !== true) return out;
  if (flags[CH3_CLUE_EMAIL_SENT_FLAG] !== true) out.push("mail");
  if (shouldAutoOpenSeasonTwoHook(flags, ending)) out.push("hook");
  return out;
}

// ---------- 安全高亮（React 节点，不用 dangerouslySetInnerHTML） ----------

function HighlightedText({ text, tokens }: { text: string; tokens: readonly string[] }): ReactElement {
  const segments = splitHighlightSegments(text, tokens);
  return (
    <>
      {segments.map((segment, index) =>
        segment.match ? <mark key={index} className="xp-browser-mark">{segment.text}</mark> : <span key={index}>{segment.text}</span>,
      )}
    </>
  );
}

// ---------- 桌面图标图形（内置 SVG/CSS，不依赖外部素材） ----------

function DesktopIconGlyph({ id }: { id: DesktopIconId }): ReactElement {
  switch (id) {
    case "cat":
      return <Chapter3CatArt pose="walk" className="xp-2026-icon-cat" />;
    case "computer":
      return (
        <svg className="xp-modern-glyph" viewBox="0 0 48 40" aria-hidden="true" focusable="false">
          <rect x="4" y="4" width="40" height="25" rx="3" fill="#ffffff" stroke="#5b708f" strokeWidth="2" />
          <rect x="7" y="7" width="34" height="19" rx="1.5" fill="#cfe0f5" />
          <rect x="18" y="29" width="12" height="4" fill="#5b708f" />
          <rect x="11" y="33" width="26" height="3" rx="1.5" fill="#5b708f" />
        </svg>
      );
    case "browser":
      return (
        <svg className="xp-modern-glyph" viewBox="0 0 48 40" aria-hidden="true" focusable="false">
          <circle cx="24" cy="20" r="15" fill="#ffffff" stroke="#4b79b8" strokeWidth="2" />
          <ellipse cx="24" cy="20" rx="7" ry="15" fill="none" stroke="#4b79b8" strokeWidth="1.6" />
          <path d="M9 20 H39 M12 12 H36 M12 28 H36" stroke="#4b79b8" strokeWidth="1.6" fill="none" />
        </svg>
      );
    case "documents":
      return (
        <svg className="xp-modern-glyph" viewBox="0 0 48 40" aria-hidden="true" focusable="false">
          <path d="M4 11 a3 3 0 0 1 3 -3 h11 l4 4 h19 a3 3 0 0 1 3 3 v17 a3 3 0 0 1 -3 3 h-34 a3 3 0 0 1 -3 -3 z" fill="#f2c35c" stroke="#c08e2c" strokeWidth="1.6" />
          <path d="M4 16 h40" stroke="#fff3cf" strokeWidth="1.6" />
        </svg>
      );
    case "recycle":
      return (
        <svg className="xp-modern-glyph" viewBox="0 0 48 40" aria-hidden="true" focusable="false">
          <path d="M13 12 h22 l-2 23 a3 3 0 0 1 -3 3 h-12 a3 3 0 0 1 -3 -3 z" fill="#dbe7ee" stroke="#6f8a9c" strokeWidth="1.8" />
          <rect x="10" y="8" width="28" height="4" rx="2" fill="#8aa3b4" />
          <path d="M20 17 v16 M28 17 v16" stroke="#8aa3b4" strokeWidth="1.6" />
        </svg>
      );
    case "mail":
      return (
        <svg className="xp-modern-glyph" viewBox="0 0 48 40" aria-hidden="true" focusable="false">
          <rect x="4" y="8" width="40" height="26" rx="3" fill="#ffffff" stroke="#4f7fc4" strokeWidth="2" />
          <path d="M5 10 L24 23 L43 10" fill="none" stroke="#4f7fc4" strokeWidth="2" />
        </svg>
      );
    case "hook":
      return (
        <svg className="xp-modern-glyph" viewBox="0 0 48 40" aria-hidden="true" focusable="false">
          <path d="M11 4 h18 l8 8 v24 h-26 z" fill="#ffffff" stroke="#7b6aa8" strokeWidth="2" />
          <path d="M29 4 v8 h8" fill="none" stroke="#7b6aa8" strokeWidth="2" />
          <path d="M17 18 h14 M17 23 h14 M17 28 h9" stroke="#9a8cc4" strokeWidth="1.6" />
        </svg>
      );
    case "repo":
      return (
        <svg className="xp-modern-glyph" viewBox="0 0 48 40" aria-hidden="true" focusable="false">
          <circle cx="16" cy="9" r="4" fill="none" stroke="#3f7d6a" strokeWidth="2" />
          <circle cx="16" cy="31" r="4" fill="none" stroke="#3f7d6a" strokeWidth="2" />
          <circle cx="33" cy="16" r="4" fill="none" stroke="#3f7d6a" strokeWidth="2" />
          <path d="M16 13 v14 M16 22 C16 18 29 20 29 20" fill="none" stroke="#3f7d6a" strokeWidth="2" />
        </svg>
      );
    default:
      return <span className="xp-modern-glyph" aria-hidden="true" />;
  }
}

// ---------- 现代窗口外壳 ----------

interface ModernWindowProps {
  id: WindowId;
  title: string;
  active: boolean;
  zIndex: number;
  onFocus: () => void;
  onClose: () => void;
  children: ReactNode;
}

function ModernWindow({ id, title, active, zIndex, onFocus, onClose, children }: ModernWindowProps): ReactElement {
  return (
    <section
      className={`xp-modern-win xp-modern-win--${id} ${active ? "is-active" : ""}`}
      style={{ zIndex }}
      role="dialog"
      aria-label={title}
      onMouseDownCapture={onFocus}
      onPointerDownCapture={onFocus}
    >
      <header className="xp-modern-win-bar">
        <span className="xp-modern-win-title">{title}</span>
        <button
          type="button"
          className="xp-modern-win-close"
          aria-label={`关闭 ${title}`}
          onClick={(event) => {
            event.stopPropagation();
            onClose();
          }}
        >
          ×
        </button>
      </header>
      <div className="xp-modern-win-body">{children}</div>
    </section>
  );
}

// ---------- 浏览器窗口（搜索首页 / 结果 / 阅读页） ----------

interface BrowserWindowProps {
  search: EndingConfig["search"];
  context: NewsRenderContext;
  searchEnabled: boolean;
  onSearched: (rawQuery: string, resultCount: number) => void;
  onPageOpened: (pageId: string) => void;
}

interface BrowserOutcome {
  query: string;
  tokens: string[];
  hits: EndingSearchHit[];
  zeroForced: boolean;
  searched: boolean;
}

const EMPTY_OUTCOME: BrowserOutcome = { query: "", tokens: [], hits: [], zeroForced: false, searched: false };

function BrowserWindow({ search, context, searchEnabled, onSearched, onPageOpened }: BrowserWindowProps): ReactElement {
  const [queryInput, setQueryInput] = useState("");
  const [outcome, setOutcome] = useState<BrowserOutcome>(EMPTY_OUTCOME);
  const [readingId, setReadingId] = useState<string | null>(null);

  const pages = useMemo(
    () => (Array.isArray(search?.pages) ? search!.pages!.filter((page): page is EndingSearchPage => Boolean(page && typeof page.id === "string")) : []),
    [search],
  );
  const readingPage = readingId ? pages.find((page) => page.id === readingId) ?? null : null;
  const readingDisplay = readingPage ? resolveEndingPageDisplay(search, readingPage, context) : null;

  const runSearch = (raw: string): void => {
    if (!searchEnabled) return;
    const value = raw.trim();
    if (!value) return;
    const result = searchEndingPages(search, value, context);
    setQueryInput(value);
    setReadingId(null);
    setOutcome({ query: result.query, tokens: result.tokens, hits: result.hits, zeroForced: result.zeroForced, searched: true });
    onSearched(value, result.hits.length);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    runSearch(queryInput);
  };

  const handleBack = (): void => {
    if (readingId) {
      setReadingId(null);
      return;
    }
    if (outcome.searched) {
      setOutcome(EMPTY_OUTCOME);
      setQueryInput("");
    }
  };

  const backToSearchHome = (): void => {
    setReadingId(null);
    setOutcome(EMPTY_OUTCOME);
    setQueryInput("");
  };

  const openHit = (hit: EndingSearchHit): void => {
    setReadingId(hit.id);
    onPageOpened(hit.id);
  };

  const placeholder = search?.placeholder ?? "搜索…";
  const addressText = readingDisplay
    ? readingDisplay.url || SEARCH_HOME_ADDRESS
    : outcome.searched
      ? `${SEARCH_HOME_ADDRESS}?q=${encodeURIComponent(outcome.query)}`
      : SEARCH_HOME_ADDRESS;
  const hotKeywords = Array.isArray(search?.hotKeywords)
    ? search!.hotKeywords!.filter((keyword): keyword is string => typeof keyword === "string" && keyword.trim().length > 0)
    : [];

  const renderHome = (): ReactElement => (
    <div className="xp-browser-home">
      {hotKeywords.length > 0 && (
        <div className="xp-browser-hot" aria-label="热搜词">
          <span className="xp-browser-hot-label">热搜</span>
          <div className="xp-browser-hot-list">
            {hotKeywords.map((keyword) => (
              <button
                key={keyword}
                type="button"
                className="xp-browser-hot-chip"
                disabled={!searchEnabled}
                onClick={() => runSearch(keyword)}
              >
                {keyword}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );

  const renderResults = (): ReactElement => {
    const countText = formatResultCount(search?.resultCountTemplate, outcome.hits.length);
    if (outcome.hits.length === 0) {
      return (
        <div className="xp-browser-results" aria-label="搜索结果">
          <div className="xp-browser-count" role="status">
            {countText}
          </div>
          <div className="xp-browser-noresult" role="status">
            {search?.noResultText ?? "没有找到相关结果"}
          </div>
        </div>
      );
    }
    return (
      <div className="xp-browser-results" aria-label="搜索结果">
        <div className="xp-browser-count" role="status">
          {countText}
        </div>
        <ol className="xp-browser-result-list">
          {outcome.hits.map((hit) => {
            const label = kindLabel(hit.kind);
            return (
              <li key={hit.id} className="xp-browser-result-li">
                <button type="button" className="xp-browser-result" onClick={() => openHit(hit)}>
                  <span className="xp-browser-result-title">
                    <HighlightedText text={hit.title} tokens={outcome.tokens} />
                  </span>
                  <span className="xp-browser-result-meta">
                    {label && <span className="xp-browser-result-kind">{label}</span>}
                    {hit.source && <span className="xp-browser-result-source">{hit.source}</span>}
                    {hit.date && <span className="xp-browser-result-date">{hit.date}</span>}
                    {hit.url && <span className="xp-browser-result-url">{hit.url}</span>}
                  </span>
                  {hit.snippet && hit.snippet !== hit.title && (
                    <span className="xp-browser-result-snippet">
                      <HighlightedText text={hit.snippet} tokens={outcome.tokens} />
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    );
  };

  const renderReading = (): ReactElement => {
    if (!readingDisplay || !readingPage) return <></>;
    const label = kindLabel(readingDisplay.kind);
    return (
      <article className="xp-newspaper" aria-label={readingDisplay.title}>
        <div className="xp-newspaper-actions">
          <button type="button" className="xp-modern-btn xp-newspaper-back" onClick={() => setReadingId(null)}>
            返回结果列表
          </button>
          <button type="button" className="xp-modern-btn" onClick={backToSearchHome}>
            返回搜索
          </button>
        </div>
        <header className="xp-newspaper-head">
          {readingDisplay.source && <div className="xp-newspaper-masthead">{readingDisplay.source}</div>}
          <div className="xp-newspaper-meta">
            {label && <span className="xp-newspaper-column">{label}</span>}
            {readingDisplay.date && <span className="xp-newspaper-date">{readingDisplay.date}</span>}
          </div>
        </header>
        <h2 className="xp-newspaper-title">{readingDisplay.title}</h2>
        <div className="xp-newspaper-byline">
          {readingDisplay.source && <span>{readingDisplay.source}</span>}
          {readingDisplay.date && <span>{readingDisplay.date}</span>}
        </div>
        <div className="xp-newspaper-body">
          {readingDisplay.paragraphs.map((paragraph, index) => (
            <p key={index} className="xp-newspaper-paragraph">
              {paragraph}
            </p>
          ))}
        </div>
        {readingDisplay.url && <div className="xp-newspaper-url">{readingDisplay.url}</div>}
      </article>
    );
  };

  return (
    <div className="xp-browser">
      <div className="xp-browser-tabs" aria-label="浏览器标签与地址栏">
        <span className="xp-browser-tab">{readingDisplay?.title || "旧闻"}</span>
        <div className="xp-browser-addressbar" aria-label="地址栏">
          {addressText}
        </div>
      </div>
      <div className="xp-browser-toolbar">
        <button
          type="button"
          className="xp-modern-btn xp-browser-back"
          onClick={handleBack}
          disabled={!readingId && !outcome.searched}
          aria-label="返回"
        >
          ←
        </button>
        <form className="xp-browser-search-form" onSubmit={handleSubmit}>
          <input
            className="xp-browser-search-input"
            type="text"
            value={queryInput}
            onChange={(event) => setQueryInput(event.target.value)}
            placeholder={placeholder}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            disabled={!searchEnabled}
            aria-label="搜索"
          />
          <button type="submit" className="xp-modern-btn is-primary xp-browser-search-btn" disabled={!searchEnabled || queryInput.trim().length === 0}>
            搜索
          </button>
        </form>
      </div>
      <div className="xp-browser-content">
        {readingDisplay ? renderReading() : outcome.searched ? renderResults() : renderHome()}
      </div>
    </div>
  );
}

// ---------- 仓库窗口（年度提交 entries） ----------

interface RepoViewProps {
  repoId: string;
  commits: EndingCommitView[];
  seen: boolean;
  onSeen: () => void;
  onContinue: () => void;
}

export function RepoView({ repoId, commits, seen, onSeen, onContinue }: RepoViewProps): ReactElement {
  const listRef = useRef<HTMLDivElement | null>(null);
  const seenRef = useRef(seen);
  seenRef.current = seen;

  const checkBottom = useCallback((): void => {
    const el = listRef.current;
    if (!el) return;
    const atBottom = el.scrollHeight <= el.clientHeight + 8 || el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
    if (atBottom && !seenRef.current) {
      seenRef.current = true;
      onSeen();
    }
  }, [onSeen]);

  useEffect(() => {
    checkBottom();
  }, [checkBottom, commits.length]);

  const scrollToBottom = (): void => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    if (!seenRef.current) {
      seenRef.current = true;
      onSeen();
    }
  };

  return (
    <div className="xp-repo-2026">
      <div className="xp-repo-2026-head">
        <span className="xp-repo-2026-name">{repoId}</span>
        <span className="xp-repo-2026-sub">提交记录</span>
      </div>
      <div className="xp-repo-2026-list" ref={listRef} onScroll={checkBottom} role="list" aria-label="提交记录">
        {commits.map((entry, index) => (
          <div key={`${entry.year}-${index}`} className={`xp-repo-2026-item ${entry.current ? "is-current" : ""}`} role="listitem">
            <div className="xp-repo-2026-line">
              <span className="xp-repo-2026-date">{entry.dateTime}</span>
              <span className="xp-repo-2026-author">{entry.author}</span>
              <span className="xp-repo-2026-msg">{entry.message}</span>
            </div>
            {entry.detail && <div className="xp-repo-2026-detail">{entry.detail}</div>}
          </div>
        ))}
        <div className="xp-repo-2026-foot">
          <button type="button" className="xp-modern-btn" onClick={scrollToBottom}>
            到底了
          </button>
        </div>
      </div>
      <div className="xp-repo-2026-actions">
        {seen && (
          <button type="button" className="xp-modern-btn is-primary" onClick={onContinue}>
            继续
          </button>
        )}
      </div>
    </div>
  );
}

// ---------- 现实邮箱（邮件窗口内容） ----------

interface ClueEmailBodyProps {
  headerText: string;
  subject: string;
  text: string;
  sent: boolean;
  onDone: () => void;
}

function ClueEmailBody({ headerText, subject, text, sent, onDone }: ClueEmailBodyProps): ReactElement {
  const realEmailStatus = useMailSession((s) => s.realEmailStatus);
  const realEmailError = useMailSession((s) => s.realEmailError);
  const realEmailSentTo = useMailSession((s) => s.realEmailSentTo);
  const submitRealEmail = useMailSession((s) => s.submitRealEmail);
  const clearRealEmailError = useMailSession((s) => s.clearRealEmailError);
  const dismissRealEmailModal = useMailSession((s) => s.dismissRealEmailModal);

  const [emailInput, setEmailInput] = useState("");
  const sending = realEmailStatus === "sending";

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (sending) return;
    const ok = await submitRealEmail(emailInput);
    if (ok) setEmailInput("");
  };

  return (
    <div className="xp-clueemail-app">
      {headerText && (
        <div className="xp-clueemail-header" role="note">
          {headerText}
        </div>
      )}
      <div className="xp-clueemail-card">
        <div className="xp-clueemail-subject">{subject}</div>
        <pre className="xp-clueemail-text">{text}</pre>
        {sent ? (
          <div className="xp-clueemail-sent" role="status">
            {realEmailSentTo ? <div className="xp-clueemail-sent-line">邮件已发送至：{realEmailSentTo}</div> : null}
            <div className="xp-clueemail-sent-line">已寄出，请查收你的邮箱（若未收到请检查垃圾邮件箱）。</div>
            {realEmailError && (
              <div className="xp-clueemail-error" role="alert">
                {realEmailError}
              </div>
            )}
            <div className="xp-clueemail-actions">
              <button
                type="button"
                className="xp-modern-btn is-primary"
                onClick={() => {
                  dismissRealEmailModal();
                  onDone();
                }}
              >
                回到桌面
              </button>
            </div>
          </div>
        ) : (
          <form className="xp-clueemail-form" onSubmit={(event) => void handleSubmit(event)}>
            <input
              className="xp-input xp-clueemail-input"
              type="text"
              name="player-contact"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              placeholder="请输入你自己的真实邮箱地址"
              value={emailInput}
              disabled={sending}
              onChange={(event) => {
                setEmailInput(event.target.value);
                clearRealEmailError();
              }}
              aria-label="你的真实邮箱地址"
            />
            <button type="submit" className="xp-modern-btn is-primary" disabled={sending}>
              {sending ? "正在发送…" : "确认发送"}
            </button>
            {realEmailError && (
              <div className="xp-clueemail-error" role="alert">
                {realEmailError}
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  );
}

// ---------- 黑猫第二季引子窗口内容 ----------

interface SeasonTwoHookBodyProps {
  hook: ResolvedSeasonTwoHook;
  seenBefore: boolean;
  onClose: () => void;
}

function SeasonTwoHookBody({ hook, seenBefore, onClose }: SeasonTwoHookBodyProps): ReactElement {
  const [visibleCount, setVisibleCount] = useState<number>(() => initialHookCatLineCount(hook, seenBefore));
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const clearTimers = useCallback((): void => {
    for (const timer of timersRef.current) clearTimeout(timer);
    timersRef.current = [];
  }, []);

  const scheduleRemaining = useCallback(
    (from: number): void => {
      clearTimers();
      const total = hook.catLines.length;
      for (let index = from; index < total; index += 1) {
        timersRef.current.push(setTimeout(() => setVisibleCount(index + 1), (index - from + 1) * 900));
      }
    },
    [clearTimers, hook.catLines.length],
  );

  useEffect(() => {
    if (hook.catLines.length === 0) {
      setVisibleCount(0);
      return;
    }
    if (seenBefore) {
      clearTimers();
      setVisibleCount(hook.catLines.length);
      return;
    }
    setVisibleCount(1);
    scheduleRemaining(1);
    return clearTimers;
  }, [hook, seenBefore, clearTimers, scheduleRemaining]);

  const replay = (): void => {
    clearTimers();
    if (hook.catLines.length === 0) return;
    setVisibleCount(1);
    scheduleRemaining(1);
  };

  const revealAll = (): void => {
    clearTimers();
    setVisibleCount(hook.catLines.length);
  };

  const allShown = visibleCount >= hook.catLines.length;
  const shownLines = hook.catLines.slice(0, visibleCount);

  return (
    <div className="xp-hook" aria-label={hook.windowTitle || hook.documentTitle || "引子"}>
      <div className="xp-hook-doc">
        {hook.documentTitle && <div className="xp-hook-doc-title">{hook.documentTitle}</div>}
        {hook.company && <div className="xp-hook-doc-company">{hook.company}</div>}
        {hook.documentLines.length > 0 && (
          <div className="xp-hook-doc-lines">
            {hook.documentLines.map((line, index) => (
              <div key={index} className="xp-hook-doc-line">
                {line}
              </div>
            ))}
          </div>
        )}
        {hook.stampText && (
          <div className="xp-hook-stamp" aria-label={hook.stampText}>
            {hook.stampText}
          </div>
        )}
        {hook.documentFooter && <div className="xp-hook-doc-footer">{hook.documentFooter}</div>}
      </div>
      <div className="xp-hook-catarea">
        <button type="button" className="xp-hook-cat" onClick={replay} aria-label={hook.replayHint || "黑猫"}>
          <Chapter3CatArt pose="sit" />
        </button>
        <div className="xp-hook-catlines" aria-live="polite">
          {shownLines.map((line, index) => (
            <div key={index} className="xp-hook-catline">
              {line}
            </div>
          ))}
        </div>
        {hook.replayHint && <div className="xp-hook-replayhint">{hook.replayHint}</div>}
        <div className="xp-hook-actions">
          {!allShown ? (
            <button type="button" className="xp-modern-btn" onClick={revealAll}>
              继续
            </button>
          ) : (
            <button type="button" className="xp-modern-btn is-primary" onClick={onClose}>
              关闭
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- 猫.exe 黑猫窗口内容 ----------

function CatWindowBody({ catName, hook, closingSeen }: { catName: string; hook: ResolvedSeasonTwoHook | null; closingSeen: boolean }): ReactElement {
  const showHookLines = Boolean(hook && closingSeen && hook.catLines.length > 0);
  return (
    <div className="xp-catwin" aria-label={catName}>
      <div className="xp-catwin-art">
        <Chapter3CatArt pose="sit" />
      </div>
      {showHookLines && hook ? (
        <div className="xp-catwin-lines" aria-live="polite">
          {hook.catLines.map((line, index) => (
            <div key={index} className="xp-hook-catline">
              {line}
            </div>
          ))}
          {hook.replayHint && <div className="xp-hook-replayhint">{hook.replayHint}</div>}
        </div>
      ) : null}
    </div>
  );
}

// ---------- 占位窗口内容 ----------

function ComputerWindowBody(): ReactElement {
  return (
    <div className="xp-modern-placeholder">
      <div className="xp-modern-placeholder-title">此电脑</div>
      <ul className="xp-modern-placeholder-list">
        <li>本地磁盘 (C:)</li>
        <li>文档</li>
        <li>更新与安全</li>
      </ul>
    </div>
  );
}

function DocumentsWindowBody(): ReactElement {
  return (
    <div className="xp-modern-placeholder">
      <div className="xp-modern-placeholder-title">我的文档</div>
      <div className="xp-modern-placeholder-line">这里什么都没有，除了一个备份文件夹。</div>
      <ul className="xp-modern-placeholder-list">
        <li>备份</li>
      </ul>
    </div>
  );
}

function RecycleWindowBody(): ReactElement {
  return (
    <div className="xp-modern-placeholder">
      <div className="xp-modern-placeholder-title">回收站</div>
      <div className="xp-modern-placeholder-line">回收站是空的。</div>
    </div>
  );
}

// ---------- 收束黑屏三行 ----------

function ClosingScreen({ lines, onDone }: { lines: string[]; onDone: () => void }): ReactElement {
  const [count, setCount] = useState(() => Math.min(1, lines.length));
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    for (let index = 1; index < lines.length; index += 1) {
      timers.push(setTimeout(() => setCount(index + 1), index * 900));
    }
    timers.push(setTimeout(() => doneRef.current(), Math.max(3000, lines.length * 900 + 300)));
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [lines.length]);

  return (
    <div className="xp-closing-screen" role="dialog" aria-modal="true" aria-label="收束">
      {lines.slice(0, count).map((line, index) => (
        <div key={index} className="xp-closing-line">
          {line}
        </div>
      ))}
    </div>
  );
}

// ---------- 主流程 ----------

interface EndingFlowProps {
  content: ChapterContent;
  ending: EndingConfig;
  bridge: BridgeConfig;
  flags: Flags;
}

/** T-465（BUG-463-01）：2026 开始菜单展开/收起时焦点所在位置。 */
export type StartMenuFocusWhere = "start" | "menu" | "lost" | "elsewhere";

/**
 * T-465（BUG-463-01）：2026 开始菜单展开/收起时的焦点迁移纯逻辑。
 * - 打开：仅当焦点在【开始】按钮（键盘 Enter/空格）或已丢失（body，如鼠标点击后未聚焦按钮）时
 *   移入首个菜单项；焦点在其他控件时不抢焦点。
 * - 关闭：仅当焦点仍在菜单内或随菜单卸载丢失时归还【开始】按钮；焦点已在开始按钮/别处则不动。
 */
export function resolveStartMenuFocusMove(params: {
  wasOpen: boolean;
  isOpen: boolean;
  where: StartMenuFocusWhere;
}): "start" | "menu" | null {
  if (!params.wasOpen && params.isOpen) {
    return params.where === "start" || params.where === "lost" ? "menu" : null;
  }
  if (params.wasOpen && !params.isOpen) {
    return params.where === "menu" || params.where === "lost" ? "start" : null;
  }
  return null;
}

/** T-467（BUG-466-01）：离开 desktop 舞台（如进入 ending/closing）时需收起开始菜单。 */
export function shouldResetStartMenu(stage: FlowStage, startMenuOpen: boolean): boolean {
  return stage !== "desktop" && startMenuOpen;
}

/**
 * 回到 2026 结局层（§18 / §19）：
 * 正常现代桌面（modern-2026 壁纸 / 桌面图标 / 底部任务栏 / 现代窗口）：
 * - 浏览器：真搜索（相关度排序 / 计数 / 高亮 / 新闻阅读页 / 热搜词；搜“周工/周一”0 条并触发第四句）；
 * - 四类发现（hongyuan/wk01/chenhao/zhougong）齐全 → Claude“还有一处。”+ 仓库入口；
 * - 仓库：ending.commits.entries 年度提交（滚到底/到底了写 commitSeen）→ 继续 → 结局三档末屏（空椅子/成就/猫.exe 跨屏）；
 * - 黑屏三行 closingLines → closingSeen → 回到现代桌面：自动打开邮件窗口（未寄出）与黑猫引子窗口（未看过）；
 * - 黑猫引子：未知来源文件 + 黑猫两句台词（首次关闭写 flag=immediate，仅自动一次；桌面猫.exe/文件图标可重看）。
 */
export function EndingFlow({ content, ending, bridge, flags }: EndingFlowProps): ReactElement {
  const playerState = useGameStore((s) => s.state);
  const chapterStats = useGameStore((s) => s.state?.chapters[s.chapterId]?.stats ?? null);
  const hideEndingFlow = useUiStore((s) => s.hideEndingFlow);
  const touchMode = isTouchDevice(readDeviceSnapshot());
  const iconOpenVerb = touchMode ? "点击打开" : "双击打开";
  const openBridgeRevise = useUiStore((s) => s.openBridgeRevise);
  const openCatCross = useUiStore((s) => s.openCatCross);

  const search = ending.search;
  const claudeLines = stringList(ending.claudeLines);
  const introLines = claudeLines.slice(0, 3);
  const closingLines = stringList(ending.closingLines);
  const emptyChairLines = stringList(ending.emptyChairLines);
  const tierIds = resolveEndingTierIds(ending);
  const archiveFlag = resolveArchiveFlag(ending);
  const choiceFlag = resolveBridgeChoiceFlag(bridge);
  const archiveNamed = typeof flags[archiveFlag] === "string" ? (flags[archiveFlag] as string) : null;
  const endingChosen =
    typeof flags[resolveBridgeChoiceFlagName(bridge)] === "string" ? (flags[resolveBridgeChoiceFlagName(bridge)] as string) : null;
  const bridgeChoice = typeof flags[choiceFlag] === "string" ? (flags[choiceFlag] as string) : null;
  const clueSent = flags[CH3_CLUE_EMAIL_SENT_FLAG] === true;
  const claudeSeen = flags[CLAUDE_SEEN_FLAG] === true;
  const commitSeen = flags[COMMIT_SEEN_FLAG] === true;
  const closingSeen = flags[CLOSING_SEEN_FLAG] === true;
  const tier = computeEndingTier(computeEndingScore(playerState?.chapters), ending.scoreThresholds);

  const catFile = useMemo(
    () => (Array.isArray(content.files) ? content.files.find((file) => file && file.programId === "cat-exe") ?? null : null),
    [content.files],
  );
  const catName = trimmed(catFile?.name) || "猫.exe";
  const repoId = trimmed(ending.commits?.repoId);
  const commits = useMemo(() => buildCommitEntries(ending.commits), [ending.commits]);
  const desktopConfig: ResolvedDesktopConfig = useMemo(
    () => resolveDesktopConfig(ending.desktop, catName),
    [ending.desktop, catName],
  );
  const hook = useMemo(() => resolveSeasonTwoHook(ending), [ending]);
  const hookSeen = isSeasonTwoHookSeen(flags, hook);
  const allDiscovered = hasDiscoveredAll(flags);
  const extraClaudeLines = deriveClaudeExtraLines(flags, claudeLines);
  const claudeCollapsed = claudeSeen || introLines.length === 0;
  const searchEnabled = claudeCollapsed;

  const [stage, setStage] = useState<FlowStage>(() => resolveInitialStage(flags));
  const [openWindows, setOpenWindows] = useState<WindowId[]>(() => resolveInitialWindows(flags, ending));
  const [startMenuOpen, setStartMenuOpen] = useState(false);
  const [claudeReopened, setClaudeReopened] = useState(false);
  const [visibleClaudeCount, setVisibleClaudeCount] = useState<number>(() =>
    claudeSeen ? introLines.length : Math.min(1, introLines.length),
  );
  const [seenEndings, setSeenEndings] = useState<string[]>(() => readSeenEndings());
  const [clockText, setClockText] = useState<string>(() => formatClock(new Date()));

  const autoMailRef = useRef(openWindows.includes("mail"));
  const autoHookRef = useRef(openWindows.includes("hook"));
  const startButtonRef = useRef<HTMLButtonElement | null>(null);
  const startMenuRef = useRef<HTMLDivElement | null>(null);
  const startMenuWasOpenRef = useRef(false);

  const focusWindow = useCallback((id: WindowId): void => {
    setOpenWindows((prev) => (prev[prev.length - 1] === id ? prev : [...prev.filter((item) => item !== id), id]));
  }, []);

  const openWindow = useCallback(
    (id: WindowId): void => {
      setStartMenuOpen(false);
      setOpenWindows((prev) => [...prev.filter((item) => item !== id), id]);
    },
    [],
  );

  const closeWindowById = useCallback((id: WindowId): void => {
    setOpenWindows((prev) => prev.filter((item) => item !== id));
  }, []);

  const closeWindow = useCallback(
    (id: WindowId): void => {
      if (id === "hook" && hook) {
        const game = useGameStore.getState();
        const chapter = game.state?.chapters[game.chapterId];
        if (chapter && chapter.flags[hook.flag] !== true) {
          game.setFlag(hook.flag, true, { immediate: true });
        }
      }
      closeWindowById(id);
    },
    [hook, closeWindowById],
  );

  // 时钟（现实时间）
  useEffect(() => {
    const timer = setInterval(() => setClockText(formatClock(new Date())), 30000);
    return () => clearInterval(timer);
  }, []);

  // Claude 三句逐句出现（第 1 句初始显示），随后缩成光标并写 claudeSeen（immediate）。
  useEffect(() => {
    if (claudeSeen || stage !== "desktop" || introLines.length === 0) return;
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    for (let index = 1; index < introLines.length; index += 1) {
      timers.push(setTimeout(() => setVisibleClaudeCount(index + 1), index * 900));
    }
    timers.push(
      setTimeout(() => {
        const game = useGameStore.getState();
        const chapter = game.state?.chapters[game.chapterId];
        if (chapter && chapter.flags[CLAUDE_SEEN_FLAG] !== true) {
          game.setFlag(CLAUDE_SEEN_FLAG, true, { immediate: true });
        }
      }, introLines.length * 900 + 500),
    );
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [claudeSeen, stage, introLines.length]);

  // 结局末屏出现时：记入 localStorage（跨周目）并写 flags.endingSeen = true（immediate）。
  useEffect(() => {
    if (stage !== "ending") return;
    const updated = recordEndingSeen(tier);
    setSeenEndings((prev) => (prev.length === updated.length && prev.every((item, i) => item === updated[i]) ? prev : updated));
    const game = useGameStore.getState();
    const chapter = game.state?.chapters[game.chapterId];
    if (chapter && chapter.flags[ENDING_SEEN_FLAG] !== true) {
      game.setFlag(ENDING_SEEN_FLAG, true, { immediate: true });
    }
  }, [stage, tier]);

  // 收束完成后回到桌面：自动打开邮件窗口（未寄出）。
  useEffect(() => {
    if (stage !== "desktop" || !commitSeen || !closingSeen || clueSent) return;
    if (autoMailRef.current) return;
    autoMailRef.current = true;
    openWindow("mail");
  }, [stage, commitSeen, closingSeen, clueSent, openWindow]);

  // 收束完成后回到桌面：自动弹出黑猫引子一次（未看过时）。
  useEffect(() => {
    if (stage !== "desktop") return;
    if (!shouldAutoOpenSeasonTwoHook(flags, ending)) return;
    if (autoHookRef.current) return;
    autoHookRef.current = true;
    openWindow("hook");
  }, [stage, flags, ending, openWindow]);

  // T-467（BUG-466-01）：离开 desktop 舞台（如进入 ending/closing）时收起开始菜单，
  // 返回桌面时不自动展开、不抢焦点。
  useEffect(() => {
    if (shouldResetStartMenu(stage, startMenuOpen)) setStartMenuOpen(false);
  }, [stage, startMenuOpen]);

  // T-465（BUG-463-01）：开始菜单展开时把焦点移入首个菜单项、收起时归还【开始】按钮，
  // 避免开始菜单节点在任务栏之后导致 Tab 先经过任务栏按钮。
  useEffect(() => {
    const isOpen = startMenuOpen && stage === "desktop";
    const wasOpen = startMenuWasOpenRef.current;
    startMenuWasOpenRef.current = isOpen;
    if (wasOpen === isOpen) return;
    const active = typeof document === "undefined" ? null : document.activeElement;
    let where: StartMenuFocusWhere = "elsewhere";
    if (active === startButtonRef.current) where = "start";
    else if (startMenuRef.current && active && startMenuRef.current.contains(active)) where = "menu";
    else if (!active || active === document.body) where = "lost";
    const move = resolveStartMenuFocusMove({ wasOpen, isOpen, where });
    if (move === "menu") {
      startMenuRef.current
        ?.querySelector<HTMLButtonElement>('[role="menuitem"]')
        ?.focus({ preventScroll: true });
    } else if (move === "start") {
      startButtonRef.current?.focus({ preventScroll: true });
    }
  }, [startMenuOpen, stage]);

  // T-465（BUG-463-01）：Escape 关闭开始菜单并把焦点归还【开始】按钮。
  useEffect(() => {
    if (!startMenuOpen || stage !== "desktop") return;
    const handleStartMenuKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        setStartMenuOpen(false);
        startButtonRef.current?.focus({ preventScroll: true });
      }
    };
    document.addEventListener("keydown", handleStartMenuKeyDown);
    return () => document.removeEventListener("keydown", handleStartMenuKeyDown);
  }, [startMenuOpen, stage]);

  const newsContext: NewsRenderContext = {
    choice: bridgeChoice,
    tier,
    endingChosen,
    archiveNamed,
  };

  const markDiscovery = useCallback((id: EndingDiscoveryId): void => {
    const game = useGameStore.getState();
    const chapter = game.state?.chapters[game.chapterId];
    const currentFlags = chapter?.flags ?? {};
    if (readNewsSearched(currentFlags).includes(id)) return;
    game.setFlag(NEWS_SEARCHED_FLAG, withNewsSearched(currentFlags, id), { immediate: true });
  }, []);

  const handleSearched = useCallback(
    (rawQuery: string, resultCount: number): void => {
      if (isZhougongMilestoneQuery(rawQuery, resultCount)) markDiscovery("zhougong");
    },
    [markDiscovery],
  );

  const handlePageOpened = useCallback(
    (pageId: string): void => {
      const id = milestoneForOpenedPage(pageId, search);
      if (id) markDiscovery(id);
    },
    [markDiscovery, search],
  );

  const markCommitSeen = useCallback((): void => {
    const game = useGameStore.getState();
    const chapter = game.state?.chapters[game.chapterId];
    if (chapter && chapter.flags[COMMIT_SEEN_FLAG] !== true) {
      game.setFlag(COMMIT_SEEN_FLAG, true, { immediate: true });
    }
  }, []);

  const finishClosing = useCallback((): void => {
    const game = useGameStore.getState();
    const chapter = game.state?.chapters[game.chapterId];
    if (chapter && chapter.flags[CLOSING_SEEN_FLAG] !== true) {
      game.setFlag(CLOSING_SEEN_FLAG, true, { immediate: true });
    }
    setStage("desktop");
  }, []);

  const openCat = (): void => openCatCross();

  // 桌面图标列表：内容 ending.desktop.icons + 流程解锁图标（邮件/未知来源附件/仓库）
  const desktopIcons: DesktopIconView[] = useMemo(() => {
    const list: DesktopIconView[] = [...desktopConfig.icons];
    const has = (id: DesktopIconId): boolean => list.some((icon) => icon.id === id);
    if ((closingSeen || clueSent) && !has("mail")) list.push({ id: "mail", label: "邮件" });
    if (closingSeen && hook && !has("hook")) list.push({ id: "hook", label: hook.windowTitle || "未知来源文件" });
    if (allDiscovered && repoId && !has("repo")) list.push({ id: "repo", label: repoId });
    return list;
  }, [desktopConfig.icons, closingSeen, clueSent, hook, allDiscovered, repoId]);

  const windowTitleFor = (id: WindowId): string => {
    switch (id) {
      case "computer":
        return "此电脑";
      case "browser":
        return "浏览器";
      case "documents":
        return "我的文档";
      case "recycle":
        return "回收站";
      case "repo":
        return repoId || "仓库";
      case "cat":
        return catName;
      case "mail":
        return "邮件";
      case "hook":
        return hook?.windowTitle || "未知来源文件";
      default:
        return "";
    }
  };

  const clueEmail = content.clueEmail;

  const renderWindowBody = (id: WindowId): ReactElement => {
    switch (id) {
      case "browser":
        return (
          <BrowserWindow
            search={search}
            context={newsContext}
            searchEnabled={searchEnabled}
            onSearched={handleSearched}
            onPageOpened={handlePageOpened}
          />
        );
      case "computer":
        return <ComputerWindowBody />;
      case "documents":
        return <DocumentsWindowBody />;
      case "recycle":
        return <RecycleWindowBody />;
      case "repo":
        return (
          <RepoView
            repoId={repoId}
            commits={commits}
            seen={commitSeen}
            onSeen={markCommitSeen}
            onContinue={() => setStage("ending")}
          />
        );
      case "cat":
        return <CatWindowBody catName={catName} hook={hook} closingSeen={closingSeen} />;
      case "mail":
        return (
          <ClueEmailBody
            headerText={trimmed(clueEmail?.headerText)}
            subject={trimmed(clueEmail?.subject)}
            text={typeof clueEmail?.text === "string" ? clueEmail.text : ""}
            sent={clueSent}
            onDone={() => {
              autoMailRef.current = true;
              closeWindowById("mail");
            }}
          />
        );
      case "hook":
        return hook ? (
          <SeasonTwoHookBody hook={hook} seenBefore={hookSeen} onClose={() => closeWindow("hook")} />
        ) : (
          <div className="xp-modern-placeholder" />
        );
      default:
        return <></>;
    }
  };

  const handleIconKey = (event: ReactKeyboardEvent<HTMLButtonElement>, id: WindowId): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      openWindow(id);
    }
  };

  const renderDesktop = (): ReactElement => {
    const showClaudeWindow = !claudeCollapsed || claudeReopened;
    const activeWindow = openWindows.length > 0 ? openWindows[openWindows.length - 1] : null;
    return (
      <div className="xp-desktop-2026" data-wallpaper={desktopConfig.wallpaper}>
        <Wallpaper wallpaper={desktopConfig.wallpaper} />
        <div className="xp-desktop-2026-surface">
          <div className="xp-2026-icons" role="group" aria-label="桌面图标">
            {desktopIcons.map((icon) => (
              <button
                key={icon.id}
                type="button"
                className={`xp-2026-icon xp-desktop-icon is-${icon.id} ${icon.id === "cat" ? "xp-2026-cat-exe" : ""}`}
                title={`${icon.label}（${iconOpenVerb}）`}
                aria-label={`${icon.label}（${iconOpenVerb}）`}
                onClick={() => {
                  if (shouldOpenIconOnTouchClick(touchMode)) openWindow(icon.id);
                }}
                onDoubleClick={() => openWindow(icon.id)}
                onKeyDown={(event) => handleIconKey(event, icon.id)}
              >
                <DesktopIconGlyph id={icon.id} />
                <span className="xp-2026-icon-label">{icon.label}</span>
                {icon.id === "repo" && <span className="xp-2026-icon-sub">仓库</span>}
              </button>
            ))}
          </div>

          <div className="xp-2026-windows" aria-label="打开的窗口">
            {openWindows.map((id, index) => (
              <ModernWindow
                key={id}
                id={id}
                title={windowTitleFor(id)}
                active={id === activeWindow}
                zIndex={20 + index}
                onFocus={() => focusWindow(id)}
                onClose={() => closeWindow(id)}
              >
                {renderWindowBody(id)}
              </ModernWindow>
            ))}
          </div>

          {showClaudeWindow && (
            <div className="xp-2026-claude-window" role="status" aria-live="polite" aria-label="Claude">
              <div className="xp-2026-claude-titlebar">
                <span className="xp-2026-claude-title">Claude</span>
                {claudeCollapsed && (
                  <button
                    type="button"
                    className="xp-modern-win-close"
                    aria-label="收起 Claude"
                    onClick={() => setClaudeReopened(false)}
                  >
                    ×
                  </button>
                )}
              </div>
              <div className="xp-2026-claude-lines">
                {introLines.slice(0, visibleClaudeCount).map((line, index) => (
                  <div key={index} className="xp-2026-claude-line">
                    {line}
                  </div>
                ))}
                {claudeCollapsed &&
                  extraClaudeLines.map((line, index) => (
                    <div key={`extra-${index}`} className="xp-2026-claude-line xp-2026-claude-extra-line">
                      {line}
                    </div>
                  ))}
              </div>
            </div>
          )}

          {claudeCollapsed && (
            <div className="xp-2026-claude-collapsed" aria-live="polite">
              {!claudeReopened && extraClaudeLines.length > 0 && (
                <div className="xp-2026-claude-extra">
                  {extraClaudeLines.map((line, index) => (
                    <div key={index} className="xp-2026-claude-bubble">
                      {line}
                    </div>
                  ))}
                </div>
              )}
              <button
                type="button"
                className="xp-2026-claude-launcher"
                aria-label="Claude"
                aria-expanded={claudeReopened}
                onClick={() => setClaudeReopened((prev) => !prev)}
              >
                <span className="xp-2026-claude-cursor" aria-hidden="true">
                  ▍
                </span>
                <span>Claude</span>
              </button>
            </div>
          )}
        </div>

        <div className="xp-2026-taskbar" role="toolbar" aria-label="任务栏">
          <button
            ref={startButtonRef}
            type="button"
            className="xp-2026-start"
            aria-haspopup="menu"
            aria-expanded={startMenuOpen}
            aria-controls={startMenuOpen ? "xp-2026-ending-startmenu" : undefined}
            onClick={() => setStartMenuOpen((prev) => !prev)}
          >
            开始
          </button>
          <div className="xp-2026-taskitems">
            {openWindows.map((id) => (
              <button
                key={id}
                type="button"
                className={`xp-2026-taskitem ${id === activeWindow ? "is-active" : ""}`}
                onClick={() => openWindow(id)}
              >
                {windowTitleFor(id)}
              </button>
            ))}
          </div>
          <div className="xp-2026-tray">
            {clueSent && (
              <span className="xp-2026-sent-tag" role="status">
                信已寄出
              </span>
            )}
            {canReviseBridge(flags, bridge) && (
              <button type="button" className="xp-2026-tray-btn xp-2026-revise-bridge" onClick={openBridgeRevise}>
                再看一次通道
              </button>
            )}
            <button type="button" className="xp-2026-tray-btn xp-2026-back-2003" onClick={hideEndingFlow}>
              回到 2003 桌面
            </button>
            <span className="xp-2026-clock" aria-label="时钟">
              {desktopConfig.taskbarLabel} {clockText}
            </span>
          </div>
        </div>

        {startMenuOpen && (
          <div
            ref={startMenuRef}
            id="xp-2026-ending-startmenu"
            className="xp-2026-startmenu"
            role="menu"
            aria-label="开始菜单"
          >
            {desktopIcons.map((icon) => (
              <button
                key={icon.id}
                type="button"
                role="menuitem"
                className="xp-2026-startmenu-item"
                onClick={() => openWindow(icon.id)}
              >
                {icon.label}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderEnding = (): ReactElement => {
    const tierConfig = resolveEndingTierConfig(ending, tier);
    const label = trimmed(tierConfig.label);
    const catLine = trimmed(tierConfig.catLine);
    const catNote = trimmed(tierConfig.catNote);
    const silent = tierConfig.catSilent === true || catLine.length === 0;
    const achievements = computeChapter3Achievements({
      flags,
      hintsUsed: (chapterStats as ChapterStats | null)?.hintsUsed ?? 0,
      seenEndings,
      tierIds,
      bridgeChoiceFlag: resolveBridgeChoiceFlag(bridge),
    });

    return (
      <div className={`xp-ending-final is-${tier}`} role="dialog" aria-modal="true" aria-label="结局">
        <div className="xp-ending-chair" aria-hidden="true">
          <span className="xp-ending-chair-back" />
          <span className="xp-ending-chair-seat" />
          <span className="xp-ending-chair-legs" />
        </div>
        <div className="xp-ending-cat" aria-hidden="true">
          <Chapter3CatArt pose={tier === "price" ? "lie" : "sit"} />
        </div>
        <div className="xp-ending-emptychair">
          {emptyChairLines.map((line, index) => (
            <div key={index} className="xp-ending-emptychair-line">
              {line}
            </div>
          ))}
        </div>
        <div className="xp-ending-tier">
          {label && <div className="xp-ending-tier-label">{label}</div>}
          {silent
            ? catNote && (
                <div className="xp-ending-cat-note" role="note">
                  {catNote}
                </div>
              )
            : catLine && (
                <div className="xp-ending-cat-line" role="note">
                  {catLine}
                </div>
              )}
        </div>
        <section className="xp-ending-achievements" aria-label="第三章成就">
          <div className="xp-ending-achievements-title">本章成就</div>
          {achievements.length > 0 ? (
            <ul className="xp-ending-achievements-list">
              {achievements.map((achievement) => (
                <li key={achievement.id} className="xp-ending-achievement">
                  <span className="xp-ending-achievement-name">{achievement.name}</span>
                  <span className="xp-ending-achievement-desc">{achievement.description}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="xp-ending-achievements-empty">（无）</div>
          )}
        </section>
        <div className="xp-ending-actions">
          <button
            type="button"
            className="xp-ending-cat-exe"
            title={`${catName}`}
            aria-label={`运行 ${catName}`}
            onClick={openCat}
            onDoubleClick={openCat}
          >
            <Chapter3CatArt pose="walk" />
            <span>{catName}</span>
          </button>
          <button type="button" className="xp-btn xp-btn-primary" onClick={() => setStage("closing")}>
            继续
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="xp-finale-overlay xp-finale-ending" role="dialog" aria-modal="true" aria-label="2026">
      {stage === "closing" ? (
        <ClosingScreen lines={closingLines} onDone={finishClosing} />
      ) : stage === "ending" ? (
        renderEnding()
      ) : (
        renderDesktop()
      )}
    </div>
  );
}
