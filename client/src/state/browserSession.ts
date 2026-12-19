import { create } from "zustand";
import type { Flags, Website } from "../api/types";
import {
  findSiteAccount,
  matchesSiteDomain,
  normalizeAddress,
  siteLoginFlag,
  siteRoleFromFlags,
} from "../lib/browser";
import { useGameStore } from "./gameStore";

/**
 * 模拟浏览器会话状态：不发起任何真实网络请求，页面全部由前端本地渲染。
 */

export type BrowserRole = "admin" | "zhou";

export type BrowserPage =
  | { type: "start" }
  | { type: "unreachable"; url: string }
  | { type: "codehub-login" }
  | { type: "codehub-admin"; projectId: string | null }
  | { type: "codehub-zhou"; projectId: string | null }
  | { type: "ddos"; projectId: string };

export type BrowserLoginError = "wrong" | "network" | null;

interface BrowserSessionState {
  initialized: boolean;
  addressInput: string;
  history: string[];
  historyIndex: number;
  page: BrowserPage;
  role: BrowserRole | null;
  usernameInput: string;
  passwordInput: string;
  loginBusy: boolean;
  loginError: BrowserLoginError;

  init: (flags: Flags | undefined) => void;
  reset: () => void;
  setAddressInput: (value: string) => void;
  navigate: (raw: string) => void;
  goBack: () => void;
  refresh: () => void;
  setUsernameInput: (value: string) => void;
  setPasswordInput: (value: string) => void;
  submitLogin: () => Promise<void>;
  logoutSite: () => void;
  openProject: (projectId: string) => void;
  backToProjects: () => void;
}

const initialState = {
  initialized: false,
  addressInput: "",
  history: [] as string[],
  historyIndex: -1,
  page: { type: "start" } as BrowserPage,
  role: null as BrowserRole | null,
  usernameInput: "",
  passwordInput: "",
  loginBusy: false,
  loginError: null as BrowserLoginError,
};

function siteSnapshot(): { website: Website | null; flags: Flags } {
  const game = useGameStore.getState();
  const website = game.content?.websites?.[0] ?? null;
  const flags = game.state?.chapters[game.chapterId]?.flags ?? {};
  return { website, flags };
}

function dashboardPage(role: BrowserRole | null): BrowserPage {
  if (role === "admin") return { type: "codehub-admin", projectId: null };
  if (role === "zhou") return { type: "codehub-zhou", projectId: null };
  return { type: "codehub-login" };
}

function resolvePage(raw: string | null, role: BrowserRole | null): BrowserPage {
  if (raw === null) return { type: "start" };
  const normalized = normalizeAddress(raw);
  if (!normalized) return { type: "start" };
  const { website, flags } = siteSnapshot();
  const unlocked = flags.siteDomainUnlocked === true;
  if (website && unlocked && matchesSiteDomain(normalized, website.domain)) {
    return dashboardPage(role);
  }
  return { type: "unreachable", url: normalized };
}

function sessionFromFlags(flags: Flags | undefined): Partial<BrowserSessionState> {
  const game = useGameStore.getState();
  const website = game.content?.websites?.[0] ?? null;
  if (website && flags?.siteDomainUnlocked === true) {
    const role = siteRoleFromFlags(flags);
    const url = normalizeAddress(website.domain) ?? website.domain;
    return {
      initialized: true,
      addressInput: url,
      history: [url],
      historyIndex: 0,
      page: dashboardPage(role),
      role,
      usernameInput: "",
      passwordInput: "",
      loginBusy: false,
      loginError: null,
    };
  }
  return {
    initialized: true,
    addressInput: "",
    history: [],
    historyIndex: -1,
    page: { type: "start" },
    role: siteRoleFromFlags(flags),
    usernameInput: "",
    passwordInput: "",
    loginBusy: false,
    loginError: null,
  };
}

export const useBrowserSession = create<BrowserSessionState>()((set, get) => ({
  ...initialState,

  init: (flags) => {
    if (get().initialized) return;
    set(sessionFromFlags(flags));
  },

  reset: () => {
    set({ ...initialState, history: [] });
  },

  setAddressInput: (value) => set({ addressInput: value }),

  navigate: (raw) => {
    const normalized = normalizeAddress(raw);
    if (!normalized) {
      set({ addressInput: raw });
      return;
    }
    const { website, flags } = siteSnapshot();
    const role = get().role;
    const reachable = !!website && flags.siteDomainUnlocked === true && matchesSiteDomain(normalized, website.domain);
    const displayUrl = reachable && website ? (normalizeAddress(website.domain) ?? website.domain) : normalized;
    const page: BrowserPage = reachable ? dashboardPage(role) : { type: "unreachable", url: normalized };

    const baseHistory = get().history.slice(0, get().historyIndex + 1);
    const nextHistory = [...baseHistory, displayUrl].slice(-50);
    set({
      addressInput: displayUrl,
      history: nextHistory,
      historyIndex: nextHistory.length - 1,
      page,
      loginError: null,
    });
  },

  goBack: () => {
    const { history, historyIndex, role } = get();
    if (historyIndex <= 0) return;
    const nextIndex = historyIndex - 1;
    const url = history[nextIndex] ?? null;
    set({
      historyIndex: nextIndex,
      addressInput: url ?? "",
      page: resolvePage(url, role),
      loginError: null,
    });
  },

  refresh: () => {
    const { page, history, historyIndex, role } = get();
    if (page.type === "start") return;
    const url = historyIndex >= 0 ? (history[historyIndex] ?? null) : null;
    if (url === null) return;
    set({ page: resolvePage(url, role), loginError: null });
  },

  setUsernameInput: (value) => set({ usernameInput: value, loginError: null }),
  setPasswordInput: (value) => set({ passwordInput: value, loginError: null }),

  submitLogin: async () => {
    const { usernameInput, passwordInput, loginBusy } = get();
    if (loginBusy) return;
    const { website } = siteSnapshot();
    if (!website) {
      set({ loginError: "wrong" });
      return;
    }
    const username = usernameInput.trim();
    if (!username || passwordInput.length === 0) {
      set({ loginError: "wrong" });
      return;
    }
    const account = findSiteAccount(website, username);
    if (!account) {
      set({ loginError: "wrong" });
      return;
    }
    set({ loginBusy: true, loginError: null });
    const result = await useGameStore.getState().validate(account.puzzleId, `${username}:${passwordInput}`);
    if (result.ok) {
      const nextRole: BrowserRole = account.role === "zhou" ? "zhou" : "admin";
      const flag = siteLoginFlag(account.role);
      if (flag) useGameStore.getState().setFlag(flag, true, { immediate: true });
      set({
        loginBusy: false,
        loginError: null,
        role: nextRole,
        passwordInput: "",
        page: dashboardPage(nextRole),
      });
    } else if (result.error) {
      set({ loginBusy: false, loginError: "network" });
    } else {
      set({ loginBusy: false, loginError: "wrong" });
    }
  },

  logoutSite: () => {
    set({
      role: null,
      page: { type: "codehub-login" },
      usernameInput: "",
      passwordInput: "",
      loginBusy: false,
      loginError: null,
    });
  },

  openProject: (projectId) => {
    const role = get().role;
    if (role === "admin") {
      set({ page: { type: "codehub-admin", projectId } });
      return;
    }
    if (role === "zhou") {
      const { website } = siteSnapshot();
      const project = website?.zhouProjects?.find((item) => item.id === projectId);
      if (project?.underAttack) {
        set({ page: { type: "ddos", projectId } });
      } else {
        set({ page: { type: "codehub-zhou", projectId } });
      }
    }
  },

  backToProjects: () => {
    set({ page: dashboardPage(get().role) });
  },
}));
