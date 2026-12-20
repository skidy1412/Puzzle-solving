import { useEffect, type ReactElement } from "react";
import { BlackCatAgent } from "./agent/BlackCatAgent";
import { setupBgm } from "./audio/bgm";
import { bgmConfig } from "./config/audio";
import { Wallpaper } from "./components/Wallpaper";
import { Desktop } from "./desktop/Desktop";
import { useActiveTimeTracker } from "./hooks/useActiveTimeTracker";
import { useGameStore } from "./state/gameStore";
import { useUiStore } from "./state/uiStore";
import { AuthScreen } from "./system/AuthScreen";
import { BootScreen } from "./system/BootScreen";
import { DdosAttackOverlay } from "./system/DdosAttackOverlay";
import { GlitchTransition } from "./system/GlitchTransition";
import { HackerConsole } from "./system/HackerConsole";
import { LoginScreen } from "./system/LoginScreen";
import { ReenterTransition } from "./system/ReenterTransition";
import { ReturnTransition } from "./system/ReturnTransition";
import { SettlementOverlays } from "./system/SettlementOverlays";

function LoadingScreen(): ReactElement {
  return (
    <div className="xp-boot xp-loading-screen" role="status" aria-live="polite">
      <div className="xp-boot-inner">
        <div className="xp-boot-lines">
          <div className="xp-boot-line">正在启动 DEV-LIN 工作站...</div>
          <span className="xp-boot-cursor" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}

function ErrorScreen({ message, onRetry }: { message: string | null; onRetry: () => void }): ReactElement {
  return (
    <div className="xp-error-screen">
      <Wallpaper wallpaper="classic-blue" />
      <div className="xp-dialog xp-error-dialog" role="alertdialog" aria-label="无法连接服务器">
        <div className="xp-titlebar xp-dialog-titlebar">
          <span className="xp-titlebar-title">系统提示</span>
        </div>
        <div className="xp-dialog-body">
          <p className="xp-error-title">无法连接服务器</p>
          <p className="xp-error-detail">{message || "请确认后端服务已启动，然后重试。"}</p>
          <div className="xp-modal-actions">
            <button type="button" className="xp-btn xp-btn-primary" onClick={onRetry}>
              重试
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** 顶层状态机：loading → error / auth → boot → login → desktop。 */
export function App(): ReactElement {
  const phase = useGameStore((s) => s.phase);
  const errorMessage = useGameStore((s) => s.errorMessage);
  const bootstrap = useGameStore((s) => s.bootstrap);
  const hackerConsoleOpen = useUiStore((s) => s.hackerConsoleOpen);
  const glitchActive = useUiStore((s) => s.glitchActive);
  const returnTransitionActive = useUiStore((s) => s.returnTransitionActive);
  const reenterTransition = useUiStore((s) => s.reenterTransition);

  // M3（9.2）：活跃游戏计时（仅前台激活的 boot/login/desktop 阶段累计）
  useActiveTimeTracker();

  useEffect(() => {
    void bootstrap();
    setupBgm(() => {
      const settings = useGameStore.getState().state?.settings;
      return {
        volume: settings?.volume ?? bgmConfig.defaultVolume,
        muted: settings?.muted ?? false,
      };
    });
  }, [bootstrap]);

  const renderScreen = (): ReactElement => {
    if (phase === "loading") return <LoadingScreen />;
    if (phase === "error") {
      return (
        <ErrorScreen
          message={errorMessage}
          onRetry={() => {
            void bootstrap();
          }}
        />
      );
    }
    if (phase === "auth") return <AuthScreen />;
    if (phase === "boot") return <BootScreen />;
    if (phase === "login") return <LoginScreen />;
    return <Desktop />;
  };

  // 全屏 DDoS 攻击覆盖层挂在最顶层：只要攻击生效（含刷新恢复）就覆盖任何界面。
  // 小黑猫 NPC 仅在桌面阶段常驻（boot/login 不显示；其层级低于 DDoS 覆盖层，攻击时会被遮住，停止后仍在）。
  return (
    <>
      {renderScreen()}
      {phase === "desktop" && <BlackCatAgent />}
      {/* M2（8.2）：黑客控制台全屏覆盖层（z-index 高于桌面/agent/Modal，低于 DDoS 覆盖层） */}
      {phase === "desktop" && hackerConsoleOpen && <HackerConsole />}
      {/* M2（8.3.3）：故障转场覆盖层（高于普通窗口/Modal/黑客控制台，低于 DDoS 覆盖层） */}
      {phase === "desktop" && glitchActive && <GlitchTransition />}
      {/* M2（8.3.7）：回程程序连接进度覆盖层 / 再次前往 2026 的短过渡（低于 DDoS 覆盖层） */}
      {phase === "desktop" && returnTransitionActive && <ReturnTransition />}
      {phase === "desktop" && reenterTransition && <ReenterTransition />}
      {/* M3（9.3.2）：章节结算 / 通关总结算（Modal 层 z-index 1000，低于 DDoS 覆盖层） */}
      {phase === "desktop" && <SettlementOverlays />}
      <DdosAttackOverlay />
    </>
  );
}
