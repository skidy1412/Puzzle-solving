import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import { PixelAvatar } from "../components/PixelAvatar";
import { Wallpaper } from "../components/Wallpaper";
import { useShake } from "../hooks/useShake";
import {
  LOGIN_FAIL_COUNT_FLAG,
  findLoginAccount,
  isCharacterLoginComplete,
  resolveChapterLogin,
  resolveChapterLoginFlag,
} from "../lib/chapter3";
import { useGameStore } from "../state/gameStore";
import { LoginScreen } from "./LoginScreen";

const NETWORK_ERROR_TEXT = "无法连接服务器，请稍后重试";

/**
 * 第三章（§13.2）自定义登录界面：固定用户名（只读展示）+ 密码输入 + 提示文案。
 * - 密码校验走 store.validate（账户 loginPuzzleId，如 pz3-boot），失败计 wrongAttempts；
 * - 失败：只显示同一句 hintText，并把 flags.loginFailCount +1（immediate 保存，供黑猫第 5 次提示），不锁死；
 * - 成功：写 flags[login.flag]=true（immediate）、解锁并进入该账户桌面（phase desktop）；
 * - BUG-416-07：该章已登录过（登录 flag / 账户已解锁 / 登录谜题已解出）时免密自动进入桌面。
 */
export function ChenLoginScreen(): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapterState = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const validate = useGameStore((s) => s.validate);
  const completeCharacterLogin = useGameStore((s) => s.completeCharacterLogin);
  const incrementFlagCount = useGameStore((s) => s.incrementFlagCount);

  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [networkError, setNetworkError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  const autoEnteredRef = useRef(false);
  const shake = useShake();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const login = resolveChapterLogin(content);
  const account = findLoginAccount(content, login);
  const loginFlag = resolveChapterLoginFlag(login);
  const loginComplete = isCharacterLoginComplete(
    login,
    account,
    chapterState?.flags,
    chapterState?.unlockedAccounts,
    chapterState?.solvedPuzzles,
  );

  // BUG-416-07：已登录过（注销/切章回来/刷新恢复）→ 免密直接进入桌面，不再要求密码、不调用 validate。
  useEffect(() => {
    if (!loginComplete || !account) return;
    if (autoEnteredRef.current) return;
    autoEnteredRef.current = true;
    completeCharacterLogin(account, loginFlag);
  }, [loginComplete, account, loginFlag, completeCharacterLogin]);

  if (!content || !login || !account) {
    // 配置不完整时回退到既有登录界面，避免死屏。
    return <LoginScreen />;
  }

  const sceneLabel =
    (content.scenes?.[0]?.taskbarLabel && content.scenes[0].taskbarLabel.trim()) || content.title;

  if (loginComplete) {
    return (
      <div className="xp-login-screen xp-chen-login-screen">
        <Wallpaper wallpaper="desk-frozen" />
        <div className="xp-login-window xp-chen-login-window xp-raised" role="status" aria-live="polite">
          <div className="xp-titlebar xp-login-titlebar">
            <span className="xp-titlebar-title">登录 - {sceneLabel}</span>
          </div>
          <div className="xp-login-body">
            <div className="xp-login-machine xp-chen-login-machine xp-sunken">
              <div className="xp-chen-login-account">
                <span className="xp-login-avatar">
                  <PixelAvatar avatar={account.avatar} size={48} />
                </span>
                <div className="xp-login-machine-main">
                  <span className="xp-login-machine-name">{account.displayName}</span>
                  <span className="xp-login-machine-sub">正在进入…</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (busyRef.current) return;
    const value = password;
    if (value.trim().length === 0) {
      setFailed(true);
      shake.triggerShake();
      inputRef.current?.focus();
      return;
    }
    const puzzleId = account.loginPuzzleId;
    if (!puzzleId) {
      setNetworkError("该账户暂不可用");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setNetworkError(null);
    setFailed(false);
    const result = await validate(puzzleId, value);
    if (!mountedRef.current) return;
    busyRef.current = false;
    setBusy(false);
    if (result.ok) {
      completeCharacterLogin(account, loginFlag);
      return;
    }
    if (result.error) {
      setNetworkError(NETWORK_ERROR_TEXT);
      return;
    }
    // 密码错误：只回同一句提示（不提示对错），计数 +1 并立即保存；输入框清空便于重试。
    incrementFlagCount(LOGIN_FAIL_COUNT_FLAG);
    setPassword("");
    setFailed(true);
    shake.triggerShake();
    inputRef.current?.focus();
  };

  return (
    <div className="xp-login-screen xp-chen-login-screen">
      <Wallpaper wallpaper="desk-frozen" />
      <div className="xp-login-window xp-chen-login-window xp-raised">
        <div className="xp-titlebar xp-login-titlebar">
          <span className="xp-titlebar-title">登录 - {sceneLabel}</span>
        </div>
        <div className="xp-login-body">
          <div className="xp-login-machine xp-chen-login-machine xp-sunken">
            <div className="xp-chen-login-account">
              <span className="xp-login-avatar">
                <PixelAvatar avatar={account.avatar} size={48} />
              </span>
              <div className="xp-login-machine-main">
                <span className="xp-login-machine-name">{account.displayName}</span>
                <span className="xp-login-machine-sub">本机用户：{login.fixedUsername}</span>
              </div>
            </div>
          </div>

          <form
            className={`xp-chen-login-form ${shake.shaking ? "xp-shake" : ""}`}
            onSubmit={(event) => void handleSubmit(event)}
            onAnimationEnd={shake.onAnimationEnd}
          >
            <div className="xp-chen-login-row">
              <label className="xp-chen-login-label" htmlFor="xp-chen-login-username">
                用户名
              </label>
              <input
                id="xp-chen-login-username"
                className="xp-input xp-chen-login-username"
                type="text"
                value={login.fixedUsername}
                readOnly
                tabIndex={-1}
                aria-label="用户名（固定）"
              />
            </div>
            <div className="xp-chen-login-row">
              <label className="xp-chen-login-label" htmlFor="xp-chen-login-password">
                密码
              </label>
              <input
                id="xp-chen-login-password"
                ref={inputRef}
                className="xp-input xp-chen-login-password"
                type="password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (failed) setFailed(false);
                  if (networkError) setNetworkError(null);
                }}
                autoComplete="off"
                disabled={busy}
                aria-label="登录密码"
              />
            </div>
            <div className="xp-login-error xp-chen-login-error" role="alert">
              {networkError ?? ""}
            </div>
            <div className="xp-chen-login-hint-row">
              <span className={`xp-chen-login-hint ${failed ? "is-failed" : ""}`} role="note">
                {login.hintText}
              </span>
              <button type="submit" className="xp-btn xp-btn-primary xp-chen-login-submit" disabled={busy}>
                {busy ? "验证中…" : "登录"}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
