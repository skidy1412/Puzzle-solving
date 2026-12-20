/**
 * 活跃计时控制器（M3 契约 9.2；BUG-306-03 抽成可注入纯逻辑便于单测）。
 * - 仅当 phase 为 boot/login/desktop（已认证进入游戏）且页面可见、窗口聚焦时累计；
 * - 每秒 tick：把经过的时间累加到“上一时间段所属章节”的 stats.activeTimeMs（仅内存）；
 * - 每 ≥10 秒或显式 save 时 flush（调用 saveNow）；
 * - 切章前经过的时间归属旧章节；检测到重置（resetSeq 变化）时丢弃重置前未结算时间与 pending，
 *   保证重置后的新存档 activeTimeMs 精确为 0。
 */

export const ACTIVE_TIME_TICK_MS = 1000;
export const ACTIVE_TIME_SAVE_INTERVAL_MS = 10_000;

export function isGamePhase(phase: string): boolean {
  return phase === "boot" || phase === "login" || phase === "desktop";
}

/** 控制器读取的 store 快照（由调用方每次从当前 store 构造）。 */
export interface ActiveTimeTrackerSnapshot {
  phase: string;
  chapterId: string;
  /** 重置代次：resetCurrentChapter / resetAllProgress 递增（仅内存）。 */
  resetSeq: number;
  /** 目标章节当前是否存在于 state 中（可写入 activeTimeMs）。 */
  canAddToChapter: (chapterId: string) => boolean;
  /** 当前是否允许落库（已登录玩家、state 存在且仍处于游戏阶段）。 */
  canSave: boolean;
  addActiveTime: (ms: number, chapterId: string) => void;
  saveNow: () => void;
}

export interface ActiveTimeChangeState {
  phase: string;
  chapterId: string;
  resetSeq: number;
}

export interface ActiveTimeTrackerOptions {
  getSnapshot: () => ActiveTimeTrackerSnapshot;
  /** 当前页面是否活跃（可见且聚焦），入参为应判定的阶段。 */
  computeActive: (phase: string) => boolean;
  now?: () => number;
  saveIntervalMs?: number;
}

export interface ActiveTimeTracker {
  /** 结算自上次 accrue 以来的时间段；opts.save 强制 flush，否则 pending 达到间隔时 flush。 */
  accrue: (opts?: { save?: boolean }) => void;
  /** store 订阅回调：仅在 phase / chapterId / resetSeq 变化时结算。 */
  handleStoreChange: (next: ActiveTimeChangeState, prev: ActiveTimeChangeState) => void;
}

export function createActiveTimeTracker(options: ActiveTimeTrackerOptions): ActiveTimeTracker {
  const now = options.now ?? (() => Date.now());
  const saveIntervalMs = options.saveIntervalMs ?? ACTIVE_TIME_SAVE_INTERVAL_MS;
  const { getSnapshot, computeActive } = options;

  let lastTs = now();
  let active = false;
  let trackedChapterId = "";
  let trackedResetSeq = 0;
  let pendingMs = 0;

  const flushPending = (): void => {
    if (pendingMs <= 0) return;
    pendingMs = 0;
    const snap = getSnapshot();
    if (snap.canSave) snap.saveNow();
  };

  const accrue = (opts: { save?: boolean } = {}): void => {
    const ts = now();
    const elapsed = Math.max(0, ts - lastTs);
    lastTs = ts;
    const snap = getSnapshot();

    // BUG-306-03：检测到章节重置（resetSeq 变化）→ 丢弃重置前未结算 elapsed 与 pending，
    // 不把旧章节的时间写入刚重置的新存档；重置动作自身已保存新 state。
    if (snap.resetSeq !== trackedResetSeq) {
      pendingMs = 0;
      active = computeActive(snap.phase);
      trackedChapterId = snap.chapterId;
      trackedResetSeq = snap.resetSeq;
      return;
    }

    if (active && elapsed > 0 && trackedChapterId && snap.canAddToChapter(trackedChapterId)) {
      snap.addActiveTime(elapsed, trackedChapterId);
      pendingMs += elapsed;
    }
    active = computeActive(snap.phase);
    trackedChapterId = snap.chapterId;
    if (opts.save) {
      flushPending();
    } else if (pendingMs >= saveIntervalMs) {
      flushPending();
    }
  };

  // 初始化：记录当前活跃状态、所属章节与重置代次
  const initial = getSnapshot();
  active = computeActive(initial.phase);
  trackedChapterId = initial.chapterId;
  trackedResetSeq = initial.resetSeq;

  const handleStoreChange = (next: ActiveTimeChangeState, prev: ActiveTimeChangeState): void => {
    if (next.phase === prev.phase && next.chapterId === prev.chapterId && next.resetSeq === prev.resetSeq) {
      return;
    }
    const leavingGame = isGamePhase(prev.phase) && !isGamePhase(next.phase);
    accrue({ save: leavingGame });
  };

  return { accrue, handleStoreChange };
}
