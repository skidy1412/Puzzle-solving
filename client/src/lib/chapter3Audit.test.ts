import { describe, expect, it } from "vitest";
import type { AuditExeConfig, ChapterState, Flags, GameFile } from "../api/types";
import {
  AUDIT_EVIDENCE_REMOVED_PREFIX,
  AUDIT_REDUNDANT_COUNT_FLAG,
  AUDIT_UNTRUSTED_MARKER,
  EMPTY_AUDIT_SESSION,
  auditSolvedFlags,
  buildAuditEvidenceCardBack,
  deriveAuditRules,
  evaluateAuditCheck,
  evaluateAuditCommit,
  executeAuditCommand,
  findForgedAuditCard,
  formatAuditRedundantText,
  isAuditCardAvailable,
  isAuditCardFile,
  parseAuditCommand,
  parseAuditRejectionKey,
  type AuditSessionState,
} from "./chapter3Audit";

// 全部测试数据为伪造（卡号/文案都不对应真实章节内容），用于证明逻辑由内容键名驱动。
const fakeConfig: AuditExeConfig = {
  versionText: "tool v0.1 (test)",
  prompt: "t>",
  helpText: "h1 / h2 / h3",
  loadedText: "已载入 6 张测试卡",
  notLoadedText: "尚未载入",
  unknownText: "不认识这条命令",
  invalidCardText: "卡号无效",
  cards: [
    { id: 1, title: "卡一", checkLine: "线一" },
    { id: 2, title: "卡二", checkLine: "线二" },
    { id: 3, title: "卡三", checkLine: "线三" },
    { id: 7, title: "卡七", checkLine: "线七" },
    { id: 8, title: "卡八", checkLine: "线八" },
    { id: 9, title: "卡九", checkLine: "线九", forgedFlag: "tamperedFlag" },
  ],
  redundant: [1, 8],
  rejections: {
    has2: "禁入二",
    missing7: "缺七",
    missing9: "缺九",
  },
  rejectionOrder: ["has2", "missing7", "missing9"],
  successText: "成立",
  redundantText: "多出 {n} 项",
  puzzleId: "pz-test-audit",
  flag: "testChainBuilt",
  card4Back: {
    pencilLine: "铅笔一行",
    ch1Flag: "firstFlag",
    ch1Line: "一章批注",
    ch2Flag: "secondFlag",
    ch2Line: "二章批注",
    bothCatLine: "猫说的一行",
  },
  debug: {
    trigger: "debug",
    lines: ["[dbg] 第一行", "  第二行"],
    flag: "testDebugSeen",
  },
};

const chapterState = (flags: Flags): ChapterState => ({
  unlockedAccounts: [],
  solvedPuzzles: [],
  currentAccountId: null,
  readEmails: [],
  flags,
  notes: "",
  stats: { wrongAttempts: 0, hintsUsed: 0 },
});

describe("audit.exe 驳回规则推导（由 rejections / rejectionOrder 键名，不硬编码卡号）", () => {
  it("hasN → forbidden（禁入卡），missingN → required（必需卡）；未知键返回 null", () => {
    expect(parseAuditRejectionKey("has2")).toEqual({ kind: "forbidden", cardId: 2 });
    expect(parseAuditRejectionKey("missing7")).toEqual({ kind: "required", cardId: 7 });
    expect(parseAuditRejectionKey("HAS12")).toEqual({ kind: "forbidden", cardId: 12 });
    expect(parseAuditRejectionKey("missing")).toBeNull();
    expect(parseAuditRejectionKey("hasX")).toBeNull();
    expect(parseAuditRejectionKey("other3")).toBeNull();
  });

  it("按 rejectionOrder 排序；未列入顺序的键追加在后；不存在的键跳过", () => {
    const config: AuditExeConfig = {
      rejections: { missing9: "缺九", has2: "禁入二", missing7: "缺七" },
      rejectionOrder: ["missing9", "nope", "has2"],
    };
    const rules = deriveAuditRules(config);
    expect(rules.map((rule) => rule.key)).toEqual(["missing9", "has2", "missing7"]);
    expect(rules.map((rule) => rule.kind)).toEqual(["required", "forbidden", "required"]);
    expect(rules.map((rule) => rule.cardId)).toEqual([9, 2, 7]);
  });

  it("不同卡号（如 12/3）同样生效，证明无硬编码", () => {
    const config: AuditExeConfig = {
      rejections: { missing12: "缺十二", has3: "含三" },
      rejectionOrder: ["has3", "missing12"],
    };
    const rules = deriveAuditRules(config);
    expect(rules).toEqual([
      { key: "has3", kind: "forbidden", cardId: 3, text: "含三" },
      { key: "missing12", kind: "required", cardId: 12, text: "缺十二" },
    ]);
    expect(evaluateAuditCommit([12, 3], config)).toMatchObject({ kind: "rejected", rule: { key: "has3" } });
    expect(evaluateAuditCommit([12], config)).toMatchObject({ kind: "accepted", input: "12" });
  });
});

describe("audit.exe 命令解析", () => {
  it("大小写不敏感 / trim / 连续空格规范化", () => {
    expect(parseAuditCommand("  HELP  ")).toEqual({ type: "help" });
    expect(parseAuditCommand("Load    Evidence")).toEqual({ type: "load" });
    expect(parseAuditCommand("  COMMIT ")).toEqual({ type: "commit" });
    expect(parseAuditCommand(" check   7 ")).toEqual({ type: "check", arg: "7" });
    expect(parseAuditCommand("check")).toEqual({ type: "check", arg: "" });
    expect(parseAuditCommand("Debug")).toEqual({ type: "debug" });
    expect(parseAuditCommand("EXIT")).toEqual({ type: "exit" });
  });

  it("空输入、未知命令、自定义 debug 触发词", () => {
    expect(parseAuditCommand("   ")).toEqual({ type: "empty" });
    expect(parseAuditCommand("")).toEqual({ type: "empty" });
    expect(parseAuditCommand("ls -la")).toEqual({ type: "unknown", raw: "ls -la" });
    expect(parseAuditCommand("RoOm", "room")).toEqual({ type: "debug" });
    expect(parseAuditCommand("debug", "room")).toEqual({ type: "debug" });
    expect(parseAuditCommand("check  x")).toEqual({ type: "check", arg: "x" });
  });
});

describe("audit.exe load / check toggle", () => {
  const loaded: AuditSessionState = { loaded: true, evidence: [] };

  it("未载入时 check 返回 not-loaded", () => {
    expect(evaluateAuditCheck("7", EMPTY_AUDIT_SESSION, fakeConfig.cards)).toEqual({ kind: "not-loaded" });
  });

  it("非法卡号（非数字 / 0 / 超 99 / 不存在）→ invalid-card", () => {
    for (const arg of ["abc", "", "0", "100", "9999", "5", "-7", "7.5"]) {
      expect(evaluateAuditCheck(arg, loaded, fakeConfig.cards)).toEqual({ kind: "invalid-card" });
    }
  });

  it("加入与再次 check 移出（toggle）", () => {
    const first = evaluateAuditCheck("07", loaded, fakeConfig.cards);
    expect(first.kind).toBe("added");
    if (first.kind !== "added") return;
    expect(first.card.id).toBe(7);
    expect(first.state.evidence).toEqual([7]);

    const second = evaluateAuditCheck("7", first.state, fakeConfig.cards);
    expect(second.kind).toBe("removed");
    if (second.kind !== "removed") return;
    expect(second.state.evidence).toEqual([]);
    expect(second.card.title).toBe("卡七");
  });
});

describe("audit.exe commit 本地判定（驳回顺序 / 冗余计数 / 输入规范化）", () => {
  it("按 rejectionOrder 优先：含禁入卡先于缺必需卡", () => {
    const result = evaluateAuditCommit([2], fakeConfig);
    expect(result).toMatchObject({ kind: "rejected", rule: { key: "has2" }, text: "禁入二" });
    const both = evaluateAuditCommit([2, 7], fakeConfig);
    expect(both).toMatchObject({ kind: "rejected", rule: { key: "has2" } });
  });

  it("缺卡按顺序命中第一个：缺 7 先于缺 9；空集合也走驳回逻辑", () => {
    expect(evaluateAuditCommit([9], fakeConfig)).toMatchObject({ kind: "rejected", rule: { key: "missing7" }, text: "缺七" });
    expect(evaluateAuditCommit([], fakeConfig)).toMatchObject({ kind: "rejected", rule: { key: "missing7" } });
    expect(evaluateAuditCommit([7], fakeConfig)).toMatchObject({ kind: "rejected", rule: { key: "missing9" }, text: "缺九" });
  });

  it("通过：卡号升序 join(',')，冗余卡计数（允许冗余，不拒绝）", () => {
    expect(evaluateAuditCommit([9, 7], fakeConfig)).toEqual({ kind: "accepted", input: "7,9", redundantCount: 0 });
    expect(evaluateAuditCommit([9, 8, 7, 1, 3], fakeConfig)).toEqual({
      kind: "accepted",
      input: "1,3,7,8,9",
      redundantCount: 2,
    });
  });

  it("redundantText 的 {n} 替换；count <= 0 不打印", () => {
    expect(formatAuditRedundantText("多出 {n} 项", 2)).toBe("多出 2 项");
    expect(formatAuditRedundantText("冗余 {n}/{n}", 3)).toBe("冗余 3/3");
    expect(formatAuditRedundantText("多出 {n} 项", 0)).toBeNull();
    expect(formatAuditRedundantText(undefined, 0)).toBeNull();
  });
});

describe("audit.exe 纯命令执行（help / load / check / commit / debug / exit / unknown）", () => {
  const ctx = (session: AuditSessionState, extra: { alreadySolved?: boolean; submitted?: boolean } = {}) => ({
    config: fakeConfig,
    session,
    alreadySolved: extra.alreadySolved === true,
    submitted: extra.submitted === true,
  });

  it("help 只输出 helpText（不列 debug）", () => {
    const result = executeAuditCommand({ type: "help" }, ctx(EMPTY_AUDIT_SESSION));
    expect(result.lines).toEqual([{ kind: "output", text: "h1 / h2 / h3" }]);
    expect(result.lines.map((l) => l.text).join("\n")).not.toContain("debug");
    expect(result.lines.map((l) => l.text).join("\n")).not.toContain("[dbg]");
  });

  it("load 写 loaded 并打印 loadedText；再次 load 仍打印且保留已选证据", () => {
    const first = executeAuditCommand({ type: "load" }, ctx(EMPTY_AUDIT_SESSION));
    expect(first.session).toEqual({ loaded: true, evidence: [] });
    expect(first.lines).toEqual([{ kind: "output", text: "已载入 6 张测试卡" }]);

    const second = executeAuditCommand({ type: "load" }, ctx({ loaded: true, evidence: [7] }));
    expect(second.session).toEqual({ loaded: true, evidence: [7] });
    expect(second.lines).toEqual([{ kind: "output", text: "已载入 6 张测试卡" }]);
  });

  it("check 未载入 → notLoadedText；加入打印 checkLine；移出打印中性提示", () => {
    const notLoaded = executeAuditCommand({ type: "check", arg: "7" }, ctx(EMPTY_AUDIT_SESSION));
    expect(notLoaded.lines).toEqual([{ kind: "output", text: "尚未载入" }]);

    const invalid = executeAuditCommand({ type: "check", arg: "5" }, ctx({ loaded: true, evidence: [] }));
    expect(invalid.lines).toEqual([{ kind: "warn", text: "卡号无效" }]);
    expect(invalid.session.evidence).toEqual([]);

    const added = executeAuditCommand({ type: "check", arg: "7" }, ctx({ loaded: true, evidence: [] }));
    expect(added.lines).toEqual([{ kind: "output", text: "线七" }]);
    expect(added.session.evidence).toEqual([7]);

    const removed = executeAuditCommand({ type: "check", arg: "7" }, ctx({ loaded: true, evidence: [7, 9] }));
    expect(removed.lines).toEqual([{ kind: "output", text: `${AUDIT_EVIDENCE_REMOVED_PREFIX}卡七` }]);
    expect(removed.session.evidence).toEqual([9]);
  });

  it("commit：未载入 → notLoadedText；本地驳回不调用 validate；通过返回 validate 参数", () => {
    const notLoaded = executeAuditCommand({ type: "commit" }, ctx(EMPTY_AUDIT_SESSION));
    expect(notLoaded.lines).toEqual([{ kind: "output", text: "尚未载入" }]);
    expect(notLoaded.validate).toBeNull();

    const rejected = executeAuditCommand({ type: "commit" }, ctx({ loaded: true, evidence: [2, 7, 9] }));
    expect(rejected.lines).toEqual([{ kind: "warn", text: "禁入二" }]);
    expect(rejected.validate).toBeNull();

    const accepted = executeAuditCommand({ type: "commit" }, ctx({ loaded: true, evidence: [9, 1, 7, 8] }));
    expect(accepted.lines).toEqual([]);
    expect(accepted.validate).toEqual({ input: "1,7,8,9", redundantCount: 2 });
  });

  it("已成立后再次 commit：打印 successText，未提交时打开通道（不重复校验）", () => {
    const open = executeAuditCommand({ type: "commit" }, ctx(EMPTY_AUDIT_SESSION, { alreadySolved: true }));
    expect(open.lines).toEqual([{ kind: "ok", text: "成立" }]);
    expect(open.validate).toBeNull();
    expect(open.openBridge).toBe(true);

    const submitted = executeAuditCommand({ type: "commit" }, ctx(EMPTY_AUDIT_SESSION, { alreadySolved: true, submitted: true }));
    expect(submitted.lines).toEqual([{ kind: "ok", text: "成立" }]);
    expect(submitted.openBridge).toBe(false);
  });

  it("debug 逐行输出并返回 debug flag；自定义触发词", () => {
    const result = executeAuditCommand({ type: "debug" }, ctx(EMPTY_AUDIT_SESSION));
    expect(result.lines).toEqual([
      { kind: "debug", text: "[dbg] 第一行" },
      { kind: "debug", text: "  第二行" },
    ]);
    expect(result.writeDebugFlag).toBe("testDebugSeen");
    expect(result.session).toEqual(EMPTY_AUDIT_SESSION);
  });

  it("exit / unknown / empty", () => {
    expect(executeAuditCommand({ type: "exit" }, ctx(EMPTY_AUDIT_SESSION)).exit).toBe(true);
    const unknown = executeAuditCommand({ type: "unknown", raw: "ls" }, ctx(EMPTY_AUDIT_SESSION));
    expect(unknown.lines).toEqual([{ kind: "warn", text: "不认识这条命令" }]);
    const empty = executeAuditCommand({ type: "empty" }, ctx(EMPTY_AUDIT_SESSION));
    expect(empty.lines).toEqual([]);
    expect(empty.session).toEqual(EMPTY_AUDIT_SESSION);
  });
});

describe("证据卡背面跨章批注（只读 chapter-01 / chapter-02）", () => {
  const forgedFile = {
    id: "evidence-9",
    name: "卡09_假卡.txt",
    content: "原始正文",
    meta: { description: "证据卡 9 · 假卡" },
  };
  const plainFile = {
    id: "evidence-7",
    name: "卡07_卡七.txt",
    content: "普通正文",
    meta: { description: "证据卡 7" },
  };

  it("找出带 forgedFlag 的卡并与对应文件匹配", () => {
    expect(findForgedAuditCard(fakeConfig)?.id).toBe(9);
    expect(isAuditCardFile(forgedFile, { id: 9, title: "x", checkLine: "x" })).toBe(true);
    expect(isAuditCardFile({ id: "evidence-1", name: "anything", meta: {} }, { id: 1, title: "x", checkLine: "x" })).toBe(true);
    expect(isAuditCardFile({ id: "foo", name: "卡03_签字.txt", meta: {} }, { id: 3, title: "x", checkLine: "x" })).toBe(true);
    expect(isAuditCardFile(plainFile, { id: 9, title: "x", checkLine: "x" })).toBe(false);
  });

  it("未标记不可信 / 非目标文件：保持原文", () => {
    expect(buildAuditEvidenceCardBack(forgedFile, fakeConfig, {}, {})).toEqual({
      annotated: false,
      appendedLines: [],
      displayContent: "原始正文",
    });
    expect(buildAuditEvidenceCardBack(forgedFile, fakeConfig, { tamperedFlag: false }, {})).toEqual({
      annotated: false,
      appendedLines: [],
      displayContent: "原始正文",
    });
    expect(
      buildAuditEvidenceCardBack(plainFile, fakeConfig, { tamperedFlag: true }, {}),
    ).toEqual({ annotated: false, appendedLines: [], displayContent: "普通正文" });
  });

  it("仅本卡不可信：追加标记与铅笔行（不含跨章行、不含 bothCatLine）", () => {
    const result = buildAuditEvidenceCardBack(forgedFile, fakeConfig, { tamperedFlag: true }, {});
    expect(result.annotated).toBe(true);
    expect(result.appendedLines).toEqual([AUDIT_UNTRUSTED_MARKER, "铅笔一行"]);
    expect(result.displayContent).toBe(`原始正文\n\n${AUDIT_UNTRUSTED_MARKER}\n铅笔一行`);
    expect(result.displayContent).not.toContain("猫说的一行");
  });

  it("跨章只读：chapter-01 / chapter-02 flags 为 true 时依次追加；缺失时静默降级；不改写入参", () => {
    const chapters: Record<string, ChapterState> = {
      "chapter-01": chapterState({ firstFlag: true }),
      "chapter-02": chapterState({ secondFlag: false }),
    };
    const snapshot = JSON.stringify(chapters);
    const onlyCh1 = buildAuditEvidenceCardBack(forgedFile, fakeConfig, { tamperedFlag: true }, chapters);
    expect(onlyCh1.appendedLines).toEqual([AUDIT_UNTRUSTED_MARKER, "铅笔一行", "一章批注"]);
    expect(JSON.stringify(chapters)).toBe(snapshot);

    const both = buildAuditEvidenceCardBack(forgedFile, fakeConfig, { tamperedFlag: true }, {
      "chapter-01": chapterState({ firstFlag: true }),
      "chapter-02": chapterState({ secondFlag: true }),
    });
    expect(both.appendedLines).toEqual([AUDIT_UNTRUSTED_MARKER, "铅笔一行", "一章批注", "二章批注"]);
    expect(both.displayContent).toContain("二章批注");
    expect(both.displayContent).not.toContain("猫说的一行");
  });

  it("原文已含标记时不重复追加", () => {
    const file = { ...forgedFile, content: `正文\n${AUDIT_UNTRUSTED_MARKER}` };
    const result = buildAuditEvidenceCardBack(file, fakeConfig, { tamperedFlag: true }, {});
    expect(result.appendedLines).toEqual(["铅笔一行"]);
    expect(result.appendedLines.filter((line) => line === AUDIT_UNTRUSTED_MARKER)).toHaveLength(0);
  });
});

describe("T-417 audit 证据卡可见性门控（防跳过第二幕）与冗余记录", () => {
  const evidenceFiles: GameFile[] = [
    { id: "evidence", accountId: "u1", parentId: null, type: "folder", name: "证据", showIf: { flag: "forgedFlag" } },
    { id: "evidence-1", accountId: "u1", parentId: "evidence", type: "text", name: "卡01_甲.txt" },
    { id: "evidence-2", accountId: "u1", parentId: "evidence", type: "text", name: "卡02_乙.txt", showIf: { flag: "secondVisible" } },
    { id: "evidence-3", accountId: "u1", parentId: "evidence", type: "text", name: "卡03_丙.txt", showIf: { flag: "sigFlag" } },
    { id: "evidence-7", accountId: "u1", parentId: "evidence", type: "text", name: "卡07_庚.txt" },
    { id: "evidence-9", accountId: "u1", parentId: "evidence", type: "text", name: "卡09_壬.txt", showIf: { flag: "tamperedFlag" } },
  ];
  const ctx = (session: AuditSessionState, flags: Flags, files: readonly GameFile[] = evidenceFiles) => ({
    config: fakeConfig,
    session,
    alreadySolved: false,
    submitted: false,
    files,
    flags,
  });

  it("isAuditCardAvailable：文件缺失 / 自身 showIf 未满足 / 上级文件夹 showIf 未满足均不可用", () => {
    const card1 = { id: 1, title: "卡一", checkLine: "x" };
    const card3 = { id: 3, title: "卡三", checkLine: "x" };
    const card8 = { id: 8, title: "卡八", checkLine: "x" };
    const card9 = { id: 9, title: "卡九", checkLine: "x" };
    expect(isAuditCardAvailable(card1, evidenceFiles, { forgedFlag: true })).toBe(true);
    expect(isAuditCardAvailable(card1, evidenceFiles, {})).toBe(false);
    expect(isAuditCardAvailable(card3, evidenceFiles, { forgedFlag: true })).toBe(false);
    expect(isAuditCardAvailable(card3, evidenceFiles, { forgedFlag: true, sigFlag: true })).toBe(true);
    expect(isAuditCardAvailable(card8, evidenceFiles, { forgedFlag: true, sigFlag: true, tamperedFlag: true })).toBe(false);
    expect(isAuditCardAvailable(card9, evidenceFiles, { forgedFlag: true })).toBe(false);
    expect(isAuditCardAvailable(card9, evidenceFiles, { forgedFlag: true, tamperedFlag: true })).toBe(true);
    expect(isAuditCardAvailable(card1, [], { forgedFlag: true })).toBe(false);
    expect(isAuditCardAvailable(null, evidenceFiles, { forgedFlag: true })).toBe(false);
  });

  it("check 仅允许当前可见卡：未满足 showIf 的卡返回 invalidCardText 且不加入集合", () => {
    const loaded: AuditSessionState = { loaded: true, evidence: [] };
    const hidden = executeAuditCommand({ type: "check", arg: "3" }, ctx(loaded, { forgedFlag: true }));
    expect(hidden.lines).toEqual([{ kind: "warn", text: "卡号无效" }]);
    expect(hidden.session.evidence).toEqual([]);

    const missingFile = executeAuditCommand({ type: "check", arg: "8" }, ctx(loaded, { forgedFlag: true, sigFlag: true }));
    expect(missingFile.lines).toEqual([{ kind: "warn", text: "卡号无效" }]);
    expect(missingFile.session.evidence).toEqual([]);

    const visible = executeAuditCommand({ type: "check", arg: "3" }, ctx(loaded, { forgedFlag: true, sigFlag: true }));
    expect(visible.lines).toEqual([{ kind: "output", text: "线三" }]);
    expect(visible.session.evidence).toEqual([3]);

    const folderHidden = executeAuditCommand({ type: "check", arg: "1" }, ctx(loaded, { sigFlag: true }));
    expect(folderHidden.lines).toEqual([{ kind: "warn", text: "卡号无效" }]);
    expect(folderHidden.session.evidence).toEqual([]);
  });

  it("commit 仅对可用集合判定：不可见卡被忽略（不能靠隐藏卡凑数或绕过）", () => {
    const loaded: AuditSessionState = { loaded: true, evidence: [1, 2, 7] };
    // 所有卡均不可见（文件夹 showIf 未满足）→ 可用集合为空 → 缺 7
    const rejected = executeAuditCommand({ type: "commit" }, ctx(loaded, {}));
    expect(rejected.validate).toBeNull();
    expect(rejected.lines).toEqual([{ kind: "warn", text: "缺七" }]);

    // 仅 7 可见时，禁入卡 2 不可计入集合
    const partial = executeAuditCommand({ type: "commit" }, ctx({ loaded: true, evidence: [1, 2, 7] }, { forgedFlag: true }));
    expect(partial.validate).toBeNull();
    expect(partial.lines).toEqual([{ kind: "warn", text: "缺九" }]);

    const ok = executeAuditCommand(
      { type: "commit" },
      ctx({ loaded: true, evidence: [9, 7] }, { forgedFlag: true, sigFlag: true, tamperedFlag: true }),
    );
    expect(ok.validate).toEqual({ input: "7,9", redundantCount: 0 });

    const redundant = executeAuditCommand(
      { type: "commit" },
      ctx({ loaded: true, evidence: [1, 7, 9] }, { forgedFlag: true, sigFlag: true, tamperedFlag: true }),
    );
    expect(redundant.validate).toEqual({ input: "1,7,9", redundantCount: 1 });
    expect(AUDIT_REDUNDANT_COUNT_FLAG).toBe("auditRedundantCount");
    expect(auditSolvedFlags("testChainBuilt", 1)).toEqual({ testChainBuilt: true, auditRedundantCount: 1 });
    expect(auditSolvedFlags("testChainBuilt", 0)).toEqual({ testChainBuilt: true, auditRedundantCount: 0 });
    expect(auditSolvedFlags("  ", Number.NaN)).toEqual({ auditRedundantCount: 0 });
  });
});
