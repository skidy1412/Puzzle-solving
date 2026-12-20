import { describe, expect, it } from "vitest";
import type { RepoFile, RepoIssue } from "../api/types";
import {
  buildRepoTree,
  findRepoFile,
  flattenRepoPaths,
  getVisibleIssues,
  guessRepoLanguage,
  issueAttachmentFlag,
  issueDownloadFlag,
  issueGrantedFile,
  normalizeIssueStatus,
  normalizeRepoFiles,
  normalizeRepoPath,
  pickDefaultRepoFile,
  repoFileLanguage,
  shortCommitHash,
  toCodeLines,
  type RepoTreeNode,
} from "./repo";

const files: RepoFile[] = [
  { path: "src/filter.js", language: "JavaScript", content: "var a = 1;" },
  { path: "README.md", language: "Markdown", content: "# demo" },
  { path: "src/archiver.js", content: "module.exports = {};" },
  { path: "docs/CHANGELOG.md", language: "Markdown", content: "## 0.1" },
  { path: "config/default.json", language: "JSON", content: "{}" },
];

function names(nodes: RepoTreeNode[]): string[] {
  return nodes.map((node) => `${node.type === "folder" ? "d" : "f"}:${node.name}`);
}

describe("仓库路径规范化与扁平化", () => {
  it("统一斜杠、去除首尾斜杠与 . / .. 段", () => {
    expect(normalizeRepoPath("  src\\filter.js ")).toBe("src/filter.js");
    expect(normalizeRepoPath("/README.md")).toBe("README.md");
    expect(normalizeRepoPath("./src//index.js")).toBe("src/index.js");
    expect(normalizeRepoPath("../secret/./a.txt")).toBe("secret/a.txt");
    expect(normalizeRepoPath("   ")).toBe("");
  });

  it("过滤无效文件并按规范化路径去重，缺失内容按空串处理", () => {
    const normalized = normalizeRepoFiles([
      { path: " /a/b.js ", content: "1" },
      { path: "a/b.js", content: "2" },
      { path: "", content: "x" },
      { path: "README.md", content: undefined as unknown as string },
    ]);
    expect(normalized.map((f) => f.path)).toEqual(["a/b.js", "README.md"]);
    expect(normalized[0]?.content).toBe("1");
    expect(normalized[1]?.content).toBe("");
    expect(normalizeRepoFiles(undefined)).toEqual([]);
  });

  it("flattenRepoPaths 返回去重后的路径列表", () => {
    expect(flattenRepoPaths(files)).toEqual([
      "src/filter.js",
      "README.md",
      "src/archiver.js",
      "docs/CHANGELOG.md",
      "config/default.json",
    ]);
    expect(flattenRepoPaths([])).toEqual([]);
  });
});

describe("仓库目录树构建", () => {
  it("按 / 生成文件夹层级，文件夹在前、同类按名称排序", () => {
    const tree = buildRepoTree(files);
    expect(names(tree)).toEqual(["d:config", "d:docs", "d:src", "f:README.md"]);
    const src = tree.find((node) => node.path === "src");
    expect(src?.type).toBe("folder");
    expect(names(src?.children ?? [])).toEqual(["f:archiver.js", "f:filter.js"]);
    const config = tree.find((node) => node.path === "config");
    expect(names(config?.children ?? [])).toEqual(["f:default.json"]);
  });

  it("深层目录递归建树，文件节点携带原始文件引用", () => {
    const tree = buildRepoTree([{ path: "a/b/c/d.js", language: "JavaScript", content: "x" }]);
    const a = tree[0];
    expect(a?.path).toBe("a");
    const file = a?.children[0]?.children[0]?.children[0];
    expect(file?.type).toBe("file");
    expect(file?.path).toBe("a/b/c/d.js");
    expect(file?.file?.content).toBe("x");
  });

  it("空数组返回空树", () => {
    expect(buildRepoTree([])).toEqual([]);
    expect(buildRepoTree(undefined)).toEqual([]);
  });
});

describe("默认选中文件与查找", () => {
  it("优先根目录 README.md，否则第一个文件；空列表返回 null", () => {
    expect(pickDefaultRepoFile(files)).toBe("README.md");
    expect(pickDefaultRepoFile([{ path: "src/a.js", content: "" }, { path: "readme.md", content: "" }])).toBe(
      "readme.md",
    );
    expect(pickDefaultRepoFile([{ path: "src/a.js", content: "" }, { path: "b.css", content: "" }])).toBe(
      "src/a.js",
    );
    expect(pickDefaultRepoFile([])).toBeNull();
    expect(pickDefaultRepoFile(undefined)).toBeNull();
  });

  it("按规范化路径查找文件", () => {
    expect(findRepoFile(files, "/src/filter.js")?.content).toBe("var a = 1;");
    expect(findRepoFile(files, "README.md")?.language).toBe("Markdown");
    expect(findRepoFile(files, "missing.md")).toBeNull();
    expect(findRepoFile(files, null)).toBeNull();
  });
});

describe("代码行拆分与展示辅助", () => {
  it("按行拆分，兼容 CRLF/CR，去掉末尾换行产生的空行", () => {
    expect(toCodeLines("a\nb")).toEqual(["a", "b"]);
    expect(toCodeLines("a\r\nb\r\n")).toEqual(["a", "b"]);
    expect(toCodeLines("a\rb")).toEqual(["a", "b"]);
    expect(toCodeLines("  indented\n\nend")).toEqual(["  indented", "", "end"]);
    expect(toCodeLines("")).toEqual([]);
    expect(toCodeLines(undefined)).toEqual([]);
  });

  it("提交短 hash 取前 7 位", () => {
    expect(shortCommitHash("9f3c2a1b7e")).toBe("9f3c2a1");
    expect(shortCommitHash("abc")).toBe("abc");
    expect(shortCommitHash("  ")).toBe("");
    expect(shortCommitHash(undefined)).toBe("");
  });

  it("语言优先取文件字段，缺失时按扩展名回退", () => {
    expect(repoFileLanguage({ path: "a.js", language: "JavaScript", content: "" })).toBe("JavaScript");
    expect(repoFileLanguage({ path: "src/archiver.js", content: "" })).toBe("JavaScript");
    expect(repoFileLanguage({ path: "css/style.css", content: "" })).toBe("CSS");
    expect(repoFileLanguage({ path: "index.html", content: "" })).toBe("HTML");
    expect(repoFileLanguage({ path: "README.md", content: "" })).toBe("Markdown");
    expect(repoFileLanguage({ path: "Makefile", content: "" })).toBe("Text");
    expect(guessRepoLanguage("data/matches.js")).toBe("JavaScript");
  });

  it("Issue 状态归一化", () => {
    expect(normalizeIssueStatus("open")).toBe("open");
    expect(normalizeIssueStatus("OPEN")).toBe("open");
    expect(normalizeIssueStatus("closed")).toBe("closed");
    expect(normalizeIssueStatus(" Closed ")).toBe("closed");
    expect(normalizeIssueStatus(undefined)).toBe("open");
  });
});

describe("Issue 条件可见与附件（M2）", () => {
  const issues: RepoIssue[] = [
    { id: 1, title: "普通 issue", author: "dev", status: "open", body: "b1" },
    {
      id: 2,
      title: "条件 issue",
      author: "dev",
      status: "open",
      body: "b2",
      condition: "flag:demoVisible",
      attachment: { name: "demo.img", sizeLabel: "1.2 MB", grantsFile: "demo.img", flag: "demoFlag" },
    },
    {
      id: 3,
      title: "默认 flag 附件",
      author: "dev",
      status: "open",
      attachment: { name: "plain.zip" },
    },
  ];

  it("condition 不满足时隐藏；满足时显示", () => {
    expect(getVisibleIssues(issues, {}).map((issue) => issue.id)).toEqual([1, 3]);
    expect(getVisibleIssues(issues, { demoVisible: true }).map((issue) => issue.id)).toEqual([1, 2, 3]);
    expect(getVisibleIssues(issues, { demoVisible: false }).map((issue) => issue.id)).toEqual([1, 3]);
    expect(getVisibleIssues(undefined, {})).toEqual([]);
  });

  it("附件 flag 键：attachment.flag 优先，否则 downloaded:<name>", () => {
    expect(issueAttachmentFlag(issues[1]!.attachment!)).toBe("demoFlag");
    expect(issueAttachmentFlag(issues[2]!.attachment!)).toBe("downloaded:plain.zip");
    expect(issueDownloadFlag(issues[1]!)).toBe("demoFlag");
    expect(issueDownloadFlag(issues[2]!)).toBe("downloaded:plain.zip");
    expect(issueDownloadFlag(issues[0]!)).toBeNull();
  });

  it("附件授予的桌面文件名：grantsFile 优先，否则附件名", () => {
    expect(issueGrantedFile(issues[1]!.attachment!)).toBe("demo.img");
    expect(issueGrantedFile(issues[2]!.attachment!)).toBe("plain.zip");
  });
});
