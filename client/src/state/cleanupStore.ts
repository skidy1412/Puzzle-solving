import { create } from "zustand";
import type { CleanupConfig } from "../api/types";
import {
  IDLE_CLEANUP,
  collectCleanupFile,
  startCleanupRound,
  timeoutCleanupRound,
  type CleanupRoundState,
} from "../lib/cleanup";

/**
 * M2 v0.3（10.3）：清理倒计时单实例状态（不持久化；刷新后由 CleanupWindow 按 flags 重新开一轮）。
 * 状态迁移全部委托给 lib/cleanup.ts 的纯函数；副作用（写 flags、计错、计时器）由 CleanupWindow 负责。
 */

interface CleanupStore {
  round: CleanupRoundState;
  /** 开始/重开一轮：收集清空、计时重置。 */
  startRound: (now?: number) => void;
  /** 拖入文件收集；返回迁移后的状态（不改变入参）。 */
  collect: (config: CleanupConfig, fileId: string) => CleanupRoundState;
  /** running → timeout（幂等：非 running 阶段忽略）。 */
  markTimeout: () => void;
  /** 超时弹窗【再试一次】→ 重开一轮。 */
  retry: (now?: number) => void;
  reset: () => void;
}

export const useCleanupStore = create<CleanupStore>()((set, get) => ({
  round: IDLE_CLEANUP,

  startRound: (now) => {
    set({ round: startCleanupRound(now ?? Date.now()) });
  },

  collect: (config, fileId) => {
    const current = get().round;
    const next = collectCleanupFile(current, config, fileId);
    if (next !== current) set({ round: next });
    return next;
  },

  markTimeout: () => {
    const current = get().round;
    if (current.phase !== "running") return;
    set({ round: timeoutCleanupRound(current) });
  },

  retry: (now) => {
    set({ round: startCleanupRound(now ?? Date.now()) });
  },

  reset: () => {
    if (get().round.phase === "idle") return;
    set({ round: IDLE_CLEANUP });
  },
}));
