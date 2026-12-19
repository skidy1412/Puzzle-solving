import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import type { Email } from "../api/types";
import { Modal } from "../components/Modal";
import { PixelIcon } from "../components/PixelIcon";
import {
  FOLDER_LABEL,
  MAILBOX_LABEL,
  MYSTERIOUS_REPLY_SUBJECT,
  MYSTERIOUS_SENDER,
  getEmailsForFolder,
  getLoggedInMailboxes,
  getMailboxAddress,
  isMysteriousOriginal,
  isValidEmailFormat,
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
 * 邮件内容来自 chapter.json 的 emails；现实邮箱表单仅在校验通过后显示，且绝不上传/落库/写日志。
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
  const reFilling = useMailSession((s) => s.reFilling);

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
  const beginRefill = useMailSession((s) => s.beginRefill);
  const cancelRefill = useMailSession((s) => s.cancelRefill);
  const completeRealEmailSubmit = useMailSession((s) => s.completeRealEmailSubmit);

  // 现实邮箱表单：邮箱字符串只存在于浏览器内存，展示后立即清空，不写入任何存储/网络/日志
  const [realEmailInput, setRealEmailInput] = useState("");
  const [emailFormatError, setEmailFormatError] = useState<string | null>(null);
  const [emailModalValue, setEmailModalValue] = useState<string | null>(null);
  const [loginShake, setLoginShake] = useState(0);
  const readerPaneRef = useRef<HTMLDivElement>(null);
  const replyPanelRef = useRef<HTMLFormElement>(null);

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

  const handleRealEmailSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const value = realEmailInput.trim();
    if (!isValidEmailFormat(value)) {
      setEmailFormatError("请输入正确的邮箱地址，例如 name@example.com");
      return;
    }
    // 仅写入内存状态用于弹窗展示；不调用任何接口、不写 state/localStorage/console。
    setEmailModalValue(value);
    setRealEmailInput("");
    setEmailFormatError(null);
    completeRealEmailSubmit();
  };

  const closeEmailModal = (): void => {
    setEmailModalValue(null);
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

  const renderMailbox = (activeMailbox: MailboxId): ReactElement => {
    const list = getEmailsForFolder(emails, activeMailbox, folder, flags);
    const selectedEmail = list.find((email) => email.id === selectedEmailId) ?? null;
    const readEmails = chapter?.readEmails ?? [];
    const counts = {
      inbox: getEmailsForFolder(emails, activeMailbox, "inbox", flags).length,
      sent: getEmailsForFolder(emails, activeMailbox, "sent", flags).length,
      draft: getEmailsForFolder(emails, activeMailbox, "draft", flags).length,
    };

    return (
      <>
        <div className="xp-mail-topbar">
          <div className="xp-mail-brand">
            <PixelIcon name="mail" size={18} />
            <span>内部邮件客户端</span>
          </div>
          <div className="xp-mail-identity">
            <strong>{MAILBOX_LABEL[activeMailbox]}</strong>
            <span className="xp-mail-address">{getMailboxAddress(activeMailbox, emails)}</span>
          </div>
          <button type="button" className="xp-btn xp-btn-small" onClick={switchMailbox}>
            切换邮箱
          </button>
          <button type="button" className="xp-btn xp-btn-small" onClick={logoutMailbox}>
            退出当前邮箱
          </button>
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

        {flags.keyInfoFound === true && (
          <section className="xp-mail-realbox" aria-label="留下你的邮箱">
            <div className="xp-mail-realbox-head">
              <strong>第一章 · 留下你的邮箱</strong>
              <span>
                你已发现关键信息。如果想继续冒险，请留下你的真实邮箱，创作者会人工发送下一封携带隐藏线索的邮件。
              </span>
            </div>
            {flags.mailFormFilled === true && !reFilling ? (
              <div className="xp-mail-realdone">
                <span>已完成：你已提交邮箱，请耐心等待创作者的邮件。</span>
                <button type="button" className="xp-btn xp-btn-small" onClick={beginRefill}>
                  重新填写
                </button>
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
                  onChange={(event) => {
                    setRealEmailInput(event.target.value);
                    setEmailFormatError(null);
                  }}
                  aria-label="你的真实邮箱地址"
                />
                <button type="submit" className="xp-btn xp-btn-primary">
                  确认发送
                </button>
                {flags.mailFormFilled === true && (
                  <button type="button" className="xp-btn" onClick={cancelRefill}>
                    取消
                  </button>
                )}
              </form>
            )}
            {emailFormatError && (
              <div className="xp-mail-error" role="alert">
                {emailFormatError}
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
      {mailbox === null ? renderLogin() : renderMailbox(mailbox)}

      {emailModalValue !== null && (
        <Modal title="已记录你的邮箱" onClose={closeEmailModal} width={480}>
          <div className="xp-mail-modal-body">
            <p>已记录你填写的邮箱：{emailModalValue}</p>
            <p>本游戏不会上传你的邮箱至服务器。</p>
            <p>请耐心等待，创作者会人工向该邮箱发送一封携带隐藏线索的邮件。</p>
            <p>第一章到此告一段落，等待外部邮件线索继续冒险。</p>
          </div>
          <div className="xp-modal-actions">
            <button type="button" className="xp-btn xp-btn-primary" onClick={closeEmailModal}>
              好的
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
