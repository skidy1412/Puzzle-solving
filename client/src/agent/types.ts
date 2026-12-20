/**
 * 小黑猫常驻 NPC agent 的共享类型（agent 专属模块）。
 * 只读取玩家进度摘要，不携带记事本原文、现实邮箱或任何答案。
 */
import type { Flags } from "../api/types";

/** 章节阶段标识（会作为 LLM 上下文的非敏感摘要发送）。 */
export type AgentStage =
  // 第一章
  | "guest-start"
  | "owner-explore"
  | "memo-reply"
  | "site-login"
  | "ddos"
  | "capture"
  | "second-mail"
  | "key-info"
  | "mail-form"
  | "complete"
  // 第二章 + 2026 插曲（进度见 ./chapter02.ts）
  | "ch2-recycle"
  | "ch2-zip"
  | "ch2-log-gap"
  | "ch2-duty"
  | "ch2-2026-search"
  | "ch2-2026-source"
  | "ch2-2026-return"
  | "ch2-shadow"
  | "ch2-access-card"
  | "ch2-merge"
  | "ch2-cleanup"
  | "ch2-end"
  | "ch2-complete"
  // 第三章《上面的人》（进度见 ./chapter03.ts）
  | "ch3-login"
  | "ch3-explore"
  | "ch3-audit"
  | "ch3-bridge"
  | "ch3-ending"
  | "ch3-complete";

/** 对话面板的三个快捷按钮。 */
export type QuickAction = "hint" | "goal" | "chat";

/** 自由输入的意图分类。 */
export type AgentIntent = "hint" | "goal" | "answer" | "lore" | "greeting" | "thanks" | "fallback";

/**
 * 跨章只读信号（ARCHITECTURE §13.2：跨章只读 chapter-01.flags.commitForgedFound、
 * chapter-02.flags.ghostEntryFound，不写回）。只保留布尔判定，不携带其他章的 flags 原文，
 * 也不进入 LLM 上下文白名单（AgentLlmContext 仍为 6 字段）。
 */
export interface CrossChapterSignals {
  commitForgedFound: boolean;
  ghostEntryFound: boolean;
}

/** 只读进度快照（由 state 的章节状态转换而来，不含 notes）。 */
export interface AgentProgress {
  chapterId: string;
  currentAccountId: string | null;
  unlockedAccounts: string[];
  solvedPuzzles: string[];
  readEmails: string[];
  flags: Flags;
  hintLevels: Record<string, number>;
  wrongAttempts: number;
  hintsUsed: number;
  /** 仅第三章快照携带：来自其他章节 flags 的只读布尔信号。 */
  crossChapter?: CrossChapterSignals;
}

/** 自由输入中一条对话消息（UI 内部与 LLM history 共用）。 */
export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/** 发给 POST /api/agent/chat 的非敏感进度摘要（字段白名单，契约 3.10）。 */
export interface AgentLlmContext {
  chapterId: string;
  stage: AgentStage;
  solvedPuzzles: string[];
  hintLevels: Record<string, number>;
  wrongAttempts: number;
  hintsUsed: number;
}

export interface AgentChatPayload {
  message: string;
  context: AgentLlmContext;
  history: ChatTurn[];
}

export type RevealHintFn = (hintId: string, totalSteps: number) => boolean;

export interface AgentReply {
  messages: string[];
  /** 本次是否调用 revealHint 揭示了新的一级提示（仅用于展示/测试，不自行改存档）。 */
  revealedHint?: { hintId: string; level: number; total: number };
  /** 轮换语句的下一序号（人设闲聊/问候等）。 */
  nextLoreIndex?: number;
}
