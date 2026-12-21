import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, ChapterSummary, Hint, PlayerState } from "../api/types";
import {
  ANSWER_REFUSALS,
  COMPUTER_LORE,
  FALLBACK_LINES,
  GREETING_LINES,
  LORE_RULES,
  PROACTIVE_EVENT_MESSAGES,
  PROACTIVE_IDLE_OFFERS,
  PROACTIVE_WRONG_OFFERS,
  THANKS_LINES,
  WALKTHROUGH_HINT_LINES,
  appendWalkthroughHint,
  pickLine,
  pickWalkthroughHint,
  shouldAppendWalkthroughHint,
} from "./persona";
import {
  MAX_AGENT_INPUT_LENGTH,
  buildGreetingText,
  classifyIntent,
  handleFreeInput,
  handleQuickAction,
  normalizeAgentInput,
} from "./engine";
import { CH3_FALLBACK_LINES, CH3_LORE } from "./chapter03";
import { buildStageGuidance } from "./progress";
import { toAgentProgress } from "./progress";
import { useGameStore } from "../state/gameStore";
import { normalizeState } from "../state/initState";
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

const SAMPLE_HINTS: Hint[] = [
  { id: "hint-owner-password", title: "林工的主账户密码", steps: ["先看开机画面。", "再看合影描述。", "把两半拼起来。"] },
  { id: "hint-encrypted-memo", title: "加密备忘录", steps: ["线索在邮件里。", "想想那场比赛的日期。", "月日四位数字。"] },
  { id: "hint-mysql-login", title: "本机 MySQL", steps: ["账号用权限最高的。", "密码提示在图片里。", "看 mysql_hint.png。"] },
  { id: "hint-mail-login", title: "林工的邮箱", steps: ["笔记给了规则。", "三个片段藏在别处。", "把三段拼起来。"] },
  { id: "hint-mail-send", title: "神秘发件人的问题", steps: ["问的是侦探住在哪。", "想想最著名的侦探。", "街道 + 门牌号。"] },
  { id: "hint-site-login", title: "CodeHub 登录", steps: ["账号在数据库里。", "查 site_users 表。", "用户名与密码都在那一行。"] },
  { id: "hint-capture", title: "capture.txt", steps: ["噪音里只有一组握手。", "找 S→S.→. 的同一连接。", "把十六进制转成 ASCII。"] },
  { id: "hint-zhou-mail", title: "周工的邮箱", steps: ["密码在 capture.txt 里。", "读 P. 包的 ASCII。", "看 pass: 后面的字符串。"] },
  { id: "hint-ddos", title: "停止 DDoS 攻击", steps: ["点划是摩斯密码。", "拆成四个字母。", "四个字母的意思是“停下”。"] },
];

const CONTENT: ChapterContent = {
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
  hints: SAMPLE_HINTS,
};

const CHAPTERS: ChapterSummary[] = [{ id: "chapter-01", title: "第一章", description: "", order: 1 }];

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

function assertSafeText(text: string, label: string): void {
  expect(text, label).not.toMatch(REVEAL_WORDS);
  const lower = text.toLowerCase();
  for (const secret of ANSWER_PLAINTEXTS) {
    expect(lower, `${label} 不应包含答案明文 ${secret}`).not.toContain(secret);
  }
  expect(lower, `${label} 不应包含英文停止口令`).not.toMatch(/\bstop\b/);
}

function setupStore(flags: Record<string, unknown> = {}): void {
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: "chapter-01",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-01": {
        unlockedAccounts: ["guest"],
        solvedPuzzles: [],
        currentAccountId: "guest",
        readEmails: [],
        flags,
        notes: "玩家记事本：不要发给任何人 player@example.com",
        stats: { wrongAttempts: 0, hintsUsed: 0 },
      },
    },
  };
  useGameStore.setState({
    chapters: CHAPTERS,
    content: CONTENT,
    state,
    chapterId: "chapter-01",
    player: null,
    phase: "desktop",
    saveStatus: "idle",
  });
}

function storeProgress(): AgentProgress {
  const s = useGameStore.getState();
  return toAgentProgress(s.chapterId, s.state?.chapters[s.chapterId] ?? null);
}

function storeStats(): { wrongAttempts: number; hintsUsed: number } {
  const s = useGameStore.getState();
  return s.state?.chapters[s.chapterId]?.stats ?? { wrongAttempts: 0, hintsUsed: 0 };
}

function storeHintLevels(): Record<string, number> {
  const s = useGameStore.getState();
  const raw = s.state?.chapters[s.chapterId]?.flags.hintLevels;
  return (raw as Record<string, number> | undefined) ?? {};
}

const storeReveal = (hintId: string, totalSteps: number): boolean =>
  useGameStore.getState().revealHint(hintId, totalSteps);

beforeEach(() => {
  setupStore();
});

describe("normalizeAgentInput / classifyIntent", () => {
  it("空白输入与超过 200 字返回 null；200 字边界可接受", () => {
    expect(normalizeAgentInput("")).toBeNull();
    expect(normalizeAgentInput("   \t ")).toBeNull();
    expect(normalizeAgentInput("  你好  ")).toBe("你好");
    const atLimit = "喵".repeat(MAX_AGENT_INPUT_LENGTH);
    expect(normalizeAgentInput(atLimit)).toBe(atLimit);
    expect(normalizeAgentInput(`${atLimit}喵`)).toBeNull();
  });

  it("意图分类覆盖提示 / 目标 / 索要答案 / 人设 / 问候 / 感谢 / 兜底", () => {
    const cases: Array<[string, string]> = [
      ["给点提示", "hint"],
      ["我卡住了怎么办", "hint"],
      ["帮我看看", "hint"],
      ["想不出密码", "hint"],
      ["我不知道", "hint"],
      ["我该做什么", "goal"],
      ["接下来干什么", "goal"],
      ["下一步呢", "goal"],
      ["目标是什么", "goal"],
      ["现在该干嘛", "goal"],
      ["密码是什么", "answer"],
      ["答案是什么", "answer"],
      ["直接告诉我密码", "answer"],
      ["直接告诉我", "answer"],
      ["把答案给我", "answer"],
      ["你是谁", "lore"],
      ["聊聊这台电脑", "lore"],
      ["煤球", "lore"],
      ["周工是谁", "lore"],
      ["林工是什么样的人", "lore"],
      ["你好", "greeting"],
      ["hi", "greeting"],
      ["谢谢你", "thanks"],
      ["今天天气不错", "fallback"],
    ];
    for (const [input, expected] of cases) {
      expect(classifyIntent(input), input).toBe(expected);
    }
  });

  it("“直接告诉我该做什么”优先按目标意图处理；“密码规则是什么”走提示", () => {
    expect(classifyIntent("直接告诉我该做什么")).toBe("goal");
    expect(classifyIntent("邮箱密码规则是什么")).toBe("hint");
  });
});

describe("快捷按钮（只走规则）", () => {
  it("给点提示：逐级揭示并只通过 revealHint 计数；同一级不重复；全部揭示后换方向不再计数", () => {
    const reveal = vi.fn((id: string, total: number) => storeReveal(id, total));

    const first = handleQuickAction("hint", storeProgress(), SAMPLE_HINTS, { revealHint: reveal });
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(reveal).toHaveBeenLastCalledWith("hint-owner-password", 3);
    expect(first.revealedHint).toEqual({ hintId: "hint-owner-password", level: 1, total: 3 });
    expect(first.messages[0]).toContain("提示 1/3");
    expect(first.messages[0]).toContain("先看开机画面。");
    expect(storeStats().hintsUsed).toBe(1);
    expect(storeHintLevels()).toEqual({ "hint-owner-password": 1 });

    const second = handleQuickAction("hint", storeProgress(), SAMPLE_HINTS, { revealHint: reveal });
    expect(second.messages[0]).toContain("提示 2/3");
    expect(second.messages[0]).toContain("再看合影描述。");
    expect(storeStats().hintsUsed).toBe(2);
    expect(storeHintLevels()).toEqual({ "hint-owner-password": 2 });

    const third = handleQuickAction("hint", storeProgress(), SAMPLE_HINTS, { revealHint: reveal });
    expect(third.messages[0]).toContain("提示 3/3");
    expect(storeStats().hintsUsed).toBe(3);
    expect(storeHintLevels()).toEqual({ "hint-owner-password": 3 });

    // 全部揭示后：不再调用 revealHint，也不增加 hintsUsed；换成当前目标指引
    const callsBefore = reveal.mock.calls.length;
    const fourth = handleQuickAction("hint", storeProgress(), SAMPLE_HINTS, { revealHint: reveal });
    expect(reveal.mock.calls.length).toBe(callsBefore);
    expect(fourth.revealedHint).toBeUndefined();
    expect(fourth.messages[0]).toContain("换个方向");
    expect(fourth.messages[0]).toContain("访客桌面");
    expect(storeStats().hintsUsed).toBe(3);
    expect(storeHintLevels()).toEqual({ "hint-owner-password": 3 });
  });

  it("刷新恢复：按 flags.hintLevels 不重计已显示级数，下一级只 +1", () => {
    handleQuickAction("hint", storeProgress(), SAMPLE_HINTS, { revealHint: storeReveal });
    expect(storeStats().hintsUsed).toBe(1);
    expect(storeHintLevels()).toEqual({ "hint-owner-password": 1 });

    // 模拟刷新：正常化存档（保留 stats 与 hintLevels）
    const saved = useGameStore.getState().state!;
    const normalized = normalizeState(saved, CHAPTERS, CONTENT);
    useGameStore.setState({ state: normalized });
    expect(storeStats().hintsUsed).toBe(1);
    expect(storeHintLevels()).toEqual({ "hint-owner-password": 1 });

    // 刷新后直接读取进度：第一条已显示，不重复揭示
    const afterRefresh = handleQuickAction("hint", storeProgress(), SAMPLE_HINTS, { revealHint: storeReveal });
    expect(afterRefresh.messages[0]).toContain("提示 2/3");
    expect(storeStats().hintsUsed).toBe(2);
  });

  it("不同进度自动选择对应谜题的提示（MySQL / 邮箱 / DDoS / capture）", () => {
    setupStore({ ownerUnlocked: true });
    const mysqlStep = handleQuickAction("hint", storeProgress(), SAMPLE_HINTS, { revealHint: storeReveal });
    expect(mysqlStep.revealedHint?.hintId).toBe("hint-mysql-login");
    expect(storeHintLevels()).toEqual({ "hint-mysql-login": 1 });

    setupStore({
      ownerUnlocked: true,
      mysqlLoggedIn: true,
      mailBoxOpened: true,
      encryptedMemoUnlocked: true,
      mailReplySent: true,
      siteAdminLoggedIn: true,
      siteZhouLoggedIn: true,
      ddosTriggered: true,
    });
    const ddosStep = handleQuickAction("hint", storeProgress(), SAMPLE_HINTS, { revealHint: storeReveal });
    expect(ddosStep.revealedHint?.hintId).toBe("hint-ddos");

    setupStore({
      ownerUnlocked: true,
      mysqlLoggedIn: true,
      mailBoxOpened: true,
      encryptedMemoUnlocked: true,
      mailReplySent: true,
      siteAdminLoggedIn: true,
      siteZhouLoggedIn: true,
      ddosTriggered: true,
      ddosStopped: true,
      packetCaptured: true,
    });
    const captureStep = handleQuickAction("hint", storeProgress(), SAMPLE_HINTS, { revealHint: storeReveal });
    expect(captureStep.revealedHint?.hintId).toBe("hint-capture");
  });

  it("没有需要提示的阶段（如攻击已停未抓包）时给出目标指引且不计数", () => {
    setupStore({
      ownerUnlocked: true,
      mysqlLoggedIn: true,
      mailBoxOpened: true,
      encryptedMemoUnlocked: true,
      mailReplySent: true,
      siteAdminLoggedIn: true,
      siteZhouLoggedIn: true,
      ddosTriggered: true,
      ddosStopped: true,
    });
    const reply = handleQuickAction("hint", storeProgress(), SAMPLE_HINTS, { revealHint: storeReveal });
    expect(reply.revealedHint).toBeUndefined();
    expect(reply.messages[0]).toContain("抓包");
    expect(storeStats().hintsUsed).toBe(0);
  });

  it("我该做什么：给出阶段目标指引，不调用 revealHint、不计数", () => {
    const reveal = vi.fn(storeReveal);
    const reply = handleQuickAction("goal", storeProgress(), SAMPLE_HINTS, { revealHint: reveal });
    expect(reveal).not.toHaveBeenCalled();
    expect(reply.messages[0]).toContain("访客桌面");
    expect(storeStats().hintsUsed).toBe(0);
    expect(storeHintLevels()).toEqual({});
  });

  it("聊聊这台电脑：轮换人设台词，不计数；第 4 次起偶尔追加暗号暗示（§21.4）", () => {
    const reveal = vi.fn(storeReveal);
    const seen = new Set<string>();
    for (let i = 0; i < COMPUTER_LORE.length + 2; i += 1) {
      const reply = handleQuickAction("chat", storeProgress(), SAMPLE_HINTS, { revealHint: reveal }, i);
      expect(reply.nextLoreIndex).toBe(i + 1);
      const base = pickLine(COMPUTER_LORE, i);
      const text = reply.messages[0] ?? "";
      if (shouldAppendWalkthroughHint(i)) {
        expect(text).toBe(`${base}\n${pickWalkthroughHint(i)}`);
        expect(text).toContain("今天是周一");
        assertSafeText(base, `chat#${i}-base`);
      } else {
        expect(text).toBe(base);
        assertSafeText(text, `chat#${i}`);
      }
      seen.add(base);
    }
    expect(seen.size).toBe(COMPUTER_LORE.length);
    expect(reveal).not.toHaveBeenCalled();
    expect(storeStats().hintsUsed).toBe(0);
  });
});

describe("自由输入（规则引擎）", () => {
  it("提示类自由输入等同给点提示（计数 +1）", () => {
    const reply = handleFreeInput("我卡住了，给点提示", storeProgress(), SAMPLE_HINTS, { revealHint: storeReveal });
    expect(reply.intent).toBe("hint");
    expect(reply.llmEligible).toBe(false);
    expect(reply.revealedHint?.hintId).toBe("hint-owner-password");
    expect(storeStats().hintsUsed).toBe(1);
  });

  it("目标类自由输入给出阶段指引，不计数", () => {
    const reply = handleFreeInput("我该做什么", storeProgress(), SAMPLE_HINTS, { revealHint: storeReveal });
    expect(reply.intent).toBe("goal");
    expect(reply.llmEligible).toBe(false);
    expect(reply.messages[0]).toContain("访客桌面");
    expect(storeStats().hintsUsed).toBe(0);
  });

  it("索要答案类：拒绝并引导用提示，不泄露任何答案、不调用 revealHint、不计数", () => {
    const reveal = vi.fn(storeReveal);
    const inputs = ["密码是什么", "答案是什么", "直接告诉我密码", "直接告诉我", "把答案给我"];
    for (const input of inputs) {
      const reply = handleFreeInput(input, storeProgress(), SAMPLE_HINTS, { revealHint: reveal });
      expect(reply.intent, input).toBe("answer");
      expect(reply.llmEligible, input).toBe(false);
      expect(reply.revealedHint, input).toBeUndefined();
      assertSafeText(reply.messages.join("\n"), input);
      expect(reply.messages[0], input).toContain("提示");
    }
    expect(reveal).not.toHaveBeenCalled();
    expect(storeStats().hintsUsed).toBe(0);
  });

  it("人设/剧情类：埋线不点破，标记 llmEligible；不计数", () => {
    const reveal = vi.fn(storeReveal);
    const inputs = ["你是谁", "你叫煤球吗", "上一任主人是谁", "林工是什么人", "周工是谁", "周一", "聊聊这台电脑", "这台电脑有什么故事"];
    for (const input of inputs) {
      const reply = handleFreeInput(input, storeProgress(), SAMPLE_HINTS, { revealHint: reveal }, 0);
      expect(reply.intent, input).toBe("lore");
      expect(reply.llmEligible, input).toBe(true);
      assertSafeText(reply.messages.join("\n"), input);
    }
    expect(reveal).not.toHaveBeenCalled();
    expect(storeStats().hintsUsed).toBe(0);
  });

  it("问候/感谢：轻应答；兜底：俏皮提示；均不计数", () => {
    const reveal = vi.fn(storeReveal);
    const hello = handleFreeInput("你好", storeProgress(), SAMPLE_HINTS, { revealHint: reveal });
    expect(hello.intent).toBe("greeting");
    expect(hello.llmEligible).toBe(false);
    assertSafeText(hello.messages[0] ?? "", "greeting");

    const thanks = handleFreeInput("谢谢", storeProgress(), SAMPLE_HINTS, { revealHint: reveal });
    expect(thanks.intent).toBe("thanks");
    expect(thanks.llmEligible).toBe(false);
    assertSafeText(thanks.messages[0] ?? "", "thanks");

    const fallback = handleFreeInput("今天天气怎么样", storeProgress(), SAMPLE_HINTS, { revealHint: reveal });
    expect(fallback.intent).toBe("fallback");
    expect(fallback.llmEligible).toBe(true);
    assertSafeText(fallback.messages[0] ?? "", "fallback");

    expect(reveal).not.toHaveBeenCalled();
    expect(storeStats().hintsUsed).toBe(0);
  });

  it("空白与超长输入不发送、不计数", () => {
    const reveal = vi.fn(storeReveal);
    for (const input of ["", "   ", "喵".repeat(201)]) {
      const reply = handleFreeInput(input, storeProgress(), SAMPLE_HINTS, { revealHint: reveal });
      expect(reply.llmEligible).toBe(false);
      expect(reply.revealedHint).toBeUndefined();
      assertSafeText(reply.messages.join("\n"), "invalid");
    }
    expect(reveal).not.toHaveBeenCalled();
    expect(storeStats().hintsUsed).toBe(0);
  });
});

describe("闲聊偶尔暗示暗号（三章通用，§21.4）", () => {
  function assertCodeHintOnlyInChatter(text: string, label: string): void {
    expect(text, label).not.toContain("今天是周一");
  }

  it("ch1/ch2 lore 意图与 fallback 兜底：前 3 次不加，第 4 次（loreIndex=3）起追加，轮换 3 条暗示", () => {
    const reveal = vi.fn(storeReveal);
    const p = makeProgress();
    for (let i = 0; i < 3; i += 1) {
      const lore = handleFreeInput("你是谁", p, SAMPLE_HINTS, { revealHint: reveal }, i);
      expect(lore.intent).toBe("lore");
      expect(lore.messages).toEqual([LORE_RULES[0]?.reply]);
      expect(lore.messages[0]).not.toContain("今天是周一");
      expect(lore.nextLoreIndex).toBe(i + 1);

      const chat = handleFreeInput("跟我说说", p, SAMPLE_HINTS, { revealHint: reveal }, i);
      expect(chat.intent).toBe("lore");
      expect(chat.messages[0]).toBe(pickLine(COMPUTER_LORE, i));
      expect(chat.messages[0]).not.toContain("今天是周一");

      const fallback = handleFreeInput("今天天气怎么样", p, SAMPLE_HINTS, { revealHint: reveal }, i);
      expect(fallback.intent).toBe("fallback");
      expect(fallback.messages[0]).toBe(pickLine(FALLBACK_LINES, i));
      expect(fallback.messages[0]).not.toContain("今天是周一");
    }

    const lore4 = handleFreeInput("你是谁", p, SAMPLE_HINTS, { revealHint: reveal }, 3);
    expect(lore4.messages[0]).toBe(`${LORE_RULES[0]?.reply}\n${pickWalkthroughHint(3)}`);
    expect(lore4.messages[0]).toContain("今天是周一");
    expect(lore4.nextLoreIndex).toBe(4);

    const chat4 = handleFreeInput("跟我说说", p, SAMPLE_HINTS, { revealHint: reveal }, 3);
    expect(chat4.intent).toBe("lore");
    expect(chat4.messages[0]).toBe(`${pickLine(COMPUTER_LORE, 3)}\n${pickWalkthroughHint(3)}`);
    expect(chat4.llmEligible).toBe(true);

    const fallback4 = handleFreeInput("今天天气怎么样", p, SAMPLE_HINTS, { revealHint: reveal }, 3);
    expect(fallback4.messages[0]).toBe(`${pickLine(FALLBACK_LINES, 3)}\n${pickWalkthroughHint(3)}`);
    expect(fallback4.llmEligible).toBe(true);

    // 轮换：第 8 次（loreIndex=7）换下一条暗示
    const chat8 = handleQuickAction("chat", p, SAMPLE_HINTS, { revealHint: reveal }, 7);
    expect(chat8.messages[0]).toBe(`${pickLine(COMPUTER_LORE, 7)}\n${WALKTHROUGH_HINT_LINES[1]}`);
    // 第 5 次不加
    const chat5 = handleQuickAction("chat", p, SAMPLE_HINTS, { revealHint: reveal }, 4);
    expect(chat5.messages[0]).toBe(pickLine(COMPUTER_LORE, 4));

    expect(reveal).not.toHaveBeenCalled();
  });

  it("hint / goal / answer 类回复即使 loreIndex=3 也不追加暗号暗示", () => {
    const reveal = vi.fn(storeReveal);
    const p = makeProgress();

    const hint = handleFreeInput("给点提示", p, SAMPLE_HINTS, { revealHint: reveal }, 3);
    expect(hint.intent).toBe("hint");
    assertCodeHintOnlyInChatter(hint.messages.join("\n"), "hint");

    const hintQuick = handleQuickAction("hint", p, SAMPLE_HINTS, { revealHint: reveal }, 3);
    assertCodeHintOnlyInChatter(hintQuick.messages.join("\n"), "hint-quick");

    const goal = handleFreeInput("我该做什么", p, SAMPLE_HINTS, { revealHint: reveal }, 3);
    expect(goal.intent).toBe("goal");
    assertCodeHintOnlyInChatter(goal.messages.join("\n"), "goal");

    const answer = handleFreeInput("答案是什么", p, SAMPLE_HINTS, { revealHint: reveal }, 3);
    expect(answer.intent).toBe("answer");
    assertCodeHintOnlyInChatter(answer.messages.join("\n"), "answer");

    const thanks = handleFreeInput("谢谢", p, SAMPLE_HINTS, { revealHint: reveal }, 3);
    expect(thanks.intent).toBe("thanks");
    assertCodeHintOnlyInChatter(thanks.messages.join("\n"), "thanks");

    const greeting = handleFreeInput("你好", p, SAMPLE_HINTS, { revealHint: reveal }, 3);
    expect(greeting.intent).toBe("greeting");
    assertCodeHintOnlyInChatter(greeting.messages.join("\n"), "greeting");
  });

  it("第三章：快捷「聊聊这台电脑」与 lore/fallback 同样按 %4===3 追加；提示/目标/答案不追加", () => {
    const reveal = vi.fn(storeReveal);
    const p = makeProgress({ chapterId: "chapter-03" });

    const chat3 = handleQuickAction("chat", p, SAMPLE_HINTS, { revealHint: reveal }, 3);
    expect(chat3.messages[0]).toBe(`${pickLine(CH3_LORE, 3)}\n${pickWalkthroughHint(3)}`);
    expect(chat3.messages[0]).toContain("今天是周一");
    expect(chat3.nextLoreIndex).toBe(4);
    expect(chat3.messages[0]).not.toContain("给点提示");

    const lore3 = handleFreeInput("你是谁", p, SAMPLE_HINTS, { revealHint: reveal }, 3);
    expect(lore3.intent).toBe("lore");
    expect(lore3.messages[0]).toBe(`${pickLine(CH3_LORE, 3)}\n${pickWalkthroughHint(3)}`);
    expect(lore3.llmEligible).toBe(false);

    const fallback3 = handleFreeInput("今天天气怎么样", p, SAMPLE_HINTS, { revealHint: reveal }, 3);
    expect(fallback3.intent).toBe("fallback");
    expect(fallback3.messages[0]).toBe(`${pickLine(CH3_FALLBACK_LINES, 3)}\n${pickWalkthroughHint(3)}`);

    for (const [input, intent] of [
      ["给点提示", "hint"],
      ["我该做什么", "goal"],
      ["答案是什么", "answer"],
    ] as Array<[string, string]>) {
      const reply = handleFreeInput(input, p, SAMPLE_HINTS, { revealHint: reveal }, 3);
      expect(reply.intent, input).toBe(intent);
      expect(reply.messages.join("\n"), input).not.toContain("今天是周一");
    }
    expect(reveal).not.toHaveBeenCalled();
  });

  it("LLM 路径辅助：只有满足 %4===3 的闲聊轮次才给最终回复追加一次暗示", () => {
    const llmReply = "在线回复：一切都会好的。";
    expect(appendWalkthroughHint(llmReply, 2)).toBe(llmReply);
    const hinted = appendWalkthroughHint(llmReply, 3);
    expect(hinted).toBe(`${llmReply}\n${WALKTHROUGH_HINT_LINES[0]}`);
    // 同一判定只加一次：再次调用同一序号得到相同文本（不会叠加）
    expect(appendWalkthroughHint(llmReply, 3)).toBe(hinted);
    expect(hinted.split("今天是周一").length - 1).toBe(1);
  });
});

describe("人设与文案安全扫描", () => {
  it("所有固定人设/兜底/主动文案均不含揭底词与答案明文", () => {
    const collections: Array<[string, string[]]> = [
      ["ANSWER_REFUSALS", ANSWER_REFUSALS],
      ["COMPUTER_LORE", COMPUTER_LORE],
      ["FALLBACK_LINES", FALLBACK_LINES],
      ["GREETING_LINES", GREETING_LINES],
      ["THANKS_LINES", THANKS_LINES],
      ["LORE_RULES", LORE_RULES.map((rule) => rule.reply)],
      ["PROACTIVE_EVENT_MESSAGES", Object.values(PROACTIVE_EVENT_MESSAGES)],
      ["PROACTIVE_IDLE_OFFERS", PROACTIVE_IDLE_OFFERS],
      ["PROACTIVE_WRONG_OFFERS", PROACTIVE_WRONG_OFFERS],
    ];
    for (const [name, lines] of collections) {
      expect(lines.length, name).toBeGreaterThan(0);
      for (const line of lines) {
        expect(line.trim().length, name).toBeGreaterThan(0);
        assertSafeText(line, name);
      }
    }
  });

  it("暗号暗示文案提到“今天是周一”但不含红线词与答案明文", () => {
    expect(WALKTHROUGH_HINT_LINES.length).toBeGreaterThanOrEqual(2);
    for (const line of WALKTHROUGH_HINT_LINES) {
      expect(line.trim().length).toBeGreaterThan(0);
      expect(line).toContain("今天是周一");
      expect(line).toContain("答案");
      expect(line).toContain("解析");
      expect(line).toContain("提示");
      expect(line).not.toMatch(/第二季|记住她|不要忘记|致敬|英雄|奉献|不会被忘记|国家不会忘记|旗帜|宣誓|敬礼|蜡烛|纪念碑/);
      const lower = line.toLowerCase();
      for (const secret of ANSWER_PLAINTEXTS) {
        expect(lower, `暗号暗示不应包含答案明文 ${secret}`).not.toContain(secret);
      }
    }
  });

  it("主动打招呼（每个阶段）不含揭底词与答案明文，且含当前阶段轻提示", () => {
    const flagsByStage: Array<Record<string, unknown>> = [
      {},
      { ownerUnlocked: true },
      { ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true },
      { ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true, encryptedMemoUnlocked: true, mailReplySent: true },
      { ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true, encryptedMemoUnlocked: true, mailReplySent: true, siteAdminLoggedIn: true, siteZhouLoggedIn: true },
      { ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true, encryptedMemoUnlocked: true, mailReplySent: true, siteAdminLoggedIn: true, siteZhouLoggedIn: true, ddosStopped: true },
      { ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true, encryptedMemoUnlocked: true, mailReplySent: true, siteAdminLoggedIn: true, siteZhouLoggedIn: true, ddosStopped: true, packetCaptured: true },
      { ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true, encryptedMemoUnlocked: true, mailReplySent: true, siteAdminLoggedIn: true, siteZhouLoggedIn: true, ddosStopped: true, packetCaptured: true, zhouMailOpened: true },
      { ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true, encryptedMemoUnlocked: true, mailReplySent: true, siteAdminLoggedIn: true, siteZhouLoggedIn: true, ddosStopped: true, packetCaptured: true, zhouMailOpened: true, keyInfoFound: true },
      { ownerUnlocked: true, mysqlLoggedIn: true, mailBoxOpened: true, encryptedMemoUnlocked: true, mailReplySent: true, siteAdminLoggedIn: true, siteZhouLoggedIn: true, ddosStopped: true, packetCaptured: true, zhouMailOpened: true, keyInfoFound: true, mailFormFilled: true },
    ];
    for (const flags of flagsByStage) {
      const text = buildGreetingText(makeProgress({ flags }));
      expect(text).toContain("煤球");
      assertSafeText(text, JSON.stringify(flags));
    }
  });

  it("阶段指引文案同样安全", () => {
    const flagsByStage: Array<Record<string, unknown>> = [{}, { ownerUnlocked: true }];
    for (const flags of flagsByStage) {
      assertSafeText(buildStageGuidance(makeProgress({ flags })), "guidance");
    }
  });
});
