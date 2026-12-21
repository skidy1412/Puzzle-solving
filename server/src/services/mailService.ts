/**
 * 线索邮件发送服务（QQ 邮箱 SMTP，基于 nodemailer）。
 * 契约依据：docs/ARCHITECTURE.md 3.9。
 *  - 配置来自环境变量：SMTP_HOST / SMTP_PORT / SMTP_SECURE / SMTP_USER / SMTP_PASS / MAIL_FROM；
 *  - SMTP_USER 或 SMTP_PASS 缺失 → 视为未配置（不创建 transport、不抛未捕获异常）；
 *  - 不记录/输出任何凭据、收件邮箱或邮件正文；发送异常统一包装为 MailSendError（不携带原始错误）。
 */
import nodemailer from "nodemailer";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export interface OutgoingMail {
  from: string;
  to: string;
  subject: string;
  text: string;
}

/** 可注入的 transport 最小接口（便于测试 mock，不发起真实连接） */
export interface MailTransporter {
  sendMail(message: OutgoingMail): Promise<unknown>;
}

export interface ClueEmailContent {
  subject: string;
  text: string;
}

/** 密码重置验证码邮件内容（§23.1） */
export interface PasswordResetMailContent {
  username: string;
  code: string;
  expiresMinutes: number;
}

export interface MailService {
  /** SMTP 是否已配置（SMTP_USER 与 SMTP_PASS 均非空） */
  isConfigured(): boolean;
  /** 发送线索邮件；未配置抛 MailNotConfiguredError，发送失败抛 MailSendError（不含原始错误） */
  sendClueEmail(to: string, content: ClueEmailContent): Promise<void>;
  /** 发送密码重置验证码邮件；错误语义同 sendClueEmail */
  sendPasswordResetCode(to: string, content: PasswordResetMailContent): Promise<void>;
}

export class MailNotConfiguredError extends Error {
  constructor() {
    super("MAIL_NOT_CONFIGURED");
    this.name = "MailNotConfiguredError";
  }
}

export class MailSendError extends Error {
  constructor() {
    super("MAIL_SEND_FAILED");
    this.name = "MailSendError";
  }
}

export const DEFAULT_SMTP_HOST = "smtp.qq.com";
export const DEFAULT_SMTP_PORT = 465;
export const SMTP_CONNECTION_TIMEOUT_MS = 12_000;
export const SMTP_GREETING_TIMEOUT_MS = 10_000;
export const SMTP_SOCKET_TIMEOUT_MS = 15_000;

function readEnvString(env: NodeJS.ProcessEnv, key: string): string {
  const raw = env[key];
  return typeof raw === "string" ? raw.trim() : "";
}

function parseSmtpPort(raw: string): number {
  if (raw === "") return DEFAULT_SMTP_PORT;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) return DEFAULT_SMTP_PORT;
  return value;
}

function parseSmtpSecure(raw: string): boolean {
  if (raw === "") return true;
  const normalized = raw.toLowerCase();
  return !(normalized === "false" || normalized === "0" || normalized === "no" || normalized === "off");
}

/**
 * 从环境变量读取 SMTP 配置。SMTP_USER 或 SMTP_PASS 缺失/为空白时返回 null（未配置）。
 */
export function parseSmtpConfig(env: NodeJS.ProcessEnv = process.env): SmtpConfig | null {
  const user = readEnvString(env, "SMTP_USER");
  const pass = readEnvString(env, "SMTP_PASS");
  if (user === "" || pass === "") return null;
  const host = readEnvString(env, "SMTP_HOST") || DEFAULT_SMTP_HOST;
  const port = parseSmtpPort(readEnvString(env, "SMTP_PORT"));
  const secure = parseSmtpSecure(readEnvString(env, "SMTP_SECURE"));
  const from = readEnvString(env, "MAIL_FROM") || user;
  return { host, port, secure, user, pass, from };
}

function createNodemailerTransporter(config: SmtpConfig): MailTransporter {
  const transporter = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: { user: config.user, pass: config.pass },
    connectionTimeout: SMTP_CONNECTION_TIMEOUT_MS,
    greetingTimeout: SMTP_GREETING_TIMEOUT_MS,
    socketTimeout: SMTP_SOCKET_TIMEOUT_MS,
  });
  return {
    sendMail(message: OutgoingMail): Promise<unknown> {
      return transporter.sendMail({
        from: message.from,
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
    },
  };
}

/** 生成密码重置验证码邮件主题与正文（中文、不含真实机构/品牌；不含收件邮箱） */
export function buildPasswordResetCodeMail(
  content: PasswordResetMailContent,
): { subject: string; text: string } {
  const subject = "密码找回验证码";
  const text = [
    `你好，${content.username}：`,
    "",
    "你正在申请重置账号密码。本次验证码为：",
    "",
    `    ${content.code}`,
    "",
    `验证码 ${content.expiresMinutes} 分钟内有效，请勿转发给他人。`,
    "如果这不是你本人的操作，请忽略本邮件，你的密码不会被修改。",
  ].join("\n");
  return { subject, text };
}

/**
 * 创建邮件服务。
 * @param config SMTP 配置；null 表示未配置
 * @param transporterOverride 可选注入的 transport（测试用）；提供时不会创建真实 nodemailer transport
 */
export function createMailService(
  config: SmtpConfig | null,
  transporterOverride?: MailTransporter,
): MailService {
  let transporter: MailTransporter | null = transporterOverride ?? null;

  async function send(to: string, subject: string, text: string): Promise<void> {
    if (!config) throw new MailNotConfiguredError();
    if (!transporter) {
      transporter = createNodemailerTransporter(config);
    }
    try {
      await transporter.sendMail({
        from: config.from,
        to,
        subject,
        text,
      });
    } catch {
      // 丢弃 SMTP 原始错误（可能包含服务器响应/邮箱/账号信息），只抛出通用错误
      throw new MailSendError();
    }
  }

  return {
    isConfigured(): boolean {
      return config !== null;
    },

    async sendClueEmail(to: string, content: ClueEmailContent): Promise<void> {
      await send(to, content.subject, content.text);
    },

    async sendPasswordResetCode(to: string, content: PasswordResetMailContent): Promise<void> {
      const mail = buildPasswordResetCodeMail(content);
      await send(to, mail.subject, mail.text);
    },
  };
}
