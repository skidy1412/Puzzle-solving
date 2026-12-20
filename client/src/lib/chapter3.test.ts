import { describe, expect, it } from "vitest";
import type {
  ChapterContent,
  ChapterState,
  Flags,
  GameFile,
  PhotoCompareConfig,
  PlayerState,
  RepoBranch,
} from "../api/types";
import {
  BOOT_FIRST_TRY_FLAG,
  LOGIN_FAIL_COUNT_FLAG,
  VSS_FAIL_COUNT_FLAG,
  classifySourceLine,
  computeBootFirstTry,
  computeDiffRows,
  findLoginAccount,
  findVisibleProgramFile,
  formatVssCheckoutStatus,
  getFlagCount,
  isCharacterLoginComplete,
  isDrawerCodeMatch,
  isFlagSolved,
  isPhotoCompareAvailable,
  mountImageProgress,
  mountVisibleLineCount,
  nextFlagCount,
  normalizeMountImageConfig,
  programWrongText,
  resolveChapter3Program,
  resolveChapterLogin,
  resolveChapterLoginFlag,
  resolvePhotoCompareOtherSrc,
  resolveProgramWindowTitle,
  resolveVssRestoredLabel,
} from "./chapter3";
import { fileSizeLabel } from "./files";
import {
  findRepoBranch,
  getVisibleRepoBranches,
  isRepoAttachmentDownloaded,
  repoAttachmentFlag,
} from "./repo";

const baseContent: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-03",
  title: "测试第三章",
  boot: { lines: [{ text: "boot line" }] },
  accounts: [
    { id: "user-a", displayName: "测试用户", avatar: "owner", isGuest: false, loginPuzzleId: "pz-test-boot" },
  ],
  files: [],
  puzzles: [],
  database: { name: "db", databases: ["db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
};

describe("CodeHub 分支可见性与附件 flag（§13.1）", () => {
  const branches: RepoBranch[] = [
    {
      name: "feature-x",
      showIfFlag: "filesRescued",
      commits: [
        {
          hash: "abcdef1234567",
          author: "user-b",
          message: "still here",
          time: "今天 03:12",
          attachment: { name: "disk.img", sizeLabel: "1.4 GB", statusText: "上传中断，已校验", flag: "imgDownloaded" },
        },
      ],
    },
    { name: "always-open", commits: [] },
  ];

  it("showIfFlag 未满足时分支不可见；为 true 后可见", () => {
    expect(getVisibleRepoBranches(branches, {}).map((b) => b.name)).toEqual(["always-open"]);
    expect(getVisibleRepoBranches(branches, { filesRescued: false }).map((b) => b.name)).toEqual(["always-open"]);
    expect(getVisibleRepoBranches(branches, { filesRescued: true }).map((b) => b.name)).toEqual([
      "feature-x",
      "always-open",
    ]);
  });

  it("过滤空名/重复分支与非法 commits，缺省 showIfFlag 始终可见", () => {
    const dirty = [
      { name: " ", commits: [] },
      { name: "dup", showIfFlag: "on", commits: [{ hash: "a", author: "x", message: "m", time: "t" }] },
      { name: "dup", commits: [] },
      { name: "noshow", commits: null as unknown as [] },
    ] as RepoBranch[];
    const visible = getVisibleRepoBranches(dirty, { on: true });
    expect(visible.map((b) => b.name)).toEqual(["dup", "noshow"]);
    expect(visible[0]?.commits).toHaveLength(1);
    expect(visible[1]?.commits).toEqual([]);
  });

  it("按名称查找分支；缺失/空白返回 null", () => {
    expect(findRepoBranch(branches, "feature-x")?.commits).toHaveLength(1);
    expect(findRepoBranch(branches, " missing ")).toBeNull();
    expect(findRepoBranch(branches, null)).toBeNull();
  });

  it("附件 flag 优先取 attachment.flag，否则 downloaded:<name>；按 flags 判定已下载", () => {
    expect(repoAttachmentFlag({ name: "disk.img", flag: "imgDownloaded" })).toBe("imgDownloaded");
    expect(repoAttachmentFlag({ name: "disk.img" })).toBe("downloaded:disk.img");
    expect(isRepoAttachmentDownloaded({ name: "disk.img", flag: "imgDownloaded" }, {})).toBe(false);
    expect(isRepoAttachmentDownloaded({ name: "disk.img", flag: "imgDownloaded" }, { imgDownloaded: true })).toBe(true);
    expect(isRepoAttachmentDownloaded({ name: "disk.img" }, { "downloaded:disk.img": true })).toBe(true);
    expect(isRepoAttachmentDownloaded(null, { imgDownloaded: true })).toBe(false);
  });
});

describe("第三章自定义登录配置与失败计数", () => {
  it("解析固定用户名登录配置；缺失时返回 null（沿用第一章登录界面）", () => {
    expect(resolveChapterLogin(baseContent)).toBeNull();
    const login = { fixedUsername: " user-a ", hintText: "提示：某个日子。", flag: " loggedIn " };
    const resolved = resolveChapterLogin({ ...baseContent, login });
    expect(resolved).toEqual({
      fixedUsername: "user-a",
      hintText: "提示：某个日子。",
      flag: "loggedIn",
    });
    expect(resolveChapterLogin({ ...baseContent, login: { fixedUsername: "  ", hintText: "x" } })).toBeNull();
  });

  it("按固定用户名匹配账户；否则回退首个有登录谜题的账户", () => {
    const login = resolveChapterLogin({ ...baseContent, login: { fixedUsername: "user-a", hintText: "h" } });
    expect(findLoginAccount(baseContent, login)?.id).toBe("user-a");
    const other = { ...baseContent, accounts: [...baseContent.accounts, { id: "guest", displayName: "g", avatar: "owner", isGuest: true, loginPuzzleId: null }] };
    const mismatch = findLoginAccount(other, { fixedUsername: "nobody", hintText: "h" });
    expect(mismatch?.id).toBe("user-a");
    expect(findLoginAccount(other, null)).toBeNull();
  });

  it("失败计数按 flag 累加（缺失/非法按 0 处理）", () => {
    expect(getFlagCount({}, LOGIN_FAIL_COUNT_FLAG)).toBe(0);
    expect(getFlagCount({ [LOGIN_FAIL_COUNT_FLAG]: "3" }, LOGIN_FAIL_COUNT_FLAG)).toBe(0);
    expect(getFlagCount({ [LOGIN_FAIL_COUNT_FLAG]: -2 }, LOGIN_FAIL_COUNT_FLAG)).toBe(0);
    expect(getFlagCount({ [LOGIN_FAIL_COUNT_FLAG]: 4 }, LOGIN_FAIL_COUNT_FLAG)).toBe(4);
    expect(nextFlagCount({}, LOGIN_FAIL_COUNT_FLAG)).toBe(1);
    expect(nextFlagCount({ [LOGIN_FAIL_COUNT_FLAG]: 4 }, LOGIN_FAIL_COUNT_FLAG)).toBe(5);
    expect(nextFlagCount({ [VSS_FAIL_COUNT_FLAG]: 2.9 }, VSS_FAIL_COUNT_FLAG)).toBe(3);
  });
});

describe("chen_ws.img 挂载进度", () => {
  it("规范化配置：enterChapterId 缺失无效；durationMs 缺省 2000；lines 过滤非字符串", () => {
    expect(normalizeMountImageConfig(null)).toBeNull();
    expect(normalizeMountImageConfig({ enterChapterId: "  " })).toBeNull();
    const normalized = normalizeMountImageConfig({
      enterChapterId: " chapter-next ",
      flag: " mounted ",
      lines: ["第一行", 42 as unknown as string, "第二行"],
    });
    expect(normalized).toEqual({
      enterChapterId: "chapter-next",
      flag: "mounted",
      durationMs: 2000,
      lines: ["第一行", "第二行"],
    });
    expect(normalizeMountImageConfig({ enterChapterId: "c", durationMs: 0, lines: [] })).toEqual({
      enterChapterId: "c",
      flag: null,
      durationMs: 0,
      lines: [],
    });
    expect(normalizeMountImageConfig({ enterChapterId: "c", durationMs: -5 })?.durationMs).toBe(2000);
  });

  it("进度与可见行数随 elapsed 推进；duration<=0 立即完成", () => {
    expect(mountImageProgress(0, 2000)).toBe(0);
    expect(mountImageProgress(1000, 2000)).toBe(50);
    expect(mountImageProgress(2500, 2000)).toBe(100);
    expect(mountImageProgress(0, 0)).toBe(100);
    expect(mountVisibleLineCount(0, 2000, 2)).toBe(1);
    expect(mountVisibleLineCount(1000, 2000, 2)).toBe(2);
    expect(mountVisibleLineCount(2000, 2000, 2)).toBe(2);
    expect(mountVisibleLineCount(0, 0, 3)).toBe(3);
    expect(mountVisibleLineCount(100, 2000, 0)).toBe(0);
  });
});

describe("程序 programId 分发（§13.2）", () => {
  it("全部第三章程序（含 audit-exe / cat-exe）均为已实现；未知/空返回 null", () => {
    for (const id of [
      "iomega",
      "vss",
      "diff-view",
      "image-compare",
      "drawer",
      "csv-table",
      "audit-log",
      "pdf-scan",
      "outlook",
      "scanpst",
      "audit-exe",
      "cat-exe",
    ]) {
      expect(resolveChapter3Program(id)).toBe("implemented");
    }
    expect(resolveChapter3Program("white-cat")).toBeNull();
    expect(resolveChapter3Program("return-exe")).toBeNull();
    expect(resolveChapter3Program("")).toBeNull();
    expect(resolveChapter3Program(undefined)).toBeNull();
  });

  it("窗口标题：Iomega / VSS / 扫描件 / Outlook 优先取内容配置，其余用文件名", () => {
    const content: ChapterContent = {
      ...baseContent,
      iomega: { windowTitle: "工具甲" },
      vss: { windowTitle: "工具乙" },
      signature: { title: " 扫描件甲 " },
      outlook: { title: "邮件客户端乙" },
    };
    expect(resolveProgramWindowTitle(content, { name: "iomega.exe", programId: "iomega" })).toBe("工具甲");
    expect(resolveProgramWindowTitle(content, { name: "vss.exe", programId: "vss" })).toBe("工具乙");
    expect(resolveProgramWindowTitle(content, { name: "scan.pdf", programId: "pdf-scan" })).toBe("扫描件甲");
    expect(resolveProgramWindowTitle(content, { name: "mail.exe", programId: "outlook" })).toBe("邮件客户端乙");
    expect(resolveProgramWindowTitle(content, { name: "导出记录.csv", programId: "csv-table" })).toBe("导出记录.csv");
    expect(resolveProgramWindowTitle({ ...baseContent }, { name: "iomega.exe", programId: "iomega" })).toBe("iomega.exe");
    expect(resolveProgramWindowTitle(content, { name: "对比窗口", programId: "diff-view" })).toBe("对比窗口");
    expect(
      resolveProgramWindowTitle({ ...baseContent, auditExe: { title: "审计器甲" } }, { name: "audit.exe", programId: "audit-exe" }),
    ).toBe("审计器甲");
    expect(resolveProgramWindowTitle(baseContent, { name: "猫.exe", programId: "cat-exe" })).toBe("猫.exe");
  });

  it("在可见文件中按 programId 或 id 查找程序文件（遵守 showIf）", () => {
    const files: GameFile[] = [
      { id: "diff", accountId: "user-a", parentId: null, scene: "s1", type: "program", name: "对比", programId: "diff-view", showIf: { flag: "restored" } },
    ];
    const content: ChapterContent = { ...baseContent, files, scenes: [{ id: "s1", wallpaper: "desk-frozen", icons: ["diff"] }] };
    expect(findVisibleProgramFile(content, "user-a", {}, "diff-view")).toBeNull();
    expect(findVisibleProgramFile(content, "user-a", { restored: true }, "diff-view")?.id).toBe("diff");
    expect(findVisibleProgramFile(content, "user-a", { restored: true }, "diff")?.id).toBe("diff");
    expect(findVisibleProgramFile(content, "user-a", { restored: true }, "unknown")).toBeNull();
    expect(findVisibleProgramFile(content, "user-a", { restored: true }, "")).toBeNull();
  });
});

describe("源码对比行分类与并排 diff", () => {
  it("classifySourceLine：+ / - / @@ / 普通", () => {
    expect(classifySourceLine("+added")).toBe("add");
    expect(classifySourceLine("-removed")).toBe("del");
    expect(classifySourceLine("@@ -1 +1 @@")).toBe("hunk");
    expect(classifySourceLine("  context")).toBe("context");
  });

  it("computeDiffRows：相同行、删除行、新增行与成块替换逐行配对", () => {
    const rows = computeDiffRows("a\nb\nc\n", "a\nB1\nB2\nc\n");
    expect(rows).toEqual([
      { left: { text: "a", kind: "same" }, right: { text: "a", kind: "same" } },
      { left: { text: "b", kind: "removed" }, right: { text: "B1", kind: "added" } },
      { left: null, right: { text: "B2", kind: "added" } },
      { left: { text: "c", kind: "same" }, right: { text: "c", kind: "same" } },
    ]);
  });

  it("computeDiffRows：纯新增/纯删除/空输入/末尾换行兼容", () => {
    expect(computeDiffRows("", "x")).toEqual([{ left: null, right: { text: "x", kind: "added" } }]);
    expect(computeDiffRows("x", "")).toEqual([{ left: { text: "x", kind: "removed" }, right: null }]);
    expect(computeDiffRows("", "")).toEqual([]);
    expect(computeDiffRows("k\r\n", "k")).toEqual([
      { left: { text: "k", kind: "same" }, right: { text: "k", kind: "same" } },
    ]);
  });
});

describe("合影对照 / 抽屉 / VSS 文案", () => {
  const config: PhotoCompareConfig = {
    fileId: "img",
    otherChapterId: "chapter-01",
    otherFileId: "other.png",
    label: "对照",
    line: "同一行字。",
    flag: "compared",
    requireChapterFlag: { chapterId: "chapter-01", flag: "sent" },
  };
  const stateWith = (chapters: Record<string, Flags>): PlayerState => {
    const out: Record<string, ChapterState> = {};
    for (const [id, flags] of Object.entries(chapters)) {
      out[id] = {
        unlockedAccounts: [],
        solvedPuzzles: [],
        currentAccountId: null,
        readEmails: [],
        flags,
        notes: "",
        stats: { wrongAttempts: 0, hintsUsed: 0 },
      };
    }
    return { schemaVersion: 1, currentChapterId: "chapter-03", settings: { volume: 0.5, muted: false }, chapters: out };
  };

  it("isPhotoCompareAvailable：需对应章节存在且 flag 为 true；无 require 时可用", () => {
    expect(isPhotoCompareAvailable(null, stateWith({}))).toBe(false);
    expect(isPhotoCompareAvailable({ ...config, requireChapterFlag: undefined }, stateWith({}))).toBe(true);
    expect(isPhotoCompareAvailable(config, stateWith({}))).toBe(false);
    expect(isPhotoCompareAvailable(config, stateWith({ "chapter-01": { sent: false } }))).toBe(false);
    expect(isPhotoCompareAvailable(config, stateWith({ "chapter-01": { sent: true } }))).toBe(true);
  });

  it("resolvePhotoCompareOtherSrc：相对文件名拼内容素材路径；绝对路径原样返回", () => {
    expect(resolvePhotoCompareOtherSrc(config)).toBe("/content-assets/chapter-01/other.png");
    expect(resolvePhotoCompareOtherSrc({ ...config, otherSrc: "/content-assets/chapter-01/explicit.png" })).toBe(
      "/content-assets/chapter-01/explicit.png",
    );
    expect(resolvePhotoCompareOtherSrc({ ...config, otherFileId: "/abs/path.png" })).toBe("/abs/path.png");
    expect(resolvePhotoCompareOtherSrc({ ...config, otherFileId: "https://example.invalid/a.png" })).toBe(
      "https://example.invalid/a.png",
    );
    expect(resolvePhotoCompareOtherSrc({ ...config, otherFileId: "" })).toBeNull();
    expect(resolvePhotoCompareOtherSrc({ ...config, otherChapterId: "", otherFileId: "a.png" })).toBeNull();
  });

  it("抽屉密码客户端比对：去首尾空白后完全一致；配置缺失返回 false", () => {
    const drawer = { code: "4-digit-code", wrongText: "no" };
    expect(isDrawerCodeMatch(drawer, "  4-digit-code ")).toBe(true);
    expect(isDrawerCodeMatch(drawer, "4-digit-cod")).toBe(false);
    expect(isDrawerCodeMatch(drawer, "4-DIGIT-CODE")).toBe(false);
    expect(isDrawerCodeMatch({ code: "  " }, "")).toBe(false);
    expect(isDrawerCodeMatch(null, "anything")).toBe(false);
  });

  it("VSS 状态文案与恢复条目名称", () => {
    expect(formatVssCheckoutStatus({ checkedOutBy: "user-a", checkedOutAt: "2003-01-02" })).toBe(
      "已签出（user-a，2003-01-02），未签入",
    );
    expect(formatVssCheckoutStatus({ checkedOutBy: "user-a" })).toBe("已签出（user-a），未签入");
    expect(formatVssCheckoutStatus({})).toBe("已签出，未签入");
    expect(resolveVssRestoredLabel({ ...baseContent, diff: { leftLabel: "旧版文件 (v0.9)" }, vss: { fileName: "code.cpp" } })).toBe(
      "旧版文件 (v0.9)",
    );
    expect(resolveVssRestoredLabel({ ...baseContent, vss: { fileName: "code.cpp" } })).toBe("code.cpp（已恢复）");
  });

  it("fileSizeLabel：meta.sizeLabel 优先（第三章属性/列表一致），其次 size/文本长度", () => {
    const base = { id: "f", accountId: "u", parentId: null, type: "program" as const, name: "f.csv" };
    expect(fileSizeLabel({ ...base, meta: { sizeLabel: " 1,284 KB " } })).toBe("1,284 KB");
    expect(fileSizeLabel({ ...base, meta: { size: 10 } })).toBe("10 字节");
    expect(fileSizeLabel({ ...base, meta: {} })).toBe("—");
    expect(fileSizeLabel({ ...base, type: "folder", meta: { sizeLabel: "1 KB" } })).toBe("—");
  });

  it("isFlagSolved / programWrongText 兜底", () => {
    expect(isFlagSolved({ f: true }, "f")).toBe(true);
    expect(isFlagSolved({ f: "true" }, "f")).toBe(false);
    expect(isFlagSolved({}, "")).toBe(false);
    expect(isFlagSolved({}, null)).toBe(false);
    expect(programWrongText("  错误提示 ")).toBe("错误提示");
    expect(programWrongText(undefined)).toBe("未确认。");
  });
});

describe("BUG-416-07：第三章登录完成判定与首次答对快照", () => {
  const login = { fixedUsername: "user-a", hintText: "提示", flag: "chenLoggedIn" };
  const account = baseContent.accounts[0]!;

  it("resolveChapterLoginFlag：内容 flag 优先，缺省 chenLoggedIn", () => {
    expect(resolveChapterLoginFlag(login)).toBe("chenLoggedIn");
    expect(resolveChapterLoginFlag({ fixedUsername: "x", hintText: "" })).toBe("chenLoggedIn");
    expect(resolveChapterLoginFlag(null)).toBe("chenLoggedIn");
    expect(BOOT_FIRST_TRY_FLAG).toBe("bootFirstTry");
  });

  it("isCharacterLoginComplete：登录 flag / 账户已解锁 / 登录谜题已解出 任一满足即完成", () => {
    expect(isCharacterLoginComplete(null, account, { chenLoggedIn: true })).toBe(false);
    expect(isCharacterLoginComplete(login, null, { chenLoggedIn: true })).toBe(false);
    expect(isCharacterLoginComplete(login, account, { chenLoggedIn: true })).toBe(true);
    expect(isCharacterLoginComplete(login, account, {})).toBe(false);
    expect(isCharacterLoginComplete(login, account, {}, ["user-a"])).toBe(true);
    expect(isCharacterLoginComplete(login, account, {}, [], ["pz-test-boot"])).toBe(true);
    expect(isCharacterLoginComplete(login, account, {}, ["other"], ["other-puzzle"])).toBe(false);
  });

  it("computeBootFirstTry：失败次数缺省或为 0 → true；有失败 → false", () => {
    expect(computeBootFirstTry({})).toBe(true);
    expect(computeBootFirstTry({ loginFailCount: 0 })).toBe(true);
    expect(computeBootFirstTry({ loginFailCount: 1 })).toBe(false);
    expect(computeBootFirstTry({ loginFailCount: 3 })).toBe(false);
    expect(computeBootFirstTry(null)).toBe(true);
  });
});
