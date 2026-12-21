import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type ReactElement,
  type RefObject,
} from "react";
import { ApiError, requestPasswordReset } from "../api/client";
import { Wallpaper } from "../components/Wallpaper";
import {
  AUTH_ERROR_TEXT,
  AUTH_RULES_TEXT,
  RESET_CODE_LENGTH,
  authErrorMessage,
  validateEmail,
  validateOptionalEmail,
  validatePassword,
  validatePasswordConfirm,
  validateResetCode,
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

export type AuthView = "auth" | "forgot";

/** §23.2：发送验证码成功时的通用文案（与后端一致；不泄露账号/邮箱是否存在）。 */
export const PASSWORD_RESET_GENERIC_NOTICE = "如果账号信息匹配，验证码已发送到绑定邮箱";
/** 重发验证码冷却（秒），与后端 60 秒冷却一致（§23.2）。 */
export const PASSWORD_RESET_COOLDOWN_SECONDS = 60;
/** 验证码有效期提示（秒）。 */
export const PASSWORD_RESET_TTL_SECONDS = 10 * 60;

export type PasswordResetField = "username" | "email" | "code" | "newPassword" | "confirmPassword";

/** 忘记密码流程的纯内存状态（邮箱/验证码/密码只在表单内存中，不写存储/存档/日志）。 */
export interface PasswordResetFlowState {
  step: 1 | 2;
  username: string;
  email: string;
  code: string;
  newPassword: string;
  confirmPassword: string;
  busy: boolean;
  error: string | null;
  notice: string | null;
  /** 重发验证码冷却剩余秒数（0 表示可发送）。 */
  cooldown: number;
}

export function createInitialPasswordResetState(): PasswordResetFlowState {
  return {
    step: 1,
    username: "",
    email: "",
    code: "",
    newPassword: "",
    confirmPassword: "",
    busy: false,
    error: null,
    notice: null,
    cooldown: 0,
  };
}

/** 更新单个表单字段（清空错误提示；成功提示保留到下一次提交）。 */
export function updatePasswordResetField(
  state: PasswordResetFlowState,
  field: PasswordResetField,
  value: string,
): PasswordResetFlowState {
  if (state[field] === value) return state;
  return { ...state, [field]: value, error: null };
}

/** 每秒调用一次：冷却倒计时减 1（不低于 0）。 */
export function tickPasswordResetCooldown(state: PasswordResetFlowState): PasswordResetFlowState {
  if (state.cooldown <= 0) return state;
  return { ...state, cooldown: state.cooldown - 1 };
}

function resetErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return authErrorMessage(error.code, error.status);
  return AUTH_ERROR_TEXT.UNKNOWN;
}

function validateResetRequest(
  state: PasswordResetFlowState,
): { ok: true; username: string; email: string } | { ok: false; error: string } {
  const usernameCheck = validateUsername(state.username);
  if (!usernameCheck.ok) {
    return { ok: false, error: usernameCheck.error ?? AUTH_RULES_TEXT.username };
  }
  const emailCheck = validateEmail(state.email);
  if (!emailCheck.ok) return { ok: false, error: emailCheck.error };
  return { ok: true, username: state.username.trim(), email: emailCheck.email };
}

function validateResetConfirm(
  state: PasswordResetFlowState,
): { ok: true; username: string; code: string; newPassword: string } | { ok: false; error: string } {
  const usernameCheck = validateUsername(state.username);
  if (!usernameCheck.ok) {
    return { ok: false, error: usernameCheck.error ?? AUTH_RULES_TEXT.username };
  }
  const codeCheck = validateResetCode(state.code);
  if (!codeCheck.ok) return { ok: false, error: codeCheck.error ?? AUTH_RULES_TEXT.resetCode };
  const passwordCheck = validatePassword(state.newPassword);
  if (!passwordCheck.ok) return { ok: false, error: passwordCheck.error ?? AUTH_RULES_TEXT.password };
  const confirmCheck = validatePasswordConfirm(state.newPassword, state.confirmPassword);
  if (!confirmCheck.ok) return { ok: false, error: confirmCheck.error ?? AUTH_RULES_TEXT.passwordMismatch };
  return {
    ok: true,
    username: state.username.trim(),
    code: state.code.trim(),
    newPassword: state.newPassword,
  };
}

export interface PasswordResetRequestDeps {
  requestPasswordReset: (
    username: string,
    email: string,
  ) => Promise<{ ok: boolean; message?: string }>;
}

/**
 * 发送（或重新发送）邮箱验证码：校验输入 → 调接口 → 成功进入 Step 2 并开始 60 秒冷却。
 * 失败按错误码映射中文文案（503/502/429/400/网络），停留当前步骤。
 */
export async function sendPasswordResetCode(
  state: PasswordResetFlowState,
  deps: PasswordResetRequestDeps,
): Promise<{ state: PasswordResetFlowState; sent: boolean }> {
  if (state.busy || state.cooldown > 0) return { state, sent: false };
  const check = validateResetRequest(state);
  if (!check.ok) {
    return { state: { ...state, error: check.error, notice: null }, sent: false };
  }
  const pending: PasswordResetFlowState = { ...state, busy: true, error: null, notice: null };
  try {
    const res = await deps.requestPasswordReset(check.username, check.email);
    const message =
      typeof res?.message === "string" && res.message.trim().length > 0
        ? res.message.trim()
        : PASSWORD_RESET_GENERIC_NOTICE;
    return {
      state: {
        ...pending,
        busy: false,
        step: 2,
        cooldown: PASSWORD_RESET_COOLDOWN_SECONDS,
        notice: message,
        error: null,
      },
      sent: true,
    };
  } catch (error) {
    return { state: { ...pending, busy: false, error: resetErrorMessage(error), notice: null }, sent: false };
  }
}

export interface PasswordResetConfirmDeps {
  confirmPasswordReset: (
    username: string,
    code: string,
    newPassword: string,
  ) => Promise<AuthActionResult>;
}

/** 忘记密码请求进行中的锁定状态：busy 时禁止再次提交、返回登录与修改字段。 */
export function isPasswordResetLocked(state: PasswordResetFlowState): boolean {
  return state.busy === true;
}

/** 发送/重发验证码前同步进入 busy：清空错误与提示；冷却中或进行中返回原状态（防连点）。 */
export function beginPasswordResetSend(state: PasswordResetFlowState): PasswordResetFlowState {
  if (state.busy || state.cooldown > 0) return state;
  return { ...state, busy: true, error: null, notice: null };
}

/** 确认重置前同步进入 busy：清空错误；进行中返回原状态（防连点）。 */
export function beginPasswordResetConfirm(state: PasswordResetFlowState): PasswordResetFlowState {
  if (state.busy) return state;
  return { ...state, busy: true, error: null };
}

export interface PasswordResetFlowController {
  /** 写回 flow state（组件内同时更新 flowRef 与 React state）。 */
  apply: (next: PasswordResetFlowState) => void;
  /** 组件是否仍挂载；卸载后不再回写。 */
  isMounted: () => boolean;
}

/**
 * 组件侧发送验证码编排：调用前同步写入 busy（按钮禁用 / 拦截连点与返回），
 * await 完成或失败后仅在仍挂载时应用最终状态（成功进入 Step 2，失败恢复 busy=false）。
 */
export async function executePasswordResetSend(
  state: PasswordResetFlowState,
  deps: PasswordResetRequestDeps,
  controller: PasswordResetFlowController,
): Promise<{ state: PasswordResetFlowState; sent: boolean }> {
  const pending = beginPasswordResetSend(state);
  if (pending === state) return { state, sent: false };
  controller.apply(pending);
  const outcome = await sendPasswordResetCode(state, deps);
  if (!controller.isMounted()) return outcome;
  controller.apply(outcome.state);
  return outcome;
}

/**
 * 组件侧确认重置编排：调用前同步写入 busy（按钮禁用 / 拦截连点与返回），
 * await 完成或失败后仅在仍挂载时应用最终状态（成功清空表单，失败恢复 busy=false 并提示）。
 */
export async function executePasswordResetConfirm(
  state: PasswordResetFlowState,
  deps: PasswordResetConfirmDeps,
  controller: PasswordResetFlowController,
): Promise<{ state: PasswordResetFlowState; result: AuthActionResult }> {
  const pending = beginPasswordResetConfirm(state);
  if (pending === state) return { state, result: { ok: false } };
  controller.apply(pending);
  const outcome = await confirmPasswordResetFlow(state, deps);
  if (!controller.isMounted()) return outcome;
  controller.apply(outcome.state);
  return outcome;
}

/**
 * 提交验证码 + 新密码：校验 → 调 store.confirmPasswordReset（成功后 store 自动登录并进入游戏）。
 * 成功后清空表单内存；失败保留用户名/邮箱/输入便于重试，显示对应错误文案。
 */
export async function confirmPasswordResetFlow(
  state: PasswordResetFlowState,
  deps: PasswordResetConfirmDeps,
): Promise<{ state: PasswordResetFlowState; result: AuthActionResult }> {
  if (state.busy) return { state, result: { ok: false } };
  const check = validateResetConfirm(state);
  if (!check.ok) {
    return { state: { ...state, error: check.error }, result: { ok: false, error: check.error } };
  }
  const pending: PasswordResetFlowState = { ...state, busy: true, error: null };
  let result: AuthActionResult;
  try {
    result = await deps.confirmPasswordReset(check.username, check.code, check.newPassword);
  } catch {
    result = { ok: false, error: AUTH_ERROR_TEXT.UNKNOWN };
  }
  if (result.ok) {
    // 成功后清空表单内存（页面即将由 store 切换进入游戏）
    return { state: createInitialPasswordResetState(), result: { ok: true } };
  }
  const error = result.error ?? AUTH_ERROR_TEXT.UNKNOWN;
  return { state: { ...pending, busy: false, error, notice: null }, result: { ok: false, error } };
}

interface ForgotPasswordPanelProps {
  state: PasswordResetFlowState;
  usernameRef?: RefObject<HTMLInputElement>;
  emailRef?: RefObject<HTMLInputElement>;
  codeRef?: RefObject<HTMLInputElement>;
  onFieldChange: (field: PasswordResetField, value: string) => void;
  onSendCode: () => void;
  onConfirm: (event: FormEvent<HTMLFormElement>) => void;
  onBack: () => void;
}

/** 忘记密码面板（两步：发送验证码 → 验证码 + 新密码）。独立导出便于 SSR 测试。 */
export function ForgotPasswordPanel({
  state,
  usernameRef,
  emailRef,
  codeRef,
  onFieldChange,
  onSendCode,
  onConfirm,
  onBack,
}: ForgotPasswordPanelProps): ReactElement {
  const cooldownActive = state.cooldown > 0;
  const resendLabel = state.busy
    ? "发送中…"
    : cooldownActive
      ? `重新发送验证码（${state.cooldown} 秒）`
      : "重新发送验证码";

  if (state.step === 1) {
    return (
      <div className="xp-auth-panel xp-auth-forgot-panel" role="region" aria-label="找回密码">
        <p className="xp-auth-intro">
          输入注册时绑定的用户名与邮箱，我们会向该邮箱发送 {RESET_CODE_LENGTH} 位验证码（10 分钟内有效）。
        </p>
        <form
          className="xp-auth-form"
          onSubmit={(event) => {
            event.preventDefault();
            onSendCode();
          }}
          noValidate
        >
          <div className="xp-auth-field">
            <label className="xp-auth-label" htmlFor="xp-reset-username">
              用户名
            </label>
            <input
              ref={usernameRef}
              id="xp-reset-username"
              name="reset-username"
              className="xp-input"
              type="text"
              value={state.username}
              onChange={(event) => onFieldChange("username", event.target.value)}
              placeholder="注册时使用的用户名"
              autoComplete="username"
              maxLength={40}
              spellCheck={false}
              disabled={state.busy}
            />
          </div>

          <div className="xp-auth-field">
            <label className="xp-auth-label" htmlFor="xp-reset-email">
              绑定邮箱
            </label>
            <input
              ref={emailRef}
              id="xp-reset-email"
              name="reset-email"
              className="xp-input"
              type="email"
              inputMode="email"
              value={state.email}
              onChange={(event) => onFieldChange("email", event.target.value)}
              placeholder="注册时绑定的邮箱"
              autoComplete="email"
              maxLength={254}
              spellCheck={false}
              disabled={state.busy}
              aria-describedby="xp-reset-email-hint"
            />
            <span id="xp-reset-email-hint" className="xp-auth-hint">
              未绑定邮箱的账号需先登录，在【账号与邮箱】中绑定后再使用找回密码。
            </span>
          </div>

          <div className="xp-auth-error" role="alert" aria-live="assertive">
            {state.error ?? ""}
          </div>

          <div className="xp-auth-actions">
            <button
              type="submit"
              className="xp-btn xp-btn-primary xp-auth-submit"
              disabled={state.busy || cooldownActive}
            >
              {state.busy ? "发送中…" : cooldownActive ? `重新发送（${state.cooldown} 秒）` : "发送验证码"}
            </button>
            <button type="button" className="xp-btn xp-auth-back" onClick={onBack} disabled={state.busy}>
              返回登录
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div className="xp-auth-panel xp-auth-forgot-panel" role="region" aria-label="找回密码">
      <p className="xp-auth-intro">
        请输入发送到绑定邮箱的 {RESET_CODE_LENGTH} 位验证码，并设置新密码。重置成功后将自动登录。
      </p>
      {state.notice && (
        <div className="xp-auth-notice" role="status" aria-live="polite">
          {state.notice}
        </div>
      )}
      <form className="xp-auth-form" onSubmit={onConfirm} noValidate>
        <div className="xp-auth-field">
          <label className="xp-auth-label" htmlFor="xp-reset-code">
            验证码
          </label>
          <input
            ref={codeRef}
            id="xp-reset-code"
            name="reset-code"
            className="xp-input xp-auth-code-input"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={state.code}
            onChange={(event) =>
              onFieldChange("code", event.target.value.replace(/[^\d]/g, "").slice(0, RESET_CODE_LENGTH))
            }
            placeholder={`${RESET_CODE_LENGTH} 位数字验证码`}
            autoComplete="one-time-code"
            maxLength={RESET_CODE_LENGTH}
            spellCheck={false}
            disabled={state.busy}
            aria-describedby="xp-reset-code-hint"
          />
          <span id="xp-reset-code-hint" className="xp-auth-hint">
            验证码 10 分钟内有效；连续输错 5 次后需重新获取。
          </span>
        </div>

        <div className="xp-auth-field">
          <label className="xp-auth-label" htmlFor="xp-reset-new-password">
            新密码
          </label>
          <input
            id="xp-reset-new-password"
            name="reset-new-password"
            className="xp-input"
            type="password"
            value={state.newPassword}
            onChange={(event) => onFieldChange("newPassword", event.target.value)}
            placeholder={AUTH_RULES_TEXT.password}
            autoComplete="new-password"
            maxLength={128}
            disabled={state.busy}
            aria-describedby="xp-reset-new-password-hint"
          />
          <span id="xp-reset-new-password-hint" className="xp-auth-hint">
            {AUTH_RULES_TEXT.password}
          </span>
        </div>

        <div className="xp-auth-field">
          <label className="xp-auth-label" htmlFor="xp-reset-confirm-password">
            确认新密码
          </label>
          <input
            id="xp-reset-confirm-password"
            name="reset-confirm-password"
            className="xp-input"
            type="password"
            value={state.confirmPassword}
            onChange={(event) => onFieldChange("confirmPassword", event.target.value)}
            placeholder="请再次输入新密码"
            autoComplete="new-password"
            maxLength={128}
            disabled={state.busy}
          />
        </div>

        <div className="xp-auth-error" role="alert" aria-live="assertive">
          {state.error ?? ""}
        </div>

        <div className="xp-auth-actions xp-auth-forgot-actions">
          <button
            type="submit"
            className="xp-btn xp-btn-primary xp-auth-submit"
            disabled={state.busy}
          >
            {state.busy ? "正在重置…" : "重置密码并登录"}
          </button>
          <button
            type="button"
            className="xp-btn"
            onClick={onSendCode}
            disabled={state.busy || cooldownActive}
          >
            {resendLabel}
          </button>
          <button type="button" className="xp-btn xp-auth-back" onClick={onBack} disabled={state.busy}>
            返回登录
          </button>
        </div>
        {cooldownActive && (
          <p className="xp-auth-resend-hint" role="status" aria-live="polite">
            {state.cooldown} 秒后可重新发送验证码
          </p>
        )}
      </form>
    </div>
  );
}

interface AuthScreenProps {
  /** 测试/直达用初始页签（默认注册）。 */
  initialTab?: AuthTab;
  /** 测试/直达用初始视图（默认注册/登录）。 */
  initialView?: AuthView;
}

/**
 * M3（9.1.3）：首次进入 / 切换账号后的注册/登录界面（用户名 + 密码）。
 * - 页签【注册】/【登录】；注册需确认密码，可选填邮箱（用于找回密码）；客户端先做基本校验再调接口；
 * - 提交中禁用防重复；错误中文提示；成功后由 store 继续 bootstrap 进入 boot/恢复存档；
 * - 登录页签提供【忘记密码？】→ 两步邮箱验证码重置（成功后自动登录）；
 * - 密码/邮箱/验证码只存在于表单内存中，不写入 localStorage/state/日志；不显示任何真实密码。
 * - T-444（§20）：本机首次进入 auth 阶段时先弹出首屏注册提醒（不提供跳过/匿名入口），
 *   关闭后写本地标记，之后不再自动弹。
 */
export function AuthScreen({ initialTab = "register", initialView = "auth" }: AuthScreenProps): ReactElement {
  const registerAccount = useGameStore((s) => s.registerAccount);
  const loginAccount = useGameStore((s) => s.loginAccount);
  const confirmPasswordReset = useGameStore((s) => s.confirmPasswordReset);

  const [view, setView] = useState<AuthView>(initialView);
  const [tab, setTab] = useState<AuthTab>(initialTab);
  const [showReminder, setShowReminder] = useState<boolean>(() =>
    shouldShowAuthReminder("auth", hasSeenAuthReminder()),
  );
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flow, setFlow] = useState<PasswordResetFlowState>(() => createInitialPasswordResetState());
  const flowRef = useRef<PasswordResetFlowState>(flow);
  const usernameRef = useRef<HTMLInputElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);
  const resetUsernameRef = useRef<HTMLInputElement | null>(null);
  const resetEmailRef = useRef<HTMLInputElement | null>(null);
  const resetCodeRef = useRef<HTMLInputElement | null>(null);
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

  const applyFlow = (next: PasswordResetFlowState): void => {
    flowRef.current = next;
    setFlow(next);
  };

  // 提醒弹出时聚焦主按钮【去注册】；关闭后聚焦当前视图的首个输入框（含页签/视图切换后）。
  useEffect(() => {
    if (showReminder) {
      reminderPrimaryRef.current?.focus();
      return;
    }
    if (view === "forgot") {
      if (flow.step === 1) resetUsernameRef.current?.focus();
      else resetCodeRef.current?.focus();
      return;
    }
    usernameRef.current?.focus();
    // flow.step 变化时用于 Step 1 → Step 2 后把焦点移入验证码输入框
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, showReminder, view, flow.step]);

  // 重发验证码 60 秒倒计时：仅在忘记密码视图且冷却中运行；卸载/离开视图/归零时清理定时器。
  const cooldownActive = flow.cooldown > 0;
  useEffect(() => {
    if (view !== "forgot" || !cooldownActive) return;
    const timer = setInterval(() => {
      applyFlow(tickPasswordResetCooldown(flowRef.current));
    }, 1000);
    return () => clearInterval(timer);
  }, [view, cooldownActive]);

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

  /** 登录页签 →【忘记密码？】：清空登录密码内存，进入忘记密码 Step 1。 */
  const openForgot = (): void => {
    if (busy) return;
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setError(null);
    applyFlow(createInitialPasswordResetState());
    setView("forgot");
  };

  /** 忘记密码【返回登录】：清空邮箱/验证码/新密码内存，回到登录页签。 */
  const backToLogin = (): void => {
    if (isPasswordResetLocked(flowRef.current)) return;
    applyFlow(createInitialPasswordResetState());
    setView("auth");
    setTab("login");
    setError(null);
  };

  const handleResetFieldChange = (field: PasswordResetField, value: string): void => {
    if (isPasswordResetLocked(flowRef.current)) return;
    applyFlow(updatePasswordResetField(flowRef.current, field, value));
  };

  const handleSendResetCode = async (): Promise<void> => {
    await executePasswordResetSend(
      flowRef.current,
      { requestPasswordReset },
      { apply: applyFlow, isMounted: () => mountedRef.current },
    );
  };

  const handleConfirmReset = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    await executePasswordResetConfirm(
      flowRef.current,
      {
        confirmPasswordReset: (user, code, newPassword) => confirmPasswordReset(user, code, newPassword),
      },
      { apply: applyFlow, isMounted: () => mountedRef.current },
    );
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
    let normalizedEmail = "";
    if (tab === "register") {
      const emailCheck = validateOptionalEmail(email);
      if (!emailCheck.ok) {
        setError(emailCheck.error ?? AUTH_RULES_TEXT.email);
        emailRef.current?.focus();
        return;
      }
      normalizedEmail = emailCheck.email;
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
      if (tab === "register") {
        result = normalizedEmail
          ? await registerAccount(trimmedUsername, password, normalizedEmail)
          : await registerAccount(trimmedUsername, password);
      } else {
        result = await loginAccount(trimmedUsername, password);
      }
    } catch {
      result = { ok: false, error: AUTH_ERROR_TEXT.UNKNOWN };
    }
    if (!mountedRef.current) return;
    if (!result.ok) {
      setBusy(false);
      setError(result.error ?? AUTH_ERROR_TEXT.UNKNOWN);
      return;
    }
    // 成功：store 已写入本地凭证并继续加载；清空内存中的邮箱/密码输入
    setEmail("");
    setPassword("");
    setConfirmPassword("");
    setBusy(false);
  };

  const isRegister = tab === "register";
  const isForgot = view === "forgot";
  const submitLabel = busy ? (isRegister ? "注册中…" : "登录中…") : isRegister ? "注册并开始" : "登录";
  const windowTitle = isForgot
    ? "找回密码 - DEV-LIN 工作站"
    : isRegister
      ? "注册账号 - DEV-LIN 工作站"
      : "登录账号 - DEV-LIN 工作站";

  return (
    <div className="xp-login-screen xp-auth-screen">
      <Wallpaper wallpaper="classic-teal" />
      <div
        ref={authWindowRef}
        className="xp-login-window xp-auth-window xp-raised"
        aria-hidden={showReminder ? true : undefined}
      >
        <div className="xp-titlebar xp-login-titlebar">
          <span className="xp-titlebar-title">{windowTitle}</span>
        </div>
        <div className="xp-login-body">
          <div className="xp-login-machine">
            <div className="xp-login-machine-main">
              <span className="xp-login-machine-name">DEV-LIN 工作站</span>
              <span className="xp-login-machine-sub">2003 · 内部开发机 · 玩家账号系统</span>
            </div>
            <div className="xp-login-machine-id">PLAYER ACCOUNT</div>
          </div>

          {!isForgot && (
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
          )}

          {isForgot ? (
            <ForgotPasswordPanel
              state={flow}
              usernameRef={resetUsernameRef}
              emailRef={resetEmailRef}
              codeRef={resetCodeRef}
              onFieldChange={handleResetFieldChange}
              onSendCode={() => void handleSendResetCode()}
              onConfirm={(event) => void handleConfirmReset(event)}
              onBack={backToLogin}
            />
          ) : (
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

                {isRegister && (
                  <div className="xp-auth-field">
                    <label className="xp-auth-label" htmlFor="xp-auth-email">
                      邮箱（用于找回密码）
                    </label>
                    <input
                      ref={emailRef}
                      id="xp-auth-email"
                      name="email"
                      className="xp-input"
                      type="email"
                      inputMode="email"
                      value={email}
                      onChange={(event) => {
                        setEmail(event.target.value);
                        setError(null);
                      }}
                      placeholder="选填，如 name@example.com"
                      autoComplete="email"
                      maxLength={254}
                      spellCheck={false}
                      disabled={busy}
                      aria-describedby="xp-auth-email-hint"
                    />
                    <span id="xp-auth-email-hint" className="xp-auth-hint">
                      选填；填写后忘记密码时可通过邮箱验证码重置密码，不填写不影响注册。
                    </span>
                  </div>
                )}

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

                {!isRegister && (
                  <div className="xp-auth-forgot-row">
                    <button
                      type="button"
                      className="xp-linkbtn xp-auth-forgot-link"
                      disabled={busy}
                      onClick={openForgot}
                    >
                      忘记密码？
                    </button>
                  </div>
                )}
              </form>
            </div>
          )}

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
