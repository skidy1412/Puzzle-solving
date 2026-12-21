import { describe, expect, it } from "vitest";
import { sanitizeChapter, sanitizePuzzle } from "../src/services/sanitizeService.js";
import type { Chapter } from "../src/types.js";

const SECRET_A = "S3CR3T-ANSWER-ALPHA-001";
const SECRET_B = "S3CR3T-ANSWER-BETA-002";
const SECRET_REGEX = "S3CR3T-REGEX-PATTERN-003";
const SECRET_WALKTHROUGH = "S3CR3T-WALKTHROUGH-ANSWER-004";

function buildChapter(): Chapter {
  return {
    schemaVersion: 1,
    id: "chapter-test",
    title: "测试章节",
    description: "用于脱敏测试",
    order: 1,
    boot: { lines: [{ text: "BIOS", delayMs: 100 }] },
    accounts: [
      {
        id: "guest",
        displayName: "访客",
        avatar: "guest",
        isGuest: true,
        loginPuzzleId: null,
        desktop: { wallpaper: "classic-blue", icons: ["a.txt"] },
      },
    ],
    files: [
      {
        id: "a.txt",
        accountId: "guest",
        parentId: null,
        type: "text",
        name: "a.txt",
        content: "hello",
        src: null,
        meta: { description: "备注" },
        hidden: false,
        lock: { puzzleId: "p1", prompt: "请输入密码", hint: "hint" },
      },
    ],
    puzzles: [
      { id: "p1", title: "谜题一", answer: { type: "exact", value: SECRET_A } },
      { id: "p2", title: "谜题二", answer: { type: "oneOf", values: [SECRET_B, "another"], ignoreCase: true } },
      { id: "p3", title: "谜题三", answer: { type: "regex", pattern: SECRET_REGEX, flags: "i" } },
    ],
    database: {
      name: "db",
      databases: ["db"],
      tables: [
        {
          name: "t",
          columns: [{ name: "id", type: "int" }],
          rows: [{ id: 1 }],
        },
      ],
    },
    emails: [
      {
        id: "m1",
        mailbox: "a@b.c",
        folder: "inbox",
        from: "x",
        to: "y",
        subject: "s",
        body: "body",
        time: "2003-01-01 00:00",
        condition: "flag:mailReplySent",
      },
    ],
    websites: [],
    hints: [{ id: "h1", title: "提示", steps: ["step1"] }],
    walkthrough: [
      {
        id: "wt-h1",
        title: "攻略环节",
        where: "某处",
        answer: SECRET_WALKTHROUGH,
        explanation: ["第一步", "第二步"],
      },
    ],
    triggers: [],
  };
}

describe("sanitizePuzzle", () => {
  it("移除 answer 并保留 id/title，不修改原对象", () => {
    const puzzle = { id: "p1", title: "标题", answer: { type: "exact", value: SECRET_A } as const };
    const sanitized = sanitizePuzzle(puzzle);
    expect(sanitized).toEqual({ id: "p1", title: "标题" });
    expect("answer" in sanitized).toBe(false);
    // 原对象保持完整
    expect("answer" in puzzle).toBe(true);
  });
});

describe("sanitizeChapter", () => {
  it("删除所有 puzzles[].answer，响应 JSON 不含 answer 键与任何答案明文/校验规则", () => {
    const chapter = buildChapter();
    const sanitized = sanitizeChapter(chapter);
    const json = JSON.stringify(sanitized);

    expect(json).not.toContain("answer");
    expect(json).not.toContain(SECRET_A);
    expect(json).not.toContain(SECRET_B);
    expect(json).not.toContain(SECRET_REGEX);
    expect(json).not.toContain("ignoreCase");
    expect(json).not.toContain("\"pattern\"");
    expect(json).not.toContain("\"values\"");

    for (const puzzle of sanitized.puzzles) {
      expect(Object.keys(puzzle).sort()).toEqual(["id", "title"]);
      expect("answer" in puzzle).toBe(false);
    }
    expect(sanitized.puzzles.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    expect(sanitized.puzzles.map((p) => p.title)).toEqual(["谜题一", "谜题二", "谜题三"]);
  });

  it("不修改原始章节对象（深拷贝）", () => {
    const chapter = buildChapter();
    const snapshot = JSON.stringify(chapter);
    const sanitized = sanitizeChapter(chapter);
    expect(JSON.stringify(chapter)).toBe(snapshot);
    expect(chapter.puzzles[0].answer).toEqual({ type: "exact", value: SECRET_A });

    // 修改脱敏结果不影响原对象
    sanitized.files[0].name = "changed.txt";
    sanitized.accounts[0].desktop.icons.push("fake");
    sanitized.hints![0].steps.push("modified");
    expect(chapter.files[0].name).toBe("a.txt");
    expect(chapter.accounts[0].desktop.icons).toEqual(["a.txt"]);
    expect(chapter.hints![0].steps).toEqual(["step1"]);
  });

  it("其他字段原样保留（files/database/emails/websites/hints/lock/condition）", () => {
    const chapter = buildChapter();
    const sanitized = sanitizeChapter(chapter);
    expect(sanitized.id).toBe("chapter-test");
    expect(sanitized.boot).toEqual(chapter.boot);
    expect(sanitized.accounts).toEqual(chapter.accounts);
    expect(sanitized.files).toEqual(chapter.files);
    expect(sanitized.database).toEqual(chapter.database);
    expect(sanitized.emails).toEqual(chapter.emails);
    expect(sanitized.websites).toEqual(chapter.websites);
    expect(sanitized.hints).toEqual(chapter.hints);
    expect(sanitized.triggers).toEqual(chapter.triggers);
    expect(sanitized.files[0].lock?.hint).toBe("hint");
    expect(sanitized.emails?.[0].condition).toBe("flag:mailReplySent");
  });

  it("无 puzzles 时也能正常处理", () => {
    const chapter = buildChapter();
    chapter.puzzles = [];
    const sanitized = sanitizeChapter(chapter);
    expect(sanitized.puzzles).toEqual([]);
  });

  it("删除整个顶层 walkthrough（§21），响应 JSON 不含 walkthrough 键与攻略答案明文，不修改原对象", () => {
    const chapter = buildChapter();
    const snapshot = JSON.stringify(chapter);
    const sanitized = sanitizeChapter(chapter);
    const json = JSON.stringify(sanitized);

    expect(json).not.toContain("walkthrough");
    expect(json).not.toContain(SECRET_WALKTHROUGH);
    expect("walkthrough" in (sanitized as unknown as Record<string, unknown>)).toBe(false);
    expect(json).not.toContain('"answer"');
    // 其他字段仍保留
    expect(sanitized.hints).toEqual(chapter.hints);

    // 深拷贝：原对象与 walkthrough 保持完整
    expect(JSON.stringify(chapter)).toBe(snapshot);
    expect(chapter.walkthrough?.[0]?.answer).toBe(SECRET_WALKTHROUGH);
  });
});
