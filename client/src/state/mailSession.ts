import { create } from "zustand";
import type { EmailFolder, Flags } from "../api/types";
import {
  areAllEmailsRead,
  getZhouKeyEmails,
  MAILBOX_LOGIN_FLAG,
  MAILBOX_LOGIN_PUZZLE,
  matchMailboxForLogin,
  planMailboxSwitch,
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

interface MailSessionState {
  initialized: boolean;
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
  reFilling: boolean;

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
  beginRefill: () => void;
  cancelRefill: () => void;
  completeRealEmailSubmit: () => void;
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

const initialState = {
  initialized: false,
  ...emptyLoginForm,
  mailbox: null as MailboxId | null,
  ...emptyReadingState,
  reFilling: false,
};

function sessionFromFlags(flags: Flags | undefined): Partial<MailSessionState> {
  return {
    initialized: true,
    ...emptyLoginForm,
    mailbox: resolveRestoredMailbox(flags),
    ...emptyReadingState,
    reFilling: false,
  };
}

export const useMailSession = create<MailSessionState>()((set, get) => ({
  ...initialState,

  init: (flags) => {
    if (get().initialized) return;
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
    });
  },

  logoutMailbox: () => {
    // 仅回到登录页，不清除已登录记录（flags 保留）
    set({
      mailbox: null,
      ...emptyReadingState,
      ...emptyLoginForm,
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

  beginRefill: () => set({ reFilling: true }),

  cancelRefill: () => set({ reFilling: false }),

  completeRealEmailSubmit: () => {
    set({ reFilling: false });
    useGameStore.getState().setFlag("mailFormFilled", true, { immediate: true });
  },
}));
