import { useEffect, useRef, useState, type FormEvent, type MouseEvent, type ReactElement } from "react";
import { Wallpaper } from "../components/Wallpaper";
import {
  AUTH_ERROR_TEXT,
  AUTH_RULES_TEXT,
  validatePassword,
  validatePasswordConfirm,
  validateUsername,
} from "../lib/auth";
import {
  hasSeenAuthReminder,
  markAuthReminderSeen,
  resolveAuthReminderChoice,
  shouldShowAuthReminder,
  type AuthReminderChoice,
  type AuthTab,
} from "../lib/authReminder";
import { useGameStore, type AuthActionResult } from "../state/gameStore";

/**
 * M3（9.1.3）：首次进入 / 切换账号后的注册/登录界面（用户名 + 密码）。
 * - 页签【注册】/【登录】；注册需确认密码；客户端先做基本校验再调接口；
 * - 提交中禁用防重复；错误中文提示；成功后由 store 继续 bootstrap 进入 boot/恢复存档；
 * - 密码只存在于表单内存中，不写入 localStorage/state/日志；不显示任何真实密码。
 * - T-444（§20）：本机首次进入 auth 阶段时先弹出首屏注册提醒（不提供跳过/匿名入口），
 *   关闭后写本地标记，之后不再自动弹。
 */
export function AuthScreen(): ReactElement {
  const registerAccount = useGameStore((s) => s.registerAccount);
  const loginAccount = useGameStore((s) => s.loginAccount);

  const [tab, setTab] = useState<AuthTab>("register");
  const [showReminder, setShowReminder] = useState<boolean>(() =>
    shouldShowAuthReminder("auth", hasSeenAuthReminder()),
  );
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usernameRef = useRef<HTMLInputElement | null>(null);
  const authWindowRef = useRef<HTMLDivElement | null>(null);
  const reminderRef = useRef<HTMLDivElement | null>(null);
  const reminderPrimaryRef = useRef<HTMLButtonElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 提醒弹出时聚焦主按钮【去注册】；关闭后聚焦用户名输入框（含【去注册】/【去登录】切换后）。
  useEffect(() => {
    if (showReminder) {
      reminderPrimaryRef.current?.focus();
      return;
    }
    usernameRef.current?.focus();
  }, [tab, showReminder]);

  const switchTab = (next: AuthTab): void => {
    if (busy || next === tab) return;
    setTab(next);
    // 切换页签时清空密码类输入，避免误提交到另一流程
    setPassword("");
    setConfirmPassword("");
    setError(null);
  };

  const dismissReminder = (choice: AuthReminderChoice): void => {
    const resolution = resolveAuthReminderChoice(choice);
    markAuthReminderSeen();
    switchTab(resolution.tab);
    if (resolution.close) setShowReminder(false);
  };

  const handleReminderKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      // Esc 等价于主按钮【去注册】，不跳过注册流程
      event.preventDefault();
      dismissReminder("register");
      return;
    }
    if (event.key !== "Tab") return;
    const buttons = reminderRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
    if (!buttons || buttons.length === 0) return;
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    const active = document.activeElement;
    const inside = active !== null && reminderRef.current?.contains(active) === true;
    if (event.shiftKey) {
      if (!inside || active === first) {
        event.preventDefault();
        last.focus();
      }
    } else if (!inside || active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  // BUG-445-01：提醒展示期间焦点限制在弹窗内——底层窗口 inert 不可聚焦/交互，
  // keydown 监听提升到 document 保证 Esc/Tab 在焦点落到 body 时仍生效，focusin 兜底拉回弹窗。
  useEffect(() => {
    if (!showReminder) return;
    const authWindow = authWindowRef.current;
    if (authWindow) authWindow.inert = true;
    const onKeyDown = (event: KeyboardEvent): void => handleReminderKeyDown(event);
    const onFocusIn = (event: FocusEvent): void => {
      const target = event.target;
      if (target instanceof Node && reminderRef.current?.contains(target)) return;
      const buttons = reminderRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
      const fallback = buttons?.[0] ?? reminderPrimaryRef.current;
      fallback?.focus();
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("focusin", onFocusIn);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("focusin", onFocusIn);
      if (authWindow) authWindow.inert = false;
    };
    // 提醒仅在首屏展示，期间页签/busy 不可变，仅需随 showReminder 启停监听
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showReminder]);

  const handleReminderMouseDown = (event: MouseEvent<HTMLDivElement>): void => {
    // 点击弹窗正文/空白或遮罩时不转移焦点（保留在弹窗内），按钮点击保持原生聚焦行为
    const target = event.target;
    if (target instanceof Element && target.closest("button")) return;
    event.preventDefault();
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;

    const usernameCheck = validateUsername(username);
    if (!usernameCheck.ok) {
      setError(usernameCheck.error ?? AUTH_RULES_TEXT.username);
      usernameRef.current?.focus();
      return;
    }
    const passwordCheck = validatePassword(password);
    if (!passwordCheck.ok) {
      setError(passwordCheck.error ?? AUTH_RULES_TEXT.password);
      return;
    }
    if (tab === "register") {
      const confirmCheck = validatePasswordConfirm(password, confirmPassword);
      if (!confirmCheck.ok) {
        setError(confirmCheck.error ?? AUTH_RULES_TEXT.passwordMismatch);
        return;
      }
    }

    setBusy(true);
    setError(null);
    const trimmedUsername = username.trim();
    let result: AuthActionResult;
    try {
      result =
        tab === "register"
          ? await registerAccount(trimmedUsername, password)
          : await loginAccount(trimmedUsername, password);
    } catch {
      result = { ok: false, error: AUTH_ERROR_TEXT.UNKNOWN };
    }
    if (!mountedRef.current) return;
    if (!result.ok) {
      setBusy(false);
      setError(result.error ?? AUTH_ERROR_TEXT.UNKNOWN);
      return;
    }
    // 成功：store 已写入本地凭证并继续加载；清空内存中的密码输入
    setPassword("");
    setConfirmPassword("");
    setBusy(false);
  };

  const isRegister = tab === "register";
  const submitLabel = busy ? (isRegister ? "注册中…" : "登录中…") : isRegister ? "注册并开始" : "登录";

  return (
    <div className="xp-login-screen xp-auth-screen">
      <Wallpaper wallpaper="classic-teal" />
      <div
        ref={authWindowRef}
        className="xp-login-window xp-auth-window xp-raised"
        aria-hidden={showReminder ? true : undefined}
      >
        <div className="xp-titlebar xp-login-titlebar">
          <span className="xp-titlebar-title">
            {isRegister ? "注册账号 - DEV-LIN 工作站" : "登录账号 - DEV-LIN 工作站"}
          </span>
        </div>
        <div className="xp-login-body">
          <div className="xp-login-machine">
            <div className="xp-login-machine-main">
              <span className="xp-login-machine-name">DEV-LIN 工作站</span>
              <span className="xp-login-machine-sub">2003 · 内部开发机 · 玩家账号系统</span>
            </div>
            <div className="xp-login-machine-id">PLAYER ACCOUNT</div>
          </div>

          <div className="xp-auth-tabs" role="tablist" aria-label="账号操作">
            <button
              type="button"
              role="tab"
              id="xp-auth-tab-register"
              aria-selected={isRegister}
              aria-controls="xp-auth-panel"
              className={`xp-auth-tab ${isRegister ? "is-active" : ""}`}
              disabled={busy}
              onClick={() => switchTab("register")}
            >
              注册
            </button>
            <button
              type="button"
              role="tab"
              id="xp-auth-tab-login"
              aria-selected={!isRegister}
              aria-controls="xp-auth-panel"
              className={`xp-auth-tab ${!isRegister ? "is-active" : ""}`}
              disabled={busy}
              onClick={() => switchTab("login")}
            >
              登录
            </button>
          </div>

          <div
            id="xp-auth-panel"
            role="tabpanel"
            aria-labelledby={isRegister ? "xp-auth-tab-register" : "xp-auth-tab-login"}
            className="xp-auth-panel"
          >
            <p className="xp-auth-intro">
              {isRegister
                ? "创建账号后即可保存云端进度、查看章节结算并参与排行榜。"
                : "使用已注册的账号登录，继续你在云端保存的进度。"}
            </p>

            <form className="xp-auth-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
              <div className="xp-auth-field">
                <label className="xp-auth-label" htmlFor="xp-auth-username">
                  用户名
                </label>
                <input
                  ref={usernameRef}
                  id="xp-auth-username"
                  name="username"
                  className="xp-input"
                  type="text"
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    setError(null);
                  }}
                  placeholder="2–20 个字符，中文 / 字母 / 数字 / 下划线"
                  autoComplete="username"
                  maxLength={40}
                  spellCheck={false}
                  disabled={busy}
                  aria-describedby="xp-auth-username-hint"
                />
                <span id="xp-auth-username-hint" className="xp-auth-hint">
                  {AUTH_RULES_TEXT.username}
                </span>
              </div>

              <div className="xp-auth-field">
                <label className="xp-auth-label" htmlFor="xp-auth-password">
                  密码
                </label>
                <input
                  id="xp-auth-password"
                  name="password"
                  className="xp-input"
                  type="password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setError(null);
                  }}
                  placeholder={`${AUTH_RULES_TEXT.password}`}
                  autoComplete={isRegister ? "new-password" : "current-password"}
                  maxLength={128}
                  disabled={busy}
                  aria-describedby="xp-auth-password-hint"
                />
                <span id="xp-auth-password-hint" className="xp-auth-hint">
                  {AUTH_RULES_TEXT.password}
                </span>
              </div>

              {isRegister && (
                <div className="xp-auth-field">
                  <label className="xp-auth-label" htmlFor="xp-auth-confirm">
                    确认密码
                  </label>
                  <input
                    id="xp-auth-confirm"
                    name="confirm-password"
                    className="xp-input"
                    type="password"
                    value={confirmPassword}
                    onChange={(event) => {
                      setConfirmPassword(event.target.value);
                      setError(null);
                    }}
                    placeholder="请再次输入密码"
                    autoComplete="new-password"
                    maxLength={128}
                    disabled={busy}
                  />
                </div>
              )}

              <div className="xp-auth-error" role="alert" aria-live="assertive">
                {error ?? ""}
              </div>

              <div className="xp-auth-actions">
                <button type="submit" className="xp-btn xp-btn-primary xp-auth-submit" disabled={busy}>
                  {submitLabel}
                </button>
                {busy && (
                  <span className="xp-auth-busy" role="status" aria-live="polite">
                    正在连接服务器…
                  </span>
                )}
              </div>
            </form>
          </div>

          <div className="xp-login-footer">
            账号用于保存云端进度与参与排行榜；密码不会显示或保存在本机。
          </div>
        </div>
      </div>

      {showReminder && (
        // T-444（§20）：首屏注册提醒（复古系统提示弹窗；不提供跳过/匿名入口）
        <div className="xp-auth-reminder-backdrop" onMouseDown={handleReminderMouseDown}>
          <div
            ref={reminderRef}
            className="xp-dialog xp-auth-reminder-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="xp-auth-reminder-title"
            aria-describedby="xp-auth-reminder-desc"
          >
            <div className="xp-titlebar xp-dialog-titlebar">
              <span className="xp-titlebar-title" id="xp-auth-reminder-title">
                首次游玩提醒
              </span>
            </div>
            <div className="xp-dialog-body xp-auth-reminder-body">
              <div className="xp-auth-reminder-main">
                <div className="xp-auth-reminder-icon" aria-hidden="true">
                  i
                </div>
                <div className="xp-auth-reminder-text">
                  <p className="xp-auth-reminder-headline">首次游玩请先注册账号</p>
                  <p id="xp-auth-reminder-desc" className="xp-auth-reminder-desc">
                    注册账号后，游戏进度将保存到云端，并可用于章节结算与排行榜。
                    <br />
                    已有账号可直接登录。
                  </p>
                </div>
              </div>
              <div className="xp-modal-actions xp-auth-reminder-actions">
                <button
                  ref={reminderPrimaryRef}
                  type="button"
                  className="xp-btn xp-btn-primary xp-auth-reminder-primary"
                  onClick={() => dismissReminder("register")}
                >
                  去注册
                </button>
                <button
                  type="button"
                  className="xp-btn"
                  onClick={() => dismissReminder("login")}
                >
                  已有账号，去登录
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
