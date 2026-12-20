import { describe, expect, it } from "vitest";
import type { Flags, ForgePuzzleConfig, RepoCommit } from "../api/types";
import {
  FORGE_SOLVED_HASH_FLAG,
  formatCommitAuthor,
  forgeSolvedFlags,
  isForgeCommitMarked,
  isForgePuzzleVisible,
  isValidForgePuzzle,
  toDiffLines,
} from "./repo";

// 测试用伪造配置与提交数据（不含任何真实谜底/文案）
const FORGE: ForgePuzzleConfig = {
  puzzleId: "pz-fake-forge",
  buttonLabel: "伪判定按钮",
  confirmText: "伪确认文案",
  wrongText: "伪失败文案",
  solvedFlag: "fakeForgeSolved",
  solvedTag: "伪标签",
};

const commits: RepoCommit[] = [
  {
    hash: "aaaa111",
    author: "甲",
    email: "jia@example.test",
    message: "第一条",
    time: "2001-01-01 10:00",
    changes: [{ file: "src/a.js", additions: 2, deletions: 1, diff: "@@ -1,2 +1,3 @@\n-old\n+new\n+more\n ctx" }],
  },
  {
    hash: "bbbb222",
    author: "甲",
    email: "jia@example.test",
    message: "第二条",
    time: "2001-01-02 11:00",
    changes: [{ file: "config/b.json", additions: 1, deletions: 1, diff: "-x\n+y" }],
  },
  {
    hash: "cccc333",
    author: "甲",
    message: "第三条（无邮箱）",
    time: "2001-01-03 12:00",
  },
];

describe("提交作者展示（合约 §12.1）", () => {
  it("有 email 时显示 author <email>；无 email 时仅显示 author", () => {
    expect(formatCommitAuthor(commits[0]!)).toBe("甲 <jia@example.test>");
    expect(formatCommitAuthor(commits[2]!)).toBe("甲");
    expect(formatCommitAuthor({ author: " 乙 ", email: "  " })).toBe("乙");
    expect(formatCommitAuthor({ author: "", email: "only@example.test" })).toBe("<only@example.test>");
  });

  it("所有提交都正常显示邮箱，不因配置改变展示", () => {
    const labels = commits.map(formatCommitAuthor);
    expect(labels).toEqual(["甲 <jia@example.test>", "甲 <jia@example.test>", "甲"]);
  });
});

describe("提交 diff 逐行解析", () => {
  it("以 + 开头为 add、- 开头为 del、@@ 开头为 hunk、其余为 context", () => {
    const lines = toDiffLines("@@ -1,2 +1,3 @@\n-old\n+new\n+more\n ctx\ndiff --git");
    expect(lines.map((line) => line.kind)).toEqual(["hunk", "del", "add", "add", "context", "context"]);
    expect(lines.map((line) => line.text)).toEqual([
      "@@ -1,2 +1,3 @@",
      "-old",
      "+new",
      "+more",
      " ctx",
      "diff --git",
    ]);
  });

  it("兼容 CRLF、忽略末尾空行；空 diff 返回空数组", () => {
    expect(toDiffLines("+a\r\n-b\r\n")).toEqual([
      { text: "+a", kind: "add" },
      { text: "-b", kind: "del" },
    ]);
    expect(toDiffLines("")).toEqual([]);
    expect(toDiffLines(undefined)).toEqual([]);
    expect(toDiffLines(null)).toEqual([]);
  });
});

describe("提交判断题按钮显示条件（配置驱动）", () => {
  it("有有效配置且 solvedFlag 未为 true 时显示；解出后隐藏", () => {
    expect(isForgePuzzleVisible(FORGE, {})).toBe(true);
    expect(isForgePuzzleVisible(FORGE, { fakeForgeSolved: false })).toBe(true);
    expect(isForgePuzzleVisible(FORGE, { fakeForgeSolved: true })).toBe(false);
  });

  it("无配置或配置无效时不显示（其他项目不受影响）", () => {
    expect(isForgePuzzleVisible(undefined, {})).toBe(false);
    expect(isForgePuzzleVisible(null, {})).toBe(false);
    expect(isValidForgePuzzle({ ...FORGE, puzzleId: "" })).toBe(false);
    expect(isValidForgePuzzle({ ...FORGE, solvedFlag: "  " })).toBe(false);
    expect(isValidForgePuzzle({ ...FORGE, buttonLabel: "" })).toBe(false);
    expect(isValidForgePuzzle({ ...FORGE, wrongText: "" })).toBe(true);
    expect(isForgePuzzleVisible({ ...FORGE, puzzleId: "" }, {})).toBe(false);
  });
});

describe("判定结果与标签标记（配置驱动）", () => {
  it("forgeSolvedFlags 写入 solvedFlag 与玩家所选的提交 hash", () => {
    expect(forgeSolvedFlags(FORGE, "bbbb222")).toEqual({
      fakeForgeSolved: true,
      [FORGE_SOLVED_HASH_FLAG]: "bbbb222",
    });
  });

  it("成功后仅所选提交行被标记；其他行与未解出状态不标记", () => {
    const flags = forgeSolvedFlags(FORGE, "bbbb222");
    expect(isForgeCommitMarked(FORGE, flags, "bbbb222")).toBe(true);
    expect(isForgeCommitMarked(FORGE, flags, "aaaa111")).toBe(false);
    expect(isForgeCommitMarked(FORGE, flags, "cccc333")).toBe(false);
    expect(isForgeCommitMarked(FORGE, {}, "bbbb222")).toBe(false);
    expect(isForgeCommitMarked(FORGE, { fakeForgeSolved: true }, "bbbb222")).toBe(false);
  });

  it("记录的 hash 为长 hash 时按短 hash（前 7 位）匹配", () => {
    const flags: Flags = {
      fakeForgeSolved: true,
      [FORGE_SOLVED_HASH_FLAG]: "bbbb222deadbeef",
    };
    expect(isForgeCommitMarked(FORGE, flags, "bbbb222")).toBe(true);
    expect(isForgeCommitMarked(FORGE, flags, "bbbb222deadbeef")).toBe(true);
    expect(isForgeCommitMarked(FORGE, flags, "aaaa111")).toBe(false);
  });

  it("无配置时永不标记", () => {
    expect(isForgeCommitMarked(null, { fakeForgeSolved: true, [FORGE_SOLVED_HASH_FLAG]: "x" }, "x")).toBe(false);
  });
});
