import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { validateChapterContent } from "../src/services/contentService.js";
import { sanitizeChapter } from "../src/services/sanitizeService.js";
import {
  countNewsClues,
  isWalkthroughEntryComplete,
  isValidWalkthroughCode,
  normalizeWalkthroughCode,
  requiredNewsCount,
  resolveWalkthrough,
  validateWalkthroughRequest,
  WALKTHROUGH_INVALID_CODE_MESSAGE,
} from "../src/services/walkthroughService.js";
import type { Chapter } from "../src/types.js";
import type { RateLimitOptions } from "../src/middleware/rateLimit.js";
import {
  asObject,
  CONTENT_DIR,
  createM3Context,
  errorCode,
  errorMessage,
  type M3Context,
} from "./helpers/m3Context.js";

const contexts: M3Context[] = [];

afterEach(async () => {
  while (contexts.length > 0) {
    const ctx = contexts.pop();
    if (ctx) await ctx.close();
  }
  vi.restoreAllMocks();
});

async function setup(rateLimit?: RateLimitOptions): Promise<M3Context> {
  const ctx = await createM3Context({ rateLimit });
  contexts.push(ctx);
  return ctx;
}

function makeClock(start = 1_000_000): { now: () => number; advance(ms: number): void } {
  let value = start;
  return {
    now: () => value,
    advance(ms: number): void {
      value += ms;
    },
  };
}

const CH1_WALKTHROUGH_IDS = [
  "wt-owner-password",
  "wt-mysql-login",
  "wt-mail-login",
  "wt-encrypted-memo",
  "wt-mail-send",
  "wt-site-login",
  "wt-ddos",
  "wt-capture",
  "wt-zhou-mail",
  "wt-commit-forge",
];
const CH2_WALKTHROUGH_IDS = [
  "wt-recycle",
  "wt-zip",
  "wt-log-gap",
  "wt-ghost-entry",
  "wt-duty",
  "wt-2026-search",
  "wt-2026-source",
  "wt-passphrase",
  "wt-shadow",
  "wt-access-card",
  "wt-merge",
  "wt-cleanup",
];
const CH3_WALKTHROUGH_IDS = [
  "wt3-login",
  "wt3-zip-session",
  "wt3-vss",
  "wt3-diff",
  "wt3-pivot",
  "wt3-forgery",
  "wt3-receipt",
  "wt3-signature",
  "wt3-outlook",
  "wt3-drawer",
  "wt3-audit",
  "wt3-bridge",
];

const REDLINE_WORDS = [
  "致敬",
  "英雄",
  "奉献",
  "不会被忘记",
  "国家不会忘记",
  "旗帜",
  "宣誓",
  "敬礼",
  "蜡烛",
  "纪念碑",
  "抓了",
  "判了",
  "牺牲",
  "篡改",
  "伪造证据",
  "栽赃",
  "记住她",
  "不要忘记",
  "胜利",
];

function postWalkthrough(
  ctx: M3Context,
  body: unknown,
): Promise<{ status: number; text: string; body: unknown; headers: Headers }> {
  return ctx.request("POST", "/api/agent/walkthrough", { body });
}

function walkthroughBody(
  chapterId: string,
  code: unknown = "今天是周一",
  progress: unknown = { solvedPuzzles: [], flags: {} },
): Record<string, unknown> {
  return { chapterId, code, progress };
}

function expectSegment(
  res: { status: number; body: unknown },
  chapter: Chapter,
  segmentId: string,
  remaining: number,
): void {
  expect(res.status).toBe(200);
  const body = asObject(res.body);
  expect(body.matched).toBe(true);
  expect(body.chapterId).toBe(chapter.id);
  expect(body.complete).toBe(false);
  expect(body.total).toBe(chapter.walkthrough!.length);
  expect(body.remaining).toBe(remaining);
  const expected = chapter.walkthrough!.find((entry) => entry.id === segmentId)!;
  expect(expected).toBeDefined();
  expect(body.segment).toEqual({
    id: expected.id,
    title: expected.title,
    where: expected.where,
    answer: expected.answer,
    explanation: expected.explanation,
  });
}

function expectComplete(res: { status: number; body: unknown }, chapter: Chapter): void {
  expect(res.status).toBe(200);
  expect(res.body).toEqual({
    matched: true,
    chapterId: chapter.id,
    complete: true,
    segment: null,
    total: chapter.walkthrough!.length,
    remaining: 0,
  });
}

// ---------------------------------------------------------------------------
// 纯逻辑：暗号归一化 / 请求校验 / 完成判定
// ---------------------------------------------------------------------------

describe("暗号归一化与校验（§21.1）", () => {
  it("接受标准写法与常见变体：前后空白、全角、句末语气词、标点、可选前缀、字间空白", () => {
    const validCodes = [
      "今天是周一",
      "  今天是周一  ",
      "今天是周一喵",
      "今天是周一啦！",
      "今天是周一呀？",
      "今天是周一吧。",
      "今天是周一啊！?？。.",
      "今天是周一嘛",
      "今天是周一哦",
      "暗号：今天是周一",
      "暗号:今天是周一",
      "暗号：今天是周一喵！",
      "口令 今天是周一",
      "口令：今天是周一啦",
      "暗语今天是周一",
      "暗语: 今天是周一哦！",
      "今 天 是 周 一",
      "“今天是周一”",
      "暗号： 今天是周一。",
    ];
    for (const code of validCodes) {
      expect(normalizeWalkthroughCode(code), code).toBe("今天是周一");
      expect(isValidWalkthroughCode(code), code).toBe(true);
    }
  });

  it("拒绝错误暗号/问句/前缀缺失等", () => {
    const invalidCodes = [
      "",
      "   ",
      "今天是周二",
      "今天是周日",
      "今天是周一吗",
      "明天是周一",
      "今天周一",
      "周工",
      "周一是谁",
      "暗号",
      "暗号：",
      "暗号：今天是周二",
      "今天是周一今天是周一",
      "口令是今天是周一",
    ];
    for (const code of invalidCodes) {
      expect(isValidWalkthroughCode(code), code).toBe(false);
    }
  });
});

describe("validateWalkthroughRequest（§21.1）", () => {
  const base = () => ({
    chapterId: "chapter-01",
    code: "今天是周一",
    progress: { solvedPuzzles: ["pz-owner-password"], flags: { ownerUnlocked: true } },
  });

  it("合法请求通过并保留 solvedPuzzles / flags", () => {
    const parsed = validateWalkthroughRequest(base());
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.request.chapterId).toBe("chapter-01");
      expect(parsed.request.code).toBe("今天是周一");
      expect(parsed.request.progress.solvedPuzzles).toEqual(["pz-owner-password"]);
      expect(parsed.request.progress.flags).toEqual({ ownerUnlocked: true });
    }
  });

  it("progress 中 solvedPuzzles / flags 缺省视为空（§21.2 注）", () => {
    const parsed = validateWalkthroughRequest({ chapterId: "chapter-02", code: "今天是周一", progress: {} });
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.request.progress).toEqual({ solvedPuzzles: [], flags: {} });
    }
  });

  it("非法类型/缺失字段返回 400 依据", () => {
    const badBodies: unknown[] = [
      null,
      "string",
      [],
      { code: "今天是周一", progress: {} },
      { chapterId: "", code: "今天是周一", progress: {} },
      { chapterId: "   ", code: "今天是周一", progress: {} },
      { chapterId: 123, code: "今天是周一", progress: {} },
      { chapterId: "chapter-01", code: 123, progress: {} },
      { chapterId: "chapter-01", code: "今天是周一" },
      { chapterId: "chapter-01", code: "今天是周一", progress: null },
      { chapterId: "chapter-01", code: "今天是周一", progress: [] },
      { chapterId: "chapter-01", code: "今天是周一", progress: { solvedPuzzles: "x", flags: {} } },
      { chapterId: "chapter-01", code: "今天是周一", progress: { solvedPuzzles: [1], flags: {} } },
      { chapterId: "chapter-01", code: "今天是周一", progress: { solvedPuzzles: [], flags: [] } },
      { chapterId: "chapter-01", code: "今天是周一", progress: { solvedPuzzles: [], flags: "x" } },
    ];
    for (const body of badBodies) {
      const parsed = validateWalkthroughRequest(body);
      expect(parsed.ok, JSON.stringify(body)).toBe(false);
    }
  });

  it("solvedPuzzles 最多 200 项且每项 ≤ 64 字符", () => {
    const okShort = {
      chapterId: "chapter-01",
      code: "今天是周一",
      progress: { solvedPuzzles: Array.from({ length: 200 }, () => "pz"), flags: {} },
    };
    expect(validateWalkthroughRequest(okShort).ok).toBe(true);
    const tooMany = {
      chapterId: "chapter-01",
      code: "今天是周一",
      progress: { solvedPuzzles: Array.from({ length: 201 }, () => "pz"), flags: {} },
    };
    expect(validateWalkthroughRequest(tooMany).ok).toBe(false);
    const tooLong = {
      chapterId: "chapter-01",
      code: "今天是周一",
      progress: { solvedPuzzles: ["a".repeat(65)], flags: {} },
    };
    expect(validateWalkthroughRequest(tooLong).ok).toBe(false);
    const exactLength = {
      chapterId: "chapter-01",
      code: "今天是周一",
      progress: { solvedPuzzles: ["a".repeat(64)], flags: {} },
    };
    expect(validateWalkthroughRequest(exactLength).ok).toBe(true);
  });

  it("flags 必须是 plain object 且 ≤ 100 键", () => {
    const flags100: Record<string, unknown> = {};
    for (let i = 0; i < 100; i += 1) flags100[`k${i}`] = true;
    expect(
      validateWalkthroughRequest({ chapterId: "chapter-01", code: "今天是周一", progress: { flags: flags100 } }).ok,
    ).toBe(true);
    const flags101: Record<string, unknown> = { ...flags100, k100: true };
    expect(
      validateWalkthroughRequest({ chapterId: "chapter-01", code: "今天是周一", progress: { flags: flags101 } }).ok,
    ).toBe(false);
  });

  it("请求体 JSON ≤ 8KB：恰好 8192 字节通过，8193 字节拒绝", () => {
    const makeBody = (totalBytes: number) => {
      const base = {
        chapterId: "chapter-01",
        code: "今天是周一",
        progress: { solvedPuzzles: [], flags: { pad: "" } },
      };
      const baseBytes = Buffer.byteLength(JSON.stringify(base), "utf8");
      const padLength = totalBytes - baseBytes;
      return { ...base, progress: { solvedPuzzles: [], flags: { pad: "a".repeat(padLength) } } };
    };
    const exact = makeBody(8192);
    expect(Buffer.byteLength(JSON.stringify(exact), "utf8")).toBe(8192);
    expect(validateWalkthroughRequest(exact).ok).toBe(true);
    const over = makeBody(8193);
    expect(Buffer.byteLength(JSON.stringify(over), "utf8")).toBe(8193);
    expect(validateWalkthroughRequest(over).ok).toBe(false);
  });
});

describe("完成判定纯逻辑（§21.2）", () => {
  const rawCh1 = JSON.parse(
    fs.readFileSync(path.join(CONTENT_DIR, "chapters", "chapter-01", "chapter.json"), "utf8"),
  ) as Chapter;
  const rawCh2 = JSON.parse(
    fs.readFileSync(path.join(CONTENT_DIR, "chapters", "chapter-02", "chapter.json"), "utf8"),
  ) as Chapter;

  it("实际读取 chapter.walkthrough 顺序；空进度返回第一条", () => {
    const result = resolveWalkthrough(rawCh1, { solvedPuzzles: [], flags: {} });
    expect(result.complete).toBe(false);
    expect(result.segment?.id).toBe("wt-owner-password");
    expect(result.total).toBe(10);
    expect(result.remaining).toBe(10);
  });

  it("只有 flags 中严格 true 才算完成；puzzle 在 solvedPuzzles 中算完成", () => {
    expect(
      isWalkthroughEntryComplete("wt-owner-password", { solvedPuzzles: [], flags: { ownerUnlocked: "true" } }, rawCh1),
    ).toBe(false);
    expect(
      isWalkthroughEntryComplete("wt-owner-password", { solvedPuzzles: [], flags: { ownerUnlocked: 1 } }, rawCh1),
    ).toBe(false);
    expect(
      isWalkthroughEntryComplete("wt-owner-password", { solvedPuzzles: [], flags: { ownerUnlocked: true } }, rawCh1),
    ).toBe(true);
    expect(
      isWalkthroughEntryComplete(
        "wt-owner-password",
        { solvedPuzzles: ["pz-owner-password"], flags: {} },
        rawCh1,
      ),
    ).toBe(true);
    expect(isWalkthroughEntryComplete("unknown-id", { solvedPuzzles: [], flags: {} }, rawCh1)).toBe(false);
  });

  it("site-login 需要管理员与周工两个账号都完成", () => {
    const base = {
      solvedPuzzles: [],
      flags: { siteAdminLoggedIn: true },
    };
    expect(isWalkthroughEntryComplete("wt-site-login", base, rawCh1)).toBe(false);
    expect(
      isWalkthroughEntryComplete("wt-site-login", { solvedPuzzles: ["pz-site-zhou-login"], flags: base.flags }, rawCh1),
    ).toBe(true);
    expect(
      isWalkthroughEntryComplete(
        "wt-site-login",
        { solvedPuzzles: ["pz-site-admin-login", "pz-site-zhou-login"], flags: {} },
        rawCh1,
      ),
    ).toBe(true);
  });

  it("newsClues 兼容对象与数组；requiresCollected 长度缺省 4", () => {
    expect(countNewsClues({ solvedPuzzles: [], flags: { newsClues: { "news-1": true, "news-2": false } } })).toBe(1);
    expect(countNewsClues({ solvedPuzzles: [], flags: { newsClues: ["news-1", "news-2", ""] } })).toBe(2);
    expect(countNewsClues({ solvedPuzzles: [], flags: { newsClues: "bad" } })).toBe(0);
    expect(requiredNewsCount(rawCh2)).toBe(4);

    const custom = structuredClone(rawCh2);
    custom.webSearch!.gate!.requiresCollected = ["news-1", "news-2"];
    expect(requiredNewsCount(custom)).toBe(2);
    const completed = {
      solvedPuzzles: [],
      flags: {
        memoRestored: true,
        zipOpened: true,
        logGapSolved: true,
        ghostEntryFound: true,
        dutySolved: true,
        newsClues: ["news-1", "news-2"],
      },
    };
    expect(resolveWalkthrough(custom, completed).segment?.id).toBe("wt-2026-source");

    const missing = structuredClone(rawCh2);
    delete missing.webSearch!.gate!.requiresCollected;
    expect(requiredNewsCount(missing)).toBe(4);
  });

  it("第二章 2026 段：passphraseAccepted / returnedToZhou / viewedZhouyiLog / downloaded:handover.part1 的跳过规则", () => {
    const firstFive = {
      memoRestored: true,
      zipOpened: true,
      logGapSolved: true,
      ghostEntryFound: true,
      dutySolved: true,
    };
    const passphrase = resolveWalkthrough(rawCh2, {
      solvedPuzzles: [],
      flags: { ...firstFive, passphraseAccepted: true },
    });
    expect(passphrase.segment?.id).toBe("wt-shadow");
    expect(passphrase.remaining).toBe(4);

    const returned = resolveWalkthrough(rawCh2, {
      solvedPuzzles: [],
      flags: { ...firstFive, returnedToZhou: true },
    });
    expect(returned.segment?.id).toBe("wt-shadow");

    const source = resolveWalkthrough(rawCh2, {
      solvedPuzzles: [],
      flags: { ...firstFive, newsClues: { "news-1": true, "news-2": true, "news-3": true, "news-4": true } },
    });
    expect(source.segment?.id).toBe("wt-2026-source");

    const passphrasePuzzle = resolveWalkthrough(rawCh2, {
      solvedPuzzles: ["pz2-passphrase"],
      flags: {
        ...firstFive,
        newsClues: ["news-1", "news-2", "news-3", "news-4"],
        viewedZhouyiLog: true,
      },
    });
    expect(passphrasePuzzle.segment?.id).toBe("wt-shadow");

    const downloaded = resolveWalkthrough(rawCh2, {
      solvedPuzzles: [],
      flags: {
        ...firstFive,
        passphraseAccepted: true,
        "downloaded:handover.part1": true,
      },
    });
    expect(downloaded.segment?.id).toBe("wt-access-card");
  });
});

// ---------------------------------------------------------------------------
// 内容与脱敏
// ---------------------------------------------------------------------------

describe("三章 walkthrough 内容（§21.2）", () => {
  const loadRaw = (chapterId: string): Chapter =>
    JSON.parse(
      fs.readFileSync(path.join(CONTENT_DIR, "chapters", chapterId, "chapter.json"), "utf8"),
    ) as Chapter;

  it("三章均通过 validateChapterContent 且条目 id/顺序符合契约", () => {
    const expected: Record<string, string[]> = {
      "chapter-01": CH1_WALKTHROUGH_IDS,
      "chapter-02": CH2_WALKTHROUGH_IDS,
      "chapter-03": CH3_WALKTHROUGH_IDS,
    };
    for (const [chapterId, ids] of Object.entries(expected)) {
      const raw = loadRaw(chapterId);
      expect(validateChapterContent(raw, chapterId).errors).toEqual([]);
      expect(raw.walkthrough?.map((entry) => entry.id)).toEqual(ids);
    }
  });

  it("每条 walkthrough 字段完整、explanation 2–5 条、无红线词/真实链接", () => {
    for (const chapterId of ["chapter-01", "chapter-02", "chapter-03"]) {
      const raw = loadRaw(chapterId);
      for (const entry of raw.walkthrough!) {
        expect(entry.id.trim().length, `${chapterId}/${entry.id}`).toBeGreaterThan(0);
        expect(entry.title.trim().length).toBeGreaterThan(0);
        expect(entry.where.trim().length).toBeGreaterThan(0);
        expect(entry.answer.trim().length).toBeGreaterThan(0);
        expect(Array.isArray(entry.explanation)).toBe(true);
        expect(entry.explanation.length, entry.id).toBeGreaterThanOrEqual(2);
        expect(entry.explanation.length, entry.id).toBeLessThanOrEqual(5);
        for (const line of entry.explanation) {
          expect(line.trim().length, entry.id).toBeGreaterThan(0);
        }
        const text = JSON.stringify(entry);
        for (const word of REDLINE_WORDS) {
          expect(text, `${entry.id} 不应出现红线词 ${word}`).not.toContain(word);
        }
        expect(text).not.toMatch(/https?:\/\//);
      }
    }
  });

  it("暗示的答案值写在服务端专用 walkthrough 中（抽查关键条目）", () => {
    const byId = (chapterId: string, entryId: string) => {
      const entry = loadRaw(chapterId).walkthrough!.find((item) => item.id === entryId);
      if (!entry) throw new Error(`${chapterId} 缺少 ${entryId}`);
      return entry;
    };
    expect(byId("chapter-01", "wt-owner-password").answer).toContain("0713hello-world");
    expect(byId("chapter-01", "wt-owner-password").answer).toContain("0713 hello-world");
    expect(byId("chapter-02", "wt-merge").answer).toContain("拖");
    expect(byId("chapter-03", "wt3-bridge").answer).toContain("A+B");
    expect(byId("chapter-03", "wt3-audit").answer).toContain("2、3、5");
    expect(byId("chapter-03", "wt3-audit").answer).toContain("4");
    expect(byId("chapter-03", "wt3-outlook").answer).toContain("scanpst");
    expect(byId("chapter-03", "wt3-outlook").answer).toContain("outlook.pst");
    expect(byId("chapter-03", "wt3-outlook").answer).toContain("导出不是我做的");
    expect(byId("chapter-03", "wt3-drawer").answer).toBe("0203");
  });

  it("validateChapterContent 校验 walkthrough 结构", () => {
    const base = loadRaw("chapter-01");
    const mutate = (fn: (raw: Record<string, any>) => void) => {
      const raw = structuredClone(base) as unknown as Record<string, any>;
      fn(raw);
      return validateChapterContent(raw, "chapter-01").errors;
    };
    expect(mutate((raw) => (raw.walkthrough = {})).some((e) => e.includes("walkthrough 必须是数组"))).toBe(true);
    expect(mutate((raw) => (raw.walkthrough[0] = "x")).some((e) => e.includes("必须是对象"))).toBe(true);
    expect(mutate((raw) => (raw.walkthrough[1].id = raw.walkthrough[0].id)).some((e) => e.includes("重复 id"))).toBe(
      true,
    );
    expect(mutate((raw) => (raw.walkthrough[0].id = "")).some((e) => e.includes("id 必须是非空字符串"))).toBe(true);
    for (const key of ["title", "where", "answer"] as const) {
      expect(
        mutate((raw) => (raw.walkthrough[0][key] = "  ")).some((e) => e.includes(`${key} 必须是非空字符串`)),
        key,
      ).toBe(true);
    }
    expect(mutate((raw) => (raw.walkthrough[0].explanation = [])).some((e) => e.includes("explanation"))).toBe(true);
    expect(
      mutate((raw) => (raw.walkthrough[0].explanation = ["ok", 1])).some((e) => e.includes("explanation")),
    ).toBe(true);
    expect(
      mutate((raw) => (raw.walkthrough[0].explanation = ["ok", " "])).some((e) => e.includes("explanation")),
    ).toBe(true);
  });

  it("第一、二章提示重写后仍为 3 级、id 顺序不变、煤球口吻且无红线词/答案明文；第三章保持空", () => {
    const expectedHints: Record<string, string[]> = {
      "chapter-01": [
        "hint-owner-password",
        "hint-encrypted-memo",
        "hint-mysql-login",
        "hint-mail-login",
        "hint-mail-send",
        "hint-site-login",
        "hint-capture",
        "hint-zhou-mail",
        "hint-ddos",
        "hint-commit-forge",
      ],
      "chapter-02": [
        "hint-recycle",
        "hint-zip",
        "hint-duty",
        "hint-2026-search",
        "hint-2026-source",
        "hint-passphrase",
        "hint-shadow",
        "hint-merge",
        "hint-log-gap",
        "hint-access-card",
        "hint-cleanup",
        "hint-ghost-entry",
      ],
    };
    const forbiddenAnswers = [
      "0713hello-world",
      "0713hello world",
      "sys_2003lin",
      "root:admin",
      "admin:hy_admin",
      "zhouyi:oldtrafford",
      "贝克街221B",
      "matchday99",
      "记忆",
      "1902",
      "wk01",
      "我在楼下",
    ];
    for (const [chapterId, ids] of Object.entries(expectedHints)) {
      const raw = loadRaw(chapterId);
      expect(raw.hints?.map((hint) => hint.id)).toEqual(ids);
      for (const hint of raw.hints!) {
        expect(hint.steps, hint.id).toHaveLength(3);
        for (const step of hint.steps) expect(step.trim().length, hint.id).toBeGreaterThan(0);
        const text = `${hint.title}\n${hint.steps.join("\n")}`;
        expect(/喵|本猫|我/.test(text), `${hint.id} 应为煤球口吻`).toBe(true);
        for (const word of REDLINE_WORDS) {
          expect(text, `${hint.id} 不应出现红线词 ${word}`).not.toContain(word);
        }
        for (const secret of forbiddenAnswers) {
          expect(text, `${hint.id} 不应包含答案 ${secret}`).not.toContain(secret);
        }
      }
    }
    const ch3 = loadRaw("chapter-03");
    expect(ch3.hints).toEqual([]);
  });

  it("sanitizeChapter 后公开内容完全不含 walkthrough 字段与 where 文案", () => {
    for (const chapterId of ["chapter-01", "chapter-02", "chapter-03"]) {
      const raw = loadRaw(chapterId);
      const publicContent = sanitizeChapter(raw);
      const json = JSON.stringify(publicContent);
      expect("walkthrough" in (publicContent as unknown as Record<string, unknown>)).toBe(false);
      expect(json).not.toContain("walkthrough");
      expect(json).not.toContain('"answer"');
      for (const entry of raw.walkthrough!) {
        expect(json, `${chapterId}/${entry.id} where 泄露`).not.toContain(entry.where);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// HTTP：POST /api/agent/walkthrough
// ---------------------------------------------------------------------------

describe("POST /api/agent/walkthrough 鉴权/错误/响应（§21.1）", () => {
  it("空进度三章分别返回第一条环节，响应字段与 chapter.walkthrough 一致", async () => {
    const ctx = await setup();
    const ids: Record<string, string> = {
      "chapter-01": "wt-owner-password",
      "chapter-02": "wt-recycle",
      "chapter-03": "wt3-login",
    };
    for (const [chapterId, expectedId] of Object.entries(ids)) {
      const chapter = ctx.contentStore.getChapter(chapterId)!;
      const res = await postWalkthrough(ctx, walkthroughBody(chapterId));
      expectSegment(res, chapter, expectedId, chapter.walkthrough!.length);
      const body = asObject(res.body);
      expect(Object.keys(body).sort()).toEqual([
        "chapterId",
        "complete",
        "matched",
        "remaining",
        "segment",
        "total",
      ]);
      expect(Object.keys(asObject(body.segment)).sort()).toEqual(["answer", "explanation", "id", "title", "where"]);
    }
  });

  it("暗号变体（前缀/冒号/语气词/标点/全角/空白）均返回 200", async () => {
    const ctx = await setup();
    const variants = [
      "今天是周一",
      "  暗号：今天是周一  ",
      "暗号：今天是周一喵！",
      "口令:今天是周一啦",
      "暗语 今天是周一呀。",
      "今 天 是 周 一？",
      "今天是周一吧！?？。.",
    ];
    for (const code of variants) {
      const res = await postWalkthrough(ctx, walkthroughBody("chapter-01", code));
      expect(res.status, code).toBe(200);
      expect(asObject(res.body).matched).toBe(true);
    }
  });

  it("暗号错误 → 403 INVALID_CODE，固定文案且不泄露任何环节信息/不写日志", async () => {
    const ctx = await setup();
    const allEntries = ["chapter-01", "chapter-02", "chapter-03"].flatMap(
      (id) => ctx.contentStore.getChapter(id)!.walkthrough!,
    );
    const logs: string[] = [];
    const logSpy = vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(" "));
    });
    for (const code of ["", "今天是周二", "今天是周一吗", "周工", "暗号：周一是谁", "secret-code-xyz"]) {
      for (const chapterId of ["chapter-01", "chapter-02", "chapter-03"]) {
        const res = await postWalkthrough(
          ctx,
          walkthroughBody(chapterId, code, {
            solvedPuzzles: ["pz-owner-password"],
            flags: { progressSecretToken: true },
          }),
        );
        expect(res.status, code).toBe(403);
        expect(res.body).toEqual({
          error: { code: "INVALID_CODE", message: WALKTHROUGH_INVALID_CODE_MESSAGE },
        });
        expect(errorCode(res.body)).toBe("INVALID_CODE");
        expect(errorMessage(res.body)).toBe("暗号不对。再想想，喵。");
        for (const entry of allEntries) {
          expect(res.text).not.toContain(entry.id);
          expect(res.text).not.toContain(entry.where);
          expect(res.text).not.toContain(entry.answer);
          for (const line of entry.explanation) expect(res.text).not.toContain(line);
        }
      }
    }
    expect(logs.join("\n")).not.toContain("secret-code-xyz");
    expect(logs.join("\n")).not.toContain("progressSecretToken");
    logSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it("未知章节 → 404 CHAPTER_NOT_FOUND；chapterId 非法类型 → 400", async () => {
    const ctx = await setup();
    const notFound = await postWalkthrough(ctx, walkthroughBody("chapter-99"));
    expect(notFound.status).toBe(404);
    expect(errorCode(notFound.body)).toBe("CHAPTER_NOT_FOUND");
    const invalid = await postWalkthrough(ctx, walkthroughBody("", "今天是周一"));
    expect(invalid.status).toBe(400);
    expect(errorCode(invalid.body)).toBe("INVALID_REQUEST");
  });

  it("请求体非法/超限/非法 JSON → 400 INVALID_REQUEST", async () => {
    const ctx = await setup();
    const badBodies: unknown[] = [
      {},
      null,
      walkthroughBody("chapter-01", 123),
      { chapterId: "chapter-01", code: "今天是周一" },
      { chapterId: "chapter-01", code: "今天是周一", progress: { solvedPuzzles: "x", flags: {} } },
      { chapterId: "chapter-01", code: "今天是周一", progress: { solvedPuzzles: [1], flags: {} } },
      {
        chapterId: "chapter-01",
        code: "今天是周一",
        progress: { solvedPuzzles: ["a".repeat(65)], flags: {} },
      },
      {
        chapterId: "chapter-01",
        code: "今天是周一",
        progress: { solvedPuzzles: Array.from({ length: 201 }, () => "pz"), flags: {} },
      },
      {
        chapterId: "chapter-01",
        code: "今天是周一",
        progress: {
          solvedPuzzles: [],
          flags: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`k${i}`, true])),
        },
      },
      walkthroughBody("chapter-01", "今天是周一", { solvedPuzzles: [], flags: { pad: "a".repeat(9000) } }),
    ];
    for (const body of badBodies) {
      const res = await postWalkthrough(ctx, body);
      expect(res.status, JSON.stringify(body)?.slice(0, 120)).toBe(400);
      expect(errorCode(res.body)).toBe("INVALID_REQUEST");
    }

    // 恰好 8KB 请求体通过
    const base = {
      chapterId: "chapter-01",
      code: "今天是周一",
      progress: { solvedPuzzles: [], flags: { pad: "" } },
    };
    const padLength = 8192 - Buffer.byteLength(JSON.stringify(base), "utf8");
    const exact = {
      ...base,
      progress: { solvedPuzzles: [], flags: { pad: "a".repeat(padLength) } },
    };
    expect(Buffer.byteLength(JSON.stringify(exact), "utf8")).toBe(8192);
    const exactRes = await postWalkthrough(ctx, exact);
    expect(exactRes.status).toBe(200);
    const overRes = await postWalkthrough(ctx, {
      ...base,
      progress: { solvedPuzzles: [], flags: { pad: "a".repeat(padLength + 1) } },
    });
    expect(overRes.status).toBe(400);
    expect(errorCode(overRes.body)).toBe("INVALID_REQUEST");

    // 非法 JSON → 400 INVALID_REQUEST
    const badJson = await ctx.request("POST", "/api/agent/walkthrough", { rawBody: "{bad json" });
    expect(badJson.status).toBe(400);
    expect(errorCode(badJson.body)).toBe("INVALID_REQUEST");

    // 超过 express.json 512kb 上限 → 400 INVALID_REQUEST（不是 413）
    const huge = await postWalkthrough(
      ctx,
      walkthroughBody("chapter-01", "今天是周一", {
        solvedPuzzles: [],
        flags: { pad: "a".repeat(600_000) },
      }),
    );
    expect(huge.status).toBe(400);
    expect(errorCode(huge.body)).toBe("INVALID_REQUEST");
  });
});

describe("POST /api/agent/walkthrough 进度序列与完成判定（三章真实内容）", () => {
  it("chapter-01：按 HINT_ORDER 顺序 10 条逐条推进，全部完成返回 complete", async () => {
    const ctx = await setup();
    const chapter = ctx.contentStore.getChapter("chapter-01")!;
    const progress: { solvedPuzzles: string[]; flags: Record<string, unknown> } = {
      solvedPuzzles: [],
      flags: {},
    };
    const steps: Array<() => void> = [
      () => (progress.flags.ownerUnlocked = true),
      () => (progress.flags.mysqlLoggedIn = true),
      () => (progress.flags.mailBoxOpened = true),
      () => (progress.flags.encryptedMemoUnlocked = true),
      () => (progress.flags.mailReplySent = true),
      () => {
        progress.flags.siteAdminLoggedIn = true;
        progress.flags.siteZhouLoggedIn = true;
      },
      () => (progress.flags.ddosStopped = true),
      () => (progress.flags.packetCaptured = true),
      () => (progress.flags.zhouMailOpened = true),
      () => (progress.flags.commitForgedFound = true),
    ];
    for (let i = 0; i < CH1_WALKTHROUGH_IDS.length; i += 1) {
      const res = await postWalkthrough(ctx, walkthroughBody("chapter-01", "今天是周一", progress));
      expectSegment(res, chapter, CH1_WALKTHROUGH_IDS[i], CH1_WALKTHROUGH_IDS.length - i);
      steps[i]();
    }
    const done = await postWalkthrough(ctx, walkthroughBody("chapter-01", "今天是周一", progress));
    expectComplete(done, chapter);

    // 非严格 true（字符串 "true"）不算完成；仅解出 puzzle 也算完成
    const stringFlag = await postWalkthrough(
      ctx,
      walkthroughBody("chapter-01", "今天是周一", { solvedPuzzles: [], flags: { ownerUnlocked: "true" } }),
    );
    expectSegment(stringFlag, chapter, "wt-owner-password", 10);
    const puzzleOnly = await postWalkthrough(
      ctx,
      walkthroughBody("chapter-01", "今天是周一", { solvedPuzzles: ["pz-owner-password"], flags: {} }),
    );
    expectSegment(puzzleOnly, chapter, "wt-mysql-login", 9);

    // wt-site-login 需要两个账号都完成
    const partialSite = await postWalkthrough(
      ctx,
      walkthroughBody("chapter-01", "今天是周一", {
        solvedPuzzles: [
          "pz-owner-password",
          "pz-mysql-login",
          "pz-mail-login",
          "pz-encrypted-memo",
          "pz-mail-send",
          "pz-site-admin-login",
        ],
        flags: {},
      }),
    );
    expectSegment(partialSite, chapter, "wt-site-login", 5);
  });

  it("chapter-02：12 条按顺序推进，覆盖旧闻对象/数组、口令跳过、下载标记与最终完成", async () => {
    const ctx = await setup();
    const chapter = ctx.contentStore.getChapter("chapter-02")!;
    const progress: { solvedPuzzles: string[]; flags: Record<string, unknown> } = {
      solvedPuzzles: [],
      flags: {},
    };
    const steps: Array<() => void> = [
      () => (progress.flags.memoRestored = true),
      () => (progress.flags.zipOpened = true),
      () => (progress.flags.logGapSolved = true),
      () => (progress.flags.ghostEntryFound = true),
      () => (progress.flags.dutySolved = true),
      () => (progress.flags.newsClues = { "news-1": true, "news-2": true, "news-3": true, "news-4": true }),
      () => (progress.flags.viewedZhouyiLog = true),
      () => (progress.flags.passphraseAccepted = true),
      () => (progress.flags["downloaded:handover.part1"] = true),
      () => (progress.flags.cardIdentified = true),
      () => (progress.flags.handoverMerged = true),
      () => (progress.flags.filesRescued = true),
    ];
    for (let i = 0; i < CH2_WALKTHROUGH_IDS.length; i += 1) {
      const res = await postWalkthrough(ctx, walkthroughBody("chapter-02", "今天是周一", progress));
      expectSegment(res, chapter, CH2_WALKTHROUGH_IDS[i], CH2_WALKTHROUGH_IDS.length - i);
      steps[i]();
    }
    const done = await postWalkthrough(ctx, walkthroughBody("chapter-02", "今天是周一", progress));
    expectComplete(done, chapter);

    // newsClues 数组版 + 不足 4 篇
    const threeNews = await postWalkthrough(
      ctx,
      walkthroughBody("chapter-02", "今天是周一", {
        solvedPuzzles: [],
        flags: {
          memoRestored: true,
          zipOpened: true,
          logGapSolved: true,
          ghostEntryFound: true,
          dutySolved: true,
          newsClues: ["news-1", "news-2", "news-3"],
        },
      }),
    );
    expectSegment(threeNews, chapter, "wt-2026-search", 7);
    const fourNewsArray = await postWalkthrough(
      ctx,
      walkthroughBody("chapter-02", "今天是周一", {
        solvedPuzzles: [],
        flags: {
          memoRestored: true,
          zipOpened: true,
          logGapSolved: true,
          ghostEntryFound: true,
          dutySolved: true,
          newsClues: ["news-1", "news-2", "news-3", "news-4"],
        },
      }),
    );
    expectSegment(fourNewsArray, chapter, "wt-2026-source", 6);

    // 口令完成直接跳过 2026 搜索/源码/口令三环
    const passphraseSkip = await postWalkthrough(
      ctx,
      walkthroughBody("chapter-02", "今天 是 周一", {
        solvedPuzzles: [],
        flags: {
          memoRestored: true,
          zipOpened: true,
          logGapSolved: true,
          ghostEntryFound: true,
          dutySolved: true,
          passphraseAccepted: true,
        },
      }),
    );
    expectSegment(passphraseSkip, chapter, "wt-shadow", 4);

    // 用 puzzle 完成影子账号
    const puzzleShadow = await postWalkthrough(
      ctx,
      walkthroughBody("chapter-02", "今天是周一", {
        solvedPuzzles: ["pz2-shadow-account"],
        flags: {
          memoRestored: true,
          zipOpened: true,
          logGapSolved: true,
          ghostEntryFound: true,
          dutySolved: true,
          newsClues: ["news-1", "news-2", "news-3", "news-4"],
          viewedZhouyiLog: true,
          passphraseAccepted: true,
        },
      }),
    );
    expectSegment(puzzleShadow, chapter, "wt-access-card", 3);
  });

  it("chapter-03：12 条按流程推进（含 puzzle 完成与 flag 完成两种路径）", async () => {
    const ctx = await setup();
    const chapter = ctx.contentStore.getChapter("chapter-03")!;
    const progress: { solvedPuzzles: string[]; flags: Record<string, unknown> } = {
      solvedPuzzles: [],
      flags: {},
    };
    const steps: Array<() => void> = [
      () => progress.solvedPuzzles.push("pz3-boot"),
      () => progress.solvedPuzzles.push("pz3-zip-session"),
      () => progress.solvedPuzzles.push("pz3-vss"),
      () => progress.solvedPuzzles.push("pz3-diff"),
      () => progress.solvedPuzzles.push("pz3-pivot"),
      () => progress.solvedPuzzles.push("pz3-forgery"),
      () => progress.solvedPuzzles.push("pz3-receipt"),
      () => progress.solvedPuzzles.push("pz3-signature"),
      () => (progress.flags.outlookRepaired = true),
      () => (progress.flags.drawerOpened = true),
      () => (progress.flags.chainBuilt = true),
      () => (progress.flags.submitted = true),
    ];
    for (let i = 0; i < CH3_WALKTHROUGH_IDS.length; i += 1) {
      const res = await postWalkthrough(ctx, walkthroughBody("chapter-03", "今天是周一", progress));
      expectSegment(res, chapter, CH3_WALKTHROUGH_IDS[i], CH3_WALKTHROUGH_IDS.length - i);
      steps[i]();
    }
    const done = await postWalkthrough(ctx, walkthroughBody("chapter-03", "今天是周一", progress));
    expectComplete(done, chapter);

    // 全部题目 + flag 混合路径：outlookRepaired 之前用 pz3-signature，仍未解锁 outlook
    const mixed = await postWalkthrough(
      ctx,
      walkthroughBody("chapter-03", "今天是周一", {
        solvedPuzzles: [
          "pz3-boot",
          "pz3-zip-session",
          "pz3-vss",
          "pz3-diff",
          "pz3-pivot",
          "pz3-forgery",
          "pz3-receipt",
          "pz3-signature",
        ],
        flags: {},
      }),
    );
    expectSegment(mixed, chapter, "wt3-outlook", 4);

    // 全部完成但只有 flag（无 solvedPuzzles）也返回 complete
    const flagOnly = await postWalkthrough(
      ctx,
      walkthroughBody("chapter-03", "今天是周一", {
        solvedPuzzles: [],
        flags: {
          chenLoggedIn: true,
          sessionOpened: true,
          vssRestored: true,
          filterDiffed: true,
          pivotFound: true,
          forgeryFound: true,
          realExportFound: true,
          signatureFound: true,
          outlookRepaired: true,
          drawerOpened: true,
          chainBuilt: true,
          submitted: true,
        },
      }),
    );
    expectComplete(flagOnly, chapter);
  });
});

describe("POST /api/agent/walkthrough 限流（20 次 / 分钟 / IP，§21.1）", () => {
  it("第 21 次返回 429 RATE_LIMITED + Retry-After；不影响 agent:chat 桶；60 秒后恢复", async () => {
    const clock = makeClock();
    const ctx = await setup({ disabled: false, now: clock.now });
    for (let i = 0; i < 20; i += 1) {
      const res = await postWalkthrough(ctx, walkthroughBody("chapter-01"));
      expect(res.status).toBe(200);
      expect(res.headers.get("ratelimit-limit")).toBe("20");
      expect(res.headers.get("ratelimit-remaining")).toBe(String(19 - i));
    }
    const limited = await postWalkthrough(ctx, walkthroughBody("chapter-01", "暗号不对"));
    expect(limited.status).toBe(429);
    expect(limited.body).toEqual({
      error: { code: "RATE_LIMITED", message: "请求过于频繁，请稍后再试" },
    });
    expect(limited.headers.get("ratelimit-limit")).toBe("20");
    expect(limited.headers.get("ratelimit-remaining")).toBe("0");
    expect(limited.headers.get("retry-after")).toBe("60");
    expect(limited.text).not.toContain("今天是周一");

    // /api/agent/chat 的独立桶不受影响（未配置 LLM → 503，不是 429）
    const chat = await ctx.request("POST", "/api/agent/chat", {
      body: { message: "你好", context: { chapterId: "chapter-01" } },
    });
    expect(chat.status).toBe(503);
    expect(errorCode(chat.body)).toBe("LLM_NOT_CONFIGURED");

    clock.advance(60_000);
    const recovered = await postWalkthrough(ctx, walkthroughBody("chapter-01"));
    expect(recovered.status).toBe(200);
  });
});

describe("公开内容接口仍完全不含 walkthrough（§21.1/§21.5）", () => {
  it("GET /api/chapters/:id/content 三章均无 walkthrough 键与攻略解释文案", async () => {
    const ctx = await setup();
    for (const chapterId of ["chapter-01", "chapter-02", "chapter-03"]) {
      const chapter = ctx.contentStore.getChapter(chapterId)!;
      const res = await ctx.request("GET", `/api/chapters/${chapterId}/content`);
      expect(res.status).toBe(200);
      const body = asObject(res.body);
      expect("walkthrough" in body).toBe(false);
      expect(res.text).not.toContain("walkthrough");
      expect(res.text).not.toContain('"answer"');
      for (const entry of chapter.walkthrough!) {
        expect(res.text, `${chapterId}/${entry.id} where 泄露`).not.toContain(entry.where);
      }
    }
  });
});
