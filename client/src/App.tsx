import { useEffect, type ReactElement } from "react";
import { BlackCatAgent } from "./agent/BlackCatAgent";
import { setupBgm } from "./audio/bgm";
import { bgmConfig } from "./config/audio";
import { Wallpaper } from "./components/Wallpaper";
import { Desktop } from "./desktop/Desktop";
import { useActiveTimeTracker } from "./hooks/useActiveTimeTracker";
import { resolveChapterLogin } from "./lib/chapter3";
import { useGameStore } from "./state/gameStore";
import { useUiStore } from "./state/uiStore";
import { AuthScreen } from "./system/AuthScreen";
import { BootScreen } from "./system/BootScreen";
import { CatCrossOverlay } from "./system/Chapter3CatCross";
import { Chapter3Finale } from "./system/Chapter3Finale";
import { ChenLoginScreen } from "./system/ChenLoginScreen";
import { DdosAttackOverlay } from "./system/DdosAttackOverlay";
import { GlitchTransition } from "./system/GlitchTransition";
import { HackIntrusionConsole } from "./system/HackIntrusionConsole";
import { HackerConsole } from "./system/HackerConsole";
import { LoginScreen } from "./system/LoginScreen";
import { MountImageOverlay } from "./system/MountImageOverlay";
import { ReenterTransition } from "./system/ReenterTransition";
import { ReturnTransition } from "./system/ReturnTransition";
import { SettlementOverlays } from "./system/SettlementOverlays";
import { MobileShell } from "./system/MobileShell";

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

/** BUG-416-01：小黑猫挂载条件——桌面阶段常驻；第三章登录阶段也挂载（登录失败台词）。 */
export function shouldMountBlackCat(phase: string, contentId: string | null | undefined): boolean {
  if (phase === "desktop") return true;
  return phase === "login" && contentId === "chapter-03";
}

/** 顶层状态机：loading → error / auth → boot → login → desktop。 */
export function App(): ReactElement {
  const phase = useGameStore((s) => s.phase);
  const content = useGameStore((s) => s.content);
  const errorMessage = useGameStore((s) => s.errorMessage);
  const bootstrap = useGameStore((s) => s.bootstrap);
  const hackerConsoleOpen = useUiStore((s) => s.hackerConsoleOpen);
  const glitchActive = useUiStore((s) => s.glitchActive);
  const returnTransitionActive = useUiStore((s) => s.returnTransitionActive);
  const reenterTransition = useUiStore((s) => s.reenterTransition);
  const mountImage = useUiStore((s) => s.mountImage);
  const hackIntrusion = useUiStore((s) => s.hackIntrusion);
  const catCrossActive = useUiStore((s) => s.catCrossActive);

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
    if (phase === "login") {
      // 第三章（§13.2）：带自定义 login 配置的章节使用专属登录界面（固定用户名 + 密码提示）。
      return resolveChapterLogin(content) ? <ChenLoginScreen /> : <LoginScreen />;
    }
    return <Desktop />;
  };

  // 全屏 DDoS 攻击覆盖层挂在最顶层：只要攻击生效（含刷新恢复）就覆盖任何界面。
  // 小黑猫 NPC 在桌面阶段常驻；BUG-416-01：第三章登录页也挂载（登录失败台词），第一章登录页不挂载。
  return (
    <>
      {/* T-455（§22.1）：手机端全局外壳（仅维护 documentElement class / CSS 变量 / 输入框键盘避让） */}
      <MobileShell />
      {renderScreen()}
      {shouldMountBlackCat(phase, content?.id) && <BlackCatAgent />}
      {/* M2（8.2）：黑客控制台全屏覆盖层（z-index 高于桌面/agent/Modal，低于 DDoS 覆盖层） */}
      {phase === "desktop" && hackerConsoleOpen && <HackerConsole />}
      {/* M2（8.3.3）：故障转场覆盖层（高于普通窗口/Modal/黑客控制台，低于 DDoS 覆盖层） */}
      {phase === "desktop" && glitchActive && <GlitchTransition />}
      {/* T-434：第二章 → 第三章「入侵程序」小游戏覆盖层（z-index 1100，与第一章黑客控制台同层，低于 DDoS 覆盖层） */}
      {phase === "desktop" && hackIntrusion && <HackIntrusionConsole />}
      {/* 第二章 → 第三章（§13.1）：chen_ws.img 挂载进度覆盖层（低于 DDoS 覆盖层） */}
      {phase === "desktop" && mountImage && <MountImageOverlay />}
      {/* M2（8.3.7）：回程程序连接进度覆盖层 / 再次前往 2026 的短过渡（低于 DDoS 覆盖层） */}
      {phase === "desktop" && returnTransitionActive && <ReturnTransition />}
      {phase === "desktop" && reenterTransition && <ReenterTransition />}
      {/* T-414：第三章收尾（外发通道 z 880 < 黑猫 900；档案屏/结局层 z 955/960；均在 Modal 1000 之下） */}
      {phase === "desktop" && <Chapter3Finale />}
      {/* T-414：猫.exe 跨屏动画（z 980，低于 Modal 1000 与 DDoS 覆盖层） */}
      {phase === "desktop" && catCrossActive && <CatCrossOverlay />}
      {/* M3（9.3.2）：章节结算 / 通关总结算（Modal 层 z-index 1000，低于 DDoS 覆盖层） */}
      {phase === "desktop" && <SettlementOverlays />}
      <DdosAttackOverlay />
    </>
  );
}
