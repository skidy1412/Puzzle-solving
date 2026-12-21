import { create } from "zustand";
import type { GameFile } from "../api/types";
import {
  isPhotoCompareAvailable,
  normalizeMountImageConfig,
  resolveChapter3Program,
  resolveProgramWindowTitle,
  type NormalizedMountImageConfig,
} from "../lib/chapter3";
import { UNREADABLE_FILENAME_MESSAGE, isFileRestored } from "../lib/restore";
import { WORK_LOGS_READ_FLAG, getOpenedWorkLogDate, withWorkLogRead } from "../lib/ghostEntry";
import { canRunReturnProgram, isReturnProgramFile } from "../lib/returnFlow";
import { resolveHackConsoleConfig } from "../lib/hackIntrusion";
import { resolveWhiteCatOpenMode } from "../lib/whiteCat";
import {
  TOUCH_TASKBAR_HEIGHT,
  clampWindowRectToArea,
  computeMobileWindowRect,
  getViewportSize,
  isMobileLandscape,
  isTouchDevice,
  readDeviceSnapshot,
  resolveDesktopAreaSize,
} from "../lib/mobile";
import { currentFlags, useGameStore } from "./gameStore";

/**
 * 界面状态：窗口管理器、加密文件密码弹窗、中奖弹窗。
 * 不参与存档持久化（刷新后窗口不恢复，按 state flags 恢复各应用登录态）。
 */

export const TASKBAR_HEIGHT = 38;

export type AppKind =
  | "explorer"
  | "text"
  | "image"
  | "terminal"
  | "mail"
  | "browser"
  | "notepad"
  | "worksheet"
  | "white-cat"
  /** 第三章（§13.2）：内置程序窗口（iomega / vss / diff-view / drawer / image-compare / 占位）。 */
  | "program";

export type WhiteCatWindowMode = "idle" | "twist" | "replay";

export interface WindowPayload {
  fileId?: string;
  folderId?: string | null;
  /** 白猫窗口当前播放模式（idle：开场台词；twist：合并后反转台词） */
  whiteCatMode?: WhiteCatWindowMode;
  /** M2（8.3.6）：2026 场景双击 browser-2026 直接进入旧闻检索（不经过 CodeHub/地址栏） */
  webSearch?: boolean;
  /** 第三章（§13.2）：内置程序 programId（app === "program" 时使用）。 */
  programId?: string;
}

/** M2（8.3.7）：周工场景“跳转电脑”再次前往 2026 的过渡信息。 */
export interface ReenterTransitionState {
  text: string;
  toScene: string;
}

export interface WindowState {
  id: string;
  app: AppKind;
  title: string;
  icon: string;
  x: number;
  y: number;
  width: number;
  height: number;
  minimized: boolean;
  maximized: boolean;
  z: number;
  dedupeKey: string;
  payload: WindowPayload;
}

export interface OpenWindowOptions {
  app: AppKind;
  title: string;
  icon: string;
  payload?: WindowPayload;
  width?: number;
  height?: number;
  dedupeKey?: string;
}

interface UiStore {
  windows: WindowState[];
  nextZ: number;
  activeWindowId: string | null;
  lockPrompt: GameFile | null;
  adPopupOpen: boolean;
  propertiesFile: GameFile | null;
  /** M2（8.2）：黑客控制台全屏覆盖层是否打开（不持久化）。 */
  hackerConsoleOpen: boolean;
  /** M2（8.3.1）：加密压缩包解压密码弹窗（当前目标文件）。 */
  archivePrompt: GameFile | null;
  /** M2（8.3.1）：回收站乱码文件还原「编码转换小工具」弹窗。 */
  encodingTool: GameFile | null;
  /** 轻提示文本（合并缺一半、乱码文件名提示、下载提示等）。 */
  notice: string | null;
  /** M2（8.3.3）：故障转场全屏覆盖层是否播放中。 */
  glitchActive: boolean;
  /** M2（8.3.7）：回程程序连接进度覆盖层是否播放中。 */
  returnTransitionActive: boolean;
  /** M2（8.3.7）：周工场景“跳转电脑”前往 2026 的短过渡（null 表示未播放）。 */
  reenterTransition: ReenterTransitionState | null;
  /** M3（9.3.2）：开始菜单“结算与排行榜”模态是否打开（不持久化）。 */
  settlementBoardOpen: boolean;
  /** 第二章 → 第三章（§13.1）：chen_ws.img 挂载进度覆盖层配置（null 表示未播放）。 */
  mountImage: NormalizedMountImageConfig | null;
  /**
   * T-434：第二章 → 第三章「入侵程序」小游戏覆盖层（null 表示未打开）；
   * 值为全部通过后要衔接的原有挂载进度配置（不持久化）。
   */
  hackIntrusion: NormalizedMountImageConfig | null;
  /** T-414：第三章外发通道（pz3-bridge）全屏流程是否打开（不持久化；按 flags 可刷新恢复）。 */
  bridgeOpen: boolean;
  /** BUG-416-03：外发通道是否处于“改选模式”（大结局【再看一次通道】；不持久化）。 */
  bridgeRevise: boolean;
  /** T-414：结局层（2026）是否被玩家主动隐藏回 2003 桌面（不持久化；桌面提供“回到 2026”重开）。 */
  endingHidden: boolean;
  /** T-414：猫.exe 跨屏动画覆盖层是否播放中（不持久化）。 */
  catCrossActive: boolean;

  openAppWindow: (options: OpenWindowOptions) => void;
  openMountImage: (config: NormalizedMountImageConfig) => void;
  closeMountImage: () => void;
  openHackIntrusion: (mount: NormalizedMountImageConfig) => void;
  closeHackIntrusion: () => void;
  openBridge: () => void;
  /** BUG-416-03：以改选模式打开外发通道（仅选择→终端手抄，不重复回执/渠道/注销/档案）。 */
  openBridgeRevise: () => void;
  closeBridge: () => void;
  hideEndingFlow: () => void;
  showEndingFlow: () => void;
  openCatCross: () => void;
  closeCatCross: () => void;
  openHackerConsole: () => void;
  closeHackerConsole: () => void;
  openFile: (file: GameFile) => void;
  openFileUnlocked: (file: GameFile) => void;
  /** 打开/更新白猫窗口（idle：双击小猫.exe；twist：合并后自动反转；replay 由窗口内“重看”处理）。 */
  openWhiteCat: (mode: WhiteCatWindowMode) => void;
  openArchivePrompt: (file: GameFile) => void;
  closeArchivePrompt: () => void;
  openEncodingTool: (file: GameFile) => void;
  closeEncodingTool: () => void;
  showNotice: (text: string) => void;
  dismissNotice: () => void;
  scheduleGlitch: (delayMs: number) => void;
  finishGlitch: () => void;
  openReturnTransition: () => void;
  finishReturnTransition: () => void;
  openReenterTransition: (text: string, toScene: string) => void;
  finishReenterTransition: () => void;
  openSettlementBoard: () => void;
  closeSettlementBoard: () => void;
  closeWindow: (id: string) => void;
  focusWindow: (id: string) => void;
  restoreWindow: (id: string) => void;
  minimizeWindow: (id: string) => void;
  toggleMaximize: (id: string) => void;
  moveWindow: (id: string, x: number, y: number) => void;
  closeAllWindows: () => void;
  closeLockPrompt: () => void;
  openAdPopup: () => void;
  closeAdPopup: () => void;
  openProperties: (file: GameFile) => void;
  closeProperties: () => void;
}

let windowSeq = 0;

const DEFAULT_ICON_BY_APP: Record<AppKind, string> = {
  explorer: "folder",
  text: "text",
  image: "image",
  terminal: "terminal",
  mail: "mail",
  browser: "browser",
  notepad: "notepad",
  worksheet: "worksheet",
  "white-cat": "cat",
  program: "program",
};

const DEFAULT_SIZE_BY_APP: Record<AppKind, { width: number; height: number }> = {
  explorer: { width: 680, height: 440 },
  text: { width: 560, height: 470 },
  image: { width: 640, height: 500 },
  terminal: { width: 700, height: 450 },
  mail: { width: 880, height: 580 },
  browser: { width: 900, height: 600 },
  notepad: { width: 540, height: 430 },
  worksheet: { width: 780, height: 580 },
  "white-cat": { width: 520, height: 560 },
  program: { width: 560, height: 440 },
};

/** 第三章内置程序窗口默认尺寸（按 programId）。 */
const PROGRAM_WINDOW_SIZE: Record<string, { width: number; height: number }> = {
  iomega: { width: 560, height: 470 },
  vss: { width: 620, height: 430 },
  "diff-view": { width: 880, height: 580 },
  "image-compare": { width: 760, height: 540 },
  drawer: { width: 440, height: 320 },
  "csv-table": { width: 760, height: 600 },
  "audit-log": { width: 760, height: 600 },
  "pdf-scan": { width: 700, height: 680 },
  outlook: { width: 820, height: 560 },
  scanpst: { width: 460, height: 280 },
  "audit-exe": { width: 700, height: 470 },
  "cat-exe": { width: 520, height: 380 },
};

const NOTICE_MS = 3200;
let noticeTimer: ReturnType<typeof setTimeout> | null = null;
let glitchTimer: ReturnType<typeof setTimeout> | null = null;

function clearNoticeTimer(): void {
  if (noticeTimer !== null) {
    clearTimeout(noticeTimer);
    noticeTimer = null;
  }
}

function clearGlitchTimer(): void {
  if (glitchTimer !== null) {
    clearTimeout(glitchTimer);
    glitchTimer = null;
  }
}

export const useUiStore = create<UiStore>()((set, get) => ({
  windows: [],
  nextZ: 10,
  activeWindowId: null,
  lockPrompt: null,
  adPopupOpen: false,
  propertiesFile: null,
  hackerConsoleOpen: false,
  archivePrompt: null,
  encodingTool: null,
  notice: null,
  glitchActive: false,
  returnTransitionActive: false,
  reenterTransition: null,
  settlementBoardOpen: false,
  mountImage: null,
  hackIntrusion: null,
  bridgeOpen: false,
  bridgeRevise: false,
  endingHidden: false,
  catCrossActive: false,

  openHackerConsole: () => set({ hackerConsoleOpen: true }),

  closeHackerConsole: () => set({ hackerConsoleOpen: false }),

  openMountImage: (config) => set({ mountImage: config }),

  closeMountImage: () => set({ mountImage: null }),

  openHackIntrusion: (mount) => set({ hackIntrusion: mount }),

  closeHackIntrusion: () => set({ hackIntrusion: null }),

  openBridge: () => set({ bridgeOpen: true, bridgeRevise: false }),

  openBridgeRevise: () => set({ bridgeOpen: true, bridgeRevise: true }),

  closeBridge: () => set({ bridgeOpen: false, bridgeRevise: false }),

  hideEndingFlow: () => set({ endingHidden: true }),

  showEndingFlow: () => set({ endingHidden: false }),

  openCatCross: () => set({ catCrossActive: true }),

  closeCatCross: () => set({ catCrossActive: false }),

  openAppWindow: (options) => {
    const { windows, nextZ } = get();
    const dedupeKey = options.dedupeKey ?? `${options.app}:singleton`;
    const existing = windows.find((win) => win.dedupeKey === dedupeKey);
    if (existing) {
      // T-455（§22.1）：手机横屏下复用已有窗口时同样铺满桌面区域（不把已最大化窗口切回还原态）
      if (isMobileLandscape(readDeviceSnapshot()) && !existing.maximized) {
        set({
          windows: windows.map((win) =>
            win.id === existing.id ? { ...win, maximized: true, minimized: false, z: nextZ } : win,
          ),
          nextZ: nextZ + 1,
          activeWindowId: existing.id,
        });
        return;
      }
      get().restoreWindow(existing.id);
      return;
    }

    const defaults = DEFAULT_SIZE_BY_APP[options.app];
    const snapshot = readDeviceSnapshot();
    let x: number;
    let y: number;
    let width: number;
    let height: number;
    let maximized = false;

    if (isMobileLandscape(snapshot)) {
      // T-455（§22.1）/ BUG-460-02：手机横屏下窗口自动铺满/最大化桌面区域；
      // 还原矩形与位置以实际桌面区域（扣左右安全区与任务栏含底部安全区）为基准。
      const viewport = getViewportSize();
      const desktopArea = resolveDesktopAreaSize(viewport);
      const rect = computeMobileWindowRect(
        viewport,
        TOUCH_TASKBAR_HEIGHT,
        {
          width: options.width ?? defaults.width,
          height: options.height ?? defaults.height,
        },
        desktopArea,
      );
      x = rect.x;
      y = rect.y;
      width = rect.width;
      height = rect.height;
      maximized = rect.maximized;
    } else if (isTouchDevice(snapshot)) {
      // 触屏竖屏：不自动最大化，但保证窗口（含还原矩形）不超出实际桌面区域（不超出竖屏视口）。
      const desktopArea = resolveDesktopAreaSize();
      const areaW = desktopArea.width;
      const areaH = desktopArea.height;
      width = Math.min(options.width ?? defaults.width, Math.max(1, areaW - 16));
      height = Math.min(options.height ?? defaults.height, Math.max(1, areaH - 8));
      const offset = windows.length % 6;
      x = Math.max(8, Math.min(areaW - width - 8, 16 + offset * 16));
      y = Math.max(4, Math.min(areaH - height - 4, 16 + offset * 16));
    } else {
      const viewportW = typeof window !== "undefined" ? window.innerWidth : 1280;
      const viewportH = typeof window !== "undefined" ? window.innerHeight : 800;
      const desktopH = Math.max(360, viewportH - TASKBAR_HEIGHT);
      width = Math.min(options.width ?? defaults.width, Math.max(320, viewportW - 24));
      height = Math.min(options.height ?? defaults.height, Math.max(260, desktopH - 16));
      const offset = windows.length % 6;
      x = Math.max(8, Math.min(viewportW - width - 8, 56 + offset * 28));
      y = Math.max(8, Math.min(desktopH - height - 8, 28 + offset * 24));
    }

    windowSeq += 1;
    const id = `win-${windowSeq}`;
    const newWindow: WindowState = {
      id,
      app: options.app,
      title: options.title,
      icon: options.icon || DEFAULT_ICON_BY_APP[options.app],
      x,
      y,
      width,
      height,
      minimized: false,
      maximized,
      z: nextZ,
      dedupeKey,
      payload: options.payload ?? {},
    };
    set({
      windows: [...windows, newWindow],
      nextZ: nextZ + 1,
      activeWindowId: id,
    });
  },

  openFile: (file) => {
    // M2（8.2）：双击第一章 wk_backup.img（hackerConsole.fileId 匹配 id 或文件名）打开黑客控制台；
    // 已 hackCompleted 时由控制台显示“已接管 + 进入第二章”，不在此处拦截。
    const content = useGameStore.getState().content;
    const hacker = content?.hackerConsole;
    if (hacker && (file.id === hacker.fileId || file.name === hacker.fileId)) {
      set({ hackerConsoleOpen: true });
      return;
    }
    const flags = currentFlags();
    // M2（8.3.1）：尚未还原的乱码文件（在回收站中）：双击提示文件名无法识别，不打开正文
    if (file.restore && !isFileRestored(file, flags)) {
      get().showNotice(UNREADABLE_FILENAME_MESSAGE);
      return;
    }
    // 第三章（§13.2）：打开带 onOpenFlag 的文件时写该 flag=true（immediate，幂等）。
    const openFlag = typeof file.onOpenFlag === "string" ? file.onOpenFlag.trim() : "";
    if (openFlag && flags[openFlag] !== true) {
      useGameStore.getState().setFlag(openFlag, true, { immediate: true });
    }
    if (file.type === "folder") {
      get().openAppWindow({
        app: "explorer",
        title: file.name,
        icon: "folder",
        payload: { folderId: file.id },
        dedupeKey: `explorer:${file.id}`,
      });
      return;
    }
    // M2（8.3.1）：加密压缩包 → 解压密码弹窗
    if (file.type === "archive") {
      set({ archivePrompt: file });
      return;
    }
    // M2（8.3.1）：表格谜题 → 值班表窗口
    if (file.type === "worksheet") {
      get().openAppWindow({
        app: "worksheet",
        title: file.name,
        icon: "worksheet",
        payload: { fileId: file.id },
        dedupeKey: `worksheet:${file.id}`,
      });
      return;
    }
    // M2（8.3.2）：程序（白猫 / 回程程序）
    if (file.type === "program") {
      const programId = file.programId ?? "";
      if (programId === "white-cat" || content?.whiteCat?.fileId === file.id) {
        get().openWhiteCat("idle");
        return;
      }
      // M2（8.3.7）：回程程序（returnProgram.fileId / programId "return-exe"）→ 回程连接进度覆盖层
      if (isReturnProgramFile(content, file)) {
        const jumpPc = content?.jumpPc ?? null;
        if (canRunReturnProgram(jumpPc, flags)) {
          set({ returnTransitionActive: true, reenterTransition: null });
          return;
        }
        get().showNotice("程序暂时无法运行。");
        return;
      }
      // 第二章 → 第三章（§13.1）：chen_ws.img（programId "mount-image"）→ 挂载进度覆盖层
      if (programId === "mount-image" || file.mountImage) {
        const mount = normalizeMountImageConfig(file.mountImage);
        if (mount) {
          // T-434（§16.2）：本章配置了 hackConsole 且启用、文件匹配（fileId 或 programId）、尚未完成时，
          // 先打开「入侵程序」小游戏覆盖层；enabled 非 true / 缺少或无效 stages / 已写 flag 时直接走原挂载进度。
          const hack = resolveHackConsoleConfig(content?.hackConsole);
          const hackMatches =
            hack.enabled &&
            (file.id === hack.fileId || file.name === hack.fileId || programId === "mount-image");
          if (hackMatches && flags[hack.flag] !== true) {
            set({ hackIntrusion: mount });
            return;
          }
          set({ mountImage: mount });
          return;
        }
        get().showNotice("程序暂时无法运行。");
        return;
      }
      // 第三章（§13.2）：内置程序（iomega / vss / diff-view / drawer / image-compare / csv-table / audit-log / pdf-scan / outlook / scanpst）与占位程序
      const ch3Kind = resolveChapter3Program(programId);
      if (ch3Kind) {
        // 合影对照：仅当 requireChapterFlag 满足时可用；打开即写 photoCompared（immediate）。
        if (programId === "image-compare") {
          const compare = content?.photoCompare ?? null;
          if (compare && !isPhotoCompareAvailable(compare, useGameStore.getState().state)) {
            get().showNotice("需要先完成第一章。");
            return;
          }
          const compareFlag = typeof compare?.flag === "string" ? compare.flag.trim() : "";
          if (compareFlag && flags[compareFlag] !== true) {
            useGameStore.getState().setFlag(compareFlag, true, { immediate: true });
          }
        }
        const size = PROGRAM_WINDOW_SIZE[programId] ?? { width: 520, height: 320 };
        get().openAppWindow({
          app: "program",
          title: resolveProgramWindowTitle(content, file),
          icon: "program",
          payload: { fileId: file.id, programId },
          dedupeKey: `program:${programId}:${file.id}`,
          width: size.width,
          height: size.height,
        });
        return;
      }
      get().showNotice("程序暂时无法运行。");
      return;
    }
    if (file.lock && flags.encryptedMemoUnlocked !== true) {
      set({ lockPrompt: file });
      return;
    }
    // M2 v1.2（§12.2）：打开工作文件夹下的日志（含“按日期打开”/隐藏恢复的 10-13）时记录已读日期。
    // 所有入口（文件管理器双击、按日期打开、右键打开、桌面图标等）都经 openFile，统一在此记录。
    const workLogDate = getOpenedWorkLogDate(content, file);
    if (workLogDate) {
      const game = useGameStore.getState();
      const chapter = game.state?.chapters[game.chapterId];
      const nextRead = withWorkLogRead(chapter?.flags, workLogDate);
      if (chapter && nextRead) {
        game.setFlag(WORK_LOGS_READ_FLAG, nextRead, { immediate: true });
      }
    }
    get().openFileUnlocked(file);
  },

  openWhiteCat: (mode) => {
    // BUG-003：玩家主动打开小猫.exe（请求 idle）时写一次性标记 catExeOpened，供黑猫感知；
    // 合并完成后的自动反转（请求 twist）不是主动打开，不写该标记。幂等、立即保存。
    const userInitiated = mode === "idle";
    if (userInitiated && currentFlags().catExeOpened !== true) {
      useGameStore.getState().setFlag("catExeOpened", true, { immediate: true });
    }
    const content = useGameStore.getState().content;
    // BUG-306-02：反转尚未看完时（shouldAutoPlayTwist 为真），即使玩家双击小猫.exe（请求 idle）
    // 也必须进入/继续 twist 播放，避免把自动反转中的窗口切回 idle 导致 twistSeen 永不写入。
    const effectiveMode: WhiteCatWindowMode =
      mode === "replay"
        ? "replay"
        : mode === "twist"
          ? "twist"
          : resolveWhiteCatOpenMode(content?.whiteCat, currentFlags());
    const { windows, nextZ } = get();
    const existing = windows.find((win) => win.dedupeKey === "white-cat");
    const mobileLandscape = isMobileLandscape(readDeviceSnapshot());
    if (existing) {
      if (existing.payload.whiteCatMode === effectiveMode) {
        // 同模式：仅恢复/置顶，不重写 payload，避免重复启动播放
        if (mobileLandscape && !existing.maximized) {
          set({
            windows: windows.map((win) =>
              win.id === existing.id ? { ...win, maximized: true, minimized: false, z: nextZ } : win,
            ),
            nextZ: nextZ + 1,
            activeWindowId: existing.id,
          });
          return;
        }
        get().restoreWindow(existing.id);
        return;
      }
      set({
        windows: windows.map((win) =>
          win.id === existing.id
            ? {
                ...win,
                minimized: false,
                maximized: mobileLandscape ? true : win.maximized,
                z: nextZ,
                payload: { ...win.payload, whiteCatMode: effectiveMode },
              }
            : win,
        ),
        nextZ: nextZ + 1,
        activeWindowId: existing.id,
      });
      return;
    }
    get().openAppWindow({
      app: "white-cat",
      title: content?.whiteCat?.name ?? "小猫.exe",
      icon: "cat",
      payload: { whiteCatMode: effectiveMode },
      dedupeKey: "white-cat",
      width: 520,
      height: 560,
    });
  },

  openArchivePrompt: (file) => set({ archivePrompt: file }),

  closeArchivePrompt: () => set({ archivePrompt: null }),

  openEncodingTool: (file) => set({ encodingTool: file }),

  closeEncodingTool: () => set({ encodingTool: null }),

  showNotice: (text) => {
    clearNoticeTimer();
    set({ notice: text });
    noticeTimer = setTimeout(() => {
      noticeTimer = null;
      set({ notice: null });
    }, NOTICE_MS);
  },

  dismissNotice: () => {
    clearNoticeTimer();
    set({ notice: null });
  },

  scheduleGlitch: (delayMs) => {
    clearGlitchTimer();
    const delay = typeof delayMs === "number" && Number.isFinite(delayMs) ? Math.max(0, delayMs) : 0;
    glitchTimer = setTimeout(() => {
      glitchTimer = null;
      set({ glitchActive: true });
    }, delay);
  },

  finishGlitch: () => {
    clearGlitchTimer();
    set({ glitchActive: false });
  },

  openReturnTransition: () => set({ returnTransitionActive: true, reenterTransition: null }),

  finishReturnTransition: () => set({ returnTransitionActive: false }),

  openReenterTransition: (text, toScene) =>
    set({ reenterTransition: { text: typeof text === "string" ? text : "", toScene }, returnTransitionActive: false }),

  finishReenterTransition: () => set({ reenterTransition: null }),

  openSettlementBoard: () => set({ settlementBoardOpen: true }),

  closeSettlementBoard: () => set({ settlementBoardOpen: false }),

  openFileUnlocked: (file) => {
    if (file.type === "image") {
      get().openAppWindow({
        app: "image",
        title: file.name,
        icon: "image",
        payload: { fileId: file.id },
        dedupeKey: `image:${file.id}`,
      });
      return;
    }
    get().openAppWindow({
      app: "text",
      title: file.name,
      icon: file.lock ? "text-locked" : "text",
      payload: { fileId: file.id },
      dedupeKey: `text:${file.id}`,
    });
  },

  closeWindow: (id) => {
    const { windows, activeWindowId } = get();
    const remaining = windows.filter((win) => win.id !== id);
    let nextActive = activeWindowId;
    if (activeWindowId === id) {
      const topmost = remaining
        .filter((win) => !win.minimized)
        .sort((a, b) => b.z - a.z)[0];
      nextActive = topmost ? topmost.id : null;
    }
    set({ windows: remaining, activeWindowId: nextActive });
  },

  focusWindow: (id) => {
    const { windows, nextZ } = get();
    if (!windows.some((win) => win.id === id)) return;
    const z = nextZ;
    set({
      windows: windows.map((win) => (win.id === id ? { ...win, z } : win)),
      nextZ: z + 1,
      activeWindowId: id,
    });
  },

  restoreWindow: (id) => {
    const { windows, nextZ } = get();
    if (!windows.some((win) => win.id === id)) return;
    const z = nextZ;
    const touch = isTouchDevice(readDeviceSnapshot());
    const area = touch ? resolveDesktopAreaSize() : null;
    set({
      windows: windows.map((win) => {
        if (win.id !== id) return win;
        if (area && !win.maximized) {
          const clamped = clampWindowRectToArea(win, area);
          return { ...win, ...clamped, minimized: false, z };
        }
        return { ...win, minimized: false, z };
      }),
      nextZ: z + 1,
      activeWindowId: id,
    });
  },

  minimizeWindow: (id) => {
    const { windows, activeWindowId } = get();
    set({
      windows: windows.map((win) => (win.id === id ? { ...win, minimized: true } : win)),
      activeWindowId: activeWindowId === id ? null : activeWindowId,
    });
  },

  toggleMaximize: (id) => {
    const { windows, nextZ } = get();
    const target = windows.find((win) => win.id === id);
    if (!target) return;
    const z = nextZ;
    const restoring = target.maximized;
    // BUG-460-02：触屏还原（含横屏 → 竖屏旋转后还原）时把矩形夹入当前实际桌面区域（标题栏按钮在屏内）。
    const area = restoring && isTouchDevice(readDeviceSnapshot()) ? resolveDesktopAreaSize() : null;
    set({
      windows: windows.map((win) => {
        if (win.id !== id) return win;
        if (area) {
          const clamped = clampWindowRectToArea(win, area);
          return { ...win, ...clamped, maximized: false, minimized: false, z };
        }
        return { ...win, maximized: !win.maximized, minimized: false, z };
      }),
      nextZ: z + 1,
      activeWindowId: id,
    });
  },

  moveWindow: (id, x, y) => {
    set({
      windows: get().windows.map((win) =>
        win.id === id && !win.maximized ? { ...win, x, y } : win,
      ),
    });
  },

  closeAllWindows: () => {
    clearNoticeTimer();
    clearGlitchTimer();
    set({
      windows: [],
      activeWindowId: null,
      lockPrompt: null,
      adPopupOpen: false,
      propertiesFile: null,
      hackerConsoleOpen: false,
      archivePrompt: null,
      encodingTool: null,
      notice: null,
      glitchActive: false,
      returnTransitionActive: false,
      reenterTransition: null,
      settlementBoardOpen: false,
      mountImage: null,
      hackIntrusion: null,
      bridgeOpen: false,
      bridgeRevise: false,
      endingHidden: false,
      catCrossActive: false,
    });
  },

  closeLockPrompt: () => set({ lockPrompt: null }),

  openAdPopup: () => set({ adPopupOpen: true }),

  closeAdPopup: () => set({ adPopupOpen: false }),

  openProperties: (file) => set({ propertiesFile: file }),

  closeProperties: () => set({ propertiesFile: null }),
}));
