import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import type { Email } from "../api/types";
import { Modal } from "../components/Modal";
import { PixelIcon } from "../components/PixelIcon";
import {
  FOLDER_LABEL,
  MAILBOX_LABEL,
  MYSTERIOUS_REPLY_SUBJECT,
  MYSTERIOUS_SENDER,
  buildClueEmailSentLines,
  chapterOrdinalLabel,
  getEmailsForFolder,
  getEmailsForOpenFolder,
  getLoggedInMailboxes,
  getMailboxAddress,
  isClueEmailFormVisible,
  isMysteriousOriginal,
  isOpenMailMode,
  mailLoginErrorMessage,
  recipientLabel,
  senderLabel,
  type MailboxId,
} from "../lib/mail";
import { useGameStore } from "../state/gameStore";
import { useMailSession } from "../state/mailSession";
import type { AppProps } from "./types";

const FOLDERS: Array<{ id: "inbox" | "sent" | "draft" }> = [
  { id: "inbox" },
  { id: "sent" },
  { id: "draft" },
];

function listParty(email: Email): string {
  if (email.folder === "inbox") return `发件人：${senderLabel(email)}`;
  return `收件人：${recipientLabel(email)}`;
}

/**
 * 虚拟邮件客户端（前端模拟窗口）。
 * 邮件内容来自 chapter.json 的 emails；现实邮箱表单仅在校验通过后显示，
 * 提交时仅调用 clue-email 发信接口，邮箱不写入存档/存储/日志。
 */
export function MailClient(_props: AppProps): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const flags = chapter?.flags ?? {};
  const emails = content?.emails ?? [];

  const mailbox = useMailSession((s) => s.mailbox);
  const folder = useMailSession((s) => s.folder);
  const selectedEmailId = useMailSession((s) => s.selectedEmailId);
  const accountInput = useMailSession((s) => s.accountInput);
  const passwordInput = useMailSession((s) => s.passwordInput);
  const loginBusy = useMailSession((s) => s.loginBusy);
  const loginError = useMailSession((s) => s.loginError);
  const replying = useMailSession((s) => s.replying);
  const replyBody = useMailSession((s) => s.replyBody);
  const replyStatus = useMailSession((s) => s.replyStatus);
  const realEmailStatus = useMailSession((s) => s.realEmailStatus);
  const realEmailError = useMailSession((s) => s.realEmailError);
  const realEmailSentTo = useMailSession((s) => s.realEmailSentTo);

  const init = useMailSession((s) => s.init);
  const setAccountInput = useMailSession((s) => s.setAccountInput);
  const setPasswordInput = useMailSession((s) => s.setPasswordInput);
  const submitLogin = useMailSession((s) => s.submitLogin);
  const switchMailbox = useMailSession((s) => s.switchMailbox);
  const enterLoggedInMailbox = useMailSession((s) => s.enterLoggedInMailbox);
  const logoutMailbox = useMailSession((s) => s.logoutMailbox);
  const selectFolder = useMailSession((s) => s.selectFolder);
  const openEmail = useMailSession((s) => s.openEmail);
  const startReply = useMailSession((s) => s.startReply);
  const cancelReply = useMailSession((s) => s.cancelReply);
  const setReplyBody = useMailSession((s) => s.setReplyBody);
  const sendReply = useMailSession((s) => s.sendReply);
  const submitRealEmail = useMailSession((s) => s.submitRealEmail);
  const clearRealEmailError = useMailSession((s) => s.clearRealEmailError);
  const dismissRealEmailModal = useMailSession((s) => s.dismissRealEmailModal);

  // 现实邮箱表单：输入框内容只存在于组件内存；发送请求由会话层发起，不写入任何持久化存储/日志
  const [realEmailInput, setRealEmailInput] = useState("");
  const [loginShake, setLoginShake] = useState(0);
  const readerPaneRef = useRef<HTMLDivElement>(null);
  const replyPanelRef = useRef<HTMLFormElement>(null);
  const realEmailSending = realEmailStatus === "sending";
  const siteDomain = content?.websites?.[0]?.domain ?? null;
  // M2（8.3.4）：第二章 mail.mode === "open"：免登录直接展示本章邮件（无收件箱登录页/切换邮箱）
  const openMail = isOpenMailMode(content);
  const chapterShort = chapterOrdinalLabel(content?.title);
  const showClueForm = isClueEmailFormVisible(content, flags);

  useEffect(() => {
    init(flags);
  }, [init, flags]);

  useEffect(() => {
    if (loginError === "wrong") setLoginShake((value) => value + 1);
  }, [loginError]);

  // 展开回复面板时把阅读区滚动到面板可见（正文输入框与发送按钮立即可操作）
  useEffect(() => {
    if (!replying) return;
    const pane = readerPaneRef.current;
    const panel = replyPanelRef.current;
    if (!pane || !panel) return;
    const paneRect = pane.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    if (panelRect.bottom > paneRect.bottom) {
      pane.scrollTop += panelRect.bottom - paneRect.bottom + 8;
    } else if (panelRect.top < paneRect.top) {
      pane.scrollTop -= paneRect.top - panelRect.top + 8;
    }
  }, [replying]);

  const handleLoginSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (loginBusy) return;
    void submitLogin();
  };

  const handleReplySubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    if (replyStatus === "sending") return;
    void sendReply();
  };

  const handleRealEmailSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (realEmailSending) return;
    const ok = await submitRealEmail(realEmailInput);
    // 仅在发送成功时清空输入框（仅内存）；失败保留输入以便重试
    if (ok) setRealEmailInput("");
  };

  const renderLogin = (): ReactElement => {
    const loggedInMailboxes = getLoggedInMailboxes(flags);
    return (
      <div className="xp-mail-login">
        <div className="xp-mail-login-card xp-raised">
          <div className="xp-mail-login-head">
            <PixelIcon name="mail" size={26} />
            <div>
              <div className="xp-mail-login-title">内部邮件 - 登录</div>
              <div className="xp-mail-login-sub">内部办公邮件系统（仅这台机器内网使用）</div>
            </div>
          </div>
          <form onSubmit={handleLoginSubmit} className="xp-mail-login-form">
            <label className="xp-field">
              <span className="xp-field-label">邮箱地址</span>
              <input
                className="xp-input"
                type="text"
                value={accountInput}
                onChange={(event) => setAccountInput(event.target.value)}
                placeholder="请输入邮箱地址"
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                aria-label="邮箱地址"
              />
            </label>
            <label className="xp-field">
              <span className="xp-field-label">邮箱密码</span>
              <input
                className="xp-input"
                type="password"
                value={passwordInput}
                onChange={(event) => setPasswordInput(event.target.value)}
                placeholder="请输入密码"
                autoComplete="off"
                aria-label="邮箱密码"
              />
            </label>
            <div
              key={loginShake}
              className={`xp-mail-error ${loginError === "wrong" ? "xp-shake" : ""}`}
              role="alert"
            >
              {mailLoginErrorMessage(loginError)}
            </div>
            <div className="xp-mail-login-actions">
              <button type="submit" className="xp-btn xp-btn-primary" disabled={loginBusy}>
                {loginBusy ? "登录中…" : "登录"}
              </button>
            </div>
          </form>

          {loggedInMailboxes.length > 0 && (
            <div className="xp-mail-quickentry">
              <div className="xp-mail-quickentry-title">已登录邮箱（点击直接进入）</div>
              <div className="xp-mail-quickentry-list">
                {loggedInMailboxes.map((id) => (
                  <button
                    key={id}
                    type="button"
                    className="xp-mail-quickentry-btn"
                    onClick={() => enterLoggedInMailbox(id)}
                  >
                    <strong>{MAILBOX_LABEL[id]}</strong>
                    <span>{getMailboxAddress(id, emails)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderMailbox = (activeMailbox: MailboxId | null, isOpen: boolean): ReactElement => {
    const loadFolder = (target: "inbox" | "sent" | "draft"): Email[] =>
      isOpen || !activeMailbox
        ? getEmailsForOpenFolder(emails, target, flags)
        : getEmailsForFolder(emails, activeMailbox, target, flags);
    const list = loadFolder(folder);
    const selectedEmail = list.find((email) => email.id === selectedEmailId) ?? null;
    const readEmails = chapter?.readEmails ?? [];
    const counts = {
      inbox: loadFolder("inbox").length,
      sent: loadFolder("sent").length,
      draft: loadFolder("draft").length,
    };

    return (
      <>
        <div className="xp-mail-topbar">
          <div className="xp-mail-brand">
            <PixelIcon name="mail" size={18} />
            <span>{isOpen ? (content?.mail?.title ?? "内部邮件客户端") : "内部邮件客户端"}</span>
          </div>
          {isOpen ? (
            <div className="xp-mail-identity">
              <span className="xp-mail-address">{content?.mail?.accountLabel ?? ""}</span>
            </div>
          ) : (
            <>
              <div className="xp-mail-identity">
                <strong>{MAILBOX_LABEL[activeMailbox as MailboxId]}</strong>
                <span className="xp-mail-address">
                  {getMailboxAddress(activeMailbox as MailboxId, emails)}
                </span>
              </div>
              <button type="button" className="xp-btn xp-btn-small" onClick={switchMailbox}>
                切换邮箱
              </button>
              <button type="button" className="xp-btn xp-btn-small" onClick={logoutMailbox}>
                退出当前邮箱
              </button>
            </>
          )}
        </div>

        <div className="xp-mail-main">
          <nav className="xp-mail-folders" aria-label="邮件文件夹">
            {FOLDERS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`xp-mail-folder ${folder === item.id ? "is-selected" : ""}`}
                onClick={() => selectFolder(item.id)}
              >
                <span>{FOLDER_LABEL[item.id]}</span>
                <span className="xp-mail-count">{counts[item.id]}</span>
              </button>
            ))}
          </nav>

          <div className="xp-mail-list" aria-label="邮件列表">
            {list.length === 0 && <div className="xp-mail-list-empty">此文件夹没有邮件。</div>}
            {list.map((email) => {
              const unread = !readEmails.includes(email.id);
              return (
                <button
                  key={email.id}
                  type="button"
                  className={`xp-mail-item ${selectedEmailId === email.id ? "is-selected" : ""} ${unread ? "is-unread" : ""}`}
                  onClick={() => openEmail(email.id)}
                >
                  <span className="xp-mail-item-row">
                    <span className="xp-mail-item-from">{listParty(email)}</span>
                    <span className="xp-mail-item-time">{email.time}</span>
                  </span>
                  <span className="xp-mail-item-subject">{email.subject}</span>
                </button>
              );
            })}
          </div>

          <div className="xp-mail-reader-pane" ref={readerPaneRef}>
            {!selectedEmail ? (
              <div className="xp-mail-reader-empty">选择一封邮件阅读。</div>
            ) : (
              <div className="xp-mail-reader">
                <div className="xp-mail-reader-head">
                  <div className="xp-mail-subject">{selectedEmail.subject}</div>
                  <div className="xp-mail-meta">
                    <span>发件人：{senderLabel(selectedEmail)}</span>
                    <span>收件人：{recipientLabel(selectedEmail)}</span>
                    <span>时间：{selectedEmail.time}</span>
                  </div>
                  {selectedEmail.folder === "draft" && (
                    <div className="xp-mail-draft-tag">草稿（尚未发送）</div>
                  )}
                </div>
                <div className="xp-mail-body">{selectedEmail.body}</div>

                {isMysteriousOriginal(selectedEmail) && (
                  <div className="xp-mail-reply-area">
                    {flags.mailReplySent === true ? (
                      <div className="xp-mail-replied">回复已发送。收件箱中已收到回信。</div>
                    ) : !replying ? (
                      <button type="button" className="xp-btn xp-btn-primary" onClick={startReply}>
                        回复
                      </button>
                    ) : (
                      <form className="xp-mail-reply-panel xp-sunken" ref={replyPanelRef} onSubmit={handleReplySubmit}>
                        <div className="xp-mail-reply-title">回复邮件</div>
                        <label className="xp-field">
                          <span className="xp-field-label">收件人</span>
                          <input className="xp-input" type="text" value={MYSTERIOUS_SENDER} readOnly />
                        </label>
                        <label className="xp-field">
                          <span className="xp-field-label">主题</span>
                          <input className="xp-input" type="text" value={MYSTERIOUS_REPLY_SUBJECT} readOnly />
                        </label>
                        <label className="xp-field">
                          <span className="xp-field-label">正文</span>
                          <textarea
                            className="xp-textarea"
                            value={replyBody}
                            onChange={(event) => setReplyBody(event.target.value)}
                            placeholder="请输入回复内容"
                            rows={3}
                            disabled={replyStatus === "sending"}
                            aria-label="回复正文"
                          />
                        </label>
                        {replyStatus === "wrong" && (
                          <div className="xp-mail-error" role="alert">
                            信息不对，再想想
                          </div>
                        )}
                        {replyStatus === "network" && (
                          <div className="xp-mail-error" role="alert">
                            无法连接服务器，请稍后重试
                          </div>
                        )}
                        <div className="xp-mail-reply-actions">
                          <button
                            type="submit"
                            className="xp-btn xp-btn-primary"
                            disabled={replyStatus === "sending"}
                          >
                            {replyStatus === "sending" ? "发送中…" : "发送"}
                          </button>
                          <button
                            type="button"
                            className="xp-btn"
                            onClick={cancelReply}
                            disabled={replyStatus === "sending"}
                          >
                            取消
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {showClueForm && (
          <section className="xp-mail-realbox" aria-label="留下你的邮箱">
            <div className="xp-mail-realbox-head">
              <strong>{isOpen ? "来自老K的后续线索" : "第一章 · 留下你的邮箱"}</strong>
              <span>
                {isOpen
                  ? "名单已经拼合完整。如果想继续追查名单上的下一个人，请留下你的真实邮箱，我们会把下一封线索邮件发给你。"
                  : "你已发现关键信息。如果想继续冒险，请留下你的真实邮箱，我们会发送下一封携带隐藏线索的邮件。"}
              </span>
            </div>
            {flags.mailFormFilled === true ? (
              <div className="xp-mail-realdone">
                <span>已完成：你已提交邮箱，邮件已发送，请查收（包括垃圾邮件箱）。</span>
              </div>
            ) : (
              <form className="xp-mail-realform" onSubmit={handleRealEmailSubmit}>
                <input
                  className="xp-input xp-mail-realinput"
                  type="text"
                  name="player-contact"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  placeholder="请输入你自己的真实邮箱地址"
                  value={realEmailInput}
                  disabled={realEmailSending}
                  onChange={(event) => {
                    setRealEmailInput(event.target.value);
                    clearRealEmailError();
                  }}
                  aria-label="你的真实邮箱地址"
                />
                <button
                  type="submit"
                  className="xp-btn xp-btn-primary"
                  disabled={realEmailSending}
                >
                  {realEmailSending ? "正在发送…" : "确认发送"}
                </button>
              </form>
            )}
            {flags.mailFormFilled !== true && realEmailError && (
              <div className="xp-mail-error" role="alert">
                {realEmailError}
              </div>
            )}
          </section>
        )}
      </>
    );
  };

  if (!content || !chapter) {
    return <div className="xp-app-empty">邮件客户端暂不可用。</div>;
  }

  return (
    <div className="xp-mail-client">
      {openMail ? renderMailbox(mailbox, true) : mailbox === null ? renderLogin() : renderMailbox(mailbox, false)}

      {realEmailSentTo !== null && (
        <Modal title="邮件已发送" onClose={dismissRealEmailModal} width={480}>
          <div className="xp-mail-modal-body">
            {buildClueEmailSentLines(realEmailSentTo, siteDomain, openMail ? chapterShort : null).map((line, index) => (
              <p key={index}>{line}</p>
            ))}
          </div>
          <div className="xp-modal-actions">
            <button type="button" className="xp-btn xp-btn-primary" onClick={dismissRealEmailModal}>
              好的
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
