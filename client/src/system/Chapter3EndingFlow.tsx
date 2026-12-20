import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactElement,
} from "react";
import type {
  BridgeConfig,
  ChapterContent,
  ChapterStats,
  EndingConfig,
  EndingSearchItem,
  EndingSearchResult,
  Flags,
} from "../api/types";
import { Chapter3CatArt } from "../components/Chapter3CatArt";
import {
  CH3_CLUE_EMAIL_SENT_FLAG,
  CLAUDE_SEEN_FLAG,
  CLOSING_SEEN_FLAG,
  COMMIT_SEEN_FLAG,
  ENDING_SEEN_FLAG,
  NEWS_SEARCHED_FLAG,
  buildYearlyCommits,
  canReviseBridge,
  computeChapter3Achievements,
  computeEndingScore,
  computeEndingTier,
  deriveClaudeExtraLines,
  findSearchKeyword,
  findSearchResult,
  getSearchItems,
  hasSearchedAllMain,
  readNewsSearched,
  readSeenEndings,
  recordEndingSeen,
  resolveArchiveFlag,
  resolveBridgeChoiceFlag,
  resolveBridgeChoiceFlagName,
  resolveEndingTierConfig,
  resolveEndingTierIds,
  resolveNewsItemDisplay,
  withNewsSearched,
  type NewsRenderContext,
  type ResolvedSearchKeyword,
  type YearlyCommitEntry,
} from "../lib/chapter3Ending";
import { useGameStore } from "../state/gameStore";
import { useMailSession } from "../state/mailSession";
import { useUiStore } from "../state/uiStore";

type FlowView = "desktop" | "repo" | "ending" | "closing" | "email";

type SearchOutcome =
  | { kind: "idle" }
  | { kind: "none"; query: string }
  | { kind: "results"; keyword: ResolvedSearchKeyword; result: EndingSearchResult | null; items: EndingSearchItem[] };

interface ReadingState {
  item: EndingSearchItem;
  title: string;
  snippet: string;
  body: string;
}

function trimmed(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

function resolveInitialView(flags: Flags): FlowView {
  if (flags[CH3_CLUE_EMAIL_SENT_FLAG] === true) return "desktop";
  if (flags[COMMIT_SEEN_FLAG] === true && flags[CLOSING_SEEN_FLAG] === true) return "email";
  if (flags[COMMIT_SEEN_FLAG] === true) return "ending";
  return "desktop";
}

function kindLabel(kind: string | undefined): string {
  switch (kind) {
    case "main":
      return "报道";
    case "brief":
      return "简讯";
    case "comment":
      return "评论";
    case "page":
      return "页面";
    default:
      return "";
  }
}

// ---------- 每年一条 commit 视图 ----------

interface RepoViewProps {
  repoId: string;
  commits: YearlyCommitEntry[];
  seen: boolean;
  onSeen: () => void;
  onContinue: () => void;
  onBack: () => void;
}

function RepoView({ repoId, commits, seen, onSeen, onContinue, onBack }: RepoViewProps): ReactElement {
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
        <button type="button" className="xp-2026-link" onClick={onBack}>
          返回
        </button>
        <span className="xp-repo-2026-name">{repoId}</span>
      </div>
      <div
        className="xp-repo-2026-list"
        ref={listRef}
        onScroll={checkBottom}
        role="list"
        aria-label="提交记录"
      >
        {commits.map((entry) => (
          <div key={entry.year} className={`xp-repo-2026-item ${entry.current ? "is-current" : ""}`} role="listitem">
            <span className="xp-repo-2026-date">{entry.dateTime}</span>
            <span className="xp-repo-2026-author">{entry.author}</span>
            <span className="xp-repo-2026-msg">{entry.message}</span>
          </div>
        ))}
        <div className="xp-repo-2026-foot">
          <button type="button" className="xp-btn xp-btn-small" onClick={scrollToBottom}>
            到底了
          </button>
        </div>
      </div>
      <div className="xp-repo-2026-actions">
        {seen && (
          <button type="button" className="xp-btn xp-btn-primary" onClick={onContinue}>
            继续
          </button>
        )}
      </div>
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

// ---------- 现实邮箱页（clueEmail） ----------

interface ClueEmailPageProps {
  headerText: string;
  subject: string;
  text: string;
  sent: boolean;
  onDone: () => void;
}

function ClueEmailPage({ headerText, subject, text, sent, onDone }: ClueEmailPageProps): ReactElement {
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
    <div className="xp-clueemail-screen">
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
            {realEmailSentTo ? (
              <div className="xp-clueemail-sent-line">邮件已发送至：{realEmailSentTo}</div>
            ) : null}
            <div className="xp-clueemail-sent-line">已寄出，请查收你的邮箱（若未收到请检查垃圾邮件箱）。</div>
            {realEmailError && (
              <div className="xp-clueemail-error" role="alert">
                {realEmailError}
              </div>
            )}
            <div className="xp-clueemail-actions">
              <button
                type="button"
                className="xp-btn xp-btn-primary"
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
            <button type="submit" className="xp-btn xp-btn-primary" disabled={sending}>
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

interface EndingFlowProps {
  content: ChapterContent;
  ending: EndingConfig;
  bridge: BridgeConfig;
  flags: Flags;
}

/**
 * 回到 2026 结局层（全屏，z-index 低于 Modal 1000，便于结算 Modal 覆盖）：
 * Claude 三句逐句出现 → 搜索 12 词（4 主线词记入 newsSearched；0 条主线词补第四句；四词齐补“还有一处。”并解锁 wk-01 仓库）
 * → 每年一条 commit（滚到底写 commitSeen）→ 结局三档末屏（空椅子底稿 + 档位文案/静默黑猫 + 第三章成就 + 猫.exe）
 * → 黑屏 3 秒 closingLines → 现实邮箱页 clueEmail（发送成功后写 clueEmailSent，触发 M3 第三章/通关结算）。
 */
export function EndingFlow({ content, ending, bridge, flags }: EndingFlowProps): ReactElement {
  const setFlag = useGameStore((s) => s.setFlag);
  const playerState = useGameStore((s) => s.state);
  const chapterStats = useGameStore((s) => s.state?.chapters[s.chapterId]?.stats ?? null);
  const hideEndingFlow = useUiStore((s) => s.hideEndingFlow);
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
  const endingChosen = typeof flags[resolveBridgeChoiceFlagName(bridge)] === "string" ? (flags[resolveBridgeChoiceFlagName(bridge)] as string) : null;
  const bridgeChoice = typeof flags[choiceFlag] === "string" ? (flags[choiceFlag] as string) : null;
  const clueSent = flags[CH3_CLUE_EMAIL_SENT_FLAG] === true;
  const claudeSeen = flags[CLAUDE_SEEN_FLAG] === true;
  const commitSeen = flags[COMMIT_SEEN_FLAG] === true;
  const tier = computeEndingTier(computeEndingScore(playerState?.chapters), ending.scoreThresholds);

  const catFile = useMemo(
    () => (Array.isArray(content.files) ? content.files.find((file) => file && file.programId === "cat-exe") ?? null : null),
    [content.files],
  );
  const catName = trimmed(catFile?.name) || "猫.exe";
  const repoId = trimmed(ending.commits?.repoId);
  const commits = useMemo(() => buildYearlyCommits(ending.commits), [ending.commits]);
  const allMainSearched = hasSearchedAllMain(flags, search);
  const extraClaudeLines = deriveClaudeExtraLines(flags, search, claudeLines);
  const claudeCollapsed = claudeSeen || introLines.length === 0;

  const [view, setView] = useState<FlowView>(() => resolveInitialView(flags));
  const [visibleClaudeCount, setVisibleClaudeCount] = useState<number>(() =>
    claudeSeen ? introLines.length : Math.min(1, introLines.length),
  );
  const [queryInput, setQueryInput] = useState("");
  const [searchOutcome, setSearchOutcome] = useState<SearchOutcome>({ kind: "idle" });
  const [reading, setReading] = useState<ReadingState | null>(null);
  const [seenEndings, setSeenEndings] = useState<string[]>(() => readSeenEndings());

  // Claude 三句逐句出现（第 1 句初始显示），随后缩成光标并写 claudeSeen（immediate）。
  useEffect(() => {
    if (claudeSeen || view !== "desktop" || introLines.length === 0) return;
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
  }, [claudeSeen, view, introLines.length]);

  // 结局末屏出现时：记入 localStorage（跨周目）并写 flags.endingSeen = true（immediate）。
  useEffect(() => {
    if (view !== "ending") return;
    const updated = recordEndingSeen(tier);
    setSeenEndings((prev) => (prev.length === updated.length && prev.every((item, i) => item === updated[i]) ? prev : updated));
    const game = useGameStore.getState();
    const chapter = game.state?.chapters[game.chapterId];
    if (chapter && chapter.flags[ENDING_SEEN_FLAG] !== true) {
      game.setFlag(ENDING_SEEN_FLAG, true, { immediate: true });
    }
  }, [view, tier]);

  const newsContext: NewsRenderContext = {
    choice: bridgeChoice,
    tier,
    endingChosen,
    archiveNamed,
  };

  const handleSearch = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (!claudeCollapsed || !search) return;
    const raw = queryInput;
    const keyword = findSearchKeyword(raw, search);
    setReading(null);
    if (!keyword) {
      setSearchOutcome({ kind: "none", query: raw.trim() });
      return;
    }
    if (keyword.main) {
      const before = readNewsSearched(flags);
      if (!before.includes(keyword.id)) {
        setFlag(NEWS_SEARCHED_FLAG, withNewsSearched(flags, keyword.id), { immediate: true });
      }
    }
    const result = findSearchResult(search, keyword);
    const items = getSearchItems(result);
    if (items.length === 0) {
      // 0 条：只显示 noResultText（不给联想词，如搜“周工”）。
      setSearchOutcome({ kind: "none", query: keyword.keyword });
      return;
    }
    setSearchOutcome({ kind: "results", keyword, result, items });
  };

  const openItem = (item: EndingSearchItem): void => {
    const display = resolveNewsItemDisplay(search, item, newsContext);
    setReading({ item, ...display });
  };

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
    setView("email");
  }, []);

  const openCat = (): void => openCatCross();

  const handleIconKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      openCat();
    }
  };

  const renderOutcome = (): ReactElement | null => {
    if (searchOutcome.kind === "idle") return null;
    if (searchOutcome.kind === "none") {
      return (
        <div className="xp-2026-noresult" role="status">
          {search?.noResultText ?? "没有找到相关结果"}
        </div>
      );
    }
    return (
      <ul className="xp-2026-result-list" aria-label="搜索结果">
        {searchOutcome.items.map((item) => {
          const display = resolveNewsItemDisplay(search, item, newsContext);
          const label = kindLabel(item.kind);
          return (
            <li key={item.id} className="xp-2026-result-li">
              <button type="button" className="xp-2026-result-item" onClick={() => openItem(item)}>
                {label && <span className="xp-2026-result-kind">{label}</span>}
                <span className="xp-2026-result-title">{display.title}</span>
                {display.snippet && display.snippet !== display.title && (
                  <span className="xp-2026-result-snippet">{display.snippet}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    );
  };

  const renderReading = (): ReactElement => {
    if (!reading) return <></>;
    return (
      <article className="xp-2026-reading" aria-label={reading.title}>
        <button type="button" className="xp-2026-link xp-2026-reading-back" onClick={() => setReading(null)}>
          返回结果
        </button>
        <h2 className="xp-2026-reading-title">{reading.title}</h2>
        {reading.snippet && reading.snippet !== reading.title && reading.snippet !== reading.body && (
          <div className="xp-2026-reading-snippet">{reading.snippet}</div>
        )}
        {reading.body && reading.body !== reading.title && <pre className="xp-2026-reading-body">{reading.body}</pre>}
      </article>
    );
  };

  const renderDesktop = (): ReactElement => (
    <div className="xp-desktop-2026">
      <div className="xp-2026-topbar">
        <div className="xp-2026-topbar-left">
          {clueSent && (
            <span className="xp-2026-sent-tag" role="status">
              信已寄出
            </span>
          )}
        </div>
        <div className="xp-2026-topbar-right">
          {clueSent && (
            <button type="button" className="xp-2026-link" onClick={() => setView("email")}>
              查看那封信
            </button>
          )}
          {canReviseBridge(flags, bridge) && (
            <button type="button" className="xp-2026-link xp-2026-revise-bridge" onClick={openBridgeRevise}>
              再看一次通道
            </button>
          )}
          <button type="button" className="xp-2026-link" onClick={hideEndingFlow}>
            回到 2003 桌面
          </button>
        </div>
      </div>

      <div className="xp-2026-icons" aria-label="桌面图标">
        <div className="xp-2026-icon is-folder" role="img" aria-label="文件夹">
          <span className="xp-2026-folder-glyph" aria-hidden="true" />
          <span className="xp-2026-icon-label">文件夹</span>
        </div>
        {commitSeen && (
          <button
            type="button"
            className="xp-2026-icon xp-2026-cat-exe"
            title={`${catName}（双击打开）`}
            aria-label={`${catName}（双击打开）`}
            onDoubleClick={openCat}
            onKeyDown={handleIconKey}
          >
            <Chapter3CatArt pose="walk" className="xp-2026-icon-cat" />
            <span className="xp-2026-icon-label">{catName}</span>
          </button>
        )}
      </div>

      <div className="xp-2026-cat" aria-hidden="true">
        <Chapter3CatArt pose="sit" />
      </div>

      <div className="xp-2026-main">
        <div className="xp-2026-search">
          <form className="xp-2026-search-form" onSubmit={handleSearch}>
            <input
              className="xp-2026-search-input"
              type="text"
              value={queryInput}
              onChange={(event) => setQueryInput(event.target.value)}
              placeholder={search?.placeholder ?? "搜索…"}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={!claudeCollapsed}
              aria-label="搜索"
            />
            <button
              type="submit"
              className="xp-2026-search-btn"
              disabled={!claudeCollapsed || queryInput.trim().length === 0}
            >
              搜索
            </button>
          </form>
          {claudeCollapsed && (
            <div className="xp-2026-claude-collapsed" aria-live="polite">
              <span className="xp-2026-claude-cursor" aria-hidden="true">
                ▍
              </span>
              {extraClaudeLines.length > 0 && (
                <div className="xp-2026-claude-extra">
                  {extraClaudeLines.map((line, index) => (
                    <div key={index} className="xp-2026-claude-bubble">
                      {line}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="xp-2026-results">{reading ? renderReading() : renderOutcome()}</div>
          {allMainSearched && repoId && (
            <button type="button" className="xp-2026-repo-entry" onClick={() => setView("repo")}>
              <span className="xp-2026-repo-entry-name">{repoId}</span>
              <span className="xp-2026-repo-entry-sub">仓库</span>
            </button>
          )}
        </div>
      </div>

      {!claudeCollapsed && (
        <div className="xp-2026-claude-window" role="status" aria-live="polite" aria-label="Claude">
          <div className="xp-2026-claude-title">Claude</div>
          <div className="xp-2026-claude-lines">
            {introLines.slice(0, visibleClaudeCount).map((line, index) => (
              <div key={index} className="xp-2026-claude-line">
                {line}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );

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
          <button type="button" className="xp-btn xp-btn-primary" onClick={() => setView("closing")}>
            继续
          </button>
        </div>
      </div>
    );
  };

  const clueEmail = content.clueEmail;

  return (
    <div className="xp-finale-overlay xp-finale-ending" role="dialog" aria-modal="true" aria-label="2026">
      {view === "closing" ? (
        <ClosingScreen lines={closingLines} onDone={finishClosing} />
      ) : view === "email" ? (
        <ClueEmailPage
          headerText={trimmed(clueEmail?.headerText)}
          subject={trimmed(clueEmail?.subject)}
          text={typeof clueEmail?.text === "string" ? clueEmail.text : ""}
          sent={clueSent}
          onDone={() => setView("desktop")}
        />
      ) : view === "ending" ? (
        renderEnding()
      ) : view === "repo" ? (
        <div className="xp-desktop-2026 xp-desktop-2026--repo">
          <RepoView
            repoId={repoId}
            commits={commits}
            seen={commitSeen}
            onSeen={markCommitSeen}
            onContinue={() => setView("ending")}
            onBack={() => setView("desktop")}
          />
        </div>
      ) : (
        renderDesktop()
      )}
    </div>
  );
}
