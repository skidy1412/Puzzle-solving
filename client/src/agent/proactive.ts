/**
 * 主动行为规则（纯逻辑，只读进度，不修改存档、不调用 revealHint）：
 *  - 首次进入桌面主动打招呼一次（每次页面会话一次，不重复刷屏）；
 *  - 关键进度事件（false → true）主动点评一次；
 *  - 连续错误达到阈值 / 长时间无进展时主动询问“要不要给点提示？”——主动询问不消耗提示次数；
 *  - 刷新后首次评估只记录基线，不重放历史事件。
 */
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

  const stage = deriveStage(p);
  const signature = progressSignature(p);
  const currentEvents = collectEventStates(p);
  const seen = new Set(tracker.seenKeys);
  const messages: ProactiveMessage[] = [];
  let offerIndex = tracker.offerIndex;

  const pushOnce = (key: string, kind: ProactiveMessageKind, text: string): boolean => {
    if (seen.has(key)) return false;
    seen.add(key);
    messages.push({ key, kind, text });
    return true;
  };

  const hasAnyEventNow = EVENT_ORDER.some((name) => currentEvents[name]);
  const progressActiveNow = hasAnyEventNow || hasProgressActivity(p);

  // 首次评估：记录基线，只打招呼（不重放此前已完成的事件）
  if (!tracker.initialized) {
    pushOnce(GREETING_KEY, "greeting", buildGreetingText(p));
    return {
      messages,
      tracker: {
        initialized: true,
        events: currentEvents,
        seenKeys: [...seen],
        lastWrongAttempts: p.wrongAttempts,
        lastStage: stage,
        lastActivityAt: now,
        lastProgressSignature: signature,
        offerIndex,
        lastProgressActive: progressActiveNow,
      },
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
      tracker: {
        initialized: true,
        events: currentEvents,
        seenKeys: [...seen],
        lastWrongAttempts: 0,
        lastStage: stage,
        lastActivityAt: now,
        lastProgressSignature: signature,
        offerIndex,
        lastProgressActive: false,
      },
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
    tracker: {
      initialized: true,
      events: currentEvents,
      seenKeys: [...seen],
      lastWrongAttempts: p.wrongAttempts,
      lastStage: stage,
      lastActivityAt,
      lastProgressSignature: signature,
      offerIndex,
      lastProgressActive: progressActiveNow,
    },
  };
}
