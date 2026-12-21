import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from "react";
import { resolveWalkthrough, validatePuzzle } from "../api/client";
import type { Hint } from "../api/types";
import { useGameStore } from "../state/gameStore";
import { CatSprite } from "./CatSprite";
import { CHAPTER_02_ID, isChapter02Progress, readNewsTotal } from "./chapter02";
import { CHAPTER_03_ID, readCh3Thresholds } from "./chapter03";
import { MAX_AGENT_INPUT_LENGTH, handleFreeInput, handleQuickAction } from "./engine";
import { buildAgentChatPayload, requestAgentLlmReply } from "./llm";
import {
  CAT_WIDTH,
  TASKBAR_HEIGHT_FALLBACK,
  ZERO_INSETS,
  clampAgentPosition,
  computeAgentLayout,
  defaultAgentPosition,
  isKeyboardCompactViewport,
  readStoredAgentPosition,
  resolveAgentViewport,
  viewportsEqual,
  writeStoredAgentPosition,
  type AgentPosition,
  type AgentViewportState,
  type ViewportInsets,
  type ViewportSize,
} from "./position";
import {
  resolvePassphraseFreeInput,
  type PassphraseDecision,
  type PassphraseStoreDeps,
} from "./passphrase";
import { evaluateProactive, type ProactiveMessage } from "./proactive";
import { appendWalkthroughHint, shouldAppendWalkthroughHint } from "./persona";
import { toAgentProgress } from "./progress";
import { resolveSilenceFreeInput } from "./silence";
import {
  WALKTHROUGH_ERROR_TEXT,
  isWalkthroughCodeAttempt,
  resolveWalkthroughCode,
  type WalkthroughDecision,
  type WalkthroughDeps,
} from "./walkthrough";
import {
  getAgentSessionGeneration,
  getAgentSessionTracker,
  noteAgentActivity,
  setAgentSessionTracker,
} from "./session";
import type { AgentProgress, QuickAction } from "./types";
import "./agent.css";

interface ChatItem {
  id: string;
  role: "user" | "assistant";
  content: string;
}

/** 消息 id 序号（纯 UI 展示用）。会话级 tracker 见 ./session.ts（重置进度时由 resetAllProgress 清空）。 */
let messageSeq = 0;

const DRAG_THRESHOLD = 5;
/** 触屏手指抖动更大：阈值略放大，避免轻点被误判为拖动。 */
const DRAG_THRESHOLD_TOUCH = 8;
/** 触屏拖动结束后抑制随后的 click（部分移动浏览器 click 略晚于 pointerup）。 */
const TOUCH_CLICK_SUPPRESS_MS = 350;
/** 输入框聚焦/失焦后补一次视口读取（部分浏览器 visualViewport 更新略滞后于键盘动画）。 */
const VIEWPORT_SYNC_DELAY_MS = 320;
const BUBBLE_HIDE_MS = 8000;
const IDLE_CHECK_MS = 30_000;
const MAX_UI_HISTORY = 80;
/** LLM 调用失败后短暂冷却：避免未配置/不可达时每次自由输入都重复请求（浏览器网络日志也只有一个 503）。 */
const LLM_RETRY_COOLDOWN_MS = 60_000;

interface AgentViewportSnapshot {
  viewport: AgentViewportState;
  insets: ViewportInsets;
}

function insetsEqual(a: ViewportInsets, b: ViewportInsets): boolean {
  return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
}

/** 用隐藏探针读取 CSS env(safe-area-inset-*) 的像素值（SSR/无 document 时返回 0）。 */
function readSafeAreaInsets(): ViewportInsets {
  if (typeof window === "undefined" || typeof document === "undefined" || !document.body) {
    return ZERO_INSETS;
  }
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.position = "fixed";
  probe.style.left = "0";
  probe.style.top = "0";
  probe.style.width = "0";
  probe.style.height = "0";
  probe.style.visibility = "hidden";
  probe.style.pointerEvents = "none";
  probe.style.paddingTop = "env(safe-area-inset-top, 0px)";
  probe.style.paddingRight = "env(safe-area-inset-right, 0px)";
  probe.style.paddingBottom = "env(safe-area-inset-bottom, 0px)";
  probe.style.paddingLeft = "env(safe-area-inset-left, 0px)";
  document.body.appendChild(probe);
  let computed: CSSStyleDeclaration | null = null;
  try {
    computed = window.getComputedStyle(probe);
  } catch {
    computed = null;
  }
  const parse = (value: string | undefined): number => {
    const parsed = Number.parseFloat(value ?? "");
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };
  const insets: ViewportInsets = computed
    ? {
        top: parse(computed.paddingTop),
        right: parse(computed.paddingRight),
        bottom: parse(computed.paddingBottom),
        left: parse(computed.paddingLeft),
      }
    : ZERO_INSETS;
  probe.remove();
  return insets;
}

function readViewportSnapshot(): AgentViewportSnapshot {
  const win = typeof window === "undefined" ? null : window;
  return { viewport: resolveAgentViewport(win), insets: readSafeAreaInsets() };
}

function useAgentViewport(): AgentViewportSnapshot & { refresh: () => void } {
  const [snapshot, setSnapshot] = useState<AgentViewportSnapshot>(readViewportSnapshot);

  const refresh = useCallback((): void => {
    const next = readViewportSnapshot();
    setSnapshot((prev) =>
      viewportsEqual(prev.viewport, next.viewport) && insetsEqual(prev.insets, next.insets) ? prev : next,
    );
  }, []);

  useEffect(() => {
    refresh();
    if (typeof window === "undefined") return;
    const win = window;
    const vv = win.visualViewport;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    const onResize = (): void => refresh();
    const onOrientation = (): void => {
      refresh();
      if (settleTimer !== null) clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        settleTimer = null;
        refresh();
      }, VIEWPORT_SYNC_DELAY_MS);
    };
    win.addEventListener("resize", onResize);
    win.addEventListener("orientationchange", onOrientation);
    vv?.addEventListener("resize", onResize);
    vv?.addEventListener("scroll", onResize);
    return () => {
      if (settleTimer !== null) clearTimeout(settleTimer);
      win.removeEventListener("resize", onResize);
      win.removeEventListener("orientationchange", onOrientation);
      vv?.removeEventListener("resize", onResize);
      vv?.removeEventListener("scroll", onResize);
    };
  }, [refresh]);

  return { ...snapshot, refresh };
}

function getSessionStorage(): Storage | null {
  try {
    return typeof window !== "undefined" ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function initialPosition(viewport: AgentViewportState, insets: ViewportInsets): AgentPosition {
  const visible: ViewportSize = { width: viewport.width, height: viewport.height };
  const stored = readStoredAgentPosition(getSessionStorage());
  return stored
    ? clampAgentPosition(stored.x, stored.y, visible, insets)
    : defaultAgentPosition(visible, TASKBAR_HEIGHT_FALLBACK, insets);
}

/** 当前章节 id：chapterId 或当前内容 id 任一为 chapter-02 / chapter-03 即视为对应章节。 */
function resolveAgentChapterId(snapshot: { chapterId: string; content: { id?: string } | null }): string {
  if (snapshot.chapterId === CHAPTER_02_ID || snapshot.content?.id === CHAPTER_02_ID) return CHAPTER_02_ID;
  if (snapshot.chapterId === CHAPTER_03_ID || snapshot.content?.id === CHAPTER_03_ID) return CHAPTER_03_ID;
  return snapshot.chapterId;
}

/** 读取当前最新进度（与 store 同步，避免快速连点快捷按钮时用到旧状态）。 */
function readCurrentProgress(): AgentProgress {
  const snapshot = useGameStore.getState();
  const resolvedChapterId = resolveAgentChapterId(snapshot);
  const chapter =
    snapshot.state?.chapters[resolvedChapterId] ?? snapshot.state?.chapters[snapshot.chapterId] ?? null;
  // 第三章快照附带跨章只读布尔信号（chapter-01/02 的 flags）；不进入 LLM 上下文
  return toAgentProgress(resolvedChapterId, chapter, snapshot.state?.chapters ?? null);
}

function revealHintFromStore(hintId: string, totalSteps: number): boolean {
  return useGameStore.getState().revealHint(hintId, totalSteps);
}

function readStoreWrongAttempts(): number {
  const snapshot = useGameStore.getState();
  const value = snapshot.state?.chapters[snapshot.chapterId]?.stats?.wrongAttempts;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** 非 2026 场景的无副作用探测：直接调后端 validate，不写 solvedPuzzles、不计数、不写 flag。 */
async function probePassphraseFromStore(puzzleId: string, input: string): Promise<boolean> {
  const snapshot = useGameStore.getState();
  const chapterId = snapshot.content?.id ?? snapshot.chapterId;
  const res = await validatePuzzle(chapterId, puzzleId, input);
  return res.success === true;
}

/** 口令交互全部复用 gameStore 既有动作（validate / setFlag / recordWrongAttempt）。 */
const passphraseStoreDeps: PassphraseStoreDeps = {
  validate: (puzzleId, input) => useGameStore.getState().validate(puzzleId, input),
  setFlag: (key, value, opts) => useGameStore.getState().setFlag(key, value, opts),
  recordWrongAttempt: () => useGameStore.getState().recordWrongAttempt(),
  getWrongAttempts: readStoreWrongAttempts,
  probe: probePassphraseFromStore,
  getProgress: readCurrentProgress,
};

/** 暗号攻略：调 POST /api/agent/walkthrough；成功返回 segment 时复用 gameStore.recordHintUsed（hintsUsed +1）。 */
const walkthroughStoreDeps: WalkthroughDeps = {
  resolve: (payload, signal) => resolveWalkthrough(payload, signal),
  recordHintUsed: () => useGameStore.getState().recordHintUsed(),
};

/** 点击事件里的坐标/布局小工具：开始拖动时记录起点。 */
interface DragState {
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  moved: boolean;
}

/**
 * 常驻桌面的小黑猫 NPC（仅 phase === "desktop" 时由 App 挂载）。
 * 进度只读；提示揭示复用 gameStore.revealHint（唯一会写 hintsUsed / hintLevels 的入口）。
 */
export function BlackCatAgent(): ReactElement | null {
  const content = useGameStore((s) => s.content);
  const storeChapterId = useGameStore((s) => s.chapterId);
  const chapterId = resolveAgentChapterId({ chapterId: storeChapterId, content });
  const chapter = useGameStore((s) => {
    if (!s.state) return null;
    return s.state.chapters[chapterId] ?? s.state.chapters[s.chapterId] ?? null;
  });
  const accountId = chapter?.currentAccountId ?? null;
  const isChapter03 = chapterId === CHAPTER_03_ID;
  // 第三章：登录界面也可能需要黑猫（登录失败台词），允许尚无 currentAccountId 时保持挂载
  const active = Boolean(content && chapter && (accountId || isChapter03));

  const allChapters = useGameStore((s) => s.state?.chapters ?? null);
  const hints: Hint[] = useMemo(() => content?.hints ?? [], [content]);
  const newsTotal = useMemo(() => readNewsTotal(content), [content]);
  const ch3Thresholds = useMemo(() => readCh3Thresholds(content), [content]);
  const snapshot = useMemo(
    () => toAgentProgress(chapterId, chapter, allChapters),
    [chapterId, chapter, allChapters],
  );
  const { viewport, insets, refresh: refreshViewport } = useAgentViewport();

  const activeRef = useRef(active);
  activeRef.current = active;
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;

  const [position, setPosition] = useState<AgentPosition>(() => initialPosition(viewport, insets));
  const positionRef = useRef(position);
  positionRef.current = position;

  const [open, setOpen] = useState(false);
  const [bubble, setBubble] = useState<string | null>(null);
  const [history, setHistory] = useState<ChatItem[]>([]);
  const historyRef = useRef<ChatItem[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const loreIndexRef = useRef(0);
  const llmCooldownUntilRef = useRef(0);
  const bubbleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const justDraggedRef = useRef(false);
  const dragSuppressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewportSyncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionGenerationRef = useRef(getAgentSessionGeneration());

  const clearBubbleTimer = useCallback((): void => {
    if (bubbleTimerRef.current !== null) {
      clearTimeout(bubbleTimerRef.current);
      bubbleTimerRef.current = null;
    }
  }, []);

  const appendItems = useCallback((items: Array<{ role: "user" | "assistant"; content: string }>): void => {
    if (items.length === 0) return;
    const withIds: ChatItem[] = items.map((item) => {
      messageSeq += 1;
      return { id: `agent-msg-${messageSeq}`, role: item.role, content: item.content };
    });
    const next = [...historyRef.current, ...withIds].slice(-MAX_UI_HISTORY);
    historyRef.current = next;
    setHistory(next);
  }, []);

  const showBubble = useCallback(
    (text: string): void => {
      clearBubbleTimer();
      setBubble(text);
      bubbleTimerRef.current = setTimeout(() => {
        bubbleTimerRef.current = null;
        setBubble(null);
      }, BUBBLE_HIDE_MS);
    },
    [clearBubbleTimer],
  );

  const applyProactive = useCallback(
    (messages: ProactiveMessage[]): void => {
      if (messages.length === 0) return;
      appendItems(messages.map((message) => ({ role: "assistant" as const, content: message.text })));
      const last = messages[messages.length - 1];
      if (last) showBubble(last.text);
    },
    [appendItems, showBubble],
  );

  // 进度变化：评估主动行为（首次问候 / 关键事件点评 / 连续错误 / 久未进展）
  useEffect(() => {
    if (!activeRef.current) return;
    const generation = getAgentSessionGeneration();
    if (generation !== sessionGenerationRef.current) {
      // 重置进度后（即使组件未卸载）：清空本地对话记录与气泡，按首次进入桌面重新初始化并问候
      sessionGenerationRef.current = generation;
      clearBubbleTimer();
      historyRef.current = [];
      setHistory([]);
      setBubble(null);
      loreIndexRef.current = 0;
    }
    const result = evaluateProactive(snapshot, getAgentSessionTracker(), {
      loginFailThreshold: ch3Thresholds.loginFailThreshold,
      vssFailThreshold: ch3Thresholds.vssFailThreshold,
      loginFailText: ch3Thresholds.loginFailText,
      vssFailText: ch3Thresholds.vssFailText,
    });
    setAgentSessionTracker(result.tracker);
    applyProactive(result.messages);
  }, [snapshot, content, accountId, chapterId, applyProactive, clearBubbleTimer, ch3Thresholds]);

  // 定时检查“长时间无进展”
  useEffect(() => {
    const timer = setInterval(() => {
      if (!activeRef.current || busyRef.current) return;
      const result = evaluateProactive(snapshotRef.current, getAgentSessionTracker(), {
        loginFailThreshold: ch3Thresholds.loginFailThreshold,
        vssFailThreshold: ch3Thresholds.vssFailThreshold,
        loginFailText: ch3Thresholds.loginFailText,
        vssFailText: ch3Thresholds.vssFailText,
      });
      setAgentSessionTracker(result.tracker);
      applyProactive(result.messages);
    }, IDLE_CHECK_MS);
    return () => clearInterval(timer);
  }, [applyProactive, ch3Thresholds]);

  // 视口变化时把猫夹回屏幕内（桌面端保持既有行为；触屏下仅在渲染层夹取，
  // 避免虚拟键盘弹出/收起或横竖屏切换把持久位置永久挪走）
  useEffect(() => {
    if (viewport.touch) return;
    const full: ViewportSize = { width: viewport.fullWidth, height: viewport.fullHeight };
    setPosition((prev) => {
      const next = clampAgentPosition(prev.x, prev.y, full, insets);
      return next.x === prev.x && next.y === prev.y ? prev : next;
    });
  }, [viewport.touch, viewport.fullWidth, viewport.fullHeight, insets]);

  // 卸载清理
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearBubbleTimer();
      if (dragSuppressTimerRef.current !== null) {
        clearTimeout(dragSuppressTimerRef.current);
        dragSuppressTimerRef.current = null;
      }
      if (viewportSyncTimerRef.current !== null) {
        clearTimeout(viewportSyncTimerRef.current);
        viewportSyncTimerRef.current = null;
      }
    };
  }, [clearBubbleTimer]);

  /** 输入框聚焦/失焦时补读视口：键盘动画结束后再校准一次，避免面板停在错位。 */
  const scheduleViewportRefresh = useCallback((): void => {
    refreshViewport();
    if (viewportSyncTimerRef.current !== null) clearTimeout(viewportSyncTimerRef.current);
    viewportSyncTimerRef.current = setTimeout(() => {
      viewportSyncTimerRef.current = null;
      refreshViewport();
    }, VIEWPORT_SYNC_DELAY_MS);
  }, [refreshViewport]);

  // 面板内消息自动滚到底部（视口变矮/键盘弹出时也保持最新消息可见）
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [history, busy, open, viewport.height]);

  const openPanel = useCallback((): void => {
    noteAgentActivity();
    clearBubbleTimer();
    setBubble(null);
    setOpen(true);
  }, [clearBubbleTimer]);

  const closePanel = useCallback((): void => {
    setOpen(false);
  }, []);

  const runQuickAction = useCallback(
    (action: QuickAction): void => {
      if (busyRef.current) return;
      const label = action === "hint" ? "给点提示" : action === "goal" ? "我该做什么" : "聊聊这台电脑";
      noteAgentActivity();
      const progress = readCurrentProgress();
      const reply = handleQuickAction(
        action,
        progress,
        hints,
        { revealHint: revealHintFromStore },
        loreIndexRef.current,
        { newsTotal },
      );
      if (reply.nextLoreIndex !== undefined) loreIndexRef.current = reply.nextLoreIndex;
      appendItems([
        { role: "user", content: label },
        ...reply.messages.map((text) => ({ role: "assistant" as const, content: text })),
      ]);
    },
    [appendItems, hints, newsTotal],
  );

  const handleSubmit = useCallback(
    async (event: FormEvent<HTMLFormElement>): Promise<void> => {
      event.preventDefault();
      if (busyRef.current) return;
      const trimmed = input.trim();
      if (trimmed.length === 0 || trimmed.length > MAX_AGENT_INPUT_LENGTH) return;
      setInput("");
      noteAgentActivity();

      const priorHistory: ChatItem[] = historyRef.current;
      appendItems([{ role: "user", content: trimmed }]);

      const progress = readCurrentProgress();

      // 第二章自由输入：黑猫“沉默”（§10.4）必须排在口令校验之前。
      // 首次问“周一是谁” → 直接返回：不追加助手消息、不弹气泡、不进入 busy/loading、不调 LLM/规则、
      // 不计 wrongAttempts、不写任何 chapter flags（仅记录 sessionStorage 已问标记）；玩家消息保留在记录中。
      if (resolveSilenceFreeInput(trimmed, progress).silent) {
        return;
      }

      // 煤球暗号「今天是周一」（§21.4）：三章通用，必须排在沉默之后、第二章 2026 口令之前。
      // 命中后只走攻略接口：不入口令/规则/LLM，不写 flags、不计 wrongAttempts；
      // 只有成功返回 segment 才通过 recordHintUsed 计一次提示。
      if (isWalkthroughCodeAttempt(trimmed)) {
        busyRef.current = true;
        setBusy(true);
        let decision: WalkthroughDecision;
        try {
          decision = await resolveWalkthroughCode(trimmed, progress, walkthroughStoreDeps);
        } catch {
          decision = { handled: true, kind: "error", messages: [WALKTHROUGH_ERROR_TEXT] };
        }
        busyRef.current = false;
        if (!mountedRef.current) return;
        setBusy(false);
        appendItems(decision.messages.map((text) => ({ role: "assistant" as const, content: text })));
        return;
      }

      // 第二章自由输入：先走 2026 口令交互（成功/失败/网络错误/非 2026 命中均由口令流程接管）
      if (isChapter02Progress(progress)) {
        busyRef.current = true;
        setBusy(true);
        let decision: PassphraseDecision;
        try {
          decision = await resolvePassphraseFreeInput(
            trimmed,
            progress,
            useGameStore.getState().content,
            passphraseStoreDeps,
          );
        } catch {
          decision = { handled: false, messages: [] };
        }
        busyRef.current = false;
        if (!mountedRef.current) return;
        setBusy(false);
        if (decision.handled) {
          appendItems(decision.messages.map((text) => ({ role: "assistant" as const, content: text })));
          return;
        }
      }

      const latestProgress = readCurrentProgress();
      const loreIndexBefore = loreIndexRef.current;
      const result = handleFreeInput(
        trimmed,
        latestProgress,
        hints,
        { revealHint: revealHintFromStore },
        loreIndexBefore,
        { newsTotal },
      );
      if (result.nextLoreIndex !== undefined) loreIndexRef.current = result.nextLoreIndex;

      const localTexts = result.messages;
      // 本地 lore/fallback 回复已由引擎在 %4===3 时追加暗号暗示；若本次改用 LLM 回复，
      // 用同一判定（递增前的 loreIndex）在最终回复上补一次，避免重复且保证开了 LLM 也能看到暗示。
      const walkthroughHintDue =
        shouldAppendWalkthroughHint(loreIndexBefore) &&
        (result.intent === "lore" || result.intent === "fallback");
      if (!result.llmEligible) {
        appendItems(localTexts.map((text) => ({ role: "assistant" as const, content: text })));
        return;
      }

      const payload = buildAgentChatPayload(trimmed, latestProgress, priorHistory);
      if (!payload || Date.now() < llmCooldownUntilRef.current) {
        appendItems(localTexts.map((text) => ({ role: "assistant" as const, content: text })));
        return;
      }

      busyRef.current = true;
      setBusy(true);
      const llmReply = await requestAgentLlmReply(payload);
      busyRef.current = false;
      if (llmReply === null) {
        llmCooldownUntilRef.current = Date.now() + LLM_RETRY_COOLDOWN_MS;
      } else {
        llmCooldownUntilRef.current = 0;
      }
      if (!mountedRef.current) return;
      setBusy(false);
      // LLM 200 用在线回复；503/502/网络失败/超时（null）静默使用本地规则回复
      const replyTexts =
        llmReply !== null
          ? [walkthroughHintDue ? appendWalkthroughHint(llmReply, loreIndexBefore) : llmReply]
          : localTexts;
      appendItems(replyTexts.map((text) => ({ role: "assistant" as const, content: text })));
    },
    [appendItems, hints, input, newsTotal],
  );

  // 当前可见视口内的猫/面板/气泡布局（键盘弹出时视口高度变小，自动重新夹取）
  const layout = computeAgentLayout(position, viewport, insets);
  const fixedOffsetStyle = { offsetLeft: viewport.offsetLeft, offsetTop: viewport.offsetTop };

  const dragThresholdFor = (pointerType: string): number =>
    pointerType === "mouse" ? DRAG_THRESHOLD : DRAG_THRESHOLD_TOUCH;

  const handlePointerDown = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    if (event.button !== 0) return;
    dragRef.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType || "mouse",
      startX: event.clientX,
      startY: event.clientY,
      // 以当前可见位置上显示的猫为拖动起点（键盘弹出时猫可能被临时夹到上方）
      originX: layout.cat.x,
      originY: layout.cat.y,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // 指针捕获不可用时仍可拖动（move 事件冒泡到元素）
    }
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLButtonElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(dx, dy) < dragThresholdFor(drag.pointerType)) return;
    drag.moved = true;
    const visible: ViewportSize = { width: viewport.width, height: viewport.height };
    const next = clampAgentPosition(drag.originX + dx, drag.originY + dy, visible, insets);
    positionRef.current = next;
    setPosition(next);
  };

  const endDrag = (event: ReactPointerEvent<HTMLButtonElement>, cancelled: boolean): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
    if (drag.moved) {
      // 拖动结束不触发展开：短暂抑制随后的 click（触屏下 click 可能略晚于 pointerup）
      justDraggedRef.current = true;
      if (dragSuppressTimerRef.current !== null) {
        clearTimeout(dragSuppressTimerRef.current);
        dragSuppressTimerRef.current = null;
      }
      const suppressMs = drag.pointerType === "touch" ? TOUCH_CLICK_SUPPRESS_MS : 0;
      dragSuppressTimerRef.current = setTimeout(() => {
        dragSuppressTimerRef.current = null;
        justDraggedRef.current = false;
      }, suppressMs);
      writeStoredAgentPosition(getSessionStorage(), positionRef.current);
      if (!cancelled) noteAgentActivity();
    }
  };

  const handleCatClick = (): void => {
    if (justDraggedRef.current) {
      justDraggedRef.current = false;
      if (dragSuppressTimerRef.current !== null) {
        clearTimeout(dragSuppressTimerRef.current);
        dragSuppressTimerRef.current = null;
      }
      return;
    }
    openPanel();
  };

  if (!active) return null;

  const panelStyle = {
    left: layout.panel.x + fixedOffsetStyle.offsetLeft,
    top: layout.panel.y + fixedOffsetStyle.offsetTop,
    width: layout.panel.width,
    height: layout.panel.height,
  };
  const bubbleStyle = {
    left: layout.bubble.x + fixedOffsetStyle.offsetLeft,
    top: layout.bubble.y + fixedOffsetStyle.offsetTop,
    width: layout.bubble.width,
    maxHeight: layout.bubble.height,
  };

  return (
    <>
      {!open && bubble && (
        <button
          type="button"
          className="xp-agent-bubble"
          style={bubbleStyle}
          onClick={openPanel}
          aria-label="小黑猫的提示，点击展开对话"
        >
          <span className="xp-agent-bubble-text">{bubble}</span>
        </button>
      )}

      <button
        type="button"
        className={`xp-agent-cat${open ? " is-open" : ""}`}
        style={{
          left: layout.cat.x + fixedOffsetStyle.offsetLeft,
          top: layout.cat.y + fixedOffsetStyle.offsetTop,
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => endDrag(event, false)}
        onPointerCancel={(event) => endDrag(event, true)}
        onClick={handleCatClick}
        aria-label={open ? "小黑猫（对话已展开，可拖动）" : "小黑猫助手（点击对话，可拖动）"}
        aria-expanded={open}
        title="小黑猫 · 可以拖动我"
      >
        <CatSprite size={CAT_WIDTH} />
        <span className="xp-agent-cat-name" aria-hidden="true">
          煤球
        </span>
      </button>

      {open && (
        <section
          className={`xp-agent-panel${isKeyboardCompactViewport(viewport) ? " is-keyboard-compact" : ""}`}
          style={panelStyle}
          role="dialog"
          aria-label="小黑猫对话"
        >
          <header className="xp-agent-panel-head">
            <span className="xp-agent-avatar" aria-hidden="true">
              <CatSprite size={46} animated={false} />
            </span>
            <span className="xp-agent-title">
              <strong>小黑猫</strong>
              <span>煤球 · 常驻助手</span>
            </span>
            <button type="button" className="xp-agent-close" onClick={closePanel} aria-label="收起对话" title="收起">
              ×
            </button>
          </header>

          <div className="xp-agent-messages" ref={listRef} role="log" aria-live="polite" aria-label="对话记录">
            {history.length === 0 && !busy && (
              <div className="xp-agent-empty">
                <span className="xp-agent-empty-cat" aria-hidden="true">
                  <CatSprite size={100} />
                </span>
                <span className="xp-agent-empty-text">喵。点下面的按钮，或者直接问我吧。</span>
              </div>
            )}
            {history.map((item) => (
              <div key={item.id} className={`xp-agent-msg is-${item.role}`}>
                <div className="xp-agent-msg-meta">{item.role === "assistant" ? "小黑猫" : "你"}</div>
                <div className="xp-agent-msg-body">{item.content}</div>
              </div>
            ))}
            {busy && (
              <div className="xp-agent-msg is-assistant is-typing">
                <div className="xp-agent-msg-meta">小黑猫</div>
                <div className="xp-agent-msg-body">小黑猫正在想…</div>
              </div>
            )}
          </div>

          <div className="xp-agent-quick" role="group" aria-label="快捷对话">
            {!isChapter03 && (
              <button
                type="button"
                className="xp-agent-quick-btn"
                onClick={() => runQuickAction("hint")}
                disabled={busy}
              >
                给点提示
              </button>
            )}
            <button
              type="button"
              className="xp-agent-quick-btn"
              onClick={() => runQuickAction("goal")}
              disabled={busy}
            >
              我该做什么
            </button>
            <button
              type="button"
              className="xp-agent-quick-btn"
              onClick={() => runQuickAction("chat")}
              disabled={busy}
            >
              聊聊这台电脑
            </button>
          </div>

          <form className="xp-agent-form" onSubmit={(event) => void handleSubmit(event)}>
            <input
              className="xp-agent-input"
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value.slice(0, MAX_AGENT_INPUT_LENGTH))}
              onFocus={scheduleViewportRefresh}
              onBlur={scheduleViewportRefresh}
              placeholder="和小黑猫说点什么…"
              aria-label="和小黑猫说点什么"
              maxLength={MAX_AGENT_INPUT_LENGTH}
              autoComplete="off"
              disabled={busy}
            />
            <button type="submit" className="xp-agent-send" disabled={busy || input.trim().length === 0}>
              发送
            </button>
          </form>
        </section>
      )}
    </>
  );
}
