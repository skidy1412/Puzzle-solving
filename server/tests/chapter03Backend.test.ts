/**
 * T-410：第三章新答案类型（cardSet / choiceSet）与 schema 扩展的服务端测试。
 * 不依赖 T-411 的 content/chapter-03 是否落盘（使用夹具 + 真实 chapter-01/02 克隆）。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { describe, expect, it } from "vitest";
import { createChaptersRouter } from "../src/routes/chapters.js";
import {
  loadContentStore,
  validateChapterContent,
} from "../src/services/contentService.js";
import { sanitizeChapter } from "../src/services/sanitizeService.js";
import {
  isValidAnswer,
  normalizeChoicePair,
  parseCardSetInput,
  validateAnswer,
} from "../src/services/validateService.js";
import type { PuzzleAnswer } from "../src/types.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = path.resolve(TEST_DIR, "../../content");
const silentLogger = { warn: () => undefined, error: () => undefined };

function loadRawChapter(chapterId: string): Record<string, any> {
  return JSON.parse(
    fs.readFileSync(path.join(CONTENT_DIR, "chapters", chapterId, "chapter.json"), "utf8"),
  ) as Record<string, any>;
}

// ---------------------------------------------------------------------------
// validateAnswer - cardSet
// ---------------------------------------------------------------------------

describe("validateAnswer - cardSet（pz3-audit）", () => {
  const audit: PuzzleAnswer = { type: "cardSet", required: [2, 3, 5], forbidden: [4] };

  it("包含全部 required 且不含 forbidden 时成功", () => {
    expect(validateAnswer(audit, "2,3,5")).toBe(true);
    expect(validateAnswer(audit, "5,3,2")).toBe(true);
  });

  it("容忍常见分隔符与包裹符", () => {
    for (const input of [
      "2,3,5",
      "2, 3, 5",
      "2 3 5",
      "  2\t3\n5  ",
      "[2,3,5]",
      "[2, 3, 5]",
      "{2,3,5}",
      "{ 2, 3, 5 }",
      "(2,3,5)",
      "（2，3，5）",
      "【2、3、5】",
      "2，3，5",
      "2、3、5",
      "2;3;5",
      "2；3；5",
      "２,３,５",
    ]) {
      expect(validateAnswer(audit, input), `input=${JSON.stringify(input)}`).toBe(true);
    }
  });

  it("忽略重复卡号", () => {
    expect(validateAnswer(audit, "2,2,3,5,5")).toBe(true);
    expect(validateAnswer(audit, "2,3,3,5,2")).toBe(true);
  });

  it("多余卡号允许（冗余项 1/6/7）", () => {
    expect(validateAnswer(audit, "1,2,3,5,6,7")).toBe(true);
    expect(validateAnswer(audit, "7 6 5 3 2 1")).toBe(true);
    expect(validateAnswer(audit, "1,2,3,5,6,7,8,9")).toBe(true);
  });

  it("缺少任一 required 时失败", () => {
    expect(validateAnswer(audit, "2,3")).toBe(false);
    expect(validateAnswer(audit, "2,5")).toBe(false);
    expect(validateAnswer(audit, "3,5")).toBe(false);
    expect(validateAnswer(audit, "2")).toBe(false);
    expect(validateAnswer(audit, "1,6,7")).toBe(false);
    expect(validateAnswer(audit, "1,2,3,6,7")).toBe(false);
  });

  it("包含任一 forbidden 时失败（即使 required 齐全）", () => {
    expect(validateAnswer(audit, "2,3,4,5")).toBe(false);
    expect(validateAnswer(audit, "4,2,3,5,6")).toBe(false);
    expect(validateAnswer(audit, "4")).toBe(false);
  });

  it("非法格式与空输入返回 false", () => {
    for (const input of [
      "",
      "   ",
      "[]",
      "{}",
      "2,,3,5",
      ",2,3,5",
      "2,3,5,",
      "2;3;;5",
      "2.3.5",
      "2-3-5",
      "2,abc,5",
      "2,3,five",
      "0,2,3,5",
      "2,3,100",
      "2,3,-5",
      "a+b",
      "23 5x",
      "[2,3,5",
      "2,3,5]",
      "2/3/5",
    ]) {
      expect(validateAnswer(audit, input), `input=${JSON.stringify(input)}`).toBe(false);
    }
  });

  it("forbidden 省略时仅要求包含 required", () => {
    const onlyRequired: PuzzleAnswer = { type: "cardSet", required: [2, 3, 5] };
    expect(validateAnswer(onlyRequired, "2,3,5")).toBe(true);
    expect(validateAnswer(onlyRequired, "4,2,3,5")).toBe(true);
    expect(validateAnswer(onlyRequired, "2,3")).toBe(false);
  });

  it("parseCardSetInput 返回去重集合或 null", () => {
    expect(parseCardSetInput("2,3,5,2")).toEqual(new Set([2, 3, 5]));
    expect(parseCardSetInput("[1, 2]")).toEqual(new Set([1, 2]));
    expect(parseCardSetInput("")).toBeNull();
    expect(parseCardSetInput("[]")).toBeNull();
    expect(parseCardSetInput("2,x")).toBeNull();
    expect(parseCardSetInput("2,0")).toBeNull();
  });

  it("重复调用结果稳定（纯函数不污染状态）", () => {
    expect(validateAnswer(audit, "2,3,5")).toBe(true);
    expect(validateAnswer(audit, "2,3,5")).toBe(true);
    expect(validateAnswer(audit, "2,3,4,5")).toBe(false);
    expect(validateAnswer(audit, "2,3,5")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// validateAnswer - choiceSet
// ---------------------------------------------------------------------------

describe("validateAnswer - choiceSet（pz3-bridge）", () => {
  const bridge: PuzzleAnswer = {
    type: "choiceSet",
    values: [
      "A+B",
      "B+A",
      "A+C",
      "C+A",
      "A+D",
      "D+A",
      "B+C",
      "C+B",
      "B+D",
      "D+B",
      "C+D",
      "D+C",
    ],
    canonical: "A+B",
  };

  it("六种组合及其反序全部命中", () => {
    for (const combo of ["A+B", "B+A", "A+C", "C+A", "A+D", "D+A", "B+C", "C+B", "B+D", "D+B", "C+D", "D+C"]) {
      expect(validateAnswer(bridge, combo), combo).toBe(true);
    }
  });

  it("忽略大小写与空白（A+B / a + b / A B 等）", () => {
    expect(validateAnswer(bridge, "a+b")).toBe(true);
    expect(validateAnswer(bridge, "A + B")).toBe(true);
    expect(validateAnswer(bridge, "  b + a  ")).toBe(true);
    expect(validateAnswer(bridge, "c+d")).toBe(true);
    expect(validateAnswer(bridge, " D\t+\nB ")).toBe(true);
    expect(validateAnswer(bridge, "A＋B")).toBe(true);
  });

  it("容忍 AB 形式（不带 +）", () => {
    expect(validateAnswer(bridge, "AB")).toBe(true);
    expect(validateAnswer(bridge, "ab")).toBe(true);
    expect(validateAnswer(bridge, " b a ")).toBe(true);
    expect(validateAnswer(bridge, " A B ")).toBe(true);
    expect(validateAnswer(bridge, "DC")).toBe(true);
  });

  it("相同字母不被接受（A+A / AA）", () => {
    expect(validateAnswer(bridge, "A+A")).toBe(false);
    expect(validateAnswer(bridge, "AA")).toBe(false);
    expect(validateAnswer(bridge, "b+b")).toBe(false);
    expect(validateAnswer(bridge, " B B ")).toBe(false);
  });

  it("非法字母/格式返回 false 不抛错", () => {
    for (const input of [
      "",
      "   ",
      "A",
      "A+",
      "+B",
      "A+E",
      "E+F",
      "X+Y",
      "A+1",
      "1+2",
      "A+B+C",
      "A++B",
      "A-B",
      "A,B",
      "A+B+C+D",
      "AB C",
      "ABCD",
    ]) {
      expect(validateAnswer(bridge, input), `input=${JSON.stringify(input)}`).toBe(false);
    }
    // 末尾空白按既有 trim 规则接受
    expect(validateAnswer(bridge, "A+B ")).toBe(true);
  });

  it("未在 values 中列出的组合返回 false", () => {
    const abOnly: PuzzleAnswer = { type: "choiceSet", values: ["A+B", "B+A"], canonical: "A+B" };
    expect(validateAnswer(abOnly, "A+B")).toBe(true);
    expect(validateAnswer(abOnly, "B+A")).toBe(true);
    expect(validateAnswer(abOnly, "ba")).toBe(true);
    expect(validateAnswer(abOnly, "A+C")).toBe(false);
    expect(validateAnswer(abOnly, "C+A")).toBe(false);
    expect(validateAnswer(abOnly, "C+D")).toBe(false);
  });

  it("normalizeChoicePair 规范化结果", () => {
    expect(normalizeChoicePair("A+B")).toBe("A+B");
    expect(normalizeChoicePair(" b + a ")).toBe("B+A");
    expect(normalizeChoicePair("ab")).toBe("A+B");
    expect(normalizeChoicePair("A＋Ｃ")).toBe("A+C");
    expect(normalizeChoicePair("A+A")).toBeNull();
    expect(normalizeChoicePair("AA")).toBeNull();
    expect(normalizeChoicePair("A+E")).toBeNull();
    expect(normalizeChoicePair("A+B+C")).toBeNull();
    expect(normalizeChoicePair("")).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// isValidAnswer 扩展
// ---------------------------------------------------------------------------

describe("isValidAnswer - cardSet / choiceSet", () => {
  it("接受合法 cardSet（含省略 forbidden、1..99 整数）", () => {
    expect(isValidAnswer({ type: "cardSet", required: [2, 3, 5], forbidden: [4] })).toBe(true);
    expect(isValidAnswer({ type: "cardSet", required: [2, 3, 5], forbidden: [] })).toBe(true);
    expect(isValidAnswer({ type: "cardSet", required: [2, 3, 5] })).toBe(true);
    expect(isValidAnswer({ type: "cardSet", required: [1, 99], forbidden: [1] })).toBe(true);
  });

  it("BUG-416-11：与 parseCardSetInput 对齐，1..99 之外视为非法", () => {
    expect(isValidAnswer({ type: "cardSet", required: [0] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [100] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [1.5] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [Number.NaN] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [2, 3], forbidden: [0] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [2, 3], forbidden: [100] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [2, 3], forbidden: [Number.NaN] })).toBe(false);
  });

  it("拒绝非法 cardSet 结构", () => {
    expect(isValidAnswer({ type: "cardSet" })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: "2,3,5" })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: ["2", "3"] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [2.5] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [-1] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [2, 3], forbidden: "4" })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [2, 3], forbidden: [4.5] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [2, 3], forbidden: ["4"] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [2, 3], forbidden: [-4] })).toBe(false);
    expect(isValidAnswer({ type: "cardSet", required: [2, 3], forbidden: null })).toBe(false);
  });

  it("接受合法 choiceSet（canonical 可选）", () => {
    expect(
      isValidAnswer({ type: "choiceSet", values: ["A+B", "B+A"], canonical: "A+B" }),
    ).toBe(true);
    expect(isValidAnswer({ type: "choiceSet", values: ["A+B"] })).toBe(true);
    expect(isValidAnswer({ type: "choiceSet", values: ["AB"], canonical: "" })).toBe(true);
  });

  it("拒绝非法 choiceSet 结构", () => {
    expect(isValidAnswer({ type: "choiceSet" })).toBe(false);
    expect(isValidAnswer({ type: "choiceSet", values: [] })).toBe(false);
    expect(isValidAnswer({ type: "choiceSet", values: "A+B" })).toBe(false);
    expect(isValidAnswer({ type: "choiceSet", values: ["A+B", 1] })).toBe(false);
    expect(isValidAnswer({ type: "choiceSet", values: ["A+B", "  "] })).toBe(false);
    expect(isValidAnswer({ type: "choiceSet", values: ["A+B", ""] })).toBe(false);
    expect(isValidAnswer({ type: "choiceSet", values: ["A+B"], canonical: 1 })).toBe(false);
    expect(isValidAnswer({ type: "choiceSet", values: ["A+B"], canonical: null })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// chapter-03 夹具（模拟 T-411 将落盘的契约结构）
// ---------------------------------------------------------------------------

function buildChapter03Fixture(): Record<string, any> {
  return {
    schemaVersion: 1,
    id: "chapter-03",
    title: "第三章：上面的人",
    description: "2003-11-14，陈浩的工位机。",
    order: 3,
    boot: {
      lines: [
        { text: "HONGYUAN DESKTOP BIOS v2.11", delayMs: 100 },
        { text: "Last Shutdown: 2003-11-14 16:40 (abnormal)", delayMs: 100 },
        { text: "Starting Windows 2000 ...", delayMs: 100 },
      ],
    },
    accounts: [
      {
        id: "chenhao",
        displayName: "陈浩",
        avatar: "owner",
        isGuest: false,
        loginPuzzleId: "pz3-boot",
      },
    ],
    login: {
      fixedUsername: "chenhao",
      hintText: "密码提示：她的生日。",
      flag: "chenLoggedIn",
      maxFailuresHint: 5,
      failHintText: "她不是他女儿。你想想为什么照片上有三个小孩。",
    },
    scenes: [
      {
        id: "chen",
        taskbarLabel: "2003-11-14 · 陈浩的工位机",
        wallpaper: "desk-frozen",
        clock: { mode: "fixed", text: "2003-11-14 16:40" },
        icons: ["iomega-tool", "drawer-window", "my-pc", "lin-note"],
      },
    ],
    files: [
      {
        id: "iomega-tool",
        accountId: "chenhao",
        parentId: null,
        type: "program",
        name: "Iomega 工具",
        programId: "iomega",
      },
      {
        id: "drawer-window",
        accountId: "chenhao",
        parentId: null,
        type: "program",
        name: "抽屉",
        programId: "drawer",
      },
      {
        id: "my-pc",
        accountId: "chenhao",
        parentId: null,
        type: "folder",
        name: "我的电脑",
      },
      {
        id: "export-csv",
        accountId: "chenhao",
        parentId: "my-pc",
        type: "program",
        name: "导出记录.csv",
        programId: "csv-table",
        meta: { createdAt: "2003-09-01 09:12", modifiedAt: "2003-11-14 09:12", sizeLabel: "1,284 KB" },
      },
      {
        id: "lin-note",
        accountId: "chenhao",
        parentId: null,
        type: "text",
        name: "林工的字条.txt",
        content: "别签那张单子。\n—— 林",
        onOpenFlag: "linNoteFound",
        showIf: { flag: "drawerOpened" },
      },
    ],
    puzzles: [
      { id: "pz3-boot", answer: { type: "ci-exact", value: "980604" } },
      { id: "pz3-vss", answer: { type: "oneOf", values: ["20020902", "2002-09-02"] } },
      {
        id: "pz3-audit",
        answer: { type: "cardSet", required: [2, 3, 5], forbidden: [4] },
      },
      {
        id: "pz3-bridge",
        answer: {
          type: "choiceSet",
          values: [
            "A+B",
            "B+A",
            "A+C",
            "C+A",
            "A+D",
            "D+A",
            "B+C",
            "C+B",
            "B+D",
            "D+B",
            "C+D",
            "D+C",
          ],
          canonical: "A+B",
        },
      },
    ],
    clueEmail: {
      subject: "这台电脑我留着",
      text: "这台电脑我留着，是因为我不敢开。\n现在你开了。\n猫你留着。它认人，不认电脑。",
      requiredFlag: "submitted",
      headerText: "这封信写于 2003 年。投递到 2026 年。收件人是此刻在看的你。",
    },
    iomega: { fileId: "iomega-tool", puzzleId: "pz3-zip-session", flag: "sessionOpened" },
    vss: { fileId: "vss-window", puzzleId: "pz3-vss", flag: "vssRestored" },
    diff: { fileId: "diff-window", puzzleId: "pz3-diff", flag: "filterDiffed" },
    csvTable: { fileId: "export-csv", columns: ["时间", "操作人", "目的地", "条数"], rows: [] },
    auditLog: { fileId: "audit-log", columns: ["时间", "账号", "动作", "字节数"], rows: [] },
    signature: { fileId: "approval-pdf", puzzleId: "pz3-signature", flag: "signatureFound" },
    outlook: { fileId: "outlook-exe", inbox: [] },
    drawer: { fileId: "drawer-window", code: "0203", flag: "drawerOpened" },
    photoCompare: { fileId: "group-photo", otherChapterId: "chapter-01", flag: "photoCompared" },
    auditExe: { fileId: "audit-exe", required: [2, 3, 5], forbidden: [4], puzzleId: "pz3-audit" },
    bridge: { title: "外发通道", puzzleId: "pz3-bridge", flag: "submitted" },
    ending: { archive: { caseNo: "WK-01-C" }, endings: { insight: {}, restore: {}, price: {} } },
  };
}

// ---------------------------------------------------------------------------
// validateChapterContent 扩展
// ---------------------------------------------------------------------------

describe("validateChapterContent - 第三章 schema 扩展", () => {
  it("契约形状的 chapter-03 夹具通过校验（0 errors）", () => {
    const result = validateChapterContent(buildChapter03Fixture(), "chapter-03");
    expect(result.errors).toEqual([]);
    expect(result.chapter).not.toBeNull();
  });

  it("未知顶层配置宽容接受（不因新字段拒绝）", () => {
    const fixture = buildChapter03Fixture();
    fixture.iomega = { arbitrary: { nested: [1, 2, 3] } };
    fixture.ending = { someNewField: true };
    fixture.unknownConfig = { anything: "goes" };
    fixture.login = { fixedUsername: "chenhao" };
    const result = validateChapterContent(fixture, "chapter-03");
    expect(result.errors).toEqual([]);
  });

  it("非法 cardSet/choiceSet 答案报错并包含 puzzles[i].answer 路径", () => {
    const cases: Array<{ name: string; answer: unknown; index: number }> = [
      { name: "cardSet 缺 required", answer: { type: "cardSet", forbidden: [4] }, index: 2 },
      { name: "cardSet required 为空", answer: { type: "cardSet", required: [], forbidden: [4] }, index: 2 },
      { name: "cardSet required 非数字", answer: { type: "cardSet", required: ["2", "3"], forbidden: [4] }, index: 2 },
      { name: "cardSet forbidden 非数组", answer: { type: "cardSet", required: [2, 3, 5], forbidden: "4" }, index: 2 },
      { name: "cardSet required 小数", answer: { type: "cardSet", required: [2.5] }, index: 2 },
      { name: "cardSet required 负数", answer: { type: "cardSet", required: [-2] }, index: 2 },
      { name: "cardSet required 含 0", answer: { type: "cardSet", required: [0] }, index: 2 },
      { name: "cardSet required 含 100", answer: { type: "cardSet", required: [100] }, index: 2 },
      { name: "cardSet forbidden 含 0", answer: { type: "cardSet", required: [2], forbidden: [0] }, index: 2 },
      { name: "cardSet forbidden 含 100", answer: { type: "cardSet", required: [2], forbidden: [100] }, index: 2 },
      { name: "choiceSet 缺 values", answer: { type: "choiceSet", canonical: "A+B" }, index: 3 },
      { name: "choiceSet values 为空", answer: { type: "choiceSet", values: [] }, index: 3 },
      { name: "choiceSet values 含非字符串", answer: { type: "choiceSet", values: ["A+B", 2] }, index: 3 },
      { name: "choiceSet values 含空串", answer: { type: "choiceSet", values: ["A+B", " "] }, index: 3 },
      { name: "choiceSet canonical 类型错", answer: { type: "choiceSet", values: ["A+B"], canonical: 1 }, index: 3 },
    ];
    for (const testCase of cases) {
      const fixture = buildChapter03Fixture();
      fixture.puzzles[testCase.index].answer = testCase.answer;
      const result = validateChapterContent(fixture, "chapter-03");
      expect(result.chapter, testCase.name).toBeNull();
      expect(
        result.errors.some(
          (error) =>
            error.includes(`puzzles[${testCase.index}].answer`) &&
            error.includes(fixture.puzzles[testCase.index].id),
        ),
        `${testCase.name}: ${result.errors.join("；")}`,
      ).toBe(true);
    }
  });

  it("真实 chapter-01/02 克隆加入新答案类型后仍通过", () => {
    const raw = loadRawChapter("chapter-01");
    raw.puzzles.push({ id: "pz-test-cardset", answer: { type: "cardSet", required: [1, 2], forbidden: [3] } });
    raw.puzzles.push({ id: "pz-test-choiceset", answer: { type: "choiceSet", values: ["A+B"], canonical: "A+B" } });
    const result = validateChapterContent(raw, "chapter-01");
    expect(result.errors).toEqual([]);
    expect(result.chapter).not.toBeNull();
  });

  it("脱敏后 puzzles 不含 answer，新答案类型与顶层配置不泄露", () => {
    const result = validateChapterContent(buildChapter03Fixture(), "chapter-03");
    const publicContent = sanitizeChapter(result.chapter!);
    for (const puzzle of publicContent.puzzles) {
      expect(puzzle).not.toHaveProperty("answer");
    }
    const serialized = JSON.stringify(publicContent);
    expect(serialized).not.toContain("980604");
    expect(serialized).not.toContain("cardSet");
    expect(serialized).not.toContain("choiceSet");
    expect(serialized).not.toContain("canonical");
    expect(serialized).not.toContain("A+C");
    expect(publicContent.clueEmail?.headerText).toContain("这封信写于 2003 年");
    expect(serialized).toContain("外发通道");
  });
});

describe("validateChapterContent - branches / attachment（§13.1）", () => {
  const validBranch = () => ({
    name: "for-chen",
    showIfFlag: "filesRescued",
    commits: [
      {
        hash: "b1c2d3e",
        author: "zhouyi",
        message: "still here",
        time: "今天 03:12",
        attachment: {
          name: "chen_ws.img",
          sizeLabel: "1.4 GB",
          statusText: "上传中断，已校验",
          grantsFile: "chen_ws.img",
          flag: "chenImgDownloaded",
        },
      },
    ],
  });

  it("合法 branches + attachment + showIfFlag 通过（projects 与 zhouProjects 均支持）", () => {
    const raw = loadRawChapter("chapter-02");
    const site = raw.websites[0];
    const wk01 = site.projects.find((p: { id: string }) => p.id === "wk-01");
    wk01.branches = [validBranch()];
    site.zhouProjects.push({
      id: "zhou-branch-repo",
      name: "周工的项目",
      branches: [validBranch()],
    });
    const result = validateChapterContent(raw, "chapter-02");
    expect(result.errors).toEqual([]);
    expect(result.chapter).not.toBeNull();
  });

  it("branches 非数组 / 分支非法报错", () => {
    const base = loadRawChapter("chapter-02");
    const project = (raw: Record<string, any>) =>
      raw.websites[0].projects.find((p: { id: string }) => p.id === "wk-01");

    const notArray = base;
    project(notArray).branches = "for-chen";
    expect(
      validateChapterContent(notArray, "chapter-02").errors.some((e) => e.includes("branches 必须是数组")),
    ).toBe(true);

    const notObject = JSON.parse(JSON.stringify(base));
    project(notObject).branches = ["for-chen"];
    expect(
      validateChapterContent(notObject, "chapter-02").errors.some((e) =>
        e.includes("branches[0] 必须是对象"),
      ),
    ).toBe(true);

    const emptyName = JSON.parse(JSON.stringify(base));
    const branch = validBranch();
    branch.name = "  ";
    project(emptyName).branches = [branch];
    expect(
      validateChapterContent(emptyName, "chapter-02").errors.some((e) =>
        e.includes("branches[0].name"),
      ),
    ).toBe(true);

    const badShowIf = JSON.parse(JSON.stringify(base));
    const branch2 = { ...validBranch(), showIfFlag: "" };
    project(badShowIf).branches = [branch2];
    expect(
      validateChapterContent(badShowIf, "chapter-02").errors.some((e) =>
        e.includes("branches[0].showIfFlag"),
      ),
    ).toBe(true);

    const missingCommits = JSON.parse(JSON.stringify(base));
    const branch3 = validBranch() as Record<string, unknown>;
    delete branch3.commits;
    project(missingCommits).branches = [branch3];
    expect(
      validateChapterContent(missingCommits, "chapter-02").errors.some((e) =>
        e.includes("branches[0].commits 必须是数组"),
      ),
    ).toBe(true);
  });

  it("branches[].commits 非法时报错（沿用 commits 基本校验）", () => {
    const raw = loadRawChapter("chapter-02");
    const project = raw.websites[0].projects.find((p: { id: string }) => p.id === "wk-01");
    const branch = validBranch();
    (branch.commits[0] as Record<string, unknown>).author = "";
    project.branches = [branch];
    const result = validateChapterContent(raw, "chapter-02");
    expect(result.chapter).toBeNull();
    expect(
      result.errors.some((e) => e.includes("branches[0].commits[0]") && e.includes("author")),
    ).toBe(true);
  });

  it("attachment 非法结构/字段类型报错", () => {
    const make = (attachment: unknown) => {
      const raw = loadRawChapter("chapter-02");
      const project = raw.websites[0].projects.find((p: { id: string }) => p.id === "wk-01");
      const branch = validBranch();
      (branch.commits[0] as Record<string, unknown>).attachment = attachment;
      project.branches = [branch];
      return validateChapterContent(raw, "chapter-02");
    };

    const notObject = make("chen_ws.img");
    expect(
      notObject.errors.some((e) => e.includes("branches[0].commits[0].attachment 必须是对象")),
    ).toBe(true);

    const missingName = make({ grantsFile: "chen_ws.img", flag: "chenImgDownloaded" });
    expect(missingName.errors.some((e) => e.includes("attachment.name"))).toBe(true);

    const badSize = make({
      name: "chen_ws.img",
      sizeLabel: 1.4,
      statusText: "上传中断，已校验",
      grantsFile: "chen_ws.img",
      flag: "chenImgDownloaded",
    });
    expect(badSize.errors.some((e) => e.includes("attachment.sizeLabel"))).toBe(true);

    const badStatus = make({
      name: "chen_ws.img",
      sizeLabel: "1.4 GB",
      statusText: 1,
      grantsFile: "chen_ws.img",
      flag: "chenImgDownloaded",
    });
    expect(badStatus.errors.some((e) => e.includes("attachment.statusText"))).toBe(true);

    const badGrants = make({ name: "chen_ws.img", grantsFile: "", flag: "chenImgDownloaded" });
    expect(badGrants.errors.some((e) => e.includes("attachment.grantsFile"))).toBe(true);

    const badFlag = make({ name: "chen_ws.img", grantsFile: "chen_ws.img", flag: "" });
    expect(badFlag.errors.some((e) => e.includes("attachment.flag"))).toBe(true);
  });

  it("既有 commits 校验行为不变（无 attachment 的普通提交仍合法）", () => {
    const raw = loadRawChapter("chapter-01");
    const result = validateChapterContent(raw, "chapter-01");
    expect(result.errors).toEqual([]);
  });
});

describe("validateChapterContent - files[].onOpenFlag / mountImage / clueEmail.headerText", () => {
  it("onOpenFlag 合法非空字符串通过，空串/非字符串报错", () => {
    const ok = loadRawChapter("chapter-01");
    ok.files[0].onOpenFlag = "linNoteFound";
    expect(validateChapterContent(ok, "chapter-01").errors).toEqual([]);

    for (const bad of ["", "   ", 1, null, true]) {
      const raw = loadRawChapter("chapter-01");
      raw.files[0].onOpenFlag = bad;
      const result = validateChapterContent(raw, "chapter-01");
      expect(result.chapter, String(bad)).toBeNull();
      expect(
        result.errors.some((e) => e.includes("onOpenFlag")),
        String(bad),
      ).toBe(true);
    }
  });

  it("mountImage 合法结构通过", () => {
    const raw = loadRawChapter("chapter-02");
    const mount = {
      enterChapterId: "chapter-03",
      flag: "imageMounted",
      durationMs: 2000,
      lines: ["正在挂载 chen_ws.img …", "1.4 GB · 校验通过 · 只读快照"],
    };
    raw.files.push({
      id: "test_mount.img",
      accountId: raw.files[0].accountId,
      parentId: null,
      type: "program",
      name: "test_mount.img",
      programId: "mount-image",
      showIf: { flag: "chenImgDownloaded" },
      scene: raw.scenes[0].id,
      mountImage: mount,
    });
    const result = validateChapterContent(raw, "chapter-02");
    expect(result.errors).toEqual([]);
    expect(result.chapter).not.toBeNull();
  });

  it("mountImage 缺字段/类型错报错", () => {
    const valid = {
      enterChapterId: "chapter-03",
      flag: "imageMounted",
      durationMs: 2000,
      lines: ["正在挂载 chen_ws.img …"],
    };
    const makeFile = (mountImage: unknown) => {
      const raw = loadRawChapter("chapter-02");
      raw.files.push({
        id: "test_mount.img",
        accountId: raw.files[0].accountId,
        parentId: null,
        type: "program",
        name: "test_mount.img",
        programId: "mount-image",
        scene: raw.scenes[0].id,
        mountImage,
      });
      return validateChapterContent(raw, "chapter-02");
    };

    const notObject = makeFile("mount");
    expect(notObject.errors.some((e) => e.includes("mountImage 必须是对象"))).toBe(true);

    const noChapter = makeFile({ ...valid, enterChapterId: "" });
    expect(noChapter.errors.some((e) => e.includes("mountImage.enterChapterId"))).toBe(true);

    const noFlag = makeFile({ ...valid, flag: 123 });
    expect(noFlag.errors.some((e) => e.includes("mountImage.flag"))).toBe(true);

    for (const badDuration of [0, -1, "2000", null]) {
      const r = makeFile({ ...valid, durationMs: badDuration });
      expect(
        r.errors.some((e) => e.includes("mountImage.durationMs")),
        String(badDuration),
      ).toBe(true);
    }

    const badLines = makeFile({ ...valid, lines: "line" });
    expect(badLines.errors.some((e) => e.includes("mountImage.lines"))).toBe(true);
    const badLinesItem = makeFile({ ...valid, lines: ["ok", 1] });
    expect(badLinesItem.errors.some((e) => e.includes("mountImage.lines"))).toBe(true);
    const missingLines = makeFile({ enterChapterId: "chapter-03", flag: "imageMounted", durationMs: 10 });
    expect(missingLines.errors.some((e) => e.includes("mountImage.lines"))).toBe(true);
  });

  it("clueEmail.headerText 可选字符串：合法通过、非字符串报错", () => {
    const ok = loadRawChapter("chapter-01");
    ok.clueEmail.headerText = "这封信写于 2003 年。投递到 2026 年。收件人是此刻在看的你。";
    expect(validateChapterContent(ok, "chapter-01").errors).toEqual([]);

    for (const bad of [1, null, [], {}]) {
      const raw = loadRawChapter("chapter-01");
      raw.clueEmail.headerText = bad;
      const result = validateChapterContent(raw, "chapter-01");
      expect(result.chapter, String(bad)).toBeNull();
      expect(result.errors.some((e) => e.includes("clueEmail.headerText"))).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// 真实内容加载（chapter-03 落盘后自动校验）
// ---------------------------------------------------------------------------

describe("真实内容目录加载（T-410 扩展后）", () => {
  const store = loadContentStore(CONTENT_DIR, silentLogger);

  it("既有 chapter-01/02 仍 0 错误；若 chapter-03 已落盘则一并 0 错误", () => {
    expect(store.errors).toEqual([]);
    expect(store.getChapter("chapter-01")).toBeDefined();
    expect(store.getChapter("chapter-02")).toBeDefined();
    const chapter03 = store.getChapter("chapter-03");
    if (chapter03) {
      expect(chapter03.order).toBe(3);
      expect(chapter03.puzzles.some((p) => p.id === "pz3-audit")).toBe(true);
      expect(chapter03.puzzles.some((p) => p.id === "pz3-bridge")).toBe(true);
    }
  });
});

// ---------------------------------------------------------------------------
// HTTP 层：POST /api/chapters/chapter-03/validate（临时内容目录）
// ---------------------------------------------------------------------------

describe("HTTP：chapter-03 validate（cardSet / choiceSet）", () => {
  async function withServer<T>(
    fn: (post: (body: unknown) => Promise<{ status: number; body: any }>) => Promise<T>,
  ): Promise<T> {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "chapter03-http-"));
    fs.mkdirSync(path.join(tmp, "chapters", "chapter-03"), { recursive: true });
    fs.writeFileSync(
      path.join(tmp, "chapters", "chapter-03", "chapter.json"),
      JSON.stringify(buildChapter03Fixture()),
      "utf8",
    );
    const store = loadContentStore(tmp, silentLogger);
    const app = express();
    app.use(express.json());
    app.use("/api/chapters", createChaptersRouter(store));
    const server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      expect(store.errors).toEqual([]);
      const post = async (body: unknown) => {
        const res = await fetch(`http://127.0.0.1:${port}/api/chapters/chapter-03/validate`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        return { status: res.status, body: (await res.json()) as any };
      };
      return await fn(post);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  it("pz3-audit（cardSet）：满足/冗余/缺卡/含 4/非法输入", async () => {
    await withServer(async (post) => {
      expect((await post({ puzzleId: "pz3-audit", input: "2,3,5" })).body).toEqual({ success: true });
      expect((await post({ puzzleId: "pz3-audit", input: "1,2,3,5,6,7" })).body).toEqual({
        success: true,
      });
      expect((await post({ puzzleId: "pz3-audit", input: "3 5 2" })).body).toEqual({ success: true });
      expect((await post({ puzzleId: "pz3-audit", input: "2,3" })).body).toEqual({ success: false });
      expect((await post({ puzzleId: "pz3-audit", input: "2,3,4,5" })).body).toEqual({
        success: false,
      });
      expect((await post({ puzzleId: "pz3-audit", input: "abc" })).body).toEqual({
        success: false,
      });
      // 空字符串沿用既有接口规则：请求合法，校验返回 false
      const empty = await post({ puzzleId: "pz3-audit", input: "" });
      expect(empty.status).toBe(200);
      expect(empty.body).toEqual({ success: false });
    });
  });

  it("pz3-bridge（choiceSet）：组合/反序/大小写/空格/非法", async () => {
    await withServer(async (post) => {
      for (const input of ["A+B", "B+A", "a+c", "A + D", "db", "C＋D"]) {
        expect((await post({ puzzleId: "pz3-bridge", input })).body, input).toEqual({
          success: true,
        });
      }
      for (const input of ["A+A", "A+E", "A+B+C", "", "  "]) {
        expect((await post({ puzzleId: "pz3-bridge", input })).body, input).toEqual({
          success: false,
        });
      }
    });
  });

  it("请求体非法返回 400 INVALID_REQUEST；响应不泄露答案", async () => {
    await withServer(async (post) => {
      const missing = await post({ puzzleId: "pz3-audit" });
      expect(missing.status).toBe(400);
      expect(missing.body.error.code).toBe("INVALID_REQUEST");

      const nonString = await post({ puzzleId: "pz3-audit", input: [2, 3, 5] });
      expect(nonString.status).toBe(400);
      expect(nonString.body.error.code).toBe("INVALID_REQUEST");

      const wrong = await post({ puzzleId: "pz3-bridge", input: "C+D" });
      expect(JSON.stringify(wrong.body)).not.toContain("canonical");
      expect(JSON.stringify(wrong.body)).not.toContain("values");
    });
  });
});
