import { beforeEach, describe, expect, it, vi } from "vitest";
import { putPlayerState, validatePuzzle } from "../api/client";
import type { ChapterContent, PlayerState } from "../api/types";
import { useGameStore } from "./gameStore";
import { useTerminalSession } from "./terminalSession";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return { ...actual, validatePuzzle: vi.fn(), putPlayerState: vi.fn() };
});

const mockedValidatePuzzle = vi.mocked(validatePuzzle);
const realValidate = useGameStore.getState().validate;

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-01",
  title: "测试章节",
  boot: { lines: [] },
  accounts: [],
  files: [],
  puzzles: [],
  database: { name: "demo_db", databases: ["demo_db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
};

function setupStore(): void {
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-01": {
        unlockedAccounts: ["guest"],
        solvedPuzzles: [],
        currentAccountId: null,
        readEmails: [],
        flags: {},
        notes: "",
        stats: { wrongAttempts: 0, hintsUsed: 0 },
      },
    },
  };
  useGameStore.setState({
    content,
    state,
    chapterId: "chapter-01",
    player: null,
    validate: realValidate,
  });
}

function stats(): { wrongAttempts: number; hintsUsed: number } {
  const { state, chapterId } = useGameStore.getState();
  return state?.chapters[chapterId]?.stats ?? { wrongAttempts: 0, hintsUsed: 0 };
}

function lastLine() {
  const lines = useTerminalSession.getState().lines;
  return lines[lines.length - 1];
}

beforeEach(() => {
  mockedValidatePuzzle.mockReset();
  mockedValidatePuzzle.mockResolvedValue({ success: false });
  vi.mocked(putPlayerState).mockReset();
  vi.mocked(putPlayerState).mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
  setupStore();
  useTerminalSession.getState().reset();
  useTerminalSession.getState().init(undefined);
});

describe("terminal session MySQL 登录密码判空与 wrongAttempts", () => {
  it("纯空白密码与空密码一致：提示 Access denied，不发 validate、不计数", async () => {
    await useTerminalSession.getState().submit("mysql -u root -p");
    expect(useTerminalSession.getState().mode).toBe("password");
    await useTerminalSession.getState().submit("   ");
    expect(useTerminalSession.getState().mode).toBe("shell");
    expect(lastLine()?.kind).toBe("err");
    expect(lastLine()?.text).toContain("Access denied");
    expect(mockedValidatePuzzle).not.toHaveBeenCalled();
    expect(stats().wrongAttempts).toBe(0);

    await useTerminalSession.getState().submit("mysql -u root -p");
    await useTerminalSession.getState().submit("");
    expect(useTerminalSession.getState().mode).toBe("shell");
    expect(lastLine()?.text).toContain("Access denied");
    expect(mockedValidatePuzzle).not.toHaveBeenCalled();
    expect(stats().wrongAttempts).toBe(0);
  });

  it("空白用户名提交不计数、不发 validate", async () => {
    useTerminalSession.setState({ mode: "password", pendingUser: "   " });
    await useTerminalSession.getState().submit("some-pass");
    expect(useTerminalSession.getState().mode).toBe("shell");
    expect(lastLine()?.text).toContain("Access denied");
    expect(mockedValidatePuzzle).not.toHaveBeenCalled();
    expect(stats().wrongAttempts).toBe(0);
  });

  it("非空错误密码：走 validate 失败只计 1 次并提示 Access denied", async () => {
    await useTerminalSession.getState().submit("mysql -u root -p");
    await useTerminalSession.getState().submit("wrong-pass");
    expect(useTerminalSession.getState().mode).toBe("shell");
    expect(lastLine()?.text).toContain("Access denied");
    expect(mockedValidatePuzzle).toHaveBeenCalledTimes(1);
    expect(mockedValidatePuzzle).toHaveBeenCalledWith("chapter-01", "pz-mysql-login", "root:wrong-pass");
    expect(stats().wrongAttempts).toBe(1);
  });

  it("正确密码登录成功且不计数", async () => {
    mockedValidatePuzzle.mockResolvedValueOnce({ success: true });
    await useTerminalSession.getState().submit("mysql -u root -p");
    await useTerminalSession.getState().submit("secret-pass");

    const session = useTerminalSession.getState();
    expect(session.mode).toBe("mysql");
    expect(lastLine()?.kind).toBe("banner");
    expect(stats().wrongAttempts).toBe(0);
    const flags = useGameStore.getState().state?.chapters["chapter-01"]?.flags ?? {};
    expect(flags.mysqlLoggedIn).toBe(true);
  });
});
