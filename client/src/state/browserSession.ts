import { create } from "zustand";
import type { Flags, Website } from "../api/types";
import {
  canViewProject,
  findSiteAccount,
  isSiteAccessible,
  matchesSiteDomain,
  normalizeAddress,
  resolveCodehubRoleFromMarker,
  siteLoginFlag,
  siteRoleFromFlags,
} from "../lib/browser";
import { useGameStore } from "./gameStore";

/**
 * 模拟浏览器会话状态：不发起任何真实网络请求，页面全部由前端本地渲染。
 */

export type BrowserRole = string;

export type BrowserPage =
  | { type: "start" }
  | { type: "unreachable"; url: string }
  | { type: "codehub-login" }
  | { type: "codehub-admin"; projectId: string | null }
  | { type: "codehub-zhou"; projectId: string | null }
  /** M2（8.3.5）：任意账号角色（第二章影子账号）的 CodeHub 项目列表/仓库页。 */
  | { type: "codehub-user"; projectId: string | null }
  | { type: "ddos-stopped"; projectId: string };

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
  showStoppedProject: (projectId: string) => void;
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

function siteSnapshot(): { content: ReturnType<typeof useGameStore.getState>["content"]; website: Website | null; flags: Flags } {
  const game = useGameStore.getState();
  const website = game.content?.websites?.[0] ?? null;
  const flags = game.state?.chapters[game.chapterId]?.flags ?? {};
  return { content: game.content, website, flags };
}

function dashboardPage(role: BrowserRole | null): BrowserPage {
  if (role === "admin") return { type: "codehub-admin", projectId: null };
  if (role === "zhou") return { type: "codehub-zhou", projectId: null };
  if (typeof role === "string" && role.length > 0) return { type: "codehub-user", projectId: null };
  return { type: "codehub-login" };
}

function resolvePage(raw: string | null, role: BrowserRole | null): BrowserPage {
  if (raw === null) return { type: "start" };
  const normalized = normalizeAddress(raw);
  if (!normalized) return { type: "start" };
  const { content, website, flags } = siteSnapshot();
  const unlocked = isSiteAccessible(content, flags);
  if (website && unlocked && matchesSiteDomain(normalized, website.domain)) {
    return dashboardPage(role);
  }
  return { type: "unreachable", url: normalized };
}

/**
 * 当前会话的 CodeHub 登录标记（sessionStorage）：
 * 历史已登录记录仍保存在 flags（siteAdminLoggedIn/siteZhouLoggedIn），
 * 该标记只区分“当前会话最后一次登录的角色”或“已退出”，使刷新后仍停留在登录页。
 */
const CODEHUB_SESSION_KEY = "puzzle-computer:codehub-session";
type CodehubSessionValue = BrowserRole | "logged-out";

function readCodehubSession(): string | null {
  try {
    if (typeof window === "undefined") return null;
    const value = window.sessionStorage.getItem(CODEHUB_SESSION_KEY);
    if (typeof value === "string" && value.length > 0) return value;
    return null;
  } catch {
    return null;
  }
}

function writeCodehubSession(value: CodehubSessionValue): void {
  try {
    if (typeof window === "undefined") return;
    window.sessionStorage.setItem(CODEHUB_SESSION_KEY, value);
  } catch {
    // sessionStorage 不可用时忽略（仅影响刷新后的站点登录态恢复）
  }
}

/** 重置进度时清空该会话标记，恢复“按历史 flags 恢复”的初始行为。 */
export function clearCodehubSessionMarker(): void {
  try {
    if (typeof window === "undefined") return;
    window.sessionStorage.removeItem(CODEHUB_SESSION_KEY);
  } catch {
    // ignore
  }
}

function resolveSessionRole(flags: Flags | undefined, website: Website | null): BrowserRole | null {
  return resolveCodehubRoleFromMarker(readCodehubSession(), flags, website);
}

function sessionFromFlags(flags: Flags | undefined): Partial<BrowserSessionState> {
  const game = useGameStore.getState();
  const content = game.content;
  const website = content?.websites?.[0] ?? null;
  if (website && flags?.siteDomainUnlocked === true) {
    const role = resolveSessionRole(flags, website);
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
  // 第二章（scenes 章节）：无需域名解锁即可访问内网站点；未登录时停在起始页（提供快捷入口），
  // 会话内登录过的角色（如影子账号）按 sessionStorage 标记恢复。
  if (website && isSiteAccessible(content, flags)) {
    const role = resolveSessionRole(flags, website);
    const url = normalizeAddress(website.domain) ?? website.domain;
    if (role) {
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
    // 主动退出后刷新：停在 CodeHub 登录页（与第一章一致）
    if (readCodehubSession() === "logged-out") {
      return {
        initialized: true,
        addressInput: url,
        history: [url],
        historyIndex: 0,
        page: { type: "codehub-login" },
        role: null,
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
      role: null,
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
    const { content, website, flags } = siteSnapshot();
    const role = get().role;
    const reachable = !!website && isSiteAccessible(content, flags) && matchesSiteDomain(normalized, website.domain);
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
    if (!username || passwordInput.trim().length === 0) {
      set({ loginError: "wrong" });
      return;
    }
    const account = findSiteAccount(website, username);
    if (!account) {
      // 非空用户名 + 非空密码但用户名不匹配：前端直接判错，计入 wrongAttempts（见 8C.1）
      useGameStore.getState().recordWrongAttempt();
      set({ loginError: "wrong" });
      return;
    }
    set({ loginBusy: true, loginError: null });
    const result = await useGameStore.getState().validate(account.puzzleId, `${username}:${passwordInput}`);
    if (result.ok) {
      // M2（8.3.5）：角色来自账号配置（admin/zhou 写历史 flag；其他角色如影子账号仅在本会话内保持）
      const nextRole: BrowserRole = typeof account.role === "string" && account.role.length > 0 ? account.role : "admin";
      const flag = siteLoginFlag(nextRole);
      if (flag) useGameStore.getState().setFlag(flag, true, { immediate: true });
      writeCodehubSession(nextRole);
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
    writeCodehubSession("logged-out");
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
      const { website, flags } = siteSnapshot();
      const project = website?.zhouProjects?.find((item) => item.id === projectId);
      if (project?.underAttack) {
        // 未停止过攻击：立即触发全屏 DDoS 攻击并持久化（ddosTriggered）；
        // 已停止过攻击（ddosStopped）：再次进入直接显示“攻击已停止”的项目页。
        if (flags.ddosStopped !== true && flags.ddosTriggered !== true) {
          useGameStore.getState().setFlag("ddosTriggered", true, { immediate: true });
        }
        set({ page: { type: "ddos-stopped", projectId } });
      } else {
        set({ page: { type: "codehub-zhou", projectId } });
      }
      return;
    }
    // M2 v0.3（10.2）：未登录时也可打开公开项目（visibility public）；私有项目不可见
    if (role === null) {
      const { website } = siteSnapshot();
      const project = website?.projects?.find((item) => item.id === projectId) ?? null;
      if (canViewProject(project, null)) {
        set({ page: { type: "codehub-user", projectId } });
      }
      return;
    }
    if (typeof role === "string" && role.length > 0) {
      // M2（8.3.5）：其他角色（影子账号 wk）的项目页；私有可见性在渲染层校验
      set({ page: { type: "codehub-user", projectId } });
    }
  },

  showStoppedProject: (projectId) => {
    // 攻击停止后（含刷新后恢复攻击再停止的情形）回到 football-live 项目页
    const { website, flags } = siteSnapshot();
    if (!website) return;
    if (!get().initialized) {
      set(sessionFromFlags(flags));
    }
    const url = normalizeAddress(website.domain) ?? website.domain;
    set((state) => ({
      initialized: true,
      role: state.role ?? "zhou",
      addressInput: state.addressInput || url,
      history: state.history.length > 0 ? state.history : [url],
      historyIndex: state.history.length > 0 ? state.historyIndex : 0,
      page: { type: "ddos-stopped", projectId },
      loginError: null,
    }));
  },

  backToProjects: () => {
    set({ page: dashboardPage(get().role) });
  },
}));
