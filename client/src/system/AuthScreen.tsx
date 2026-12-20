import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { Wallpaper } from "../components/Wallpaper";
import {
  AUTH_ERROR_TEXT,
  AUTH_RULES_TEXT,
  validatePassword,
  validatePasswordConfirm,
  validateUsername,
} from "../lib/auth";
import { useGameStore, type AuthActionResult } from "../state/gameStore";

type AuthTab = "register" | "login";

/**
 * M3（9.1.3）：首次进入 / 切换账号后的注册/登录界面（用户名 + 密码）。
 * - 页签【注册】/【登录】；注册需确认密码；客户端先做基本校验再调接口；
 * - 提交中禁用防重复；错误中文提示；成功后由 store 继续 bootstrap 进入 boot/恢复存档；
 * - 密码只存在于表单内存中，不写入 localStorage/state/日志；不显示任何真实密码。
 */
export function AuthScreen(): ReactElement {
  const registerAccount = useGameStore((s) => s.registerAccount);
  const loginAccount = useGameStore((s) => s.loginAccount);

  const [tab, setTab] = useState<AuthTab>("register");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const usernameRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    usernameRef.current?.focus();
  }, [tab]);

  const switchTab = (next: AuthTab): void => {
    if (busy || next === tab) return;
    setTab(next);
    // 切换页签时清空密码类输入，避免误提交到另一流程
    setPassword("");
    setConfirmPassword("");
    setError(null);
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
      <div className="xp-login-window xp-auth-window xp-raised">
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
    </div>
  );
}
