import { useEffect, useRef, type ReactElement } from "react";
import type { Flags } from "../api/types";
import { DEFAULT_AUDIT_FLAG } from "../lib/chapter3Audit";
import {
  resolveArchiveFlag,
  resolveBridgeChoiceFlagName,
  resolveBridgeSubmittedFlag,
} from "../lib/chapter3Ending";
import { useGameStore } from "../state/gameStore";
import { useUiStore } from "../state/uiStore";
import { ArchiveScreen } from "./Chapter3Archive";
import { BridgeFlow } from "./Chapter3Bridge";
import { EndingFlow } from "./Chapter3EndingFlow";

const EMPTY_FLAGS: Flags = {};

/**
 * 第三章收尾层调度（T-414，仅在 phase === "desktop" 挂载）：
 * - archiveNamed 已写 → EndingFlow（2026 结局层；可被“回到 2003 桌面”临时隐藏）；
 * - bridgeOpen → BridgeFlow（外发通道 / 2026 终端 / 渠道三选 / 注销序列）；
 * - BUG-416-03：已进入结局层后 bridgeOpen + bridgeRevise → BridgeFlow（改选模式：仅选择→终端手抄）；
 * - endingChosen 已写但 archiveNamed 未写 → ArchiveScreen（档案屏）；
 * - 刷新恢复：chainBuilt 或 submitted 已写且尚未选渠道/归档时，挂载后自动重开外发通道一次
 *   （submitted 已写则从回执 + 赵明邮件 + 渠道三选继续）；关闭后不自动重弹，可由 audit.exe 的 commit 重开。
 */
export function Chapter3Finale(): ReactElement | null {
  const chapterId = useGameStore((s) => s.chapterId);
  const content = useGameStore((s) => s.content);
  const phase = useGameStore((s) => s.phase);
  const flags = useGameStore((s) => s.state?.chapters[s.chapterId]?.flags ?? EMPTY_FLAGS);
  const bridgeOpen = useUiStore((s) => s.bridgeOpen);
  const bridgeRevise = useUiStore((s) => s.bridgeRevise);
  const endingHidden = useUiStore((s) => s.endingHidden);
  const openBridge = useUiStore((s) => s.openBridge);
  const autoOpenedRef = useRef(false);

  const isChapter3 = chapterId === "chapter-03" && content?.id === "chapter-03";
  const ending = content?.ending;
  const bridge = content?.bridge;

  useEffect(() => {
    if (phase !== "desktop" || !isChapter3 || !ending || !bridge) return;
    if (autoOpenedRef.current) return;
    autoOpenedRef.current = true;
    const archiveFlag = resolveArchiveFlag(ending);
    const chosenFlag = resolveBridgeChoiceFlagName(bridge);
    const submittedFlag = resolveBridgeSubmittedFlag(bridge);
    const auditFlag = content?.auditExe?.flag?.trim() || DEFAULT_AUDIT_FLAG;
    const named = flags[archiveFlag];
    const chosen = flags[chosenFlag];
    if (typeof named === "string" && named.length > 0) return;
    if (typeof chosen === "string" && chosen.length > 0) return;
    if (flags[submittedFlag] === true || flags[auditFlag] === true) {
      openBridge();
    }
  }, [phase, isChapter3, ending, bridge, content, flags, openBridge]);

  if (phase !== "desktop" || !isChapter3 || !ending || !bridge) return null;

  const archiveFlag = resolveArchiveFlag(ending);
  const archiveNamed = flags[archiveFlag];
  const submittedFlagForRevise = resolveBridgeSubmittedFlag(bridge);
  const chosenFlagForRevise = resolveBridgeChoiceFlagName(bridge);
  const chosenForRevise = flags[chosenFlagForRevise];
  // BUG-416-03：进入结局层后的“改选模式”：即使 bridgeRevised 已写入也保持到玩家点“返回结局层”。
  if (
    bridgeOpen &&
    bridgeRevise &&
    typeof archiveNamed === "string" &&
    archiveNamed.length > 0 &&
    flags[submittedFlagForRevise] === true &&
    typeof chosenForRevise === "string" &&
    chosenForRevise.length > 0
  ) {
    return <BridgeFlow bridge={bridge} flags={flags} mode="revise" />;
  }
  if (typeof archiveNamed === "string" && archiveNamed.length > 0) {
    return endingHidden ? null : <EndingFlow content={content} ending={ending} bridge={bridge} flags={flags} />;
  }

  if (bridgeOpen) {
    const submittedFlag = resolveBridgeSubmittedFlag(bridge);
    const auditFlag = content.auditExe?.flag?.trim() || DEFAULT_AUDIT_FLAG;
    if (flags[submittedFlag] === true || flags[auditFlag] === true) {
      return <BridgeFlow bridge={bridge} flags={flags} />;
    }
  }

  const chosenFlag = resolveBridgeChoiceFlagName(bridge);
  const endingChosen = flags[chosenFlag];
  if (typeof endingChosen === "string" && endingChosen.length > 0) {
    return <ArchiveScreen archive={ending.archive} />;
  }

  return null;
}
