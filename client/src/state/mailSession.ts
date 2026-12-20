import { create } from "zustand";
import * as api from "../api/client";
import { ApiError } from "../api/client";
import type { EmailFolder, Flags } from "../api/types";
import {
  areAllEmailsRead,
  clueEmailErrorMessage,
  getZhouKeyEmails,
  isOpenMailMode,
  isValidEmailFormat,
  MAILBOX_LOGIN_FLAG,
  MAILBOX_LOGIN_PUZZLE,
  matchMailboxForLogin,
  planMailboxSwitch,
  REAL_EMAIL_FORMAT_ERROR,
  resolveQuickEntryMailbox,
  resolveRestoredMailbox,
  type MailboxId,
  type MailLoginError,
} from "../lib/mail";
import { useGameStore } from "./gameStore";

/**
 * 虚拟邮件客户端会话状态。
 * 登录页初始为空（不预填账号）；刷新后按 flags 恢复已登录邮箱：
 * mailBoxOpened → 默认林工邮箱；仅 zhouMailOpened → 周工邮箱；否则登录界面。
 * 已登录记录保存在 flags 中，「退出当前邮箱」仅回到登录页，不注销记录；重置进度才清空。
 */

export type { MailLoginError } from "../lib/mail";
export type ReplyStatus = "idle" | "sending" | "wrong" | "sent" | "network";
export type RealEmailStatus = "idle" | "sending";

interface MailSessionState {
  initialized: boolean;
  /** M2（8.3.4）：第二章 mail.mode === "open"：免登录直接展示本章邮件。 */
  openMode: boolean;
  accountInput: string;
  passwordInput: string;
  loginBusy: boolean;
  loginError: MailLoginError;
  mailbox: MailboxId | null;
  folder: EmailFolder;
  selectedEmailId: string | null;
  replying: boolean;
  replyBody: string;
  replyStatus: ReplyStatus;
  /** 现实邮箱发信状态（仅内存；邮箱内容不写入任何持久化存储/日志）。 */
  realEmailStatus: RealEmailStatus;
  realEmailError: string | null;
  /** 发送成功后暂存在内存中的收件邮箱，仅用于弹窗展示；关闭弹窗/重置即清空。 */
  realEmailSentTo: string | null;

  init: (flags: Flags | undefined) => void;
  reset: () => void;
  setAccountInput: (value: string) => void;
  setPasswordInput: (value: string) => void;
  submitLogin: () => Promise<void>;
  switchMailbox: () => void;
  enterLoggedInMailbox: (mailbox: MailboxId) => void;
  logoutMailbox: () => void;
  selectFolder: (folder: EmailFolder) => void;
  openEmail: (emailId: string) => void;
  startReply: () => void;
  cancelReply: () => void;
  setReplyBody: (value: string) => void;
  sendReply: () => Promise<void>;
  submitRealEmail: (rawEmail: string) => Promise<boolean>;
  clearRealEmailError: () => void;
  dismissRealEmailModal: () => void;
}

const emptyLoginForm = {
  accountInput: "",
  passwordInput: "",
  loginBusy: false,
  loginError: null as MailLoginError,
};

const emptyReadingState = {
  folder: "inbox" as EmailFolder,
  selectedEmailId: null as string | null,
  replying: false,
  replyBody: "",
  replyStatus: "idle" as ReplyStatus,
};

const emptyRealEmailState = {
  realEmailStatus: "idle" as RealEmailStatus,
  realEmailError: null as string | null,
  realEmailSentTo: null as string | null,
};

const initialState = {
  initialized: false,
  openMode: false,
  ...emptyLoginForm,
  mailbox: null as MailboxId | null,
  ...emptyReadingState,
  ...emptyRealEmailState,
};

function sessionFromFlags(flags: Flags | undefined): Partial<MailSessionState> {
  return {
    initialized: true,
    ...emptyLoginForm,
    mailbox: resolveRestoredMailbox(flags),
    ...emptyReadingState,
    ...emptyRealEmailState,
  };
}

export const useMailSession = create<MailSessionState>()((set, get) => ({
  ...initialState,

  init: (flags) => {
    if (get().initialized) return;
    const content = useGameStore.getState().content;
    if (isOpenMailMode(content)) {
      // 第二章 open 模式：无需登录，直接进入邮箱（文件夹/已读仍由会话维护）
      set({
        ...initialState,
        initialized: true,
        openMode: true,
        mailbox: null,
      });
      return;
    }
    set(sessionFromFlags(flags));
  },

  reset: () => {
    set({ ...initialState });
  },

  setAccountInput: (value) => set({ accountInput: value, loginError: null }),
  setPasswordInput: (value) => set({ passwordInput: value, loginError: null }),

  submitLogin: async () => {
    const { accountInput, passwordInput, loginBusy } = get();
    if (loginBusy) return;
    const game = useGameStore.getState();
    const emails = game.content?.emails ?? [];
    const mailbox = matchMailboxForLogin(accountInput, passwordInput, emails);
    if (!mailbox) {
      // 地址不存在、地址不匹配或密码为空：统一错误提示，不泄露账号是否存在
      // 仅“非空地址 + 非空密码但地址不匹配”计入 wrongAttempts（空输入不计数，见 8C.1）
      if (accountInput.trim().length > 0 && passwordInput.trim().length > 0) {
        game.recordWrongAttempt();
      }
      set({ loginError: "wrong" });
      return;
    }
    set({ loginBusy: true, loginError: null });
    const puzzleId = MAILBOX_LOGIN_PUZZLE[mailbox];
    const flagKey = MAILBOX_LOGIN_FLAG[mailbox];
    const result = await game.validate(puzzleId, passwordInput);
    if (result.ok) {
      useGameStore.getState().setFlag(flagKey, true, { immediate: true });
      set({
        mailbox,
        ...emptyReadingState,
        ...emptyLoginForm,
      });
    } else if (result.error) {
      set({ loginBusy: false, loginError: "network" });
    } else {
      set({ loginBusy: false, loginError: "wrong" });
    }
  },

  switchMailbox: () => {
    const { mailbox, loginBusy } = get();
    if (!mailbox || loginBusy) return;
    const { state, chapterId } = useGameStore.getState();
    const flags = state?.chapters[chapterId]?.flags ?? {};
    const plan = planMailboxSwitch(mailbox, flags);
    set({
      mailbox: plan.mailbox,
      ...emptyReadingState,
      ...emptyLoginForm,
      realEmailError: null,
    });
  },

  enterLoggedInMailbox: (mailbox) => {
    // 登录页快捷入口：仅已登录过的邮箱可免密直接进入（等同【切换邮箱】直切）
    if (get().loginBusy) return;
    const { state, chapterId } = useGameStore.getState();
    const flags = state?.chapters[chapterId]?.flags ?? {};
    if (resolveQuickEntryMailbox(mailbox, flags) === null) return;
    set({
      mailbox,
      ...emptyReadingState,
      ...emptyLoginForm,
      realEmailError: null,
    });
  },

  logoutMailbox: () => {
    // 仅回到登录页，不清除已登录记录（flags 保留）
    set({
      mailbox: null,
      ...emptyReadingState,
      ...emptyLoginForm,
      realEmailError: null,
    });
  },

  selectFolder: (folder) => {
    set({ folder, selectedEmailId: null, replying: false, replyBody: "", replyStatus: "idle" });
  },

  openEmail: (emailId) => {
    set({ selectedEmailId: emailId, replying: false, replyBody: "", replyStatus: "idle" });
    const game = useGameStore.getState();
    game.addReadEmail(emailId, { immediate: true });
    const content = game.content;
    const mailbox = get().mailbox;
    if (!content || mailbox !== "zhou") return;
    const latest = useGameStore.getState();
    const chapter = latest.state?.chapters[latest.chapterId];
    if (!chapter) return;
    const keyEmails = getZhouKeyEmails(content.emails ?? [], chapter.flags);
    if (areAllEmailsRead(keyEmails.map((email) => email.id), chapter.readEmails)) {
      if (chapter.flags.keyInfoFound !== true) {
        useGameStore.getState().setFlag("keyInfoFound", true, { immediate: true });
      }
    }
  },

  startReply: () => {
    set({ replying: true, replyBody: "", replyStatus: "idle" });
  },

  cancelReply: () => {
    set({ replying: false, replyBody: "", replyStatus: "idle" });
  },

  setReplyBody: (value) => set({ replyBody: value, replyStatus: get().replyStatus === "wrong" ? "idle" : get().replyStatus }),

  sendReply: async () => {
    const { replyBody, replyStatus } = get();
    if (replyStatus === "sending") return;
    const body = replyBody.trim();
    if (!body) {
      set({ replyStatus: "wrong" });
      return;
    }
    set({ replyStatus: "sending" });
    const result = await useGameStore.getState().validate("pz-mail-send", body);
    if (result.ok) {
      useGameStore.getState().setFlags({ mailReplySent: true, siteDomainUnlocked: true }, { immediate: true });
      set({ replying: false, replyBody: "", replyStatus: "sent" });
    } else if (result.error) {
      set({ replyStatus: "network" });
    } else {
      set({ replyStatus: "wrong" });
    }
  },

  submitRealEmail: async (rawEmail) => {
    if (get().realEmailStatus === "sending") return false;
    const email = rawEmail.trim();
    // 前端先做格式校验：不合法直接提示，不发请求、不计入错误次数
    if (!isValidEmailFormat(email)) {
      set({ realEmailError: REAL_EMAIL_FORMAT_ERROR });
      return false;
    }
    const player = useGameStore.getState().player;
    if (!player) {
      set({ realEmailError: clueEmailErrorMessage("MAIL_SEND_FAILED") });
      return false;
    }
    set({ realEmailStatus: "sending", realEmailError: null });
    // M2（8.4）：带上当前章节 id（每章一次线索邮件；第一章行为不变）
    const sentChapterId = useGameStore.getState().chapterId || undefined;
    try {
      const res = await api.sendClueEmail(player.playerId, player.token, email, sentChapterId);
      if (res?.sent !== true) {
        set({ realEmailStatus: "idle", realEmailError: clueEmailErrorMessage("MAIL_SEND_FAILED") });
        return false;
      }
      // M3（9.3.2）：发送成功立即写入 clueEmailSent（章节通关判定 / 章节结算触发），immediate 保存
      const game = useGameStore.getState();
      const targetChapterId = sentChapterId ?? game.chapterId;
      if (game.state?.chapters[targetChapterId]) {
        game.setChapterFlags(targetChapterId, { mailFormFilled: true, clueEmailSent: true }, { immediate: true });
      } else {
        game.setFlags({ mailFormFilled: true, clueEmailSent: true }, { immediate: true });
      }
      // 发送成功：仅在内存中保留邮箱用于弹窗展示，不写入任何持久化存储/日志
      set({ realEmailStatus: "idle", realEmailError: null, realEmailSentTo: email });
      return true;
    } catch (error) {
      // 隐私红线：失败时不记录/不打印任何包含邮箱的内容，仅按错误码给出提示
      const code = error instanceof ApiError ? error.code : null;
      const status = error instanceof ApiError ? error.status : undefined;
      if (code === "CLUE_ALREADY_SENT") {
        // M3（9.3.2）：409 CLUE_ALREADY_SENT 也视为该章已通关（立即写 clueEmailSent，保留原有错误提示）
        const game = useGameStore.getState();
        const targetChapterId = sentChapterId ?? game.chapterId;
        if (game.state?.chapters[targetChapterId]) {
          game.setChapterFlag(targetChapterId, "clueEmailSent", true, { immediate: true });
        } else {
          game.setFlag("clueEmailSent", true, { immediate: true });
        }
      }
      set({ realEmailStatus: "idle", realEmailError: clueEmailErrorMessage(code, status) });
      return false;
    }
  },

  clearRealEmailError: () => {
    if (get().realEmailError !== null) set({ realEmailError: null });
  },

  dismissRealEmailModal: () => set({ realEmailSentTo: null }),
}));
