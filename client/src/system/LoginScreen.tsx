import { useEffect, useRef, useState, type FormEvent, type ReactElement } from "react";
import type { Account } from "../api/types";
import { PixelAvatar } from "../components/PixelAvatar";
import { Wallpaper } from "../components/Wallpaper";
import { parseMachineId } from "../lib/files";
import { useGameStore } from "../state/gameStore";
import { useShake } from "../hooks/useShake";

/**
 * 账户选择与密码登录界面。
 * - 免密访客与已解锁账户点击直接进入；
 * - 未解锁账户弹出密码输入，调用 validate 校验（错误提示不泄露答案）；
 * - 顶部始终展示本机机器编号（从 boot 内容解析），确保跳过开机画面后线索仍可获取。
 */
export function LoginScreen(): ReactElement {
  const content = useGameStore((s) => s.content);
  const chapter = useGameStore((s) => s.state?.chapters[s.chapterId] ?? null);
  const enterAccount = useGameStore((s) => s.enterAccount);
  const unlockAndEnter = useGameStore((s) => s.unlockAndEnter);
  const validate = useGameStore((s) => s.validate);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const shake = useShake();

  const accounts = content?.accounts ?? [];
  const unlocked = chapter?.unlockedAccounts ?? [];
  const selectedAccount: Account | null = selectedId
    ? (accounts.find((account) => account.id === selectedId) ?? null)
    : null;
  const machineId = parseMachineId(content?.boot?.lines);

  useEffect(() => {
    if (selectedAccount) inputRef.current?.focus();
  }, [selectedAccount]);

  const handlePick = (account: Account): void => {
    if (account.isGuest || unlocked.includes(account.id)) {
      setSelectedId(null);
      setPassword("");
      setError(null);
      enterAccount(account);
      return;
    }
    setSelectedId(account.id);
    setPassword("");
    setError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!selectedAccount || busy) return;
    const puzzleId = selectedAccount.loginPuzzleId;
    if (!puzzleId) {
      setError("该账户暂不可用");
      return;
    }
    if (password.trim().length === 0) {
      setError("密码错误，请重新尝试");
      shake.triggerShake();
      return;
    }
    setBusy(true);
    setError(null);
    const result = await validate(puzzleId, password);
    if (result.ok) {
      setBusy(false);
      unlockAndEnter(selectedAccount);
      return;
    }
    setBusy(false);
    if (result.error) {
      setError("无法连接服务器，请稍后重试");
    } else {
      setError("密码错误，请重新尝试");
      shake.triggerShake();
    }
  };

  return (
    <div className="xp-login-screen">
      <Wallpaper wallpaper="classic-teal" />
      <div className="xp-login-window xp-raised">
        <div className="xp-titlebar xp-login-titlebar">
          <span className="xp-titlebar-title">登录 - DEV-LIN 工作站</span>
        </div>
        <div className="xp-login-body">
          <div className="xp-login-machine xp-sunken">
            <div className="xp-login-machine-main">
              <span className="xp-login-machine-name">本机：DEV-LIN 工作站</span>
              <span className="xp-login-machine-sub">2003 · 内部开发机</span>
            </div>
            {machineId && (
              <div className="xp-login-machine-id">
                Machine ID: <strong>{machineId}</strong>
              </div>
            )}
          </div>

          <div className="xp-login-prompt">选择一个账户登录：</div>

          <div className="xp-login-accounts" role="list">
            {accounts.map((account) => {
              const isUnlocked = account.isGuest || unlocked.includes(account.id);
              const isSelected = selectedId === account.id;
              return (
                <button
                  key={account.id}
                  type="button"
                  role="listitem"
                  className={`xp-login-account xp-raised ${isSelected ? "is-selected" : ""}`}
                  onClick={() => handlePick(account)}
                >
                  <span className="xp-login-avatar">
                    <PixelAvatar avatar={account.avatar} size={56} />
                  </span>
                  <span className="xp-login-account-info">
                    <span className="xp-login-account-name">{account.displayName}</span>
                    <span className="xp-login-account-status">
                      {account.isGuest
                        ? "免密访客 · 点击进入"
                        : isUnlocked
                          ? "已解锁 · 点击进入"
                          : "需要密码"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {selectedAccount && (
            <div
              className={`xp-login-password xp-sunken ${shake.shaking ? "xp-shake" : ""}`}
              onAnimationEnd={shake.onAnimationEnd}
            >
              <div className="xp-login-password-head">
                <PixelAvatar avatar={selectedAccount.avatar} size={32} />
                <span>输入「{selectedAccount.displayName}」的登录密码</span>
              </div>
              <form onSubmit={(event) => void handleSubmit(event)} className="xp-login-password-form">
                <input
                  ref={inputRef}
                  className="xp-input xp-login-password-input"
                  type="password"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setError(null);
                  }}
                  placeholder="请输入密码"
                  autoComplete="off"
                  disabled={busy}
                  aria-label={`${selectedAccount.displayName} 的登录密码`}
                />
                <div className="xp-login-error" role="alert">
                  {error ?? ""}
                </div>
                <div className="xp-login-password-actions">
                  <button type="submit" className="xp-btn xp-btn-primary" disabled={busy}>
                    {busy ? "验证中…" : "登录"}
                  </button>
                  <button
                    type="button"
                    className="xp-btn"
                    disabled={busy}
                    onClick={() => {
                      setSelectedId(null);
                      setPassword("");
                      setError(null);
                    }}
                  >
                    取消
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="xp-login-footer">
            进入桌面后，可从开始菜单「重新启动」重看开机画面。
          </div>
        </div>
      </div>
    </div>
  );
}
