import { beforeEach, describe, expect, it } from "vitest";
import type { ChapterContent, Email, Flags, PlayerState } from "../api/types";
import { LIN_MAILBOX, ZHOU_MAILBOX } from "../lib/mail";
import { useGameStore } from "./gameStore";
import { useMailSession } from "./mailSession";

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
    id: "zhou-sent",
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
    id: "zhou-draft",
    mailbox: ZHOU_MAILBOX,
    folder: "draft",
    from: `周工 <${ZHOU_MAILBOX}>`,
    to: "k@agency.internal",
    subject: "老林的事，我会查到底",
    body: "真实心声",
    time: "2003-10-27 01:10",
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

    useMailSession.getState().openEmail("zhou-sent");
    expect(useMailSession.getState().selectedEmailId).toBe("zhou-sent");
    useMailSession.getState().logoutMailbox();
    useMailSession.getState().enterLoggedInMailbox("lin");
    expect(useMailSession.getState().mailbox).toBe("lin");
    expect(useMailSession.getState().selectedEmailId).toBeNull();
    expect(currentFlags()).toMatchObject({ mailBoxOpened: true, zhouMailOpened: true });
  });
});
