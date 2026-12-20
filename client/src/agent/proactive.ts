/**
 * 主动行为规则（纯逻辑，只读进度，不修改存档、不调用 revealHint）：
 *  - 首次进入桌面主动打招呼一次（每次页面会话一次，不重复刷屏）；
 *  - 关键进度事件（false → true）主动点评一次；
 *  - 第二章 / 2026 插曲：一次性台词（进入周工笔记本、小猫.exe、2026 欢迎、源码启发、回程、合并、反转后）
 *    通过 seenKeys 去重；以 ch2: 开头的 key 由 session.ts 持久化到 sessionStorage，
 *    实现“刷新不重复、重置后重新触发”；
 *  - 连续错误达到阈值 / 长时间无进展时主动询问“要不要给点提示？”——主动询问不消耗提示次数；
 *  - 刷新后首次评估只记录基线，不重放历史事件。
 */
import {
  CH2_AFTER_TWIST_KEY,
  CH2_AFTER_TWIST_LINE,
  CH2_CAT_EXE_KEY,
  CH2_CAT_EXE_LINE,
  CH2_ENTER_KEY,
  CH2_ENTER_LINE,
  CH2_MERGED_KEY,
  CH2_MERGED_LINE,
  CH2_RETURNED_KEY,
  CH2_RETURNED_LINE,
  CH2_SOURCE_HINT_KEY,
  CH2_SOURCE_HINT_LINE,
  CH2_UNDERSTOOD_KEY,
  CH2_UNDERSTOOD_LINE,
  CH2_WELCOME_2026_LINES,
  ch2WelcomeLineKey,
  hasCh2ProgressActivity,
  hasWhiteCatOpenSignal,
  isChapter02Progress,
  isGlitchedTo2026,
  isHandoverMerged,
  isOn2026,
  isPassphraseAccepted,
  isReturnedToZhou,
  isTwistSeen,
  isZhouyiLogViewed,
} from "./chapter02";
import { buildGreetingText } from "./engine";
import { PROACTIVE_EVENT_MESSAGES, PROACTIVE_IDLE_OFFERS, PROACTIVE_WRONG_OFFERS, pickLine } from "./persona";
import {
  deriveStage,
  isDdosStopped,
  isEncryptedMemoUnlocked,
  isKeyInfoFound,
  isMailBoxOpened,
  isMailFormFilled,
  isMailReplySent,
  isMysqlLoggedIn,
  isOwnerUnlocked,
  isPacketCaptured,
  isSiteAdminLoggedIn,
  isSiteZhouLoggedIn,
  isZhouMailOpened,
  progressSignature,
} from "./progress";
import type { AgentProgress, AgentStage } from "./types";

export type ProactiveEventName = keyof typeof PROACTIVE_EVENT_MESSAGES;

const EVENT_ORDER: ProactiveEventName[] = [
  "ownerUnlocked",
  "encryptedMemoUnlocked",
  "mysqlLoggedIn",
  "mailBoxOpened",
  "mailReplySent",
  "siteAdminLoggedIn",
  "siteZhouLoggedIn",
  "ddosStopped",
  "packetCaptured",
  "zhouMailOpened",
  "keyInfoFound",
  "mailFormFilled",
];

export const DEFAULT_IDLE_MS = 180_000;
export const DEFAULT_WRONG_THRESHOLD = 3;
export const GREETING_KEY = "greet:desktop";

export function collectEventStates(p: AgentProgress): Record<ProactiveEventName, boolean> {
  return {
    ownerUnlocked: isOwnerUnlocked(p),
    encryptedMemoUnlocked: isEncryptedMemoUnlocked(p),
    mysqlLoggedIn: isMysqlLoggedIn(p),
    mailBoxOpened: isMailBoxOpened(p),
    mailReplySent: isMailReplySent(p),
    siteAdminLoggedIn: isSiteAdminLoggedIn(p),
    siteZhouLoggedIn: isSiteZhouLoggedIn(p),
    ddosStopped: isDdosStopped(p),
    packetCaptured: isPacketCaptured(p),
    zhouMailOpened: isZhouMailOpened(p),
    keyInfoFound: isKeyInfoFound(p),
    mailFormFilled: isMailFormFilled(p),
  };
}

function emptyEvents(): Record<ProactiveEventName, boolean> {
  return {
    ownerUnlocked: false,
    encryptedMemoUnlocked: false,
    mysqlLoggedIn: false,
    mailBoxOpened: false,
    mailReplySent: false,
    siteAdminLoggedIn: false,
    siteZhouLoggedIn: false,
    ddosStopped: false,
    packetCaptured: false,
    zhouMailOpened: false,
    keyInfoFound: false,
    mailFormFilled: false,
  };
}

export interface ProactiveTracker {
  initialized: boolean;
  /** 上一次评估所属章节（用于切章时重新记录基线，避免把切章误判为进度重置）。 */
  chapterId: string;
  events: Record<ProactiveEventName, boolean>;
  seenKeys: string[];
  lastWrongAttempts: number;
  lastStage: AgentStage | null;
  lastActivityAt: number;
  lastProgressSignature: string;
  offerIndex: number;
  /**
   * 上一次评估时玩家是否留下过任何进度痕迹（事件/统计/提示/已解谜题/已读邮件/其他 flag）。
   * 用于识别“进度被重置”（上一份非空、现在全部归零），不依赖 EVENT_ORDER。
   */
  lastProgressActive: boolean;
}

export type ProactiveMessageKind = "greeting" | "event" | "wrong-offer" | "idle-offer";

export interface ProactiveMessage {
  key: string;
  kind: ProactiveMessageKind;
  text: string;
}

export interface ProactiveOptions {
  now?: number;
  idleMs?: number;
  wrongThreshold?: number;
}

export interface ProactiveResult {
  messages: ProactiveMessage[];
  tracker: ProactiveTracker;
}

export function createProactiveTracker(now = 0): ProactiveTracker {
  return {
    initialized: false,
    chapterId: "",
    events: emptyEvents(),
    seenKeys: [],
    lastWrongAttempts: 0,
    lastStage: null,
    lastActivityAt: now,
    lastProgressSignature: "",
    offerIndex: 0,
    lastProgressActive: false,
  };
}

function hasActiveFlags(flags: AgentProgress["flags"]): boolean {
  for (const [key, value] of Object.entries(flags)) {
    if (key === "hintLevels") {
      if (typeof value === "object" && value !== null && !Array.isArray(value)) {
        if (Object.keys(value as Record<string, unknown>).length > 0) return true;
      }
      continue;
    }
    if (value === true) return true;
    if (typeof value === "number" && value > 0) return true;
    if (typeof value === "string" && value.length > 0) return true;
  }
  return false;
}

/**
 * 玩家是否留下过任何进度痕迹（事件之外：错误/提示统计、已解谜题、已读邮件、提示等级或其他 flag）。
 * 只读快照，用于重置判定：上一份非空且当前归零 → 认为进度被重置。
 */
export function hasProgressActivity(p: AgentProgress): boolean {
  return (
    p.wrongAttempts > 0 ||
    p.hintsUsed > 0 ||
    p.solvedPuzzles.length > 0 ||
    p.readEmails.length > 0 ||
    Object.values(p.hintLevels).some((level) => level > 0) ||
    hasActiveFlags(p.flags)
  );
}

/** 玩家有互动（打开面板/发消息/点快捷按钮）时调用：重置“久未进展”计时。 */
export function noteActivity(tracker: ProactiveTracker, now = Date.now()): ProactiveTracker {
  return { ...tracker, lastActivityAt: now };
}

type PushOnceFn = (key: string, kind: ProactiveMessageKind, text: string) => boolean;

function emitCh2Welcome(seen: Set<string>, pushOnce: PushOnceFn): void {
  if (CH2_WELCOME_2026_LINES.length === 0) return;
  if (seen.has(ch2WelcomeLineKey(0))) return;
  CH2_WELCOME_2026_LINES.forEach((line, index) => {
    pushOnce(ch2WelcomeLineKey(index), "greeting", line);
  });
}

/**
 * 玩家真正打开周工日志页（viewedZhouyiLog === true，且未接受口令）后的一次性启发台词：不出现口令原文。
 * 仅集齐 4 篇旧闻但还没打开那页时不主动弹，避免在玩家还没看到页面时抢白。
 */
function emitCh2SourceHintIfViewed(p: AgentProgress, pushOnce: PushOnceFn): void {
  if (!isOn2026(p) || isPassphraseAccepted(p) || !isZhouyiLogViewed(p)) return;
  pushOnce(CH2_SOURCE_HINT_KEY, "event", CH2_SOURCE_HINT_LINE);
}

/**
 * 白猫反转台词播放结束（flags.twistSeen === true）后，黑猫只说一句“……原来是这样。”：
 * 仅在第二章且非 2026 场景触发；key 以 ch2: 开头，随会话 seenKeys 持久化到 sessionStorage
 * （刷新不重复、重置后可重触发）；在 2026 场景时先不说，等回到非 2026 再补发。
 */
function emitCh2UnderstoodIfTwisted(p: AgentProgress, pushOnce: PushOnceFn): void {
  if (isOn2026(p) || !isTwistSeen(p)) return;
  pushOnce(CH2_UNDERSTOOD_KEY, "event", CH2_UNDERSTOOD_LINE);
}

/** 首次进入第二章（或重置后）：只播当前场景最需要的一句/一组欢迎台词（已说过则跳过）。 */
function emitCh2InitialMessages(p: AgentProgress, seen: Set<string>, pushOnce: PushOnceFn): void {
  if (isOn2026(p)) {
    if (!isPassphraseAccepted(p)) emitCh2Welcome(seen, pushOnce);
    emitCh2SourceHintIfViewed(p, pushOnce);
    return;
  }
  if (!isReturnedToZhou(p)) {
    pushOnce(CH2_ENTER_KEY, "greeting", CH2_ENTER_LINE);
    emitCh2UnderstoodIfTwisted(p, pushOnce);
    return;
  }
  if (isHandoverMerged(p)) {
    seen.add(CH2_RETURNED_KEY); // 已合并：跳过“你回来了”，只补合并台词
    pushOnce(CH2_MERGED_KEY, "event", CH2_MERGED_LINE);
    if (isTwistSeen(p)) pushOnce(CH2_AFTER_TWIST_KEY, "event", CH2_AFTER_TWIST_LINE);
    emitCh2UnderstoodIfTwisted(p, pushOnce);
    return;
  }
  pushOnce(CH2_RETURNED_KEY, "event", CH2_RETURNED_LINE);
  emitCh2UnderstoodIfTwisted(p, pushOnce);
}

/** 第二章进度变化时的主动台词（每条通过 seenKeys 一次性触发；不重复、不抢白猫台词）。 */
function emitCh2TransitionMessages(p: AgentProgress, seen: Set<string>, pushOnce: PushOnceFn): void {
  const on2026 = isOn2026(p);
  const accepted = isPassphraseAccepted(p);
  const returned = isReturnedToZhou(p);
  const merged = isHandoverMerged(p);

  if (on2026) {
    if (!accepted) emitCh2Welcome(seen, pushOnce);
  } else if (!returned) {
    pushOnce(CH2_ENTER_KEY, "greeting", CH2_ENTER_LINE);
  }

  // 玩家真正打开周工日志页（viewedZhouyiLog === true，且未接受口令）后的一次性启发台词：不出现口令原文。
  // 仅集齐 4 篇旧闻但还没打开那页时不主动弹，避免在玩家还没看到页面时抢白。
  emitCh2SourceHintIfViewed(p, pushOnce);

  // 第二章早期：小猫.exe 台词（有打开信号则立即触发；否则在早期有进展时一次性触发）
  if (!on2026 && !isGlitchedTo2026(p) && !merged && !isTwistSeen(p) && !seen.has(CH2_CAT_EXE_KEY)) {
    if (hasWhiteCatOpenSignal(p) || hasCh2ProgressActivity(p)) {
      pushOnce(CH2_CAT_EXE_KEY, "event", CH2_CAT_EXE_LINE);
    }
  }

  if (!on2026 && returned && !seen.has(CH2_RETURNED_KEY)) {
    if (merged) {
      seen.add(CH2_RETURNED_KEY); // 已合并：跳过“你回来了”
    } else {
      pushOnce(CH2_RETURNED_KEY, "event", CH2_RETURNED_LINE);
    }
  }

  if (merged) pushOnce(CH2_MERGED_KEY, "event", CH2_MERGED_LINE);
  if (isTwistSeen(p)) pushOnce(CH2_AFTER_TWIST_KEY, "event", CH2_AFTER_TWIST_LINE);
  // 白猫台词之后补一句“……原来是这样。”（放在最后，气泡展示的正是这一句；非 2026 才说）
  emitCh2UnderstoodIfTwisted(p, pushOnce);
}

interface Ch2EvalContext {
  now: number;
  idleMs: number;
  wrongThreshold: number;
  chapterChanged: boolean;
}

function evaluateCh2Proactive(
  p: AgentProgress,
  tracker: ProactiveTracker,
  seen: Set<string>,
  messages: ProactiveMessage[],
  pushOnce: PushOnceFn,
  ctx: Ch2EvalContext,
): ProactiveResult {
  const stage = deriveStage(p);
  const signature = progressSignature(p);
  const currentEvents = collectEventStates(p);
  const activeNow = hasCh2ProgressActivity(p) || isOn2026(p);

  if (!tracker.initialized || ctx.chapterChanged) {
    emitCh2InitialMessages(p, seen, pushOnce);
    return {
      messages,
      tracker: {
        initialized: true,
        chapterId: p.chapterId,
        events: currentEvents,
        seenKeys: [...seen],
        lastWrongAttempts: p.wrongAttempts,
        lastStage: stage,
        lastActivityAt: ctx.now,
        lastProgressSignature: signature,
        offerIndex: tracker.offerIndex,
        lastProgressActive: activeNow,
      },
    };
  }

  // 第二章进度被重置（上一份有痕迹、现在全部归零）：清掉已说记录，重新从“进入第二章”说起
  const hadAnyEvent = EVENT_ORDER.some((name) => tracker.events[name]);
  const hadProgressBefore = tracker.lastProgressActive || hadAnyEvent || tracker.lastWrongAttempts > 0;
  if (hadProgressBefore && !activeNow) {
    seen.clear();
    emitCh2InitialMessages(p, seen, pushOnce);
    return {
      messages,
      tracker: {
        initialized: true,
        chapterId: p.chapterId,
        events: currentEvents,
        seenKeys: [...seen],
        lastWrongAttempts: 0,
        lastStage: stage,
        lastActivityAt: ctx.now,
        lastProgressSignature: signature,
        offerIndex: tracker.offerIndex,
        lastProgressActive: false,
      },
    };
  }

  emitCh2TransitionMessages(p, seen, pushOnce);

  // 连续错误：每满 threshold 次主动询问是否要提示（不消耗 hintsUsed）；key 带 ch2: 前缀避免与第一章串号
  let offerIndex = tracker.offerIndex;
  let offeredByWrong = false;
  if (p.wrongAttempts > tracker.lastWrongAttempts && ctx.wrongThreshold > 0) {
    const bucket = Math.floor(p.wrongAttempts / ctx.wrongThreshold);
    const prevBucket = Math.floor(tracker.lastWrongAttempts / ctx.wrongThreshold);
    if (bucket > prevBucket) {
      const text = pickLine(PROACTIVE_WRONG_OFFERS, offerIndex);
      if (pushOnce(`ch2:wrong:${bucket * ctx.wrongThreshold}`, "wrong-offer", text)) {
        offerIndex += 1;
        offeredByWrong = true;
      }
    }
  }

  // 长时间无进展：每次静置周期只提醒一次
  const signatureChanged = signature !== tracker.lastProgressSignature;
  const lastActivityAt = signatureChanged ? ctx.now : tracker.lastActivityAt;
  if (!offeredByWrong && ctx.idleMs > 0 && ctx.now - lastActivityAt >= ctx.idleMs) {
    const key = `idle:${stage}:${lastActivityAt}`;
    const text = pickLine(PROACTIVE_IDLE_OFFERS, offerIndex);
    if (pushOnce(key, "idle-offer", text)) offerIndex += 1;
  }

  return {
    messages,
    tracker: {
      initialized: true,
      chapterId: p.chapterId,
      events: currentEvents,
      seenKeys: [...seen],
      lastWrongAttempts: p.wrongAttempts,
      lastStage: stage,
      lastActivityAt,
      lastProgressSignature: signature,
      offerIndex,
      lastProgressActive: activeNow,
    },
  };
}

/**
 * 评估是否要主动说话。纯函数：返回要追加的消息与新的 tracker。
 * 主动消息不会调用 revealHint，因此不会增加 stats.hintsUsed。
 */
export function evaluateProactive(
  p: AgentProgress,
  tracker: ProactiveTracker,
  options: ProactiveOptions = {},
): ProactiveResult {
  const now = options.now ?? Date.now();
  const idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
  const wrongThreshold = options.wrongThreshold ?? DEFAULT_WRONG_THRESHOLD;

  const seen = new Set(tracker.seenKeys);
  const messages: ProactiveMessage[] = [];
  let offerIndex = tracker.offerIndex;

  const pushOnce: PushOnceFn = (key, kind, text) => {
    if (seen.has(key)) return false;
    seen.add(key);
    messages.push({ key, kind, text });
    return true;
  };

  // 切章检测：章节不同 → 重新记录基线（不当作进度重置，不重放上一章的进度事件）
  const chapterChanged = tracker.initialized && tracker.chapterId !== p.chapterId;

  if (isChapter02Progress(p)) {
    return evaluateCh2Proactive(p, tracker, seen, messages, pushOnce, {
      now,
      idleMs,
      wrongThreshold,
      chapterChanged,
    });
  }

  const stage = deriveStage(p);
  const signature = progressSignature(p);
  const currentEvents = collectEventStates(p);
  const makeTracker = (overrides: Partial<ProactiveTracker>): ProactiveTracker => ({
    initialized: true,
    chapterId: p.chapterId,
    events: currentEvents,
    seenKeys: [...seen],
    lastWrongAttempts: p.wrongAttempts,
    lastStage: stage,
    lastActivityAt: now,
    lastProgressSignature: signature,
    offerIndex,
    lastProgressActive: false,
    ...overrides,
  });

  const hasAnyEventNow = EVENT_ORDER.some((name) => currentEvents[name]);
  const progressActiveNow = hasAnyEventNow || hasProgressActivity(p);

  // 首次评估 / 切回第一章：记录基线，只打招呼（不重放此前已完成的事件）
  if (!tracker.initialized || chapterChanged) {
    pushOnce(GREETING_KEY, "greeting", buildGreetingText(p));
    return {
      messages,
      tracker: makeTracker({ lastProgressActive: progressActiveNow }),
    };
  }

  // 进度被重置（上一次评估有过任何进度痕迹/事件/统计，现在全部归零）：开启新一轮
  const hadAnyEvent = EVENT_ORDER.some((name) => tracker.events[name]);
  const hadProgressBefore = tracker.lastProgressActive || hadAnyEvent || tracker.lastWrongAttempts > 0;
  const pristineNow = !progressActiveNow;
  if (hadProgressBefore && pristineNow) {
    seen.clear();
    pushOnce(GREETING_KEY, "greeting", buildGreetingText(p));
    return {
      messages,
      tracker: makeTracker({ lastWrongAttempts: 0, lastProgressActive: false }),
    };
  }

  // 1) 关键进度事件：false → true 时点评一次
  for (const name of EVENT_ORDER) {
    if (currentEvents[name] && !tracker.events[name]) {
      pushOnce(`event:${name}`, "event", PROACTIVE_EVENT_MESSAGES[name]);
    }
  }

  // 2) 连续错误：每满 threshold 次主动询问是否要提示（不消耗 hintsUsed）
  let offeredByWrong = false;
  if (p.wrongAttempts > tracker.lastWrongAttempts && wrongThreshold > 0) {
    const bucket = Math.floor(p.wrongAttempts / wrongThreshold);
    const prevBucket = Math.floor(tracker.lastWrongAttempts / wrongThreshold);
    if (bucket > prevBucket) {
      const text = pickLine(PROACTIVE_WRONG_OFFERS, offerIndex);
      if (pushOnce(`wrong:${bucket * wrongThreshold}`, "wrong-offer", text)) {
        offerIndex += 1;
        offeredByWrong = true;
      }
    }
  }

  // 3) 长时间无进展：每次静置周期（阶段, 本次活动起点）只提醒一次；玩家互动或进度变化后重新计时
  const signatureChanged = signature !== tracker.lastProgressSignature;
  const lastActivityAt = signatureChanged ? now : tracker.lastActivityAt;
  if (!offeredByWrong && idleMs > 0 && now - lastActivityAt >= idleMs) {
    const key = `idle:${stage}:${lastActivityAt}`;
    const text = pickLine(PROACTIVE_IDLE_OFFERS, offerIndex);
    if (pushOnce(key, "idle-offer", text)) {
      offerIndex += 1;
    }
  }

  return {
    messages,
    tracker: makeTracker({
      lastWrongAttempts: p.wrongAttempts,
      lastActivityAt,
      offerIndex,
      lastProgressActive: progressActiveNow,
    }),
  };
}
