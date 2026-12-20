import { describe, expect, it } from "vitest";
import type { ChapterContent, Flags, GameFile, GhostEntryConfig } from "../api/types";
import {
  GHOST_ENTRY_FILE_FLAG,
  WORK_LOGS_READ_FLAG,
  collectWorkLogFiles,
  countWorkLogsRead,
  extractWorkLogDate,
  findGhostEntryFolderById,
  findGhostEntryFolderForFile,
  findVisibleWorkLogFile,
  getGhostRevealText,
  getOpenedWorkLogDate,
  getWorkLogDateOptions,
  getWorkLogsRead,
  ghostEntryFileName,
  ghostSolvedFlags,
  isGhostEntryButtonVisible,
  isGhostEntryRevealed,
  withWorkLogRead,
} from "./ghostEntry";

// 测试用伪造配置（不含任何真实谜底/文案）
const CONFIG: GhostEntryConfig = {
  puzzleId: "pz-fake-ghost",
  buttonLabel: "伪按钮",
  confirmText: "伪确认",
  wrongText: "伪错误",
  revealedText: "伪灰字",
  solvedFlag: "fakeGhostSolved",
  minReadCount: 23,
};

function makeLog(id: string, name: string, parentId = "work-folder", extra: Partial<GameFile> = {}): GameFile {
  return {
    id,
    accountId: "u1",
    parentId,
    type: "text",
    name,
    content: `content of ${name}`,
    ...extra,
  };
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** 伪造 24 份日志（01-01 … 01-24），其中 01-13 被 showIf 隐藏；乱序放入验证排序。 */
function buildFakeContent(): ChapterContent {
  const logs: GameFile[] = [];
  for (let day = 24; day >= 1; day -= 1) {
    const date = `01-${pad(day)}`;
    const extra: Partial<GameFile> =
      day === 13 ? { hidden: true, showIf: { flag: "fakeGapSolved" } } : {};
    logs.push(makeLog(`log-${date}`, `${date}.txt`, "work-folder", extra));
  }
  const folder: GameFile = {
    id: "work-folder",
    accountId: "u1",
    parentId: null,
    type: "folder",
    name: "工作",
    ghostEntry: CONFIG,
  };
  const otherFolder: GameFile = {
    id: "other-folder",
    accountId: "u1",
    parentId: null,
    type: "folder",
    name: "其他",
  };
  return {
    schemaVersion: 1,
    id: "chapter-fake",
    title: "伪章节",
    boot: { lines: [] },
    accounts: [],
    files: [
      folder,
      otherFolder,
      makeLog("not-log", "notes.txt", "work-folder"),
      makeLog("not-txt", "01-05.md", "work-folder"),
      makeLog("other-log", "01-01.txt", "other-folder"),
      ...logs,
    ],
    puzzles: [],
    database: { name: "db", databases: [], tables: [] },
    emails: [],
    websites: [],
    hints: [],
  };
}

describe("工作日志日期解析与文件名派生", () => {
  it("从 MM-DD.txt 提取日期，其他文件名返回 null", () => {
    expect(extractWorkLogDate("10-01.txt")).toBe("10-01");
    expect(extractWorkLogDate("  09-30.TXT ")).toBe("09-30");
    expect(extractWorkLogDate("notes.txt")).toBeNull();
    expect(extractWorkLogDate("01-05.md")).toBeNull();
    expect(extractWorkLogDate("1-5.txt")).toBeNull();
    expect(extractWorkLogDate("01-05.txt.bak")).toBeNull();
    expect(extractWorkLogDate(undefined)).toBeNull();
    expect(extractWorkLogDate(null)).toBeNull();
  });

  it("ghostEntryFileName 由所选日期派生 <date>.txt", () => {
    expect(ghostEntryFileName("05-07")).toBe("05-07.txt");
    expect(ghostEntryFileName(" 05-07 ")).toBe("05-07.txt");
  });
});

describe("日期选项与日志收集（含隐藏日志）", () => {
  const content = buildFakeContent();

  it("收集文件夹下全部日志，包含 hidden/showIf 隐藏页，按日期排序", () => {
    const files = collectWorkLogFiles(content, "work-folder");
    expect(files).toHaveLength(24);
    expect(files[0]?.name).toBe("01-01.txt");
    expect(files[23]?.name).toBe("01-24.txt");
    const hidden = files.find((file) => file.name === "01-13.txt");
    expect(hidden?.showIf?.flag).toBe("fakeGapSolved");
    expect(hidden?.hidden).toBe(true);
    expect(files.some((file) => file.name === "notes.txt")).toBe(false);
    expect(collectWorkLogFiles(content, "other-folder").map((file) => file.name)).toEqual(["01-01.txt"]);
    expect(collectWorkLogFiles(content, null)).toEqual([]);
  });

  it("日期选项为固定 24 个（01-01 … 01-24），去重且按日期升序", () => {
    const options = getWorkLogDateOptions(content, "work-folder");
    expect(options).toHaveLength(24);
    expect(options[0]).toBe("01-01");
    expect(options[23]).toBe("01-24");
    expect(new Set(options).size).toBe(24);
    expect(options).toContain("01-13");
    expect(options).toEqual([...options].sort());
    expect(getWorkLogDateOptions(content, "other-folder")).toEqual(["01-01"]);
    expect(getWorkLogDateOptions(null, "work-folder")).toEqual([]);
  });

  it("按日期在可见文件列表中定位工作日志（仅同文件夹）", () => {
    const visible = content.files.filter((file) => file.type !== "folder" && !file.showIf);
    expect(findVisibleWorkLogFile(visible, "work-folder", "01-10")?.id).toBe("log-01-10");
    expect(findVisibleWorkLogFile(visible, "work-folder", "01-13")).toBeNull();
    expect(findVisibleWorkLogFile(visible, "other-folder", "01-01")?.id).toBe("other-log");
    expect(findVisibleWorkLogFile(visible, "work-folder", "bad")).toBeNull();
    expect(findVisibleWorkLogFile(visible, null, "01-10")).toBeNull();
  });
});

describe("阅读记录（workLogsRead）纯函数", () => {
  const options = getWorkLogDateOptions(buildFakeContent(), "work-folder");

  it("记录已读日期：去重、返回新对象且不修改原 flags", () => {
    const flags: Flags = {};
    const first = withWorkLogRead(flags, "01-03");
    expect(first).toEqual({ "01-03": true });
    expect(flags[WORK_LOGS_READ_FLAG]).toBeUndefined();
    expect(withWorkLogRead({ [WORK_LOGS_READ_FLAG]: first }, "01-03")).toBeNull();
    const second = withWorkLogRead({ [WORK_LOGS_READ_FLAG]: first }, "01-01");
    expect(second).toEqual({ "01-01": true, "01-03": true });
  });

  it("非法日期 / 空输入返回 null", () => {
    expect(withWorkLogRead({}, "")).toBeNull();
    expect(withWorkLogRead({}, "1-3")).toBeNull();
    expect(withWorkLogRead({}, "01-03.txt")).toBeNull();
  });

  it("容忍旧存档中缺失或非法的 workLogsRead", () => {
    expect(withWorkLogRead({ workLogsRead: "oops" }, "01-02")).toEqual({ "01-02": true });
    expect(withWorkLogRead({ workLogsRead: ["01-02"] }, "01-02")).toBeNull();
    expect(withWorkLogRead({ workLogsRead: { bad: true, "01-02": false } }, "01-02")).toEqual({ "01-02": true });
  });

  it("BUG-416-06：数组格式兼容（含 .txt 后缀、去重、忽略非法项）", () => {
    const raw = {
      workLogsRead: ["01-01", "01-01.txt", "01-02.TXT", "bad", 123, null, "13-99", "01-03"],
    };
    expect(getWorkLogsRead(raw)).toEqual({ "01-01": true, "01-02": true, "01-03": true });
    expect(withWorkLogRead(raw, "01-02")).toBeNull();
    expect(withWorkLogRead(raw, "01-04")).toEqual({
      "01-01": true,
      "01-02": true,
      "01-03": true,
      "01-04": true,
    });
    expect(withWorkLogRead({ workLogsRead: ["01-01.txt"] }, "01-02")).toEqual({
      "01-01": true,
      "01-02": true,
    });
    expect(getWorkLogsRead({ workLogsRead: { "01-01.txt": "true", bad: true, "01-02": false } })).toEqual({
      "01-01": true,
    });
  });

  it("BUG-416-06：数组 23 项 → 已读 23 份、按钮可见", () => {
    const dates = Array.from({ length: 23 }, (_, i) => `01-${pad(i + 1)}`);
    const flags: Flags = { workLogsRead: dates };
    const content = buildFakeContent();
    const options = getWorkLogDateOptions(content, "work-folder");
    const count = countWorkLogsRead(flags, options);
    expect(count).toBe(23);
    expect(isGhostEntryButtonVisible(CONFIG, flags, count)).toBe(true);
  });

  it("已读份数只统计属于工作文件夹日期选项的已读日期", () => {
    const flags = {
      workLogsRead: { "01-01": true, "01-02": true, "01-03": true, "99-99": true, "01-04": false },
    };
    expect(countWorkLogsRead(flags, options)).toBe(3);
    expect(countWorkLogsRead(undefined, options)).toBe(0);
    expect(countWorkLogsRead(flags, [])).toBe(0);
  });
});

describe("【buttonLabel】显示条件", () => {
  it("未满足 minReadCount 时不显示", () => {
    expect(isGhostEntryButtonVisible(CONFIG, {}, 0)).toBe(false);
    expect(isGhostEntryButtonVisible(CONFIG, {}, 22)).toBe(false);
    expect(isGhostEntryButtonVisible(CONFIG, {}, -1)).toBe(false);
  });

  it("达到 minReadCount 且未解出时显示；解出后隐藏", () => {
    expect(isGhostEntryButtonVisible(CONFIG, {}, 23)).toBe(true);
    expect(isGhostEntryButtonVisible(CONFIG, { fakeGhostSolved: false }, 24)).toBe(true);
    expect(isGhostEntryButtonVisible(CONFIG, { fakeGhostSolved: true }, 24)).toBe(false);
  });

  it("无配置或配置无效时始终不显示", () => {
    expect(isGhostEntryButtonVisible(null, {}, 24)).toBe(false);
    expect(isGhostEntryButtonVisible(undefined, {}, 24)).toBe(false);
    expect(isGhostEntryButtonVisible({ ...CONFIG, puzzleId: "  " }, {}, 24)).toBe(false);
    expect(isGhostEntryButtonVisible({ ...CONFIG, buttonLabel: "" }, {}, 24)).toBe(false);
    expect(isGhostEntryButtonVisible({ ...CONFIG, minReadCount: Number.NaN }, {}, 24)).toBe(false);
  });
});

describe("解出后写入的 flags 与灰字显示条件", () => {
  it("ghostSolvedFlags 由所选日期派生文件名，字段名来自配置", () => {
    expect(ghostSolvedFlags(CONFIG, "05-07")).toEqual({
      fakeGhostSolved: true,
      [GHOST_ENTRY_FILE_FLAG]: "05-07.txt",
    });
  });

  it("仅当已解出且文件名为玩家所选日期对应文件时显示灰字", () => {
    const flags = ghostSolvedFlags(CONFIG, "05-07");
    expect(isGhostEntryRevealed(CONFIG, flags, "05-07.txt")).toBe(true);
    expect(isGhostEntryRevealed(CONFIG, flags, "05-08.txt")).toBe(false);
    expect(isGhostEntryRevealed(CONFIG, { ...flags, fakeGhostSolved: false }, "05-07.txt")).toBe(false);
    expect(isGhostEntryRevealed(CONFIG, { fakeGhostSolved: true }, "05-07.txt")).toBe(false);
    expect(isGhostEntryRevealed(null, flags, "05-07.txt")).toBe(false);
  });

  it("getGhostRevealText 按文件所属 ghostEntry 文件夹与 flags 返回灰字", () => {
    const content = buildFakeContent();
    const flags = ghostSolvedFlags(CONFIG, "05-07");
    const chosen = makeLog("x", "05-07.txt", "work-folder");
    const other = makeLog("y", "05-08.txt", "work-folder");
    const otherFolderLog = makeLog("z", "05-07.txt", "other-folder");
    expect(getGhostRevealText(content, chosen, flags)).toBe("伪灰字");
    expect(getGhostRevealText(content, other, flags)).toBeNull();
    expect(getGhostRevealText(content, otherFolderLog, flags)).toBeNull();
    expect(getGhostRevealText(content, chosen, {})).toBeNull();
    expect(getGhostRevealText(null, chosen, flags)).toBeNull();
  });
});

describe("打开日志时的阅读记录判定", () => {
  const content = buildFakeContent();

  it("工作文件夹下的日志返回日期；其他文件/其他文件夹返回 null", () => {
    expect(getOpenedWorkLogDate(content, makeLog("a", "01-05.txt", "work-folder"))).toBe("01-05");
    expect(getOpenedWorkLogDate(content, makeLog("b", "notes.txt", "work-folder"))).toBeNull();
    expect(getOpenedWorkLogDate(content, makeLog("c", "01-05.txt", "other-folder"))).toBeNull();
    expect(getOpenedWorkLogDate(null, makeLog("a", "01-05.txt", "work-folder"))).toBeNull();
  });

  it("文件缺少 parentId 时按同名子文件回退定位 ghostEntry 文件夹", () => {
    const noParent: Pick<GameFile, "parentId" | "name"> = { parentId: null, name: "01-13.txt" };
    expect(findGhostEntryFolderForFile(content, noParent)?.id).toBe("work-folder");
    expect(getOpenedWorkLogDate(content, noParent)).toBe("01-13");
    expect(findGhostEntryFolderById(content, "work-folder")?.ghostEntry?.puzzleId).toBe("pz-fake-ghost");
    expect(findGhostEntryFolderById(content, "other-folder")).toBeNull();
  });
});
