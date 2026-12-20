import { describe, expect, it } from "vitest";
import type { ChapterState, Hint } from "../api/types";
import { chooseNextHint, getActiveHints, hintLevelForProgress } from "./hints";
import {
  buildLlmContext,
  buildStageGuidance,
  deriveStage,
  toAgentProgress,
} from "./progress";
import type { AgentProgress } from "./types";

const ANSWER_PLAINTEXTS = [
  ["0713", "hello", "-world"].join(""),
  ["0713", "hello", " world"].join(""),
  ["02", "15"].join(""),
  ["root", ":admin"].join(""),
  ["sys_", "2003lin"].join(""),
  ["贝克街", "221b"].join(""),
  ["admin", ":hy_", "admin"].join(""),
  ["old", "traff", "ord"].join(""),
  ["matchday", "99"].join(""),
];

const REVEAL_WORDS = /周工|周一|卧底|国安|间谍|特工/;
const SENSITIVE_ANSWER = ["0713", "hello", "-world"].join("");

function makeProgress(patch: Partial<AgentProgress> = {}): AgentProgress {
  return {
    chapterId: "chapter-01",
    currentAccountId: "guest",
    unlockedAccounts: ["guest"],
    solvedPuzzles: [],
    readEmails: [],
    flags: {},
    hintLevels: {},
    wrongAttempts: 0,
    hintsUsed: 0,
    ...patch,
  };
}

const HINTS: Hint[] = [
  { id: "hint-owner-password", title: "林工的主账户密码", steps: ["一", "二", "三"] },
  { id: "hint-encrypted-memo", title: "加密备忘录", steps: ["一", "二", "三"] },
  { id: "hint-mysql-login", title: "本机 MySQL", steps: ["一", "二", "三"] },
  { id: "hint-mail-login", title: "林工的邮箱", steps: ["一", "二", "三"] },
  { id: "hint-mail-send", title: "神秘发件人的问题", steps: ["一", "二", "三"] },
  { id: "hint-site-login", title: "CodeHub 登录", steps: ["一", "二", "三"] },
  { id: "hint-capture", title: "capture.txt", steps: ["一", "二", "三"] },
  { id: "hint-zhou-mail", title: "周工的邮箱", steps: ["一", "二", "三"] },
  { id: "hint-ddos", title: "停止 DDoS 攻击", steps: ["一", "二", "三"] },
];

/** 按主线顺序构造“到达某阶段”的进度。 */
function progressAtStage(stage: string): AgentProgress {
  const flags: Record<string, unknown> = {};
  const two = (a: string, b: string) => {
    flags[a] = true;
    flags[b] = true;
  };
  switch (stage) {
    case "guest-start":
      break;
    case "owner-explore":
      flags.ownerUnlocked = true;
      break;
    case "memo-reply":
      flags.ownerUnlocked = true;
      two("mysqlLoggedIn", "mailBoxOpened");
      break;
    case "site-login":
      flags.ownerUnlocked = true;
      two("mysqlLoggedIn", "mailBoxOpened");
      two("encryptedMemoUnlocked", "mailReplySent");
      break;
    case "ddos":
      flags.ownerUnlocked = true;
      two("mysqlLoggedIn", "mailBoxOpened");
      two("encryptedMemoUnlocked", "mailReplySent");
      two("siteAdminLoggedIn", "siteZhouLoggedIn");
      break;
    case "capture":
      flags.ownerUnlocked = true;
      two("mysqlLoggedIn", "mailBoxOpened");
      two("encryptedMemoUnlocked", "mailReplySent");
      two("siteAdminLoggedIn", "siteZhouLoggedIn");
      flags.ddosTriggered = true;
      flags.ddosStopped = true;
      break;
    case "second-mail":
      flags.ownerUnlocked = true;
      two("mysqlLoggedIn", "mailBoxOpened");
      two("encryptedMemoUnlocked", "mailReplySent");
      two("siteAdminLoggedIn", "siteZhouLoggedIn");
      flags.ddosTriggered = true;
      flags.ddosStopped = true;
      flags.packetCaptured = true;
      break;
    case "key-info":
      flags.ownerUnlocked = true;
      two("mysqlLoggedIn", "mailBoxOpened");
      two("encryptedMemoUnlocked", "mailReplySent");
      two("siteAdminLoggedIn", "siteZhouLoggedIn");
      flags.ddosTriggered = true;
      flags.ddosStopped = true;
      flags.packetCaptured = true;
      flags.zhouMailOpened = true;
      break;
    case "mail-form":
      flags.ownerUnlocked = true;
      two("mysqlLoggedIn", "mailBoxOpened");
      two("encryptedMemoUnlocked", "mailReplySent");
      two("siteAdminLoggedIn", "siteZhouLoggedIn");
      flags.ddosTriggered = true;
      flags.ddosStopped = true;
      flags.packetCaptured = true;
      flags.zhouMailOpened = true;
      flags.keyInfoFound = true;
      break;
    case "complete":
      flags.ownerUnlocked = true;
      two("mysqlLoggedIn", "mailBoxOpened");
      two("encryptedMemoUnlocked", "mailReplySent");
      two("siteAdminLoggedIn", "siteZhouLoggedIn");
      flags.ddosTriggered = true;
      flags.ddosStopped = true;
      flags.packetCaptured = true;
      flags.zhouMailOpened = true;
      flags.keyInfoFound = true;
      flags.mailFormFilled = true;
      break;
    default:
      break;
  }
  return makeProgress({ flags, hintLevels: {} });
}

describe("toAgentProgress（只读进度快照）", () => {
  it("只拷贝白名单字段，不包含 notes；清理非法 hintLevels", () => {
    const chapter: ChapterState = {
      unlockedAccounts: ["guest", "owner"],
      solvedPuzzles: ["pz-owner-password"],
      currentAccountId: "owner",
      readEmails: ["mail-1"],
      flags: { ownerUnlocked: true, hintLevels: { h1: 2, bad: "x", neg: -1, frac: 1.9 } },
      notes: "玩家私人记事本：绝不能外传",
      stats: { wrongAttempts: 3, hintsUsed: 1 },
    };
    const progress = toAgentProgress("chapter-01", chapter);
    expect("notes" in progress).toBe(false);
    expect(JSON.stringify(progress)).not.toContain("玩家私人记事本");
    expect(progress.hintLevels).toEqual({ h1: 2, frac: 1 });
    expect(progress.solvedPuzzles).toEqual(["pz-owner-password"]);
    expect(progress.readEmails).toEqual(["mail-1"]);
    expect(progress.wrongAttempts).toBe(3);
    expect(progress.hintsUsed).toBe(1);
    expect(progress.currentAccountId).toBe("owner");
  });

  it("null 章节状态返回安全默认值", () => {
    const progress = toAgentProgress("chapter-01", null);
    expect(progress.flags).toEqual({});
    expect(progress.hintLevels).toEqual({});
    expect(progress.solvedPuzzles).toEqual([]);
    expect(progress.wrongAttempts).toBe(0);
    expect(progress.hintsUsed).toBe(0);
  });
});

describe("阶段推导 deriveStage", () => {
  it("按主线顺序推导 10 个阶段", () => {
    const cases: Array<[string, string]> = [
      ["guest-start", "guest-start"],
      ["owner-explore", "owner-explore"],
      ["memo-reply", "memo-reply"],
      ["site-login", "site-login"],
      ["ddos", "ddos"],
      ["capture", "capture"],
      ["second-mail", "second-mail"],
      ["key-info", "key-info"],
      ["mail-form", "mail-form"],
      ["complete", "complete"],
    ];
    for (const [stage, expected] of cases) {
      expect(deriveStage(progressAtStage(stage)), stage).toBe(expected);
    }
  });

  it("并行支线（MySQL / 邮箱）任一未完成时都停留在 owner-explore", () => {
    const onlyMysql = makeProgress({ flags: { ownerUnlocked: true, mysqlLoggedIn: true } });
    expect(deriveStage(onlyMysql)).toBe("owner-explore");
    const onlyMail = makeProgress({ flags: { ownerUnlocked: true, mailBoxOpened: true } });
    expect(deriveStage(onlyMail)).toBe("owner-explore");
    const both = makeProgress({ flags: { ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true } });
    expect(deriveStage(both)).toBe("memo-reply");
  });

  it("已解谜题列表与 flag 等价（solvedPuzzles 兜底）", () => {
    expect(deriveStage(makeProgress({ solvedPuzzles: ["pz-owner-password"] }))).toBe("owner-explore");
    const p = makeProgress({
      flags: { ownerUnlocked: true, encryptedMemoUnlocked: true, mailReplySent: true },
      solvedPuzzles: ["pz-mysql-login", "pz-mail-login"],
    });
    expect(deriveStage(p)).toBe("site-login");
    const stopped = makeProgress({
      flags: {
        ownerUnlocked: true,
        mysqlLoggedIn: true,
        mailBoxOpened: true,
        encryptedMemoUnlocked: true,
        mailReplySent: true,
        siteAdminLoggedIn: true,
        siteZhouLoggedIn: true,
        ddosTriggered: true,
      },
      solvedPuzzles: ["pz-ddos-stop"],
    });
    expect(deriveStage(stopped)).toBe("capture");
  });
});

describe("阶段指引 buildStageGuidance", () => {
  const stages = [
    "guest-start",
    "owner-explore",
    "memo-reply",
    "site-login",
    "ddos",
    "capture",
    "second-mail",
    "key-info",
    "mail-form",
    "complete",
  ];

  it("每个阶段都给出非空指引，且不含揭底词与答案明文", () => {
    for (const stage of stages) {
      const text = buildStageGuidance(progressAtStage(stage));
      expect(text.trim().length, stage).toBeGreaterThan(0);
      expect(text, stage).not.toMatch(REVEAL_WORDS);
      const lower = text.toLowerCase();
      for (const secret of ANSWER_PLAINTEXTS) {
        expect(lower, `${stage} 不应包含 ${secret}`).not.toContain(secret);
      }
    }
  });

  it("owner-explore 根据已完成支线给出不同待办", () => {
    const onlyMysql = makeProgress({ flags: { ownerUnlocked: true, mysqlLoggedIn: true } });
    const textOnlyMysql = buildStageGuidance(onlyMysql);
    expect(textOnlyMysql).toContain("虚拟邮件客户端");
    expect(textOnlyMysql).not.toContain("终端");

    const onlyMail = makeProgress({ flags: { ownerUnlocked: true, mailBoxOpened: true } });
    const textOnlyMail = buildStageGuidance(onlyMail);
    expect(textOnlyMail).toContain("终端");
    expect(textOnlyMail).not.toContain("虚拟邮件客户端");
  });

  it("site-login 根据管理员是否已登录给出不同指引", () => {
    const beforeAdmin = buildStageGuidance(progressAtStage("site-login"));
    expect(beforeAdmin).toContain("管理员");
    const afterAdmin = buildStageGuidance(
      makeProgress({ ...progressAtStage("site-login"), flags: { ...progressAtStage("site-login").flags, siteAdminLoggedIn: true } }),
    );
    expect(afterAdmin).toContain("退出登录");
  });
});

describe("LLM 上下文 buildLlmContext（最小化、非敏感）", () => {
  it("仅包含契约允许的 6 个字段，不含 notes/邮箱/flags 原文/答案", () => {
    const progress = makeProgress({
      flags: {
        ownerUnlocked: true,
        mysqlLoggedIn: true,
        mailBoxOpened: true,
        email: "player@example.com",
        secret: SENSITIVE_ANSWER,
        hintLevels: { "hint-owner-password": 2 },
      },
      hintLevels: { "hint-owner-password": 2 },
      solvedPuzzles: ["pz-owner-password", "pz-mysql-login"],
      wrongAttempts: 2,
      hintsUsed: 3,
      readEmails: ["mail-x"],
    });
    const context = buildLlmContext(progress);
    expect(Object.keys(context).sort()).toEqual([
      "chapterId",
      "hintLevels",
      "hintsUsed",
      "solvedPuzzles",
      "stage",
      "wrongAttempts",
    ]);
    expect(context).toEqual({
      chapterId: "chapter-01",
      stage: "memo-reply",
      solvedPuzzles: ["pz-owner-password", "pz-mysql-login"],
      hintLevels: { "hint-owner-password": 2 },
      wrongAttempts: 2,
      hintsUsed: 3,
    });
    const json = JSON.stringify(context).toLowerCase();
    expect(json).not.toContain("player@example.com");
    expect(json).not.toContain(SENSITIVE_ANSWER);
    expect(json).not.toContain("notes");
    expect(json).not.toContain("reademails");
  });
});

describe("提示选择 chooseNextHint / getActiveHints", () => {
  it("访客阶段优先提示主账户密码", () => {
    const p = makeProgress();
    expect(getActiveHints(p, HINTS).map((h) => h.id)).toEqual(["hint-owner-password"]);
    const selection = chooseNextHint(p, HINTS);
    expect(selection.hint?.id).toBe("hint-owner-password");
    expect(selection).toMatchObject({ level: 0, total: 3 });
  });

  it("按主线顺序推进提示：owner → mysql → mail → memo → send → site → ddos → capture → zhou-mail", () => {
    const owner = makeProgress({ flags: { ownerUnlocked: true } });
    expect(chooseNextHint(owner, HINTS).hint?.id).toBe("hint-mysql-login");

    const mysql = makeProgress({ flags: { ownerUnlocked: true, mysqlLoggedIn: true } });
    expect(chooseNextHint(mysql, HINTS).hint?.id).toBe("hint-mail-login");

    const mail = makeProgress({ flags: { ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true } });
    expect(chooseNextHint(mail, HINTS).hint?.id).toBe("hint-encrypted-memo");

    const memo = makeProgress({
      flags: { ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true, encryptedMemoUnlocked: true },
    });
    expect(chooseNextHint(memo, HINTS).hint?.id).toBe("hint-mail-send");

    const replied = makeProgress({
      flags: {
        ownerUnlocked: true,
        mysqlLoggedIn: true,
        mailBoxOpened: true,
        encryptedMemoUnlocked: true,
        mailReplySent: true,
        siteDomainUnlocked: true,
      },
    });
    expect(chooseNextHint(replied, HINTS).hint?.id).toBe("hint-site-login");

    const adminOnly = makeProgress({
      flags: { ...replied.flags, siteAdminLoggedIn: true },
    });
    expect(chooseNextHint(adminOnly, HINTS).hint?.id).toBe("hint-site-login");

    const bothSite = makeProgress({ flags: { ...replied.flags, siteAdminLoggedIn: true, siteZhouLoggedIn: true } });
    expect(chooseNextHint(bothSite, HINTS).hint).toBeNull();

    const ddos = makeProgress({ flags: { ...bothSite.flags, ddosTriggered: true } });
    expect(chooseNextHint(ddos, HINTS).hint?.id).toBe("hint-ddos");

    const stopped = makeProgress({ flags: { ...ddos.flags, ddosStopped: true } });
    expect(chooseNextHint(stopped, HINTS).hint).toBeNull();

    const captured = makeProgress({
      flags: { ...ddos.flags, ddosStopped: true, packetCaptured: true },
    });
    expect(chooseNextHint(captured, HINTS).hint?.id).toBe("hint-capture");

    // hint-capture 已全部看完 → 自动换到 hint-zhou-mail
    const captureDone = makeProgress({
      flags: { ...captured.flags },
      hintLevels: { "hint-capture": 3 },
    });
    expect(chooseNextHint(captureDone, HINTS).hint?.id).toBe("hint-zhou-mail");

    const zhouMail = makeProgress({
      flags: { ...captured.flags, zhouMailOpened: true },
      hintLevels: { "hint-capture": 3 },
    });
    expect(chooseNextHint(zhouMail, HINTS).hint).toBeNull();
    expect(getActiveHints(zhouMail, HINTS)).toEqual([]);
  });

  it("按 flags.hintLevels 恢复已显示级数，不重计、不重复同一级", () => {
    const p = makeProgress({ hintLevels: { "hint-owner-password": 2 } });
    const selection = chooseNextHint(p, HINTS);
    expect(selection.hint?.id).toBe("hint-owner-password");
    expect(selection.level).toBe(2);
    expect(selection.total).toBe(3);
  });

  it("越界的 hintLevels 视为已看完，返回 exhaustedActive 供换方向", () => {
    const p = makeProgress({ hintLevels: { "hint-owner-password": 99 } });
    const selection = chooseNextHint(p, HINTS);
    expect(selection.hint).toBeNull();
    expect(selection.exhaustedActive.map((h) => h.id)).toEqual(["hint-owner-password"]);
    expect(hintLevelForProgress(p, "hint-owner-password", 3)).toBe(3);
  });

  it("未知 hint id 默认不激活", () => {
    const p = makeProgress();
    const selection = chooseNextHint(p, [{ id: "hint-unknown", title: "未知", steps: ["a"] }]);
    expect(selection.hint).toBeNull();
  });
});
