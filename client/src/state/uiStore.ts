import { create } from "zustand";
import type { GameFile } from "../api/types";
import { currentFlags } from "./gameStore";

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
  | "hints"
  | "notepad";

export interface WindowPayload {
  fileId?: string;
  folderId?: string | null;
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

  openAppWindow: (options: OpenWindowOptions) => void;
  openFile: (file: GameFile) => void;
  openFileUnlocked: (file: GameFile) => void;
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
  hints: "hints",
  notepad: "notepad",
};

const DEFAULT_SIZE_BY_APP: Record<AppKind, { width: number; height: number }> = {
  explorer: { width: 680, height: 440 },
  text: { width: 560, height: 470 },
  image: { width: 640, height: 500 },
  terminal: { width: 700, height: 450 },
  mail: { width: 880, height: 580 },
  browser: { width: 900, height: 600 },
  hints: { width: 500, height: 500 },
  notepad: { width: 540, height: 430 },
};

export const useUiStore = create<UiStore>()((set, get) => ({
  windows: [],
  nextZ: 10,
  activeWindowId: null,
  lockPrompt: null,
  adPopupOpen: false,
  propertiesFile: null,

  openAppWindow: (options) => {
    const { windows, nextZ } = get();
    const dedupeKey = options.dedupeKey ?? `${options.app}:singleton`;
    const existing = windows.find((win) => win.dedupeKey === dedupeKey);
    if (existing) {
      get().restoreWindow(existing.id);
      return;
    }

    const viewportW = typeof window !== "undefined" ? window.innerWidth : 1280;
    const viewportH = typeof window !== "undefined" ? window.innerHeight : 800;
    const desktopH = Math.max(360, viewportH - TASKBAR_HEIGHT);
    const defaults = DEFAULT_SIZE_BY_APP[options.app];
    const width = Math.min(options.width ?? defaults.width, Math.max(320, viewportW - 24));
    const height = Math.min(options.height ?? defaults.height, Math.max(260, desktopH - 16));
    const offset = windows.length % 6;
    const x = Math.max(8, Math.min(viewportW - width - 8, 56 + offset * 28));
    const y = Math.max(8, Math.min(desktopH - height - 8, 28 + offset * 24));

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
      maximized: false,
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
    const flags = currentFlags();
    if (file.lock && flags.encryptedMemoUnlocked !== true) {
      set({ lockPrompt: file });
      return;
    }
    get().openFileUnlocked(file);
  },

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
    set({
      windows: windows.map((win) => (win.id === id ? { ...win, minimized: false, z } : win)),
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
    if (!windows.some((win) => win.id === id)) return;
    const z = nextZ;
    set({
      windows: windows.map((win) =>
        win.id === id ? { ...win, maximized: !win.maximized, minimized: false, z } : win,
      ),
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
    set({ windows: [], activeWindowId: null, lockPrompt: null, adPopupOpen: false, propertiesFile: null });
  },

  closeLockPrompt: () => set({ lockPrompt: null }),

  openAdPopup: () => set({ adPopupOpen: true }),

  closeAdPopup: () => set({ adPopupOpen: false }),

  openProperties: (file) => set({ propertiesFile: file }),

  closeProperties: () => set({ propertiesFile: null }),
}));
