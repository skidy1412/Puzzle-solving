import type { Email, EmailFolder, Flags } from "../api/types";
import { matchesCondition } from "./flags";

/**
 * 虚拟邮件客户端纯逻辑：邮箱地址动态匹配、登录记录判定与切换规则、
 * 条件过滤、周工关键邮件判定、现实邮箱格式校验。
 */

export const LIN_MAILBOX = "lin_gong@dev-local.internal";
export const ZHOU_MAILBOX = "zhouyi@dev-local.internal";
export const MYSTERIOUS_SENDER = "mysterious_sender@unknown.local";
export const MYSTERIOUS_REPLY_SUBJECT = "Re: 请帮我传递一条信息";

export type MailboxId = "lin" | "zhou";

export const MAILBOX_IDS: readonly MailboxId[] = ["lin", "zhou"];

export const MAILBOX_ADDRESS: Record<MailboxId, string> = {
  lin: LIN_MAILBOX,
  zhou: ZHOU_MAILBOX,
};

export const MAILBOX_LABEL: Record<MailboxId, string> = {
  lin: "林工邮箱",
  zhou: "周工邮箱",
};

export const MAILBOX_LOGIN_PUZZLE: Record<MailboxId, string> = {
  lin: "pz-mail-login",
  zhou: "pz-zhou-mail-login",
};

export const MAILBOX_LOGIN_FLAG: Record<MailboxId, string> = {
  lin: "mailBoxOpened",
  zhou: "zhouMailOpened",
};

export const FOLDER_LABEL: Record<EmailFolder, string> = {
  inbox: "收件箱",
  sent: "已发送",
  draft: "草稿箱",
};

export type MailLoginError = "wrong" | "network" | null;

/** 登录失败统一文案：地址不存在与密码错误不做区分，不泄露任何片段。 */
export const MAIL_LOGIN_ERROR_TEXT: Record<Exclude<MailLoginError, null>, string> = {
  wrong: "邮箱地址或密码错误",
  network: "无法连接服务器，请稍后重试",
};

export function mailLoginErrorMessage(error: MailLoginError): string {
  return error === null ? "" : MAIL_LOGIN_ERROR_TEXT[error];
}

export function normalizeMailboxAddress(value: string): string {
  return value.trim().toLowerCase();
}

/** content.emails 中实际出现的 mailbox 地址（小写去重）。 */
export function listMailboxAddresses(emails: Email[] | undefined | null): string[] {
  const addresses = new Set<string>();
  for (const email of emails ?? []) {
    const normalized = normalizeMailboxAddress(email.mailbox ?? "");
    if (normalized) addresses.add(normalized);
  }
  return [...addresses];
}

/**
 * 根据输入邮箱地址与 content.emails 中出现的 mailbox 动态匹配邮箱账户。
 * 地址不在下发邮件数据中、或不属于已知邮箱时返回 null（忽略首尾空白与大小写）。
 */
export function resolveMailboxFromEmails(
  accountInput: string,
  emails: Email[] | undefined | null,
): MailboxId | null {
  const normalized = normalizeMailboxAddress(accountInput);
  if (!normalized) return null;
  const known = new Set(listMailboxAddresses(emails));
  if (!known.has(normalized)) return null;
  if (normalized === LIN_MAILBOX) return "lin";
  if (normalized === ZHOU_MAILBOX) return "zhou";
  return null;
}

/** 登录前置匹配：地址匹配且密码非空才算通过；否则统一按错误处理。 */
export function matchMailboxForLogin(
  accountInput: string,
  password: string,
  emails: Email[] | undefined | null,
): MailboxId | null {
  if (password.trim().length === 0) return null;
  return resolveMailboxFromEmails(accountInput, emails);
}

/** 当前邮箱地址（优先取 content.emails 中的原始地址，回退到常量）。 */
export function getMailboxAddress(mailbox: MailboxId, emails?: Email[] | undefined | null): string {
  const target = MAILBOX_ADDRESS[mailbox];
  const found = (emails ?? []).find((email) => normalizeMailboxAddress(email.mailbox ?? "") === target);
  return found ? found.mailbox.trim() : target;
}

/** 该邮箱是否已登录过（由 flags 记录，只有重置进度才清空）。 */
export function isMailboxLoggedIn(mailbox: MailboxId, flags: Flags | undefined | null): boolean {
  return flags?.[MAILBOX_LOGIN_FLAG[mailbox]] === true;
}

export function getLoggedInMailboxes(flags: Flags | undefined | null): MailboxId[] {
  return MAILBOX_IDS.filter((id) => isMailboxLoggedIn(id, flags));
}

/** 登录页「已登录邮箱」快捷入口：仅已登录过的邮箱允许免密直接进入。 */
export function resolveQuickEntryMailbox(
  mailbox: MailboxId,
  flags: Flags | undefined | null,
): MailboxId | null {
  return isMailboxLoggedIn(mailbox, flags) ? mailbox : null;
}

/** 刷新后恢复当前邮箱：默认林工邮箱，其次周工邮箱，均未登录则回登录页。 */
export function resolveRestoredMailbox(flags: Flags | undefined | null): MailboxId | null {
  if (isMailboxLoggedIn("lin", flags)) return "lin";
  if (isMailboxLoggedIn("zhou", flags)) return "zhou";
  return null;
}

export function getOtherMailbox(current: MailboxId): MailboxId {
  return current === "lin" ? "zhou" : "lin";
}

export interface MailboxSwitchPlan {
  target: MailboxId;
  mailbox: MailboxId | null;
  requiresLogin: boolean;
}

/**
 * 切换邮箱规则：目标邮箱已登录过 → 直接切换；未登录过 → 回到登录页（需输入地址与密码登录一次）。
 */
export function planMailboxSwitch(current: MailboxId, flags: Flags | undefined | null): MailboxSwitchPlan {
  const target = getOtherMailbox(current);
  const loggedIn = isMailboxLoggedIn(target, flags);
  return { target, mailbox: loggedIn ? target : null, requiresLogin: !loggedIn };
}

/** 邮件显示条件：condition 为 "flag:<name>" 时仅当对应 flag 为 true 才显示。 */
export function isEmailVisible(email: Email, flags: Flags | undefined | null): boolean {
  return matchesCondition(email.condition, flags);
}

export function getEmailsForFolder(
  emails: Email[],
  mailbox: MailboxId,
  folder: EmailFolder,
  flags: Flags | undefined | null,
): Email[] {
  const address = MAILBOX_ADDRESS[mailbox];
  return emails
    .filter(
      (email) =>
        normalizeMailboxAddress(email.mailbox ?? "") === address &&
        email.folder === folder &&
        isEmailVisible(email, flags),
    )
    .slice()
    .sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
}

/** 周工邮箱中承载关键信息的明确邮件 ID 集合（已发送的可疑邮件与草稿箱真实心声）。 */
export const ZHOU_KEY_EMAIL_IDS: readonly string[] = ["mail-zhou-to-lead", "mail-zhou-draft"];

/** 周工邮箱中承载关键信息的指定邮件（仅按明确 ID 匹配，新增其他邮件不影响判定）。 */
export function getZhouKeyEmails(emails: Email[], flags: Flags | undefined | null): Email[] {
  const keyIds = new Set(ZHOU_KEY_EMAIL_IDS);
  return emails.filter(
    (email) =>
      keyIds.has(email.id) &&
      normalizeMailboxAddress(email.mailbox ?? "") === ZHOU_MAILBOX &&
      isEmailVisible(email, flags),
  );
}

export function areAllEmailsRead(emailIds: string[], readEmails: string[]): boolean {
  if (emailIds.length === 0) return false;
  const read = new Set(readEmails);
  return emailIds.every((id) => read.has(id));
}

/** 是否显示【回复】按钮：林工邮箱收件箱中来自神秘发件人的原始来信。 */
export function isMysteriousOriginal(email: Email): boolean {
  return (
    email.folder === "inbox" &&
    email.from.toLowerCase().includes(MYSTERIOUS_SENDER) &&
    !email.condition
  );
}

/** 显示名：优先 fromLabel/toLabel，否则原始字段。 */
export function senderLabel(email: Email): string {
  return email.fromLabel || email.from;
}

export function recipientLabel(email: Email): string {
  return email.toLabel || email.to;
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 仅用于现实邮箱表单的前端格式校验（不产生任何网络或存储副作用）。 */
export function isValidEmailFormat(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

export const REAL_EMAIL_FORMAT_ERROR = "邮箱格式不正确";

export const CLUE_EMAIL_DEFAULT_DOMAIN = "http://codehub.internal";

/** 现实邮箱发信失败提示（按后端错误码映射；文案不含邮箱内容）。 */
export const CLUE_EMAIL_ERROR_TEXT = {
  INVALID_EMAIL: "邮箱格式不正确",
  KEY_INFO_NOT_FOUND: "请先找到关键信息",
  CLUE_ALREADY_SENT: "该进度已发送过线索邮件",
  MAIL_NOT_CONFIGURED: "邮件服务尚未配置，请稍后重试或联系创作者",
  MAIL_SEND_FAILED: "邮件发送失败，请稍后重试",
  RATE_LIMITED: "请求过于频繁，请稍后再试",
} as const;

export function clueEmailErrorMessage(code: string | null | undefined, status?: number): string {
  switch (code) {
    case "INVALID_EMAIL":
      return CLUE_EMAIL_ERROR_TEXT.INVALID_EMAIL;
    case "KEY_INFO_NOT_FOUND":
      return CLUE_EMAIL_ERROR_TEXT.KEY_INFO_NOT_FOUND;
    case "CLUE_ALREADY_SENT":
      return CLUE_EMAIL_ERROR_TEXT.CLUE_ALREADY_SENT;
    case "MAIL_NOT_CONFIGURED":
      return CLUE_EMAIL_ERROR_TEXT.MAIL_NOT_CONFIGURED;
    case "RATE_LIMITED":
      return CLUE_EMAIL_ERROR_TEXT.RATE_LIMITED;
    case "MAIL_SEND_FAILED":
      if (status === 429) return CLUE_EMAIL_ERROR_TEXT.RATE_LIMITED;
      return CLUE_EMAIL_ERROR_TEXT.MAIL_SEND_FAILED;
    default:
      if (code === "HTTP_429" || status === 429) return CLUE_EMAIL_ERROR_TEXT.RATE_LIMITED;
      return CLUE_EMAIL_ERROR_TEXT.MAIL_SEND_FAILED;
  }
}

/** 发送成功弹窗正文（逐行文本；仅用于内存展示，不落盘/不写日志）。 */
export function buildClueEmailSentLines(email: string, siteDomain?: string | null, chapterLabel?: string | null): string[] {
  const domain = siteDomain && siteDomain.trim() ? siteDomain.trim().replace(/\/+$/, "") : CLUE_EMAIL_DEFAULT_DOMAIN;
  const chapter = chapterLabel && chapterLabel.trim() ? chapterLabel.trim() : "第一章";
  return [
    `邮件已发送至：${email}`,
    "请查收你的邮箱（若未收到请检查垃圾邮件箱）。",
    `接下来的线索，还藏在你来过的地方：${domain}`,
    `${chapter}到此告一段落，等待邮件线索继续冒险。`,
  ];
}

// ---------- M2（8.3.4 / 8.3.9 / 8.3.10）：第二章免登录邮箱与线索邮件表单 ----------

/** 邮件客户端是否为免登录 open 模式（第二章）。 */
export function isOpenMailMode(content: { mail?: { mode?: string } } | null | undefined): boolean {
  return content?.mail?.mode === "open";
}

/** open 模式：直接按文件夹列出本章全部可见邮件（按时间倒序）。 */
export function getEmailsForOpenFolder(
  emails: Email[] | undefined | null,
  folder: EmailFolder,
  flags: Flags | undefined | null,
): Email[] {
  return (emails ?? [])
    .filter((email) => email.folder === folder && isEmailVisible(email, flags))
    .slice()
    .sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
}

/**
 * 现实邮箱线索表单是否显示：
 * - clueEmail.requiredFlag 存在时：flags[requiredFlag] === true；
 * - 缺省（第一章）：沿用 flags.keyInfoFound === true。
 */
export function isClueEmailFormVisible(
  content: { clueEmail?: { requiredFlag?: string } } | null | undefined,
  flags: Flags | undefined | null,
): boolean {
  const clueEmail = content?.clueEmail;
  if (!clueEmail) return false;
  const required = typeof clueEmail.requiredFlag === "string" ? clueEmail.requiredFlag.trim() : "";
  if (required) return flags?.[required] === true;
  return flags?.keyInfoFound === true;
}

/** 从章节标题提取“第X章”简称（如“第二章：示例标题”→“第二章”）；没有则返回 null。 */
export function chapterOrdinalLabel(title: string | null | undefined): string | null {
  if (typeof title !== "string") return null;
  const match = /^(第[一二三四五六七八九十百零〇\d]+章)/.exec(title.trim());
  return match ? (match[1] as string) : null;
}
