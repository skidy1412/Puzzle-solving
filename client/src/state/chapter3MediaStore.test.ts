import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, ChapterState, ChapterSummary, GameFile, PlayerState } from "../api/types";
import { getChapterContent, putPlayerState, validatePuzzle } from "../api/client";
import {
  appendNoteLine,
  auditRowInput,
  getVisibleCallLog,
  getVisibleDeletedMail,
  isOutlookRepaired,
  normalizeSignatureDate,
  shouldShowForgeryPrompt,
} from "../lib/chapter3Media";
import { getAccountFiles } from "../lib/files";
import { useGameStore } from "./gameStore";
import { useUiStore } from "./uiStore";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    validatePuzzle: vi.fn(),
    putPlayerState: vi.fn(),
    getChapters: vi.fn(),
    getChapterContent: vi.fn(),
    getPlayerState: vi.fn(),
  };
});

const mockedPut = vi.mocked(putPlayerState);
const mockedGetContent = vi.mocked(getChapterContent);
const mockedValidate = vi.mocked(validatePuzzle);

// 全部测试数据均为伪造（不对应真实章节内容/答案）。

const chapters: ChapterSummary[] = [
  { id: "chapter-01", title: "第一章", description: "", order: 1 },
  { id: "chapter-02", title: "第二章", description: "", order: 2 },
  { id: "chapter-03", title: "第三章", description: "", order: 3 },
];

const account = {
  id: "user-a",
  displayName: "测试用户",
  avatar: "owner",
  isGuest: false,
  loginPuzzleId: "pz-test-boot",
};

function file(partial: Partial<GameFile> & Pick<GameFile, "id" | "name" | "type">): GameFile {
  return { accountId: "user-a", parentId: null, scene: "chen", ...partial };
}

const files: GameFile[] = [
  file({ id: "export.csv", name: "导出记录.csv", type: "program", programId: "csv-table" }),
  file({ id: "audit-dir", name: "audit$", type: "folder", showIf: { flag: "forgeryFound" } }),
  file({ id: "audit_2003.log", name: "audit_2003.log", type: "program", programId: "audit-log", parentId: "audit-dir" }),
  file({ id: "审批单_扫描.pdf", name: "审批单_扫描.pdf", type: "program", programId: "pdf-scan", src: "/assets/p2.png" }),
  file({ id: "outlook", name: "Outlook Express", type: "program", programId: "outlook" }),
  file({ id: "scanpst.exe", name: "scanpst.exe", type: "program", programId: "scanpst" }),
  file({ id: "evidence", name: "证据", type: "folder", showIf: { flag: "forgeryFound" } }),
  file({ id: "evidence-1", name: "卡01.txt", type: "text", content: "c1", parentId: "evidence" }),
  file({ id: "evidence-2", name: "卡02.txt", type: "text", content: "c2", parentId: "evidence" }),
  file({
    id: "evidence-3",
    name: "卡03.txt",
    type: "text",
    content: "c3",
    parentId: "evidence",
    showIf: { flag: "signatureFound" },
  }),
  file({ id: "evidence-4", name: "卡04.txt", type: "text", content: "c4", parentId: "evidence" }),
  file({
    id: "evidence-5",
    name: "卡05.txt",
    type: "text",
    content: "c5",
    parentId: "evidence",
    showIf: { flag: "realExportFound" },
  }),
  file({ id: "evidence-6", name: "卡06.txt", type: "text", content: "c6", parentId: "evidence" }),
  file({ id: "evidence-7", name: "卡07.txt", type: "text", content: "c7", parentId: "evidence" }),
];

const csvRows: string[][] = [
  ["1999-02-19 09:00", "alice", "EXT-A", "1000"],
  ["1999-02-19 10:00", "bob", "INT-1", "200"],
  ["1999-02-20 11:00", "alice", "INT-1", "300"],
  ["1999-02-20 12:00", "bob", "EXT-A", "40000"],
  ["1999-02-21 08:00", "carol", "INT-2", "50"],
];

const auditRows: string[][] = [
  ["1999-03-01 01:00", "svc", "READ", "64KB"],
  ["1999-03-01 05:00", "bob", "EXPORT", "9MB"],
  ["1999-03-02 09:00", "bob", "READ", "512KB"],
];

const contentCh3: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-03",
  title: "第三章",
  boot: { lines: [{ text: "BIOS" }] },
  accounts: [account],
  files,
  puzzles: [],
  database: { name: "db", databases: ["db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  scenes: [{ id: "chen", wallpaper: "desk-frozen", icons: ["export.csv", "outlook", "scanpst.exe", "审批单_扫描.pdf"] }],
  csvTable: {
    fileId: "export.csv",
    columns: ["时间", "操作人", "目的地", "条数"],
    rows: csvRows,
    pivot: {
      hotDate: "1999-02-20",
      operator: "bob",
      destination: "EXT-A",
      prompt: "异常的那一天：",
      puzzleId: "pz-test-pivot",
      wrongText: "不是这一天。",
      flag: "pivotFound",
      successText: "已标记",
      forgedRowMarker: "[已标记为不可信]",
    },
    forgery: {
      prompt: "这张表最后一次被动过的日期：",
      puzzleId: "pz-test-forgery",
      wrongText: "不对。",
      flag: "forgeryFound",
      unlockAuditLog: true,
    },
  },
  auditLog: {
    fileId: "audit_2003.log",
    columns: ["时间", "账号", "动作", "字节数"],
    rows: auditRows,
    defaultSort: "时间",
    sortable: ["字节数"],
    puzzleId: "pz-test-receipt",
    flag: "realExportFound",
    wrongText: "不是这一条。",
    successText: "已确认。",
    headerFlashAfterMs: 180000,
  },
  signature: {
    fileId: "审批单_扫描.pdf",
    title: "审批单_扫描.pdf",
    pages: [
      { page: 1, src: "/assets/p1.png", label: "第 1 页" },
      { page: 2, src: "/assets/p2.png", label: "第 2 页" },
    ],
    printedDate: "1999-07-04",
    handwritingDate: "07-04",
    hotspot: { x: 0.5, y: 0.6, radius: 0.1 },
    holdMs: 1500,
    puzzleId: "pz-test-signature",
    flag: "signatureFound",
    noteLine: "测试手写行。",
  },
  outlook: {
    fileId: "outlook",
    inbox: [
      { from: "甲", to: "user@local", subject: "主题一", time: "1999-03-01 09:00", body: "正文一", unread: true },
      { from: "乙", subject: "主题二", time: "1999-03-02 09:00", body: "正文二", unread: true },
    ],
    deletedMail: {
      from: "丙",
      to: "（未发送）",
      time: "1999-03-03 23:40",
      subject: "被删主题",
      body: "被删正文",
      flag: "outlookRepaired",
    },
    repair: {
      toolFileId: "scanpst.exe",
      label: "修复 outlook.pst",
      durationMs: 1500,
      flag: "outlookRepaired",
      runningText: "正在检查 outlook.pst …",
      resultText: "已恢复 1 封已删除邮件。",
    },
    callLog: { title: "通话记录.txt", time: "1999-03-04 03:12", type: "呼出", duration: "4分12秒", number: "000-****-***" },
  },
};

function makeChapterState(partial: Partial<ChapterState> = {}): ChapterState {
  return {
    unlockedAccounts: [],
    solvedPuzzles: [],
    currentAccountId: null,
    readEmails: [],
    flags: {},
    notes: "",
    stats: { wrongAttempts: 0, hintsUsed: 0, activeTimeMs: 0 },
    ...partial,
  };
}

function setupStore(overrides: Partial<ChapterState> = {}): void {
  const state: PlayerState = {
    schemaVersion: 1,
    currentChapterId: "chapter-03",
    settings: { volume: 0.5, muted: false },
    chapters: {
      "chapter-03": makeChapterState({
        unlockedAccounts: ["user-a"],
        currentAccountId: "user-a",
        ...overrides,
      }),
    },
  };
  useGameStore.setState({
    chapters,
    content: contentCh3,
    state,
    chapterId: "chapter-03",
    player: { playerId: "p1", token: "t1" },
    phase: "desktop",
    saveStatus: "idle",
  });
  useUiStore.setState({ windows: [], activeWindowId: null, nextZ: 10, mountImage: null, notice: null });
}

function currentFlags(): Record<string, unknown> {
  return useGameStore.getState().state?.chapters["chapter-03"]?.flags ?? {};
}

function visibleIds(flags: Record<string, unknown>): string[] {
  return getAccountFiles(contentCh3, "user-a", flags).map((item) => item.id);
}

beforeEach(() => {
  mockedPut.mockReset().mockResolvedValue({ updatedAt: "2026-01-01T00:00:00.000Z" });
  mockedValidate.mockReset().mockResolvedValue({ success: false });
  mockedGetContent.mockReset().mockResolvedValue(contentCh3);
  setupStore();
});

describe("T-413 程序窗口分发（csv-table / audit-log / pdf-scan / outlook / scanpst）", () => {
  it("打开各程序窗口：带 programId 与配置标题，打开时不写 flag", () => {
    for (const item of files.filter((entry) => entry.type === "program")) {
      useUiStore.getState().openFile(item);
    }
    const wins = useUiStore.getState().windows;
    expect(wins.map((win) => win.app)).toEqual(["program", "program", "program", "program", "program"]);
    expect(wins.map((win) => win.payload.programId)).toEqual([
      "csv-table",
      "audit-log",
      "pdf-scan",
      "outlook",
      "scanpst",
    ]);
    expect(wins[0]).toMatchObject({ title: "导出记录.csv", width: 760, height: 600, payload: { fileId: "export.csv" } });
    expect(wins[1]).toMatchObject({ title: "audit_2003.log", width: 760, height: 600 });
    expect(wins[2]).toMatchObject({ title: "审批单_扫描.pdf", width: 700, height: 680 });
    expect(wins[3]).toMatchObject({ title: "Outlook Express", width: 820, height: 560 });
    expect(wins[4]).toMatchObject({ title: "scanpst.exe", width: 460, height: 280 });
    expect(useUiStore.getState().notice).toBeNull();
    expect(currentFlags()).toEqual({});
    expect(mockedPut).not.toHaveBeenCalled();
  });
});

describe("csv-table：透视（诱饵）→ 伪证 → 文件解锁链路", () => {
  it("透视答对 → pivotFound 立即保存；伪证输入区出现；证据/审计目录尚未解锁", async () => {
    expect(shouldShowForgeryPrompt(contentCh3.csvTable, {})).toBe(false);
    mockedValidate.mockResolvedValueOnce({ success: true });
    const result = await useGameStore.getState().validate("pz-test-pivot", "19990220");
    expect(mockedValidate).toHaveBeenCalledWith("chapter-03", "pz-test-pivot", "19990220");
    expect(result).toEqual({ ok: true });
    useGameStore.getState().setFlag("pivotFound", true, { immediate: true });

    expect(currentFlags().pivotFound).toBe(true);
    expect(currentFlags().forgeryFound).toBeUndefined();
    expect(mockedPut.mock.calls.some((call) => call[2].chapters["chapter-03"]?.flags.pivotFound === true)).toBe(true);
    expect(useGameStore.getState().state?.chapters["chapter-03"]?.solvedPuzzles).toContain("pz-test-pivot");
    // 伪证输入区显示条件：透视已解出
    expect(shouldShowForgeryPrompt(contentCh3.csvTable, currentFlags())).toBe(true);
    // 尚未写 forgeryFound：审计目录与证据文件夹都不出现
    expect(visibleIds(currentFlags())).not.toContain("audit-dir");
    expect(visibleIds(currentFlags())).not.toContain("evidence");
  });

  it("透视答错：不写 flag，wrongAttempts +1", async () => {
    mockedValidate.mockResolvedValueOnce({ success: false });
    const result = await useGameStore.getState().validate("pz-test-pivot", "19990219");
    expect(result).toEqual({ ok: false });
    expect(currentFlags().pivotFound).toBeUndefined();
    expect(useGameStore.getState().state?.chapters["chapter-03"]?.stats.wrongAttempts).toBe(1);
  });

  it("伪证答对 → forgeryFound 立即保存 → audit$ 目录与证据文件夹出现；证据卡按各自 showIf 解锁", async () => {
    mockedValidate.mockResolvedValueOnce({ success: true });
    const result = await useGameStore.getState().validate("pz-test-forgery", "19990310");
    expect(result).toEqual({ ok: true });
    useGameStore.getState().setFlag("forgeryFound", true, { immediate: true });

    expect(currentFlags().forgeryFound).toBe(true);
    expect(mockedPut.mock.calls.some((call) => call[2].chapters["chapter-03"]?.flags.forgeryFound === true)).toBe(true);
    const afterForgery = visibleIds(currentFlags());
    expect(afterForgery).toContain("audit-dir");
    expect(afterForgery).toContain("audit_2003.log");
    expect(afterForgery).toContain("evidence");
    // 卡 3 / 卡 5 仍需各自 flag
    expect(afterForgery).not.toContain("evidence-3");
    expect(afterForgery).not.toContain("evidence-5");
    expect(afterForgery).toEqual(expect.arrayContaining(["evidence-1", "evidence-2", "evidence-4", "evidence-6", "evidence-7"]));

    useGameStore.getState().setFlag("signatureFound", true, { immediate: true });
    expect(visibleIds(currentFlags())).toContain("evidence-3");
    expect(visibleIds(currentFlags())).not.toContain("evidence-5");

    useGameStore.getState().setFlag("realExportFound", true, { immediate: true });
    for (let index = 1; index <= 7; index += 1) {
      expect(visibleIds(currentFlags())).toContain(`evidence-${index}`);
    }
  });

  it("证据卡为普通文本文件（text + content），可由文本查看器直接打开", () => {
    const card = files.find((item) => item.id === "evidence-4");
    expect(card).toMatchObject({ type: "text", content: "c4" });
  });
});

describe("audit-log：排序点选认领（pz3-receipt）", () => {
  it("点击正确行：将行时间压缩为 YYYYMMDD 校验 → 写 realExportFound 并立即保存", async () => {
    const rows = contentCh3.auditLog!.rows as string[][];
    const columns = contentCh3.auditLog!.columns!;
    const targetRow = rows.find((row) => row[3] === "9MB")!;
    const input = auditRowInput(targetRow, columns);
    expect(input).toBe("19990301");

    mockedValidate.mockResolvedValueOnce({ success: true });
    const result = await useGameStore.getState().validate("pz-test-receipt", input);
    expect(mockedValidate).toHaveBeenCalledWith("chapter-03", "pz-test-receipt", "19990301");
    expect(result).toEqual({ ok: true });
    useGameStore.getState().setFlag("realExportFound", true, { immediate: true });

    expect(currentFlags().realExportFound).toBe(true);
    expect(mockedPut.mock.calls.some((call) => call[2].chapters["chapter-03"]?.flags.realExportFound === true)).toBe(true);
    expect(visibleIds(currentFlags())).toContain("evidence-5");
  });

  it("点击错误行：校验失败 → wrongAttempts +1，不写 flag", async () => {
    mockedValidate.mockResolvedValueOnce({ success: false });
    const result = await useGameStore.getState().validate("pz-test-receipt", "19990302");
    expect(result).toEqual({ ok: false });
    expect(currentFlags().realExportFound).toBeUndefined();
    expect(useGameStore.getState().state?.chapters["chapter-03"]?.stats.wrongAttempts).toBe(1);
  });
});

describe("pdf-scan：手写日期规范化 + 热点命中断言", () => {
  it("手写日期规格化为 YYYYMMDD 后校验成功写 signatureFound（immediate）", async () => {
    const input = normalizeSignatureDate(contentCh3.signature!.handwritingDate, contentCh3.signature!.printedDate);
    expect(input).toBe("19990704");
    mockedValidate.mockResolvedValueOnce({ success: true });
    const result = await useGameStore.getState().validate("pz-test-signature", input);
    expect(mockedValidate).toHaveBeenCalledWith("chapter-03", "pz-test-signature", "19990704");
    expect(result).toEqual({ ok: true });
    useGameStore.getState().setFlag("signatureFound", true, { immediate: true });
    expect(currentFlags().signatureFound).toBe(true);
    expect(mockedPut.mock.calls.some((call) => call[2].chapters["chapter-03"]?.flags.signatureFound === true)).toBe(true);
  });

  it("noteLine 追加到记事本并立即保存，重复追加不产生变化", async () => {
    const noteLine = contentCh3.signature!.noteLine!;
    useGameStore.getState().setNotes("已有笔记");
    const next = appendNoteLine(useGameStore.getState().state?.chapters["chapter-03"]?.notes, noteLine);
    expect(next).toBe(`已有笔记\n${noteLine}`);
    useGameStore.getState().setNotes(next!);
    void useGameStore.getState().saveNow();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useGameStore.getState().state?.chapters["chapter-03"]?.notes).toBe(`已有笔记\n${noteLine}`);
    expect(mockedPut.mock.calls.some((call) => call[2].chapters["chapter-03"]?.notes === `已有笔记\n${noteLine}`)).toBe(true);
    // 再次追加返回 null（不重复写入）
    expect(appendNoteLine(useGameStore.getState().state?.chapters["chapter-03"]?.notes, noteLine)).toBeNull();
  });
});

describe("outlook / scanpst：修复门控与重置", () => {
  it("未修复时被删邮件与通话记录不可见；写 outlookRepaired 后可见", () => {
    expect(isOutlookRepaired(currentFlags(), contentCh3.outlook)).toBe(false);
    expect(getVisibleDeletedMail(contentCh3.outlook, currentFlags())).toBeNull();
    expect(getVisibleCallLog(contentCh3.outlook, currentFlags())).toBeNull();

    useGameStore.getState().setFlag("outlookRepaired", true, { immediate: true });
    expect(isOutlookRepaired(currentFlags(), contentCh3.outlook)).toBe(true);
    expect(getVisibleDeletedMail(contentCh3.outlook, currentFlags())?.subject).toBe("被删主题");
    expect(getVisibleCallLog(contentCh3.outlook, currentFlags())?.time).toBe("1999-03-04 03:12");
    expect(mockedPut.mock.calls.some((call) => call[2].chapters["chapter-03"]?.flags.outlookRepaired === true)).toBe(true);
  });

  it("刷新恢复：flags 已写入时门控与证据可见性按 flag 恢复", () => {
    setupStore({
      flags: {
        pivotFound: true,
        forgeryFound: true,
        realExportFound: true,
        signatureFound: true,
        outlookRepaired: true,
      },
    });
    const flags = currentFlags();
    expect(shouldShowForgeryPrompt(contentCh3.csvTable, flags)).toBe(true);
    expect(isOutlookRepaired(flags, contentCh3.outlook)).toBe(true);
    expect(visibleIds(flags)).toContain("evidence");
    expect(visibleIds(flags)).toContain("evidence-3");
    expect(visibleIds(flags)).toContain("evidence-5");
  });

  it("重置当前章：清空全部 flags，证据/审计目录/被删邮件恢复隐藏", async () => {
    useGameStore.getState().setFlag("pivotFound", true, { immediate: true });
    useGameStore.getState().setFlag("forgeryFound", true, { immediate: true });
    useGameStore.getState().setFlag("outlookRepaired", true, { immediate: true });
    expect(visibleIds(currentFlags())).toContain("evidence");

    useGameStore.getState().resetCurrentChapter();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(currentFlags()).toEqual({});
    expect(visibleIds(currentFlags())).not.toContain("evidence");
    expect(visibleIds(currentFlags())).not.toContain("audit-dir");
    expect(getVisibleDeletedMail(contentCh3.outlook, currentFlags())).toBeNull();
    expect(getVisibleCallLog(contentCh3.outlook, currentFlags())).toBeNull();
    expect(useUiStore.getState().windows).toHaveLength(0);
  });
});
