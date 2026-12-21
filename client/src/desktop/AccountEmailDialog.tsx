import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactElement,
  type RefObject,
} from "react";
import { ApiError, getAccountEmail, updateAccountEmail } from "../api/client";
import { Modal } from "../components/Modal";
import {
  AUTH_ERROR_TEXT,
  AUTH_RULES_TEXT,
  authErrorMessage,
  resolveDisplayUsername,
  validateEmail,
} from "../lib/auth";
import { useGameStore } from "../state/gameStore";

// ---------- 打开请求（StartMenu → Desktop） ----------
// 开始菜单由 Taskbar 渲染，本弹窗状态由 Desktop 管理；通过轻量订阅把点击事件转发给 Desktop，
// 避免 StartMenu 卸载时（点击菜单项后开始菜单会关闭）连带卸载弹窗。

const openListeners = new Set<() => void>();

/** StartMenu 点击【账号与邮箱】时调用，通知当前挂载的 Desktop 打开弹窗。 */
export function requestOpenAccountEmailDialog(): void {
  for (const listener of openListeners) listener();
}

/** Desktop 挂载时订阅打开请求；返回取消订阅函数。 */
export function subscribeAccountEmailDialogOpen(listener: () => void): () => void {
  openListeners.add(listener);
  return () => {
    openListeners.delete(listener);
  };
}

// ---------- 纯逻辑（便于单元测试；不写 localStorage/state/console） ----------

function accountEmailErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return authErrorMessage(error.code, error.status);
  return AUTH_ERROR_TEXT.UNKNOWN;
}

export interface AccountEmailLoadResult {
  ok: boolean;
  username?: string | null;
  /** 当前已绑定邮箱；null 表示未绑定。 */
  email?: string | null;
  error?: string;
}

/** 打开弹窗时读取当前绑定邮箱（GET /api/accounts/:playerId/email，仅本人 Bearer）。 */
export async function loadAccountEmail(playerId: string, token: string): Promise<AccountEmailLoadResult> {
  if (!playerId || !token) {
    return { ok: false, error: AUTH_ERROR_TEXT.UNAUTHORIZED };
  }
  try {
    const res = await getAccountEmail(playerId, token);
    const username =
      typeof res.username === "string" && res.username.trim().length > 0 ? res.username.trim() : null;
    const email =
      typeof res.email === "string" && res.email.trim().length > 0 ? res.email.trim() : null;
    return { ok: true, username, email };
  } catch (error) {
    return { ok: false, error: accountEmailErrorMessage(error) };
  }
}

export interface AccountEmailSaveResult {
  ok: boolean;
  email?: string;
  notice?: string;
  error?: string;
}

/**
 * 绑定/修改邮箱：客户端先校验格式 → PUT /api/accounts/:playerId/email。
 * 成功返回后端保存的邮箱与提示文案；失败按错误码映射中文文案（不包含邮箱内容）。
 */
export async function saveAccountEmail(
  playerId: string,
  token: string,
  rawEmail: string,
  previousEmail: string | null,
): Promise<AccountEmailSaveResult> {
  const check = validateEmail(rawEmail);
  if (!check.ok) return { ok: false, error: check.error ?? AUTH_RULES_TEXT.email };
  if (!playerId || !token) {
    return { ok: false, error: AUTH_ERROR_TEXT.UNAUTHORIZED };
  }
  try {
    const res = await updateAccountEmail(playerId, token, check.email);
    const saved =
      typeof res.email === "string" && res.email.trim().length > 0 ? res.email.trim() : check.email;
    return {
      ok: true,
      email: saved,
      notice: previousEmail ? "邮箱已修改" : "邮箱已绑定",
    };
  } catch (error) {
    return { ok: false, error: accountEmailErrorMessage(error) };
  }
}

// ---------- 展示组件（独立导出便于 SSR 测试） ----------

export interface AccountEmailDialogContentProps {
  username: string;
  email: string | null;
  loading: boolean;
  loadError: string | null;
  input: string;
  busy: boolean;
  error: string | null;
  success: string | null;
  inputRef?: RefObject<HTMLInputElement>;
  onInputChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}

/** 「账号与邮箱」弹窗内容：显示用户名与当前绑定邮箱，提供绑定/修改邮箱表单；不显示密码。 */
export function AccountEmailDialogContent({
  username,
  email,
  loading,
  loadError,
  input,
  busy,
  error,
  success,
  inputRef,
  onInputChange,
  onSubmit,
  onClose,
}: AccountEmailDialogContentProps): ReactElement {
  const hasEmail = typeof email === "string" && email.length > 0;
  const actionLabel = busy ? "保存中…" : hasEmail ? "修改邮箱" : "绑定邮箱";
  return (
    <div className="xp-account-email">
      <p className="xp-account-email-desc">
        绑定邮箱后可通过邮箱验证找回密码。邮箱仅用于找回密码与本人查看，不会显示给其他玩家。
      </p>
      <dl className="xp-account-email-info">
        <div className="xp-account-email-row">
          <dt>用户名</dt>
          <dd>{username}</dd>
        </div>
        <div className="xp-account-email-row">
          <dt>当前绑定邮箱</dt>
          <dd className="xp-account-email-value">
            {loading ? "读取中…" : hasEmail ? email : "未绑定"}
          </dd>
        </div>
      </dl>
      {loadError && (
        <div className="xp-account-email-load-error" role="alert">
          {loadError}
        </div>
      )}
      {!loading && !loadError && !hasEmail && (
        <p className="xp-account-email-hint">当前未绑定邮箱，绑定后可通过邮箱验证找回密码。</p>
      )}
      <form className="xp-account-email-form" onSubmit={onSubmit} noValidate>
        <label className="xp-auth-label" htmlFor="xp-account-email-input">
          {hasEmail ? "修改邮箱" : "绑定邮箱"}
        </label>
        <input
          ref={inputRef}
          id="xp-account-email-input"
          name="account-email"
          className="xp-input xp-account-email-input"
          type="email"
          inputMode="email"
          value={input}
          onChange={(event) => onInputChange(event.target.value)}
          placeholder="name@example.com"
          autoComplete="email"
          maxLength={254}
          spellCheck={false}
          disabled={busy}
        />
        <span className="xp-auth-hint">邮箱将用于忘记密码时接收 6 位验证码。</span>
        <div className="xp-auth-error xp-account-email-error" role="alert" aria-live="assertive">
          {error ?? ""}
        </div>
        {success && (
          <div className="xp-auth-notice" role="status" aria-live="polite">
            {success}
          </div>
        )}
        <div className="xp-modal-actions xp-account-email-actions">
          <button type="submit" className="xp-btn xp-btn-primary xp-account-email-submit" disabled={busy || loading}>
            {actionLabel}
          </button>
          <button type="button" className="xp-btn" onClick={onClose} disabled={busy}>
            关闭
          </button>
        </div>
      </form>
    </div>
  );
}

interface AccountEmailDialogProps {
  onClose: () => void;
}

/**
 * §23.3 已登录账号「账号与邮箱」弹窗：
 * - 打开时 GET 当前邮箱；展示用户名、当前已绑定邮箱或“未绑定”；
 * - 输入框 +【绑定邮箱/修改邮箱】调用 PUT，成功后刷新显示并提示；
 * - 邮箱只在表单内存/API 中传递，不写入 state/存档/localStorage/console；不显示密码。
 */
export function AccountEmailDialog({ onClose }: AccountEmailDialogProps): ReactElement {
  const player = useGameStore((s) => s.player);
  const playerId = player?.playerId ?? "";
  const token = player?.token ?? "";
  const [username, setUsername] = useState(() => resolveDisplayUsername(player?.username));
  const [email, setEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    void loadAccountEmail(playerId, token).then((result) => {
      if (cancelled || !mountedRef.current) return;
      setLoading(false);
      if (!result.ok) {
        setLoadError(result.error ?? AUTH_ERROR_TEXT.UNKNOWN);
        return;
      }
      if (result.username) setUsername(result.username);
      setEmail(result.email ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [playerId, token]);

  const handleInputChange = (value: string): void => {
    setInput(value);
    setError(null);
    setSuccess(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    const result = await saveAccountEmail(playerId, token, input, email);
    if (!mountedRef.current) return;
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? AUTH_ERROR_TEXT.UNKNOWN);
      if (result.error === AUTH_RULES_TEXT.email) inputRef.current?.focus();
      return;
    }
    setEmail(result.email ?? null);
    setInput("");
    setSuccess(result.notice ?? "邮箱已保存");
  };

  return (
    <Modal title="账号与邮箱" width={440} onClose={onClose} className="xp-account-email-dialog">
      <AccountEmailDialogContent
        username={username}
        email={email}
        loading={loading}
        loadError={loadError}
        input={input}
        busy={busy}
        error={error}
        success={success}
        inputRef={inputRef}
        onInputChange={handleInputChange}
        onSubmit={(event) => void handleSubmit(event)}
        onClose={onClose}
      />
    </Modal>
  );
}
