import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, putPlayerState, sendClueEmail } from "../api/client";
import type { ChapterContent, Email, Flags, PlayerState } from "../api/types";
import {
  CLUE_EMAIL_ERROR_TEXT,
  LIN_MAILBOX,
  REAL_EMAIL_FORMAT_ERROR,
  ZHOU_MAILBOX,
} from "../lib/mail";
import { useGameStore } from "./gameStore";
import { useMailSession } from "./mailSession";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    putPlayerState: vi.fn(),
    sendClueEmail: vi.fn(),
  };
});

const mockedPutState = vi.mocked(putPlayerState);
const mockedSendClueEmail = vi.mocked(sendClueEmail);

const emails: Email[] = [
  {
    id: "lin-sent",
    mailbox: LIN_MAILBOX,
    folder: "sent",
    from: `林工 <${LIN_MAILBOX}>`,
    to: `周工 <${ZHOU_MAILBOX}>`,
    subject: "看球",
    body: "正文",
    time: "2003-02-15 23:12",
    condition: null,
  },
  {
    id: "mail-zhou-to-lead",
    mailbox: ZHOU_MAILBOX,
    folder: "sent",
    from: `周工 <${ZHOU_MAILBOX}>`,
    to: "project-lead@hy-local.internal",
    subject: "老林留下的东西",
    body: "可疑邮件",
    time: "2003-10-26 14:32",
    condition: null,
  },
  {
    id: "mail-zhou-draft",
    mailbox: ZHOU_MAILBOX,
    folder: "draft",
    from: `周工 <${ZHOU_MAILBOX}>`,
    to: "k@agency.internal",
    subject: "老林的事，我会查到底",
    body: "真实心声",
    time: "2003-10-27 01:10",
    condition: null,
  },
  {
    id: "mail-zhou-to-lead-2",
    mailbox: ZHOU_MAILBOX,
    folder: "sent",
    from: `周工 <${ZHOU_MAILBOX}>`,
    to: "project-lead@hy-local.internal",
    subject: "Re: 审计期间注意事项",
    body: "收到，交接文档今天下班前发您。",
    time: "2003-10-22 10:05",
    condition: null,
  },
  {
    id: "mail-zhou-football-reply",
    mailbox: ZHOU_MAILBOX,
    folder: "sent",
    from: `周工 <${ZHOU_MAILBOX}>`,
    to: `林工 <${LIN_MAILBOX}>`,
    subject: "Re: 这bug太难改了，顺便问下看球",
    body: "看球当然去，老地方见。",
    time: "2003-02-16 00:05",
    condition: null,
  },
  {
    id: "mail-zhou-extra-draft",
    mailbox: ZHOU_MAILBOX,
    folder: "draft",
    from: `周工 <${ZHOU_MAILBOX}>`,
    to: "（待定）",
    subject: "补充草稿",
    body: "额外草稿",
    time: "2003-10-25 08:00",
    condition: null,
  },
  {
    id: "mail-zhou-inbox-lin",
    mailbox: ZHOU_MAILBOX,
    folder: "inbox",
    from: `林工 <${LIN_MAILBOX}>`,
    to: `周工 <${ZHOU_MAILBOX}>`,
    subject: "这bug太难改了，顺便问下看球",
    body: "要看球吗",
    time: "2003-02-15 23:12",
    condition: null,
  },
];

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-01",
  title: "测试章节",
  boot: { lines: [] },
  accounts: [],
  files: [],
  puzzles: [],
  database: { name: "demo_db", databases: ["demo_db"], tables: [] },
  emails,
  websites: [],
  hints: [],
};

interface ValidateCall {
  puzzleId: string;
  input: string;
}

function setupStore(flags: Flags, validate: (puzzleId: string, input: string) => Promise<{ ok: boolean; error?: "request" }>) {
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-01": {
        unlockedAccounts: ["guest", "owner"],
        solvedPuzzles: [],
        currentAccountId: "owner",
        readEmails: [],
        flags,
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
    validate,
  });
  useMailSession.getState().reset();
}

function currentFlags(): Flags {
  const { state, chapterId } = useGameStore.getState();
  return state?.chapters[chapterId]?.flags ?? {};
}

function currentStats(): { wrongAttempts: number; hintsUsed: number } {
  const { state, chapterId } = useGameStore.getState();
  return state?.chapters[chapterId]?.stats ?? { wrongAttempts: 0, hintsUsed: 0 };
}

beforeEach(() => {
  mockedPutState.mockReset();
  mockedPutState.mockResolvedValue({ updatedAt: "2003-10-27 00:00" });
  mockedSendClueEmail.mockReset();
  setupStore({}, async () => ({ ok: true }));
});

describe("mail session 登录页与恢复", () => {
  it("初始登录页为空白：不预填地址、不处于任何邮箱", () => {
    useMailSession.getState().init({});
    const s = useMailSession.getState();
    expect(s.mailbox).toBeNull();
    expect(s.accountInput).toBe("");
    expect(s.passwordInput).toBe("");
  });

  it("刷新后按 flags 恢复已登录邮箱（默认林工，其次周工，均无则登录页）", () => {
    const init = useMailSession.getState().init;

    useMailSession.getState().reset();
    init({});
    expect(useMailSession.getState().mailbox).toBeNull();

    useMailSession.getState().reset();
    init({ mailBoxOpened: true });
    expect(useMailSession.getState().mailbox).toBe("lin");

    useMailSession.getState().reset();
    init({ zhouMailOpened: true });
    expect(useMailSession.getState().mailbox).toBe("zhou");

    useMailSession.getState().reset();
    init({ mailBoxOpened: true, zhouMailOpened: true });
    expect(useMailSession.getState().mailbox).toBe("lin");
    expect(useMailSession.getState().accountInput).toBe("");
  });
});

describe("mail session 登录校验", () => {
  it("地址不匹配时不调用 validate，统一返回 wrong（不区分账号不存在）", async () => {
    const calls: ValidateCall[] = [];
    setupStore({}, async (puzzleId, input) => {
      calls.push({ puzzleId, input });
      return { ok: true };
    });
    useMailSession.getState().init({});
    useMailSession.getState().setAccountInput("nobody@dev-local.internal");
    useMailSession.getState().setPasswordInput("whatever");
    await useMailSession.getState().submitLogin();
    expect(calls).toEqual([]);
    expect(useMailSession.getState().loginError).toBe("wrong");
    expect(useMailSession.getState().mailbox).toBeNull();
    expect(currentFlags()).toEqual({});
    // 非空地址 + 非空密码但地址不匹配：计入一次错误尝试（8C.1）
    expect(currentStats()).toEqual({ wrongAttempts: 1, hintsUsed: 0 });
  });

  it("空地址、空密码或纯空白提交不增加 wrongAttempts", async () => {
    setupStore({}, async () => ({ ok: true }));
    useMailSession.getState().init({});

    useMailSession.getState().setAccountInput("");
    useMailSession.getState().setPasswordInput("some-pass");
    await useMailSession.getState().submitLogin();
    expect(useMailSession.getState().loginError).toBe("wrong");
    expect(currentStats().wrongAttempts).toBe(0);

    useMailSession.getState().setAccountInput("nobody@dev-local.internal");
    useMailSession.getState().setPasswordInput("");
    await useMailSession.getState().submitLogin();
    expect(currentStats().wrongAttempts).toBe(0);

    useMailSession.getState().setAccountInput("   ");
    useMailSession.getState().setPasswordInput("   ");
    await useMailSession.getState().submitLogin();
    expect(currentStats().wrongAttempts).toBe(0);

    // 地址匹配但密码为空：不计数、不调用 validate
    useMailSession.getState().setAccountInput(LIN_MAILBOX);
    useMailSession.getState().setPasswordInput("  ");
    await useMailSession.getState().submitLogin();
    expect(currentStats().wrongAttempts).toBe(0);
  });

  it("地址匹配但密码错误：只由 validate 统一计数，mail session 不重复计数", async () => {
    setupStore({}, async () => ({ ok: false }));
    useMailSession.getState().init({});
    useMailSession.getState().setAccountInput(LIN_MAILBOX);
    useMailSession.getState().setPasswordInput("wrong-pass");
    await useMailSession.getState().submitLogin();
    expect(useMailSession.getState().loginError).toBe("wrong");
    // 该用例的 validate 被替换为桩函数，不经过 gameStore 计数逻辑，因此此处为 0，证明 mail session 未重复计数
    expect(currentStats().wrongAttempts).toBe(0);
  });

  it("林工邮箱：以密码调用 pz-mail-login，成功后写 mailBoxOpened 并清空表单", async () => {
    const calls: ValidateCall[] = [];
    setupStore({}, async (puzzleId, input) => {
      calls.push({ puzzleId, input });
      return { ok: puzzleId === "pz-mail-login" && input === "lin-pass" };
    });
    useMailSession.getState().init({});
    useMailSession.getState().setAccountInput(`  ${LIN_MAILBOX.toUpperCase()}  `);
    useMailSession.getState().setPasswordInput("lin-pass");
    await useMailSession.getState().submitLogin();
    expect(calls).toEqual([{ puzzleId: "pz-mail-login", input: "lin-pass" }]);
    expect(useMailSession.getState().loginError).toBeNull();
    expect(useMailSession.getState().mailbox).toBe("lin");
    expect(useMailSession.getState().accountInput).toBe("");
    expect(useMailSession.getState().passwordInput).toBe("");
    expect(currentFlags().mailBoxOpened).toBe(true);
  });

  it("周工邮箱：以密码调用 pz-zhou-mail-login，密码错误统一 wrong 且不写 flag", async () => {
    setupStore({}, async (puzzleId, input) => ({ ok: puzzleId === "pz-zhou-mail-login" && input === "right" }));
    useMailSession.getState().init({});
    useMailSession.getState().setAccountInput(ZHOU_MAILBOX);
    useMailSession.getState().setPasswordInput("wrong");
    await useMailSession.getState().submitLogin();
    expect(useMailSession.getState().loginError).toBe("wrong");
    expect(useMailSession.getState().mailbox).toBeNull();
    expect(currentFlags().zhouMailOpened).toBeUndefined();

    useMailSession.getState().setPasswordInput("right");
    await useMailSession.getState().submitLogin();
    expect(useMailSession.getState().mailbox).toBe("zhou");
    expect(currentFlags().zhouMailOpened).toBe(true);
  });

  it("网络/请求失败显示 network，不写 flag", async () => {
    setupStore({}, async () => ({ ok: false, error: "request" }));
    useMailSession.getState().init({});
    useMailSession.getState().setAccountInput(LIN_MAILBOX);
    useMailSession.getState().setPasswordInput("lin-pass");
    await useMailSession.getState().submitLogin();
    expect(useMailSession.getState().loginError).toBe("network");
    expect(useMailSession.getState().mailbox).toBeNull();
    expect(currentFlags().mailBoxOpened).toBeUndefined();
  });
});

describe("mail session 切换与退出", () => {
  it("仅林工邮箱已登录时，切换邮箱回到登录页并要求重新输入；登录周工后两邮箱可自由切换", async () => {
    setupStore({ mailBoxOpened: true }, async (puzzleId, input) => ({
      ok: puzzleId === "pz-zhou-mail-login" && input === "zhou-pass",
    }));
    useMailSession.getState().init(currentFlags());
    expect(useMailSession.getState().mailbox).toBe("lin");

    useMailSession.getState().switchMailbox();
    expect(useMailSession.getState().mailbox).toBeNull();
    expect(useMailSession.getState().accountInput).toBe("");
    expect(useMailSession.getState().passwordInput).toBe("");

    useMailSession.getState().setAccountInput(ZHOU_MAILBOX);
    useMailSession.getState().setPasswordInput("zhou-pass");
    await useMailSession.getState().submitLogin();
    expect(useMailSession.getState().mailbox).toBe("zhou");
    expect(currentFlags()).toMatchObject({ mailBoxOpened: true, zhouMailOpened: true });

    useMailSession.getState().switchMailbox();
    expect(useMailSession.getState().mailbox).toBe("lin");
    useMailSession.getState().switchMailbox();
    expect(useMailSession.getState().mailbox).toBe("zhou");
    useMailSession.getState().switchMailbox();
    expect(useMailSession.getState().mailbox).toBe("lin");
  });

  it("退出当前邮箱仅回到登录页，保留已登录记录；reset 才清空", async () => {
    setupStore({ mailBoxOpened: true, zhouMailOpened: true }, async () => ({ ok: true }));
    useMailSession.getState().init(currentFlags());
    useMailSession.getState().logoutMailbox();
    expect(useMailSession.getState().mailbox).toBeNull();
    expect(useMailSession.getState().accountInput).toBe("");
    expect(currentFlags()).toMatchObject({ mailBoxOpened: true, zhouMailOpened: true });

    // 记录保留：重新登录任一邮箱后，仍可自由切换回另一邮箱
    useMailSession.getState().setAccountInput(LIN_MAILBOX);
    useMailSession.getState().setPasswordInput("lin-pass");
    await useMailSession.getState().submitLogin();
    expect(currentFlags()).toMatchObject({ mailBoxOpened: true, zhouMailOpened: true });
    useMailSession.getState().switchMailbox();
    expect(useMailSession.getState().mailbox).toBe("zhou");
  });
});

describe("mail session 登录页已登录邮箱快捷入口", () => {
  it("仅已登录过的邮箱可免密直接进入，未登录过的邮箱点击无效", () => {
    setupStore({ mailBoxOpened: true }, async () => ({ ok: true }));
    useMailSession.getState().init(currentFlags());
    useMailSession.getState().logoutMailbox();
    expect(useMailSession.getState().mailbox).toBeNull();

    // 周工邮箱尚未登录过：快捷进入应被忽略
    useMailSession.getState().enterLoggedInMailbox("zhou");
    expect(useMailSession.getState().mailbox).toBeNull();

    // 林工邮箱已登录过：无需密码直接进入
    useMailSession.getState().enterLoggedInMailbox("lin");
    expect(useMailSession.getState().mailbox).toBe("lin");
    expect(useMailSession.getState().accountInput).toBe("");
    expect(useMailSession.getState().passwordInput).toBe("");
    expect(currentFlags()).toMatchObject({ mailBoxOpened: true });
  });

  it("两个邮箱都登录后，退出回登录页可分别快捷进入，且重置阅读状态", async () => {
    setupStore({ mailBoxOpened: true, zhouMailOpened: true }, async () => ({ ok: true }));
    useMailSession.getState().init(currentFlags());
    useMailSession.getState().logoutMailbox();
    useMailSession.getState().enterLoggedInMailbox("zhou");
    expect(useMailSession.getState().mailbox).toBe("zhou");
    expect(useMailSession.getState().folder).toBe("inbox");
    expect(useMailSession.getState().selectedEmailId).toBeNull();

    useMailSession.getState().openEmail("mail-zhou-to-lead");
    expect(useMailSession.getState().selectedEmailId).toBe("mail-zhou-to-lead");
    useMailSession.getState().logoutMailbox();
    useMailSession.getState().enterLoggedInMailbox("lin");
    expect(useMailSession.getState().mailbox).toBe("lin");
    expect(useMailSession.getState().selectedEmailId).toBeNull();
    expect(currentFlags()).toMatchObject({ mailBoxOpened: true, zhouMailOpened: true });
  });
});

describe("mail session 周工关键邮件触发 keyInfoFound", () => {
  function setupZhouStore(flags: Flags = { zhouMailOpened: true }) {
    setupStore(flags, async () => ({ ok: true }));
    useMailSession.getState().init(currentFlags());
  }

  it("只读两封指定关键邮件（额外 sent/draft/inbox 邮件均未读）即触发 keyInfoFound", () => {
    setupZhouStore();
    expect(useMailSession.getState().mailbox).toBe("zhou");
    useMailSession.getState().openEmail("mail-zhou-to-lead");
    expect(currentFlags().keyInfoFound).toBeUndefined();
    useMailSession.getState().openEmail("mail-zhou-draft");
    expect(currentFlags().keyInfoFound).toBe(true);
  });

  it("只读额外 sent/draft/inbox 邮件不触发 keyInfoFound", () => {
    setupZhouStore();
    useMailSession.getState().openEmail("mail-zhou-to-lead-2");
    useMailSession.getState().openEmail("mail-zhou-football-reply");
    useMailSession.getState().openEmail("mail-zhou-extra-draft");
    useMailSession.getState().openEmail("mail-zhou-inbox-lin");
    expect(currentFlags().keyInfoFound).toBeUndefined();
  });

  it("只读两封关键邮件之一不触发 keyInfoFound", () => {
    setupZhouStore();
    useMailSession.getState().openEmail("mail-zhou-to-lead");
    expect(currentFlags().keyInfoFound).toBeUndefined();
    setupZhouStore();
    useMailSession.getState().openEmail("mail-zhou-draft");
    expect(currentFlags().keyInfoFound).toBeUndefined();
  });

  it("先读完额外邮件，再读完两封关键邮件仍会触发 keyInfoFound", () => {
    setupZhouStore();
    useMailSession.getState().openEmail("mail-zhou-football-reply");
    useMailSession.getState().openEmail("mail-zhou-to-lead");
    expect(currentFlags().keyInfoFound).toBeUndefined();
    useMailSession.getState().openEmail("mail-zhou-draft");
    expect(currentFlags().keyInfoFound).toBe(true);
  });
});

describe("mail session 现实邮箱发信（clue-email）", () => {
  const playerEmail = "secret.player@example.com";
  const storageWrites: string[] = [];
  const fakeLocalStorage = {
    getItem: (): string | null => null,
    setItem: (key: string, value: string): void => {
      storageWrites.push(`${key}=${String(value)}`);
    },
    removeItem: (): void => {},
    clear: (): void => {},
  };
  const fakeWindow = { localStorage: fakeLocalStorage, sessionStorage: fakeLocalStorage };
  const originalWindow = (globalThis as unknown as { window?: unknown }).window;

  function installPrivacyProbes() {
    storageWrites.length = 0;
    (globalThis as unknown as { window?: unknown }).window = fakeWindow;
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    return () => {
      const consoleCalls = [
        ...logSpy.mock.calls,
        ...warnSpy.mock.calls,
        ...errorSpy.mock.calls,
        ...infoSpy.mock.calls,
      ];
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errorSpy.mockRestore();
      infoSpy.mockRestore();
      return consoleCalls.flat().map((item) => String(item));
    };
  }

  afterAll(() => {
    if (originalWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window?: unknown }).window = originalWindow;
    }
  });

  function setupRealEmailStore(flags: Flags = { keyInfoFound: true }) {
    setupStore(flags, async () => ({ ok: true }));
    useGameStore.setState({ player: { playerId: "player-1", token: "token-1" } });
    useMailSession.getState().init(currentFlags());
  }

  it("前端格式校验失败：不发请求、不写 flag、不计入错误次数", async () => {
    setupRealEmailStore();
    const readConsole = installPrivacyProbes();
    try {
      const ok = await useMailSession.getState().submitRealEmail("not-an-email");
      expect(ok).toBe(false);
      expect(mockedSendClueEmail).not.toHaveBeenCalled();
      expect(useMailSession.getState().realEmailError).toBe(REAL_EMAIL_FORMAT_ERROR);
      expect(useMailSession.getState().realEmailSentTo).toBeNull();
      expect(currentFlags().mailFormFilled).toBeUndefined();
      expect(currentStats().wrongAttempts).toBe(0);

      const ok2 = await useMailSession.getState().submitRealEmail("   ");
      expect(ok2).toBe(false);
      expect(mockedSendClueEmail).not.toHaveBeenCalled();
      expect(currentStats().wrongAttempts).toBe(0);
    } finally {
      readConsole();
    }
  });

  it("发送成功：仅调用一次 clue-email（body 仅 email），写 mailFormFilled，邮箱不落盘/不进存档/不进 console", async () => {
    setupRealEmailStore();
    mockedSendClueEmail.mockResolvedValue({ sent: true });
    const readConsole = installPrivacyProbes();
    const ok = await useMailSession.getState().submitRealEmail(`  ${playerEmail}  `);
    expect(ok).toBe(true);
    expect(mockedSendClueEmail).toHaveBeenCalledTimes(1);
    expect(mockedSendClueEmail).toHaveBeenCalledWith("player-1", "token-1", playerEmail, "chapter-01");
    expect(currentFlags().mailFormFilled).toBe(true);
    expect(useMailSession.getState().realEmailSentTo).toBe(playerEmail);
    expect(useMailSession.getState().realEmailError).toBeNull();
    expect(useMailSession.getState().realEmailStatus).toBe("idle");
    expect(currentStats().wrongAttempts).toBe(0);

    // 隐私：邮箱仅存在于请求 body 与内存弹窗状态
    const consoleCalls = readConsole();
    expect(storageWrites.some((item) => item.includes(playerEmail))).toBe(false);
    expect(consoleCalls.some((item) => item.includes(playerEmail))).toBe(false);
    expect(JSON.stringify(useGameStore.getState().state)).not.toContain(playerEmail);
    expect(JSON.stringify(mockedPutState.mock.calls)).not.toContain(playerEmail);
  });

  it("发送中禁用重复提交：并发调用只发出一次请求", async () => {
    setupRealEmailStore();
    let resolveSend: (value: { sent: boolean }) => void = () => undefined;
    mockedSendClueEmail.mockImplementation(
      () =>
        new Promise<{ sent: boolean }>((resolve) => {
          resolveSend = resolve;
        }),
    );
    const first = useMailSession.getState().submitRealEmail(playerEmail);
    expect(useMailSession.getState().realEmailStatus).toBe("sending");
    const second = await useMailSession.getState().submitRealEmail(playerEmail);
    expect(second).toBe(false);
    expect(mockedSendClueEmail).toHaveBeenCalledTimes(1);
    expect(currentFlags().mailFormFilled).toBeUndefined();

    resolveSend({ sent: true });
    await expect(first).resolves.toBe(true);
    expect(currentFlags().mailFormFilled).toBe(true);
    expect(useMailSession.getState().realEmailStatus).toBe("idle");
  });

  it.each([
    ["INVALID_EMAIL", 400, CLUE_EMAIL_ERROR_TEXT.INVALID_EMAIL],
    ["KEY_INFO_NOT_FOUND", 403, CLUE_EMAIL_ERROR_TEXT.KEY_INFO_NOT_FOUND],
    ["CLUE_ALREADY_SENT", 409, CLUE_EMAIL_ERROR_TEXT.CLUE_ALREADY_SENT],
    ["MAIL_NOT_CONFIGURED", 503, CLUE_EMAIL_ERROR_TEXT.MAIL_NOT_CONFIGURED],
    ["MAIL_SEND_FAILED", 502, CLUE_EMAIL_ERROR_TEXT.MAIL_SEND_FAILED],
  ])("失败 %s：提示对应文案、不写 flag、不计数、不泄露邮箱，可重试成功", async (code, status, expected) => {
    setupRealEmailStore();
    mockedSendClueEmail.mockRejectedValueOnce(
      new ApiError(`server error for ${playerEmail}`, status, code),
    );
    const readConsole = installPrivacyProbes();
    const ok = await useMailSession.getState().submitRealEmail(playerEmail);
    const consoleCalls = readConsole();
    expect(ok).toBe(false);
    expect(useMailSession.getState().realEmailError).toBe(expected);
    expect(useMailSession.getState().realEmailError).not.toContain(playerEmail);
    expect(useMailSession.getState().realEmailStatus).toBe("idle");
    expect(useMailSession.getState().realEmailSentTo).toBeNull();
    expect(currentFlags().mailFormFilled).toBeUndefined();
    expect(currentStats().wrongAttempts).toBe(0);
    expect(storageWrites.some((item) => item.includes(playerEmail))).toBe(false);
    expect(consoleCalls.some((item) => item.includes(playerEmail))).toBe(false);
    expect(JSON.stringify(useGameStore.getState().state)).not.toContain(playerEmail);

    // 保留输入可重试：再次提交成功
    mockedSendClueEmail.mockResolvedValueOnce({ sent: true });
    const retryOk = await useMailSession.getState().submitRealEmail(playerEmail);
    expect(retryOk).toBe(true);
    expect(currentFlags().mailFormFilled).toBe(true);
    expect(useMailSession.getState().realEmailError).toBeNull();
    expect(useMailSession.getState().realEmailSentTo).toBe(playerEmail);
  });

  it("429 限流（RATE_LIMITED）：提示“请求过于频繁，请稍后再试”，不写 flag、不计数、可重试", async () => {
    setupRealEmailStore();
    mockedSendClueEmail.mockRejectedValueOnce(
      new ApiError("请求过于频繁，请稍后再试", 429, "RATE_LIMITED"),
    );
    const ok = await useMailSession.getState().submitRealEmail(playerEmail);
    expect(ok).toBe(false);
    expect(useMailSession.getState().realEmailError).toBe(CLUE_EMAIL_ERROR_TEXT.RATE_LIMITED);
    expect(useMailSession.getState().realEmailStatus).toBe("idle");
    expect(currentFlags().mailFormFilled).toBeUndefined();
    expect(currentFlags().clueEmailSent).toBeUndefined();
    expect(currentStats().wrongAttempts).toBe(0);

    // 未带 code 的 429 回退（HTTP_429 / status 429）同样映射限流文案
    mockedSendClueEmail.mockRejectedValueOnce(new ApiError("too many", 429, "HTTP_429"));
    await useMailSession.getState().submitRealEmail(playerEmail);
    expect(useMailSession.getState().realEmailError).toBe(CLUE_EMAIL_ERROR_TEXT.RATE_LIMITED);

    // 保留输入可重试成功
    mockedSendClueEmail.mockResolvedValueOnce({ sent: true });
    const retryOk = await useMailSession.getState().submitRealEmail(playerEmail);
    expect(retryOk).toBe(true);
    expect(useMailSession.getState().realEmailError).toBeNull();
  });

  it("网络错误（非 ApiError / NETWORK_ERROR）统一提示稍后重试，不写 flag", async () => {
    setupRealEmailStore();
    mockedSendClueEmail.mockRejectedValueOnce(new ApiError("网络不可用", 0, "NETWORK_ERROR"));
    const ok = await useMailSession.getState().submitRealEmail(playerEmail);
    expect(ok).toBe(false);
    expect(useMailSession.getState().realEmailError).toBe(CLUE_EMAIL_ERROR_TEXT.MAIL_SEND_FAILED);
    expect(currentFlags().mailFormFilled).toBeUndefined();
    expect(currentStats().wrongAttempts).toBe(0);

    mockedSendClueEmail.mockRejectedValueOnce(new Error(`boom ${playerEmail}`));
    const readConsole = installPrivacyProbes();
    const ok2 = await useMailSession.getState().submitRealEmail(playerEmail);
    const consoleCalls = readConsole();
    expect(ok2).toBe(false);
    expect(useMailSession.getState().realEmailError).toBe(CLUE_EMAIL_ERROR_TEXT.MAIL_SEND_FAILED);
    expect(consoleCalls.some((item) => item.includes(playerEmail))).toBe(false);
  });

  it("刷新后 mailFormFilled 为 true：恢复为已完成态且不再自动发送", () => {
    setupRealEmailStore({ keyInfoFound: true, mailFormFilled: true });
    expect(mockedSendClueEmail).not.toHaveBeenCalled();
    expect(currentFlags().mailFormFilled).toBe(true);
    expect(useMailSession.getState().realEmailSentTo).toBeNull();
  });

  it("输入变化/关闭弹窗可清空错误与内存中的邮箱", async () => {
    setupRealEmailStore();
    mockedSendClueEmail.mockResolvedValueOnce({ sent: true });
    await useMailSession.getState().submitRealEmail(playerEmail);
    expect(useMailSession.getState().realEmailSentTo).toBe(playerEmail);
    useMailSession.getState().dismissRealEmailModal();
    expect(useMailSession.getState().realEmailSentTo).toBeNull();

    mockedSendClueEmail.mockRejectedValueOnce(new ApiError("x", 503, "MAIL_NOT_CONFIGURED"));
    await useMailSession.getState().submitRealEmail(playerEmail);
    expect(useMailSession.getState().realEmailError).not.toBeNull();
    useMailSession.getState().clearRealEmailError();
    expect(useMailSession.getState().realEmailError).toBeNull();
  });
});

describe("M3：线索邮件触发章节通关 flag（clueEmailSent）", () => {
  function setupRealEmailStore(flags: Flags = { keyInfoFound: true }) {
    setupStore(flags, async () => ({ ok: true }));
    useGameStore.setState({ player: { playerId: "player-1", token: "token-1" } });
    useMailSession.getState().init(currentFlags());
  }

  it("发送成功（200 sent:true）：写 mailFormFilled 与 clueEmailSent=true 并立即保存到存档", async () => {
    setupRealEmailStore();
    mockedSendClueEmail.mockResolvedValueOnce({ sent: true });

    const ok = await useMailSession.getState().submitRealEmail("demo@example.com");

    expect(ok).toBe(true);
    expect(currentFlags().mailFormFilled).toBe(true);
    expect(currentFlags().clueEmailSent).toBe(true);
    expect(mockedPutState).toHaveBeenCalled();
    const payload = mockedPutState.mock.calls[mockedPutState.mock.calls.length - 1]![2];
    expect(payload.chapters["chapter-01"]?.flags.clueEmailSent).toBe(true);
    expect(payload.chapters["chapter-01"]?.flags.mailFormFilled).toBe(true);
  });

  it("409 CLUE_ALREADY_SENT：视为已通关写 clueEmailSent=true 并立即保存，不写 mailFormFilled、保留原错误提示", async () => {
    setupRealEmailStore();
    mockedSendClueEmail.mockRejectedValueOnce(new ApiError("已发送过", 409, "CLUE_ALREADY_SENT"));

    const ok = await useMailSession.getState().submitRealEmail("demo@example.com");

    expect(ok).toBe(false);
    expect(useMailSession.getState().realEmailError).toBe(CLUE_EMAIL_ERROR_TEXT.CLUE_ALREADY_SENT);
    expect(currentFlags().clueEmailSent).toBe(true);
    expect(currentFlags().mailFormFilled).toBeUndefined();
    expect(mockedPutState).toHaveBeenCalled();
    const payload = mockedPutState.mock.calls[mockedPutState.mock.calls.length - 1]![2];
    expect(payload.chapters["chapter-01"]?.flags.clueEmailSent).toBe(true);
  });

  it("第二章同样适用：clueEmailSent 只写入当前章节（chapter-02），不污染 chapter-01", async () => {
    setupRealEmailStore({ keyInfoFound: true });
    const state = useGameStore.getState().state!;
    const nextState: PlayerState = {
      ...state,
      currentChapterId: "chapter-02",
      chapters: {
        ...state.chapters,
        "chapter-02": {
          unlockedAccounts: [],
          solvedPuzzles: [],
          currentAccountId: null,
          readEmails: [],
          flags: { keyInfoFound: true },
          notes: "",
          stats: { wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 },
        },
      },
    };
    useGameStore.setState({ state: nextState, chapterId: "chapter-02" });
    useMailSession.getState().reset();
    useMailSession.getState().init({ keyInfoFound: true });
    mockedSendClueEmail.mockResolvedValueOnce({ sent: true });

    const ok = await useMailSession.getState().submitRealEmail("demo@example.com");

    expect(ok).toBe(true);
    expect(mockedSendClueEmail).toHaveBeenCalledWith("player-1", "token-1", "demo@example.com", "chapter-02");
    const after = useGameStore.getState().state!;
    expect(after.chapters["chapter-02"]?.flags.clueEmailSent).toBe(true);
    expect(after.chapters["chapter-02"]?.flags.mailFormFilled).toBe(true);
    expect(after.chapters["chapter-01"]?.flags.clueEmailSent).toBeUndefined();
  });

  it("其它错误（如 KEY_INFO_NOT_FOUND）不写 clueEmailSent", async () => {
    setupRealEmailStore({ keyInfoFound: false });
    mockedSendClueEmail.mockRejectedValueOnce(new ApiError("no key info", 403, "KEY_INFO_NOT_FOUND"));
    const ok = await useMailSession.getState().submitRealEmail("demo@example.com");
    expect(ok).toBe(false);
    expect(currentFlags().clueEmailSent).toBeUndefined();
    expect(currentFlags().mailFormFilled).toBeUndefined();
  });
});
