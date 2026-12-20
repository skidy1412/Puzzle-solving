import { create } from "zustand";
import * as api from "../api/client";
import { ApiError } from "../api/client";
import type { Leaderboards, SettlementResponse } from "../api/types";
import { resolveDisplayUsername } from "../lib/auth";
import {
  FINAL_SETTLEMENT_SEEN_FLAG,
  areAllChaptersCleared,
  buildFinalViewFromResponse,
  buildLocalFullSettlement,
  chapterSettlementSeenFlag,
  isFinalSettlementSeen,
  lastChapterId,
  pendingChapterSettlements,
  type FinalSettlementView,
} from "../lib/settlement";
import { useGameStore } from "./gameStore";

/**
 * 结算触发与展示状态（M3 契约 9.3.2，不持久化）：
 * - 章节结算：任意章节 clueEmailSent=true 且未标记 settlementSeen:<chapterId> 时逐个展示（按章节 order）；
 * - 通关总结算：全部章节通关且未标记 finalSettlementSeen 时，在章节结算全部关闭后自动提交并展示；
 * - 一次性由 flags 保证（刷新后不重复自动弹出），可在开始菜单“结算与排行榜”重看。
 */

export type FinalSettlementStatus = "idle" | "submitting" | "ready" | "error";

interface SettlementStore {
  /** 当前正在展示的章节结算 id（null 表示无）。 */
  activeChapterId: string | null;
  /** 通关总结算面板是否打开。 */
  finalOpen: boolean;
  finalStatus: FinalSettlementStatus;
  finalError: string | null;
  finalView: FinalSettlementView | null;
  finalServerResponse: SettlementResponse | null;
  finalAccountRequired: boolean;
  finalLeaderboards: Leaderboards | null;
  finalLeaderboardsLoading: boolean;
  finalLeaderboardsError: string | null;

  /** 根据当前存档重新判定待展示的章节结算 / 总结算（幂等）。 */
  checkPending: () => void;
  /** 关闭当前章节结算：写 flags["settlementSeen:<chapterId>"]=true（immediate）并推进到下一个/总结算。 */
  markChapterSeen: (chapterId: string) => void;
  /** 提交/刷新通关成绩并展示总结算（内部亦由 checkPending 触发）。 */
  submitFinalSettlement: () => Promise<void>;
  /** 失败后手动重试提交。 */
  retryFinalSettlement: () => Promise<void>;
  /** 匿名玩家兜底场景加载公开排行榜（也用于失败重试）。 */
  retryFinalLeaderboards: () => Promise<void>;
  /** 关闭总结算：写最终章节 flags.finalSettlementSeen=true（immediate）。 */
  closeFinalSettlement: () => void;
  /** 清空全部展示状态（离开桌面/切换账号时调用）。 */
  reset: () => void;
}

function normalizeLeaderboards(raw: Leaderboards | null | undefined): Leaderboards {
  return {
    time: Array.isArray(raw?.time) ? raw.time : [],
    achievement: Array.isArray(raw?.achievement) ? raw.achievement : [],
    mistakes: Array.isArray(raw?.mistakes) ? raw.mistakes : [],
  };
}

/** 按当前 gameStore 存档本地重算全程汇总（用于匿名兜底与提交前展示）。 */
function currentLocalView(): FinalSettlementView | null {
  const game = useGameStore.getState();
  if (!game.state) return null;
  return buildLocalFullSettlement(
    game.chapters,
    game.state,
    resolveDisplayUsername(game.player?.username),
  );
}

const closedFinalState = {
  finalOpen: false,
  finalStatus: "idle" as FinalSettlementStatus,
  finalError: null as string | null,
  finalView: null as FinalSettlementView | null,
  finalServerResponse: null as SettlementResponse | null,
  finalAccountRequired: false,
  finalLeaderboards: null as Leaderboards | null,
  finalLeaderboardsLoading: false,
  finalLeaderboardsError: null as string | null,
};

export const useSettlementStore = create<SettlementStore>()((set, get) => ({
  activeChapterId: null,
  ...closedFinalState,

  checkPending: () => {
    const game = useGameStore.getState();
    if (game.phase !== "desktop" || !game.state) return;
    const pending = pendingChapterSettlements(game.chapters, game.state);
    const { activeChapterId, finalOpen } = get();

    if (activeChapterId) {
      if (pending.some((chapter) => chapter.id === activeChapterId)) return;
      set({ activeChapterId: null });
    }

    if (pending.length > 0) {
      set({ activeChapterId: pending[0]!.id });
      return;
    }

    if (finalOpen) return;
    if (!areAllChaptersCleared(game.chapters, game.state)) return;
    if (isFinalSettlementSeen(game.chapters, game.state)) return;
    // 全部通关且未看过总结算：先等所有章节结算关闭后进入总结算
    void get().submitFinalSettlement();
  },

  markChapterSeen: (chapterId) => {
    set({ activeChapterId: null });
    const game = useGameStore.getState();
    if (game.state?.chapters[chapterId]) {
      game.setChapterFlag(chapterId, chapterSettlementSeenFlag(chapterId), true, { immediate: true });
    }
    get().checkPending();
  },

  submitFinalSettlement: async () => {
    if (get().finalOpen && get().finalStatus === "submitting") return;
    const localView = currentLocalView();
    if (!localView) {
      set({ ...closedFinalState });
      return;
    }
    // 同步置 finalOpen=true，防止重复触发（checkPending 在 await 前不要再次进入提交）
    set({
      finalOpen: true,
      finalStatus: "submitting",
      finalError: null,
      finalView: localView,
      finalServerResponse: null,
      finalAccountRequired: false,
      finalLeaderboards: null,
      finalLeaderboardsLoading: false,
      finalLeaderboardsError: null,
    });

    const game = useGameStore.getState();
    const player = game.player;
    if (!player) {
      set({ finalStatus: "error", finalError: "未找到玩家凭证，请重新登录后重试" });
      return;
    }

    try {
      const res = await api.submitSettlement(player.playerId, player.token);
      if (!get().finalOpen) return;
      const freshLocal = currentLocalView() ?? localView;
      const view = buildFinalViewFromResponse(res, useGameStore.getState().chapters, freshLocal);
      set({
        finalStatus: "ready",
        finalError: null,
        finalView: view,
        finalServerResponse: res,
        finalAccountRequired: false,
        finalLeaderboards: normalizeLeaderboards(res?.leaderboards),
        finalLeaderboardsLoading: false,
        finalLeaderboardsError: null,
      });
    } catch (error) {
      if (!get().finalOpen) return;
      if (error instanceof ApiError && error.status === 403 && error.code === "ACCOUNT_REQUIRED") {
        // 匿名玩家：仍展示本地个人总结算；排行榜区提示注册，同时尝试加载公开榜
        set({
          finalStatus: "ready",
          finalError: null,
          finalView: localView,
          finalServerResponse: null,
          finalAccountRequired: true,
          finalLeaderboards: null,
          finalLeaderboardsLoading: true,
          finalLeaderboardsError: null,
        });
        void get().retryFinalLeaderboards();
        return;
      }
      const notAllCleared = error instanceof ApiError && error.code === "NOT_ALL_CLEARED";
      set({
        finalStatus: "error",
        finalView: localView,
        finalError: notAllCleared
          ? "尚未完成全部章节，暂时无法提交成绩。"
          : "无法提交成绩，请检查网络后重试。",
      });
    }
  },

  retryFinalSettlement: async () => {
    if (get().finalStatus === "submitting") return;
    await get().submitFinalSettlement();
  },

  retryFinalLeaderboards: async () => {
    if (!get().finalOpen) return;
    set({ finalLeaderboardsLoading: true, finalLeaderboardsError: null });
    try {
      const res = await api.getLeaderboards();
      if (!get().finalOpen) return;
      set({
        finalLeaderboards: normalizeLeaderboards(res?.leaderboards),
        finalLeaderboardsLoading: false,
        finalLeaderboardsError: null,
      });
    } catch {
      if (!get().finalOpen) return;
      set({
        finalLeaderboardsLoading: false,
        finalLeaderboardsError: "加载排行榜失败，请稍后重试。",
      });
    }
  },

  closeFinalSettlement: () => {
    if (get().finalStatus === "submitting") return;
    set({ ...closedFinalState });
    const game = useGameStore.getState();
    if (game.phase !== "desktop" || !game.state) return;
    const targetChapterId = lastChapterId(game.chapters) ?? game.chapterId;
    if (targetChapterId && game.state.chapters[targetChapterId]) {
      game.setChapterFlag(targetChapterId, FINAL_SETTLEMENT_SEEN_FLAG, true, { immediate: true });
    }
  },

  reset: () => {
    set({ activeChapterId: null, ...closedFinalState });
  },
}));
