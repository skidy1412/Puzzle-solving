import { Fragment, useState, type FormEvent, type ReactElement } from "react";
import type { Flags, WebSearchConfig, WebSearchPage } from "../api/types";
import { PixelIcon } from "../components/PixelIcon";
import { SafeHtml } from "../components/SafeHtml";
import {
  BACK_TO_BODY_LABEL,
  COLLECTED_HINT_TEXT,
  findWebPage,
  formatClippingCountLabel,
  getClippingStatus,
  getCollectedPages,
  getViewSourceLabel,
  hasSourceHtml,
  isClueCollected,
  nextNewsClues,
  searchWebPages,
  shouldMarkUnlockPageViewed,
  ZHOUYI_LOG_VIEWED_FLAG,
} from "../lib/webSearch";
import { useGameStore } from "../state/gameStore";

interface WebSearchViewProps {
  config: WebSearchConfig;
}

type SearchView =
  | { kind: "home" }
  | { kind: "results"; query: string }
  | { kind: "clipping" }
  | { kind: "article"; pageId: string; from: "results" | "clipping" | "home"; query: string };

type ArticleView = Extract<SearchView, { kind: "article" }>;

const EMPTY_FLAGS: Flags = {};

/**
 * M2（8.3.6）：2026 浏览器 · 旧闻检索（搜索首页 / 结果 / 文章 / 查看源代码 / 剪报夹）。
 * 纯前端离线检索，不发起任何真实网络请求；新闻、关键词、提示文案全部来自 content.webSearch。
 */
export function WebSearchView({ config }: WebSearchViewProps): ReactElement {
  const flags = useGameStore((s) => s.state?.chapters[s.chapterId]?.flags ?? EMPTY_FLAGS);
  const setFlags = useGameStore((s) => s.setFlags);

  const [input, setInput] = useState("");
  const [view, setView] = useState<SearchView>({ kind: "home" });
  const [showSource, setShowSource] = useState(false);

  const engineName = config.engineName?.trim() || "旧闻检索";
  const placeholder = config.placeholder ?? "";
  const searchLabel = config.searchLabel?.trim() || "搜索";
  const noResultText = config.noResultText?.trim() || "没有找到相关内容。换个关键词试试。";
  const hotKeywords = Array.isArray(config.hotKeywords)
    ? config.hotKeywords.filter((keyword): keyword is string => typeof keyword === "string" && keyword.trim().length > 0)
    : [];

  const clippingCountLabel = formatClippingCountLabel(config, flags);
  const clippingStatus = getClippingStatus(config, flags);
  const collectedPages = getCollectedPages(config, flags);

  const runSearch = (raw: string): void => {
    const query = raw.trim();
    if (!query) return;
    setInput(query);
    setShowSource(false);
    setView({ kind: "results", query });
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    runSearch(input);
  };

  const goHome = (): void => {
    setShowSource(false);
    setView({ kind: "home" });
  };

  const openClipping = (): void => {
    setShowSource(false);
    setView({ kind: "clipping" });
  };

  const openArticle = (pageId: string, from: "results" | "clipping" | "home", query: string): void => {
    setShowSource(false);
    setView({ kind: "article", pageId, from, query });
    // BUG-002：打开解锁页（周工日志，取自 gate.unlockPageId）后写一次性标记，黑猫据此知道玩家看过了。
    // 该组件仅在 2026 旧闻检索场景渲染，不影响其他页面；已写过则跳过（幂等、立即保存、刷新后保留）。
    const game = useGameStore.getState();
    const currentFlags = game.state?.chapters[game.chapterId]?.flags ?? {};
    if (shouldMarkUnlockPageViewed(config, currentFlags, pageId)) {
      game.setFlag(ZHOUYI_LOG_VIEWED_FLAG, true, { immediate: true });
    }
  };

  const collect = (pageId: string): void => {
    const game = useGameStore.getState();
    const currentFlags = game.state?.chapters[game.chapterId]?.flags ?? {};
    setFlags({ newsClues: nextNewsClues(currentFlags, pageId) }, { immediate: true });
  };

  const renderSearchForm = (compact: boolean): ReactElement => (
    <form className={`xp-websearch-form${compact ? " is-compact" : ""}`} onSubmit={handleSubmit}>
      <input
        className="xp-input xp-websearch-input"
        type="text"
        value={input}
        onChange={(event) => setInput(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        aria-label="搜索关键词"
      />
      <button type="submit" className="xp-btn xp-btn-primary xp-websearch-submit">
        {searchLabel}
      </button>
    </form>
  );

  const renderHome = (): ReactElement => (
    <div className="xp-websearch-home">
      <h1 className="xp-websearch-logo">
        <PixelIcon name="browser" size={36} />
        <span>{engineName}</span>
      </h1>
      {renderSearchForm(false)}
      {hotKeywords.length > 0 && (
        <div className="xp-websearch-hot">
          <span>热门关键词：</span>
          {hotKeywords.map((keyword, index) => (
            <Fragment key={keyword}>
              {index > 0 && <span className="xp-websearch-hot-sep"> / </span>}
              <button
                type="button"
                className="xp-linkbtn xp-websearch-hot-item"
                onClick={() => runSearch(keyword)}
              >
                {keyword}
              </button>
            </Fragment>
          ))}
        </div>
      )}
      {clippingStatus.complete && <p className="xp-websearch-hint">{COLLECTED_HINT_TEXT}</p>}
    </div>
  );

  const renderResults = (query: string): ReactElement => {
    const outcome = searchWebPages(config, query, flags);
    return (
      <div className="xp-websearch-results">
        {renderSearchForm(true)}
        {outcome.locked ? (
          <div className="xp-websearch-lock" role="status">
            {outcome.message}
          </div>
        ) : outcome.pages.length === 0 ? (
          <div className="xp-websearch-empty">{noResultText}</div>
        ) : (
          <ul className="xp-websearch-result-list">
            {outcome.pages.map((page) => (
              <li key={page.id}>
                <button
                  type="button"
                  className="xp-websearch-result"
                  onClick={() => openArticle(page.id, "results", query)}
                >
                  <span className="xp-websearch-result-title">{page.title}</span>
                  <span className="xp-websearch-result-meta">
                    {page.source} · {page.date}
                  </span>
                  <span className="xp-websearch-result-snippet">{page.snippet}</span>
                  <span className="xp-websearch-result-url">{page.url}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  const renderClipping = (): ReactElement => {
    const title = config.clipping?.title?.trim() || "剪报夹";
    if (clippingStatus.empty) {
      return (
        <div className="xp-websearch-clipping">
          <h2 className="xp-websearch-clipping-title">{title}</h2>
          <div className="xp-websearch-empty">{clippingStatus.text}</div>
        </div>
      );
    }
    return (
      <div className="xp-websearch-clipping">
        <h2 className="xp-websearch-clipping-title">{title}</h2>
        <p className={clippingStatus.complete ? "xp-websearch-clipping-complete" : "xp-websearch-clipping-incomplete"}>
          {clippingStatus.text}
        </p>
        {clippingStatus.complete && <p className="xp-websearch-hint">{COLLECTED_HINT_TEXT}</p>}
        <ul className="xp-websearch-result-list">
          {collectedPages.map((page) => (
            <li key={page.id}>
              <button
                type="button"
                className="xp-websearch-result"
                onClick={() => openArticle(page.id, "clipping", "")}
              >
                <span className="xp-websearch-result-title">{page.title}</span>
                <span className="xp-websearch-result-meta">
                  {page.source} · {page.date}
                </span>
                <span className="xp-websearch-result-snippet">{page.snippet}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  const renderArticle = (article: ArticleView): ReactElement => {
    const page: WebSearchPage | null = findWebPage(config, article.pageId);
    const goBack = (): void => {
      setShowSource(false);
      if (article.from === "clipping") setView({ kind: "clipping" });
      else if (article.from === "results") setView({ kind: "results", query: article.query });
      else setView({ kind: "home" });
    };
    if (!page) {
      return (
        <div className="xp-websearch-article-page">
          <div className="xp-websearch-article-nav">
            <button type="button" className="xp-linkbtn" onClick={goBack}>
              ← 返回
            </button>
          </div>
          <div className="xp-websearch-empty">{noResultText}</div>
        </div>
      );
    }
    const backLabel =
      article.from === "clipping" ? "← 返回剪报夹" : article.from === "results" ? "← 返回结果" : "← 返回搜索";
    const collected = isClueCollected(flags, page.id);
    const sourceAvailable = hasSourceHtml(page);
    const sourceHint = page.sourceHint?.trim() ?? "";
    const sourceBody = page.sourceHtml ?? "";

    return (
      <div className="xp-websearch-article-page">
        <div className="xp-websearch-article-nav">
          <button type="button" className="xp-linkbtn" onClick={goBack}>
            {backLabel}
          </button>
        </div>
        <header className="xp-websearch-article-head">
          <h1 className="xp-websearch-article-title">{page.title}</h1>
          <div className="xp-websearch-article-meta">
            {page.source} · {page.date}
          </div>
          <div className="xp-websearch-article-url">{page.url}</div>
        </header>

        {showSource && sourceAvailable ? (
          <div className="xp-websearch-source-wrap">
            <div className="xp-websearch-source-bar">
              <span>页面源代码</span>
              <button type="button" className="xp-btn xp-btn-small" onClick={() => setShowSource(false)}>
                {BACK_TO_BODY_LABEL}
              </button>
            </div>
            <pre className="xp-websearch-source" aria-label="页面源代码">
              <code>{sourceBody}</code>
            </pre>
          </div>
        ) : (
          <SafeHtml html={page.html} />
        )}

        <div className="xp-websearch-article-actions">
          {page.collectible === true &&
            (collected ? (
              <button type="button" className="xp-btn xp-btn-small xp-websearch-collected" disabled>
                已收藏
              </button>
            ) : (
              <button
                type="button"
                className="xp-btn xp-btn-small xp-btn-primary"
                onClick={() => collect(page.id)}
              >
                收藏线索
              </button>
            ))}
          {sourceAvailable && !showSource && sourceHint.length === 0 && (
            <button type="button" className="xp-btn xp-btn-small" onClick={() => setShowSource(true)}>
              {getViewSourceLabel(page)}
            </button>
          )}
        </div>

        {sourceAvailable && !showSource && sourceHint.length > 0 && (
          <div className="xp-websearch-sourcehint-row">
            <button
              type="button"
              className="xp-websearch-sourcehint"
              onClick={() => setShowSource(true)}
            >
              {sourceHint}
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderBody = (): ReactElement => {
    switch (view.kind) {
      case "home":
        return renderHome();
      case "results":
        return renderResults(view.query);
      case "clipping":
        return renderClipping();
      case "article":
        return renderArticle(view);
      default:
        return renderHome();
    }
  };

  return (
    <div className="xp-browser xp-websearch">
      <div className="xp-websearch-toolbar">
        <div className="xp-websearch-brand">
          <PixelIcon name="browser" size={18} />
          <strong>{engineName}</strong>
        </div>
        <div className="xp-websearch-toolbar-actions">
          {view.kind !== "home" && (
            <button type="button" className="xp-btn xp-btn-small" onClick={goHome}>
              搜索首页
            </button>
          )}
          <button type="button" className="xp-btn xp-btn-small xp-websearch-clip-btn" onClick={openClipping}>
            {clippingCountLabel}
          </button>
        </div>
      </div>
      <div className="xp-browser-viewport xp-websearch-viewport">{renderBody()}</div>
    </div>
  );
}
