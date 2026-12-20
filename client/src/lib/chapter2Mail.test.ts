import { describe, expect, it } from "vitest";
import type { Email } from "../api/types";
import {
  buildClueEmailSentLines,
  chapterOrdinalLabel,
  getEmailsForOpenFolder,
  isClueEmailFormVisible,
  isOpenMailMode,
} from "./mail";

const emails: Email[] = [
  {
    id: "m-inbox-old",
    mailbox: "user@unit.internal",
    folder: "inbox",
    from: "A <a@unit.internal>",
    to: "B <b@unit.internal>",
    subject: "旧信",
    body: "old",
    time: "2003-10-01 10:00",
  },
  {
    id: "m-inbox-new",
    mailbox: "user@unit.internal",
    folder: "inbox",
    from: "A <a@unit.internal>",
    to: "B <b@unit.internal>",
    subject: "新信",
    body: "new",
    time: "2003-10-20 23:00",
  },
  {
    id: "m-inbox-gated",
    mailbox: "user@unit.internal",
    folder: "inbox",
    from: "A <a@unit.internal>",
    to: "B <b@unit.internal>",
    subject: "条件信",
    body: "gated",
    time: "2003-10-21 00:00",
    condition: "flag:fakeUnlocked",
  },
  {
    id: "m-sent",
    mailbox: "user@unit.internal",
    folder: "sent",
    from: "B <b@unit.internal>",
    to: "A <a@unit.internal>",
    subject: "已发送",
    body: "sent",
    time: "2003-10-16 09:00",
  },
];

describe("第二章免登录邮箱纯逻辑（M2 8.3.4）", () => {
  it("isOpenMailMode 仅对 mail.mode === open 生效", () => {
    expect(isOpenMailMode({ mail: { mode: "open" } })).toBe(true);
    expect(isOpenMailMode({ mail: { mode: "login" } })).toBe(false);
    expect(isOpenMailMode({})).toBe(false);
    expect(isOpenMailMode(null)).toBe(false);
  });

  it("open 模式按文件夹列出全部可见邮件（时间倒序、忽略 condition 不满足的邮件）", () => {
    expect(getEmailsForOpenFolder(emails, "inbox", {}).map((email) => email.id)).toEqual([
      "m-inbox-new",
      "m-inbox-old",
    ]);
    expect(getEmailsForOpenFolder(emails, "inbox", { fakeUnlocked: true }).map((email) => email.id)).toEqual([
      "m-inbox-gated",
      "m-inbox-new",
      "m-inbox-old",
    ]);
    expect(getEmailsForOpenFolder(emails, "sent", {}).map((email) => email.id)).toEqual(["m-sent"]);
    expect(getEmailsForOpenFolder(emails, "draft", {})).toEqual([]);
    expect(getEmailsForOpenFolder(undefined, "inbox", {})).toEqual([]);
  });

  it("线索邮件表单可见性：requiredFlag 优先；缺省沿用 keyInfoFound", () => {
    const withRequired = { clueEmail: { requiredFlag: "fakeMerged" } };
    expect(isClueEmailFormVisible(withRequired, {})).toBe(false);
    expect(isClueEmailFormVisible(withRequired, { keyInfoFound: true })).toBe(false);
    expect(isClueEmailFormVisible(withRequired, { fakeMerged: true })).toBe(true);
    const legacy = { clueEmail: {} };
    expect(isClueEmailFormVisible(legacy, {})).toBe(false);
    expect(isClueEmailFormVisible(legacy, { keyInfoFound: true })).toBe(true);
    expect(isClueEmailFormVisible({}, { keyInfoFound: true })).toBe(false);
  });

  it("章节简称与线索邮件成功文案按章节语境生成", () => {
    expect(chapterOrdinalLabel("第二章：测试章节")).toBe("第二章");
    expect(chapterOrdinalLabel("第三单元")).toBeNull();
    expect(chapterOrdinalLabel(null)).toBeNull();
    const lines = buildClueEmailSentLines("player@example.com", "http://unit.example", "第二章");
    expect(lines[lines.length - 1]).toBe("第二章到此告一段落，等待邮件线索继续冒险。");
    expect(lines[0]).toBe("邮件已发送至：player@example.com");
    expect(buildClueEmailSentLines("player@example.com", null)[3]).toBe(
      "第一章到此告一段落，等待邮件线索继续冒险。",
    );
  });
});
