import { create } from "zustand";
import type { Flags } from "../api/types";
import { executeSql, MYSQL_HELP_LINES, MYSQL_WELCOME_BANNER } from "../lib/mysqlEngine";
import {
  mysqlAccessDenied,
  parseShellCommand,
  SHELL_HELP_LINES,
  unknownCommandMessage,
} from "../lib/terminalEngine";
import { useGameStore } from "./gameStore";

/**
 * 终端会话状态（纯前端模拟，不执行真实命令）。
 * 关闭再打开窗口保留会话；注销/重置进度时清空；刷新页面后按 flags.mysqlLoggedIn 恢复。
 */

export type TerminalLineKind = "cmd" | "out" | "err" | "banner";

export interface TerminalLine {
  kind: TerminalLineKind;
  text: string;
}

export type TerminalMode = "shell" | "password" | "mysql";

interface TerminalSessionState {
  initialized: boolean;
  mode: TerminalMode;
  lines: TerminalLine[];
  pendingUser: string | null;
  currentDb: string | null;
  history: string[];
  busy: boolean;

  init: (flags: Flags | undefined) => void;
  reset: () => void;
  submit: (raw: string) => Promise<void>;
}

const initialState = {
  initialized: false,
  mode: "shell" as TerminalMode,
  lines: [] as TerminalLine[],
  pendingUser: null as string | null,
  currentDb: null as string | null,
  history: [] as string[],
  busy: false,
};

function sessionFromFlags(flags: Flags | undefined): Partial<TerminalSessionState> {
  if (flags?.mysqlLoggedIn === true) {
    return {
      initialized: true,
      mode: "mysql",
      lines: [{ kind: "banner", text: MYSQL_WELCOME_BANNER }],
      pendingUser: null,
      currentDb: null,
      history: [],
      busy: false,
    };
  }
  return {
    initialized: true,
    mode: "shell",
    lines: [],
    pendingUser: null,
    currentDb: null,
    history: [],
    busy: false,
  };
}

function pushHistory(history: string[], command: string): string[] {
  const trimmed = command.trim();
  if (!trimmed) return history;
  const next = history.length >= 50 ? history.slice(history.length - 49) : history.slice();
  next.push(trimmed);
  return next;
}

function errorLines(text: string): TerminalLine[] {
  return text.split("\n").map((line) => ({ kind: "err" as const, text: line }));
}

function outLines(lines: string[]): TerminalLine[] {
  return lines.map((line) => ({ kind: "out" as const, text: line }));
}

export const useTerminalSession = create<TerminalSessionState>()((set, get) => ({
  ...initialState,

  init: (flags) => {
    if (get().initialized) return;
    set(sessionFromFlags(flags));
  },

  reset: () => {
    set({ ...initialState, lines: [], history: [] });
  },

  submit: async (raw) => {
    const session = get();
    if (session.busy) return;
    const game = useGameStore.getState();
    const db = game.content?.database ?? null;

    if (session.mode === "shell") {
      const prompt = `C:\\>${raw}`;
      const parsed = parseShellCommand(raw);

      if (parsed.type === "empty") {
        set({ lines: [...session.lines, { kind: "cmd", text: prompt }] });
        return;
      }
      if (parsed.type === "clear") {
        set({ lines: [], history: pushHistory(session.history, raw) });
        return;
      }
      if (parsed.type === "help") {
        set({
          lines: [...session.lines, { kind: "cmd", text: prompt }, ...outLines(SHELL_HELP_LINES)],
          history: pushHistory(session.history, raw),
        });
        return;
      }
      if (parsed.type === "mysql") {
        set({
          lines: [...session.lines, { kind: "cmd", text: prompt }],
          mode: "password",
          pendingUser: parsed.username,
          history: pushHistory(session.history, raw),
        });
        return;
      }
      set({
        lines: [
          ...session.lines,
          { kind: "cmd", text: prompt },
          { kind: "out", text: unknownCommandMessage(parsed.raw) },
        ],
        history: pushHistory(session.history, raw),
      });
      return;
    }

    if (session.mode === "password") {
      const username = session.pendingUser ?? "";
      const password = raw;
      const maskedLine: TerminalLine = {
        kind: "cmd",
        text: `Enter password: ${"*".repeat(password.length)}`,
      };
      const baseLines = [...session.lines, maskedLine];

      if (!username.trim() || !password.trim()) {
        set({
          lines: [...baseLines, { kind: "err", text: mysqlAccessDenied(username) }],
          mode: "shell",
          pendingUser: null,
        });
        return;
      }

      set({ lines: baseLines, busy: true, pendingUser: null });
      const result = await useGameStore.getState().validate("pz-mysql-login", `${username}:${password}`);

      if (result.ok) {
        useGameStore.getState().setFlag("mysqlLoggedIn", true, { immediate: true });
        set({
          busy: false,
          mode: "mysql",
          currentDb: null,
          lines: [...baseLines, { kind: "banner", text: MYSQL_WELCOME_BANNER }],
        });
      } else if (result.error) {
        set({
          busy: false,
          mode: "shell",
          lines: [...baseLines, ...errorLines("无法连接校验服务，请稍后重试。")],
        });
      } else {
        set({
          busy: false,
          mode: "shell",
          lines: [...baseLines, { kind: "err", text: mysqlAccessDenied(username) }],
        });
      }
      return;
    }

    // mysql> 只读查询模式
    const trimmed = raw.trim();
    const lines = [...session.lines];
    if (trimmed) lines.push({ kind: "cmd", text: `mysql> ${raw}` });
    const outcome = executeSql(raw, db, session.currentDb);

    if (outcome.kind === "exit") {
      set({
        mode: "shell",
        currentDb: null,
        lines,
        history: pushHistory(session.history, raw),
      });
      return;
    }
    if (outcome.kind === "help") {
      set({
        lines: [...lines, ...outLines(MYSQL_HELP_LINES)],
        history: pushHistory(session.history, raw),
      });
      return;
    }
    if (outcome.kind === "empty") {
      set({ lines, history: pushHistory(session.history, raw) });
      return;
    }
    const newLineKind = outcome.kind === "error" ? "err" : "out";
    const appended: TerminalLine[] = outcome.output.map((text) => ({ kind: newLineKind, text }));
    set({
      lines: [...lines, ...appended],
      currentDb: outcome.nextDb !== undefined ? outcome.nextDb : session.currentDb,
      history: pushHistory(session.history, raw),
    });
  },
}));
