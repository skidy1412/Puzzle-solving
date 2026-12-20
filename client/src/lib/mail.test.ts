import { describe, expect, it } from "vitest";
import type { Email } from "../api/types";
import {
  CLUE_EMAIL_ERROR_TEXT,
  LIN_MAILBOX,
  MAIL_LOGIN_ERROR_TEXT,
  MYSTERIOUS_SENDER,
  REAL_EMAIL_FORMAT_ERROR,
  ZHOU_MAILBOX,
  areAllEmailsRead,
  buildClueEmailSentLines,
  clueEmailErrorMessage,
  getLoggedInMailboxes,
  getMailboxAddress,
  getEmailsForFolder,
  getOtherMailbox,
  getZhouKeyEmails,
  isEmailVisible,
  isMailboxLoggedIn,
  isMysteriousOriginal,
  isValidEmailFormat,
  listMailboxAddresses,
  mailLoginErrorMessage,
  matchMailboxForLogin,
  planMailboxSwitch,
  recipientLabel,
  resolveMailboxFromEmails,
  resolveQuickEntryMailbox,
  resolveRestoredMailbox,
  senderLabel,
} from "./mail";

function mail(partial: Partial<Email> & Pick<Email, "id" | "mailbox" | "folder" | "from" | "to" | "subject" | "body" | "time">): Email {
  return { condition: null, ...partial };
}

const emails: Email[] = [
  mail({
    id: "lin-sent",
    mailbox: LIN_MAILBOX,
    folder: "sent",
    from: `林工 <${LIN_MAILBOX}>`,
    to: `周工 <${ZHOU_MAILBOX}>`,
    fromLabel: "林工",
    toLabel: "周工",
    subject: "看球",
    body: "正文",
    time: "2003-02-15 23:12",
  }),
  mail({
    id: "lin-mystery",
    mailbox: LIN_MAILBOX,
    folder: "inbox",
    from: MYSTERIOUS_SENDER,
    to: LIN_MAILBOX,
    subject: "请帮我传递一条信息",
    body: "问题",
    time: "2003-10-21 02:14",
  }),
  mail({
    id: "lin-reply",
    mailbox: LIN_MAILBOX,
    folder: "inbox",
    from: MYSTERIOUS_SENDER,
    to: LIN_MAILBOX,
    subject: "Re: 请帮我传递一条信息",
    body: "去这个地址看看",
    time: "2003-10-21 03:00",
    condition: "flag:mailReplySent",
  }),
  mail({
    id: "mail-zhou-to-lead",
    mailbox: ZHOU_MAILBOX,
    folder: "sent",
    from: ZHOU_MAILBOX,
    to: "project-lead@hy-local.internal",
    subject: "Re: 老林留下的东西",
    body: "可疑邮件",
    time: "2003-10-26 14:32",
  }),
  mail({
    id: "mail-zhou-draft",
    mailbox: ZHOU_MAILBOX,
    folder: "draft",
    from: ZHOU_MAILBOX,
    to: "k@agency.internal",
    toLabel: "老K",
    subject: "老林的事，我会查到底",
    body: "真实心声",
    time: "2003-10-27 01:10",
  }),
  mail({
    id: "mail-zhou-to-lead-2",
    mailbox: ZHOU_MAILBOX,
    folder: "sent",
    from: ZHOU_MAILBOX,
    to: "project-lead@hy-local.internal",
    subject: "Re: 审计期间注意事项",
    body: "收到，交接文档今天下班前发您。",
    time: "2003-10-22 10:05",
  }),
  mail({
    id: "mail-zhou-football-reply",
    mailbox: ZHOU_MAILBOX,
    folder: "sent",
    from: ZHOU_MAILBOX,
    to: `林工 <${LIN_MAILBOX}>`,
    subject: "Re: 这bug太难改了，顺便问下看球",
    body: "看球当然去，老地方见。",
    time: "2003-02-16 00:05",
  }),
  mail({
    id: "mail-zhou-inbox-lin",
    mailbox: ZHOU_MAILBOX,
    folder: "inbox",
    from: `林工 <${LIN_MAILBOX}>`,
    to: ZHOU_MAILBOX,
    subject: "这bug太难改了，顺便问下看球",
    body: "要看球吗",
    time: "2003-02-15 23:12",
  }),
];

describe("邮箱地址动态匹配", () => {
  it("从 content.emails 提取 mailbox 地址（去重、归一化）", () => {
    const addresses = listMailboxAddresses(emails);
    expect(addresses.sort()).toEqual([LIN_MAILBOX, ZHOU_MAILBOX].sort());
    expect(listMailboxAddresses([])).toEqual([]);
  });

  it("仅匹配 content.emails 中出现的 mailbox 地址（忽略首尾空白与大小写）", () => {
    expect(resolveMailboxFromEmails("  LIN_GONG@dev-local.internal ", emails)).toBe("lin");
    expect(resolveMailboxFromEmails("zhouyi@dev-local.internal", emails)).toBe("zhou");
    expect(resolveMailboxFromEmails(" someone@else.local ", emails)).toBeNull();
    expect(resolveMailboxFromEmails(LIN_MAILBOX, [])).toBeNull();
    expect(resolveMailboxFromEmails("", emails)).toBeNull();
    expect(resolveMailboxFromEmails("   ", emails)).toBeNull();
  });

  it("地址正确但密码为空/纯空白时统一按错误处理", () => {
    expect(matchMailboxForLogin(LIN_MAILBOX, "", emails)).toBeNull();
    expect(matchMailboxForLogin(LIN_MAILBOX, "   ", emails)).toBeNull();
    expect(matchMailboxForLogin(LIN_MAILBOX, "anything", emails)).toBe("lin");
    expect(matchMailboxForLogin("wrong@dev-local.internal", "anything", emails)).toBeNull();
  });

  it("统一错误文案不区分账号不存在与密码错误", () => {
    expect(MAIL_LOGIN_ERROR_TEXT.wrong).toBe("邮箱地址或密码错误");
    expect(mailLoginErrorMessage("wrong")).toBe("邮箱地址或密码错误");
    expect(mailLoginErrorMessage("network")).toBe("无法连接服务器，请稍后重试");
    expect(mailLoginErrorMessage(null)).toBe("");
  });

  it("当前邮箱地址优先取自 content.emails 原始数据", () => {
    expect(getMailboxAddress("lin", emails)).toBe(LIN_MAILBOX);
    expect(getMailboxAddress("zhou", emails)).toBe(ZHOU_MAILBOX);
    expect(getMailboxAddress("lin", [])).toBe(LIN_MAILBOX);
  });
});

describe("已登录邮箱判定、恢复与切换规则", () => {
  it("按 flags 判定已登录邮箱", () => {
    expect(isMailboxLoggedIn("lin", {})).toBe(false);
    expect(isMailboxLoggedIn("lin", { mailBoxOpened: true })).toBe(true);
    expect(isMailboxLoggedIn("zhou", { zhouMailOpened: true })).toBe(true);
    expect(getLoggedInMailboxes({})).toEqual([]);
    expect(getLoggedInMailboxes({ mailBoxOpened: true })).toEqual(["lin"]);
    expect(getLoggedInMailboxes({ mailBoxOpened: true, zhouMailOpened: true })).toEqual(["lin", "zhou"]);
  });

  it("登录页快捷入口仅对已登录过的邮箱生效", () => {
    expect(resolveQuickEntryMailbox("lin", {})).toBeNull();
    expect(resolveQuickEntryMailbox("zhou", {})).toBeNull();
    expect(resolveQuickEntryMailbox("lin", { mailBoxOpened: true })).toBe("lin");
    expect(resolveQuickEntryMailbox("zhou", { mailBoxOpened: true })).toBeNull();
    expect(resolveQuickEntryMailbox("zhou", { mailBoxOpened: true, zhouMailOpened: true })).toBe("zhou");
  });

  it("刷新后恢复：默认林工邮箱，其次周工邮箱，均未登录则登录页", () => {
    expect(resolveRestoredMailbox({})).toBeNull();
    expect(resolveRestoredMailbox({ mailBoxOpened: true })).toBe("lin");
    expect(resolveRestoredMailbox({ zhouMailOpened: true })).toBe("zhou");
    expect(resolveRestoredMailbox({ mailBoxOpened: true, zhouMailOpened: true })).toBe("lin");
  });

  it("切换邮箱：目标已登录直接切换，未登录则回登录页", () => {
    expect(getOtherMailbox("lin")).toBe("zhou");
    expect(getOtherMailbox("zhou")).toBe("lin");

    const fromLinOnly = planMailboxSwitch("lin", { mailBoxOpened: true });
    expect(fromLinOnly).toEqual({ target: "zhou", mailbox: null, requiresLogin: true });

    const fromZhouOnly = planMailboxSwitch("zhou", { zhouMailOpened: true });
    expect(fromZhouOnly).toEqual({ target: "lin", mailbox: null, requiresLogin: true });

    const bothFromLin = planMailboxSwitch("lin", { mailBoxOpened: true, zhouMailOpened: true });
    expect(bothFromLin).toEqual({ target: "zhou", mailbox: "zhou", requiresLogin: false });

    const bothFromZhou = planMailboxSwitch("zhou", { mailBoxOpened: true, zhouMailOpened: true });
    expect(bothFromZhou).toEqual({ target: "lin", mailbox: "lin", requiresLogin: false });
  });
});

describe("邮件条件可见性", () => {
  it("无 condition 的邮件始终可见", () => {
    expect(isEmailVisible(emails[0]!, {})).toBe(true);
  });

  it("flag:xxx 仅在对应 flag 为 true 时可见", () => {
    const conditional = emails[2]!;
    expect(isEmailVisible(conditional, {})).toBe(false);
    expect(isEmailVisible(conditional, { mailReplySent: false })).toBe(false);
    expect(isEmailVisible(conditional, { mailReplySent: true })).toBe(true);
  });

  it("按邮箱与文件夹过滤并按时间倒序", () => {
    const inboxBefore = getEmailsForFolder(emails, "lin", "inbox", {});
    expect(inboxBefore.map((e) => e.id)).toEqual(["lin-mystery"]);
    const inboxAfter = getEmailsForFolder(emails, "lin", "inbox", { mailReplySent: true });
    expect(inboxAfter.map((e) => e.id)).toEqual(["lin-reply", "lin-mystery"]);
    expect(getEmailsForFolder(emails, "lin", "sent", {}).map((e) => e.id)).toEqual(["lin-sent"]);
    expect(getEmailsForFolder(emails, "zhou", "draft", {}).map((e) => e.id)).toEqual(["mail-zhou-draft"]);
  });
});

describe("周工关键邮件", () => {
  const zhouFixture: Email[] = [
    ...emails,
    mail({
      id: "mail-zhou-extra-draft",
      mailbox: ZHOU_MAILBOX,
      folder: "draft",
      from: ZHOU_MAILBOX,
      to: "（待定）",
      subject: "补充草稿",
      body: "额外草稿",
      time: "2003-10-25 08:00",
    }),
  ];

  it("只包含周工邮箱中明确指定的两封关键邮件，不含其他 sent/draft/inbox 邮件", () => {
    const keys = getZhouKeyEmails(zhouFixture, {});
    expect(keys.map((e) => e.id).sort()).toEqual(["mail-zhou-draft", "mail-zhou-to-lead"]);
  });

  it("关键邮件 ID 不属于周工邮箱时不返回", () => {
    const wrongMailbox = zhouFixture.map((email) =>
      email.id === "mail-zhou-draft" ? { ...email, mailbox: LIN_MAILBOX } : email,
    );
    const keys = getZhouKeyEmails(wrongMailbox, {});
    expect(keys.map((e) => e.id)).toEqual(["mail-zhou-to-lead"]);
  });

  it("只读两封关键邮件（额外邮件均未读）即完成", () => {
    const keyIds = getZhouKeyEmails(zhouFixture, {}).map((e) => e.id);
    expect(areAllEmailsRead(keyIds, ["mail-zhou-to-lead", "mail-zhou-draft"])).toBe(true);
  });

  it("只读额外 sent/draft 邮件不读关键邮件不完成", () => {
    const keyIds = getZhouKeyEmails(zhouFixture, {}).map((e) => e.id);
    expect(
      areAllEmailsRead(keyIds, [
        "mail-zhou-to-lead-2",
        "mail-zhou-football-reply",
        "mail-zhou-extra-draft",
        "mail-zhou-inbox-lin",
      ]),
    ).toBe(false);
  });

  it("只读两封关键邮件之一不完成", () => {
    const keyIds = getZhouKeyEmails(zhouFixture, {}).map((e) => e.id);
    expect(areAllEmailsRead(keyIds, ["mail-zhou-to-lead"])).toBe(false);
    expect(areAllEmailsRead(keyIds, ["mail-zhou-draft"])).toBe(false);
  });

  it("两封关键邮件都读过才算关键信息完成", () => {
    expect(areAllEmailsRead(["a", "b"], ["a"])).toBe(false);
    expect(areAllEmailsRead(["a", "b"], ["a", "b", "c"])).toBe(true);
    expect(areAllEmailsRead([], ["a"])).toBe(false);
  });
});

describe("神秘发件人识别", () => {
  it("原始来信可回复，条件回信不显示回复按钮", () => {
    expect(isMysteriousOriginal(emails[1]!)).toBe(true);
    expect(isMysteriousOriginal(emails[2]!)).toBe(false);
    expect(isMysteriousOriginal(emails[0]!)).toBe(false);
  });
});

describe("显示名", () => {
  it("优先使用 label，否则回退原始字段", () => {
    expect(senderLabel(emails[0]!)).toBe("林工");
    expect(senderLabel(emails[1]!)).toBe(MYSTERIOUS_SENDER);
    expect(recipientLabel(emails[4]!)).toBe("老K");
    expect(recipientLabel(emails[3]!)).toBe("project-lead@hy-local.internal");
  });
});

describe("现实邮箱格式校验", () => {
  it("合法与非法格式", () => {
    expect(isValidEmailFormat("player@example.com")).toBe(true);
    expect(isValidEmailFormat("  a.b+tag@sub.example.cn  ")).toBe(true);
    expect(isValidEmailFormat("not-an-email")).toBe(false);
    expect(isValidEmailFormat("a@b")).toBe(false);
    expect(isValidEmailFormat("a b@example.com")).toBe(false);
    expect(isValidEmailFormat("")).toBe(false);
    expect(REAL_EMAIL_FORMAT_ERROR).toBe("邮箱格式不正确");
  });
});

describe("现实邮箱发信错误码文案与成功弹窗文本", () => {
  it("按错误码映射提示（不含邮箱内容）", () => {
    expect(clueEmailErrorMessage("INVALID_EMAIL")).toBe("邮箱格式不正确");
    expect(clueEmailErrorMessage("KEY_INFO_NOT_FOUND")).toBe("请先找到关键信息");
    expect(clueEmailErrorMessage("CLUE_ALREADY_SENT")).toBe("该进度已发送过线索邮件");
    expect(clueEmailErrorMessage("MAIL_NOT_CONFIGURED")).toBe("邮件服务尚未配置，请稍后重试或联系创作者");
    expect(clueEmailErrorMessage("MAIL_SEND_FAILED")).toBe("邮件发送失败，请稍后重试");
    expect(clueEmailErrorMessage("NETWORK_ERROR")).toBe(CLUE_EMAIL_ERROR_TEXT.MAIL_SEND_FAILED);
    expect(clueEmailErrorMessage(null)).toBe("邮件发送失败，请稍后重试");
  });

  it("429 限流（RATE_LIMITED / HTTP_429 / status 429）提示“请求过于频繁，请稍后再试”", () => {
    expect(CLUE_EMAIL_ERROR_TEXT.RATE_LIMITED).toBe("请求过于频繁，请稍后再试");
    expect(clueEmailErrorMessage("RATE_LIMITED", 429)).toBe("请求过于频繁，请稍后再试");
    expect(clueEmailErrorMessage("RATE_LIMITED")).toBe("请求过于频繁，请稍后再试");
    expect(clueEmailErrorMessage("HTTP_429", 429)).toBe("请求过于频繁，请稍后再试");
    expect(clueEmailErrorMessage(null, 429)).toBe("请求过于频繁，请稍后再试");
    // 其他错误映射保持不变
    expect(clueEmailErrorMessage("NETWORK_ERROR", 0)).toBe(CLUE_EMAIL_ERROR_TEXT.MAIL_SEND_FAILED);
  });

  it("成功弹窗文本按设计 7.8 逐行生成", () => {
    expect(buildClueEmailSentLines("player@example.com", "http://codehub.internal/")).toEqual([
      "邮件已发送至：player@example.com",
      "请查收你的邮箱（若未收到请检查垃圾邮件箱）。",
      "接下来的线索，还藏在你来过的地方：http://codehub.internal",
      "第一章到此告一段落，等待邮件线索继续冒险。",
    ]);
    expect(buildClueEmailSentLines("a@b.com", null)[2]).toBe(
      "接下来的线索，还藏在你来过的地方：http://codehub.internal",
    );
  });
});
