import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadContentStore, validateChapterContent } from "../src/services/contentService.js";
import { sanitizeChapter } from "../src/services/sanitizeService.js";
import { validateAnswer } from "../src/services/validateService.js";
import type { Chapter, GameFile, Puzzle, PuzzleAnswer } from "../src/types.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = path.resolve(TEST_DIR, "../../content");
const CHAPTER_02_FILE = path.join(CONTENT_DIR, "chapters", "chapter-02", "chapter.json");
const CHAPTER_03_FILE = path.join(CONTENT_DIR, "chapters", "chapter-03", "chapter.json");
const CHAPTER_03_ASSETS = path.join(CONTENT_DIR, "chapters", "chapter-03", "assets");
const silentLogger = { warn: () => undefined, error: () => undefined };

const store = loadContentStore(CONTENT_DIR, silentLogger);
const chapter01 = store.getChapter("chapter-01")!;
const chapter02 = store.getChapter("chapter-02")!;
const chapter03 = store.getChapter("chapter-03")!;
const rawChapter02 = JSON.parse(fs.readFileSync(CHAPTER_02_FILE, "utf8")) as Record<string, unknown>;
const rawChapter03 = JSON.parse(fs.readFileSync(CHAPTER_03_FILE, "utf8")) as Record<string, unknown>;
const rawChapter03Text = fs.readFileSync(CHAPTER_03_FILE, "utf8");

// ---------- 本地形状（读 chapter-03 的顶层配置；服务端 Chapter 类型未声明这些可选扩展字段） ----------
interface Ch3Card {
  id: number;
  title: string;
  content: string;
  checkLine: string;
  forgedFlag?: string;
}
interface Ch3SearchPage {
  id: string;
  title: string;
  source: string;
  date: string;
  url: string;
  tags: string[];
  snippet: string;
  body: string[];
  kind?: string;
  dynamic?: boolean;
  dynamicTitleBody?: boolean;
}
interface Ch3CommitEntry {
  year: number;
  date?: string;
  time?: string;
  author: string;
  message: string;
  detail?: string;
}
interface Ch3Config {
  login?: Record<string, unknown>;
  iomega?: Record<string, unknown>;
  vss?: Record<string, unknown>;
  diff?: Record<string, unknown>;
  csvTable?: {
    fileId: string;
    sysEventsFileId?: string;
    sysEventsLastWriteLabel?: string;
    columns: string[];
    rows: Array<[string, string, string, number]>;
    whitelist?: string[];
    pivot: Record<string, unknown>;
    forgery: Record<string, unknown>;
  };
  auditLog?: {
    fileId: string;
    columns: string[];
    rows: Array<[string, string, string, string]>;
    defaultSort: string;
    sortable: string[];
    puzzleId: string;
    flag: string;
    wrongText: string;
    headerFlashAfterMs: number;
  };
  signature?: Record<string, unknown> & {
    pages: Array<{ page: number; src: string; label: string }>;
    hotspot: { x: number; y: number; radius: number };
  };
  outlook?: {
    fileId: string;
    inbox: Array<{ from: string; to?: string; subject: string; time: string; body: string; unread: boolean }>;
    deletedMail: { from: string; to?: string; time: string; subject: string; body: string; flag?: string };
    repair: { toolFileId: string; label: string; durationMs: number; flag: string };
    callLog: { time: string; type: string; duration: string; number: string };
  };
  drawer?: Record<string, unknown>;
  photoCompare?: Record<string, unknown>;
  auditExe?: {
    fileId: string;
    title: string;
    prompt: string;
    cards: Ch3Card[];
    redundant: number[];
    rejections: Record<string, string>;
    rejectionOrder: string[];
    successText: string;
    redundantText: string;
    puzzleId: string;
    flag: string;
    debug: { trigger: string; lines: string[]; flag: string };
  };
  bridge?: {
    title: string;
    headerLines: string[];
    question: string;
    options: Array<{ id: string; text: string }>;
    maxSelect: number;
    terminal: Record<string, unknown>;
    puzzleId: string;
    flag: string;
    choiceFlag: string;
    receiptLines: string[];
    zhaomingMail: Record<string, unknown>;
    channels: Array<{ id: string; label: string; receiptLines: string[] }>;
    choiceFlagName: string;
    logout: Record<string, unknown>;
  };
  ending?: {
    archive: Record<string, unknown>;
    claudeLines: string[];
    search: {
      placeholder: string;
      noResultText: string;
      resultCountTemplate: string;
      hotKeywords: string[];
      pages: Ch3SearchPage[];
      news: {
        titles: Record<string, string>;
        bodies: Record<string, Record<string, string>>;
        sourcePrefix: Record<string, string>;
        nameText: Record<string, string>;
      };
      milestones: Record<string, string>;
    };
    commits: {
      repoId: string;
      startYear?: number;
      endYear?: number;
      date: string;
      time: string;
      entries: Ch3CommitEntry[];
    };
    desktop: {
      wallpaper: string;
      taskbarLabel: string;
      icons: string[];
    };
    seasonTwoHook: {
      triggerFlag: string;
      flag: string;
      windowTitle: string;
      documentTitle: string;
      company: string;
      documentLines: string[];
      documentFooter: string;
      stampText: string;
      catLines: string[];
      replayHint: string;
    };
    closingLines: string[];
    emptyChairLines: string[];
    endings: Record<string, { label?: string; catLine: string; catSilent?: boolean }>;
    scoreThresholds: Record<string, number>;
  };
  clueEmail?: { subject: string; text: string; requiredFlag: string; headerText: string };
  flags?: string[];
  hints?: unknown[];
}

const ch3 = rawChapter03 as unknown as Ch3Config;

function cloneRaw03(): Record<string, unknown> {
  return JSON.parse(rawChapter03Text) as Record<string, unknown>;
}

function fileById(chapter: Chapter, id: string): GameFile {
  const file = chapter.files.find((item) => item.id === id);
  if (!file) throw new Error(`missing file ${id}`);
  return file;
}

function puzzleById(chapter: Chapter, id: string): Puzzle {
  const puzzle = chapter.puzzles.find((item) => item.id === id);
  if (!puzzle) throw new Error(`missing puzzle ${id}`);
  return puzzle;
}

function pngSize(buffer: Buffer): { width: number; height: number } {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

function jpegSize(buffer: Buffer): { width: number; height: number } | null {
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const length = buffer.readUInt16BE(offset + 2);
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      return { height: buffer.readUInt16BE(offset + 5), width: buffer.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}

/** 把 "412MB" / "16KB" / "0B" 解析为字节数（仅用于测试排序断言） */
function parseBytes(label: string): number {
  const match = /^(\d+)(B|KB|MB)$/.exec(label);
  if (!match) throw new Error(`bad bytes label ${label}`);
  const value = Number(match[1]);
  if (match[2] === "MB") return value * 1024 * 1024;
  if (match[2] === "KB") return value * 1024;
  return value;
}

describe("第三章真实内容加载与结构", () => {
  it("三章 0 错误加载：chapter-03 标题/order/描述；validateChapterContent 通过；章节列表 3 章", () => {
    expect(store.errors).toEqual([]);
    expect(store.listChapterIds()).toEqual(["chapter-01", "chapter-02", "chapter-03"]);
    expect(chapter03.schemaVersion).toBe(1);
    expect(chapter03.id).toBe("chapter-03");
    expect(chapter03.title).toBe("第三章：上面的人");
    expect(chapter03.order).toBe(3);
    expect(chapter03.description.length).toBeGreaterThan(0);

    const result = validateChapterContent(cloneRaw03(), "chapter-03");
    expect(result.errors).toEqual([]);
    expect(result.chapter).not.toBeNull();

    const list = store.getChapterList();
    expect(list).toHaveLength(3);
    expect(list[2]).toEqual({
      id: "chapter-03",
      title: "第三章：上面的人",
      description: chapter03.description,
      order: 3,
    });
  });

  it("boot.lines 与文案草案 §2.1 逐行一致（6 行，均带 delayMs）", () => {
    expect(chapter03.boot.lines.map((line) => line.text)).toEqual([
      "HONGYUAN DESKTOP BIOS v2.11",
      "CPU: Pentium 4 1.8GHz   Memory: 262144K  ... OK",
      "Fixed Disk: 80GB  ... OK",
      "Last Shutdown: 2003-11-14 16:40 (abnormal)",
      "Press DEL to enter SETUP",
      "Starting Windows 2000 ...",
    ]);
    for (const line of chapter03.boot.lines) {
      expect(typeof line.delayMs).toBe("number");
    }
  });

  it("账户 chenhao 与 login 配置（§13.2 / 文案草案 §2.2）", () => {
    expect(chapter03.accounts).toHaveLength(1);
    expect(chapter03.accounts[0]).toMatchObject({
      id: "chenhao",
      displayName: "陈浩",
      avatar: "owner",
      isGuest: false,
      loginPuzzleId: "pz3-boot",
      autoLogin: false,
    });
    expect(ch3.login).toEqual({
      fixedUsername: "chenhao",
      hintText: "密码提示：她的生日。",
      flag: "chenLoggedIn",
      maxFailuresHint: 5,
      failHintText: "她不是他女儿。你想想为什么照片上有三个小孩。",
    });
    expect(ch3.hints).toEqual([]);
  });

  it("单场景 chen：冻结桌面（desk-frozen / 16:40 / 任务栏标签）；图标全部存在且为根级文件", () => {
    expect(chapter03.scenes).toHaveLength(1);
    const scene = chapter03.scenes![0];
    expect(scene.id).toBe("chen");
    expect(scene.taskbarLabel).toBe("2003-11-14 · 陈浩的工位机");
    expect(scene.wallpaper).toBe("desk-frozen");
    expect(scene.clock).toEqual({ mode: "fixed", text: "2003-11-14 16:40" });

    const required = [
      "my-computer",
      "iomega-tool",
      "sys-audit_ws",
      "diff-view",
      "export.csv",
      "outlook",
      "审批单_扫描.pdf",
      "薇薇的画.bmp",
      "部门合影.bmp",
      "audit.exe",
      "drawer",
      "BP小条.txt",
      "资产处置单.txt",
      "sys_events.log",
      "lin-note",
      "audit-dir",
      "evidence",
      "recycle-bin",
    ];
    for (const id of required) {
      expect(scene.icons, `icons 缺少 ${id}`).toContain(id);
    }
    const builtin = new Set(["recycle-bin"]);
    for (const iconId of scene.icons) {
      if (builtin.has(iconId)) continue;
      const file = fileById(chapter03, iconId);
      expect(file.parentId, `${iconId} 应为桌面根级`).toBeNull();
      expect(file.scene).toBe("chen");
    }
    // 结局附件 cat.exe 不在 2003 桌面图标中（由结局层使用）
    expect(scene.icons).not.toContain("cat.exe");
    expect(chapter03.files.some((file) => file.id === "cat.exe")).toBe(true);
  });

  it("files：关键文件类型 / programId / showIf / onOpenFlag", () => {
    const programs: Array<[string, string]> = [
      ["iomega-tool", "iomega"],
      ["sys-audit_ws", "vss"],
      ["diff-view", "diff-view"],
      ["export.csv", "csv-table"],
      ["audit.exe", "audit-exe"],
      ["outlook", "outlook"],
      ["scanpst.exe", "scanpst"],
      ["审批单_扫描.pdf", "pdf-scan"],
      ["部门合影.bmp", "image-compare"],
      ["drawer", "drawer"],
      ["audit_2003.log", "audit-log"],
      ["cat.exe", "cat-exe"],
    ];
    for (const [id, programId] of programs) {
      const file = fileById(chapter03, id);
      expect(file.type, id).toBe("program");
      expect(file.programId, id).toBe(programId);
    }

    // 我的电脑：E:（Iomega ZIP 100）与 D: 私人
    expect(fileById(chapter03, "my-computer").type).toBe("folder");
    const driveE = chapter03.files.filter((file) => file.parentId === "drive-e").map((file) => file.name);
    expect(driveE.sort()).toEqual(
      ["README.txt", "config", "导出记录说明.txt", "seed.txt", "filter_v09.cpp", "写入清单.txt"].sort(),
    );
    expect(fileById(chapter03, "zip-paths").name).toBe("paths.json");
    expect(fileById(chapter03, "zip-paths").parentId).toBe("zip-config");
    expect(fileById(chapter03, "zip-filter-v09").content).toBe("");
    const driveD = chapter03.files.filter((file) => file.parentId === "drive-d").map((file) => file.name);
    expect(driveD.sort()).toEqual(["2001.06.04.jpg", "请假单.doc", "寄钱单.xls", "废纸.txt"].sort());

    // 图片与扫描件素材引用
    expect(fileById(chapter03, "photo-2001")).toMatchObject({
      type: "image",
      src: "/content-assets/chapter-03/photo_2001_0604.jpg",
      meta: { description: "2001.06.04 薇薇 三岁" },
    });
    expect(fileById(chapter03, "薇薇的画.bmp")).toMatchObject({
      type: "image",
      src: "/content-assets/chapter-03/weiwei_drawing.png",
      meta: { description: "薇薇画的。四个人。" },
    });
    expect(fileById(chapter03, "部门合影.bmp")).toMatchObject({
      programId: "image-compare",
      src: "/content-assets/chapter-03/team_photo.png",
      meta: { description: "部门合影 · 2003 年春" },
    });
    expect(fileById(chapter03, "审批单_扫描.pdf").src).toBe(
      "/content-assets/chapter-03/approval_scan_p2.png",
    );

    // showIf 与谜题连锁
    expect(fileById(chapter03, "diff-view").showIf).toEqual({ flag: "vssRestored" });
    expect(fileById(chapter03, "filter-cpp").showIf).toEqual({ flag: "vssRestored" });
    expect(fileById(chapter03, "lin-note").showIf).toEqual({ flag: "drawerOpened" });
    expect(fileById(chapter03, "lin-note").onOpenFlag).toBe("linNoteFound");
    expect(fileById(chapter03, "lin-note").content).toBe("别签那张单子。\n—— 林");
    expect(fileById(chapter03, "audit-dir").showIf).toEqual({ flag: "forgeryFound" });
    expect(fileById(chapter03, "audit_2003.log").parentId).toBe("audit-dir");
    expect(fileById(chapter03, "evidence").showIf).toEqual({ flag: "forgeryFound" });
    expect(fileById(chapter03, "evidence-3").showIf).toEqual({ flag: "signatureFound" });
    expect(fileById(chapter03, "evidence-5").showIf).toEqual({ flag: "realExportFound" });
    // BUG-416-02 / BUG-416-12（待确认已定）：audit.exe 在第二幕证伪前不可见；cat.exe 在结局前不可见
    expect(fileById(chapter03, "audit.exe").showIf).toEqual({ flag: "forgeryFound" });
    expect(fileById(chapter03, "cat.exe").showIf).toEqual({ flag: "endingSeen" });

    // 证据文件夹 7 张卡
    const cards = chapter03.files.filter((file) => file.parentId === "evidence");
    expect(cards).toHaveLength(7);
    expect(cards.map((file) => file.id).sort()).toEqual(
      ["evidence-1", "evidence-2", "evidence-3", "evidence-4", "evidence-5", "evidence-6", "evidence-7"],
    );

    // export.csv 属性（供 pz3-forgery 对比）
    expect(fileById(chapter03, "export.csv").meta).toMatchObject({
      createdAt: "2003-09-01 09:12",
      modifiedAt: "2003-11-14 09:12",
      sizeLabel: "1,284 KB",
    });

    // 回收站临时笔记存在
    expect(fileById(chapter03, "recycle-note").parentId).toBe("recycle-bin");
  });

  it("文案锚点：BP小条、请假单、寄钱单、写入清单、资产处置单、sys_events.log", () => {
    expect(fileById(chapter03, "BP小条.txt").content).toBe(
      "16:38  赵：到我办公室来一下\n16:41  薇薇：舅舅我今天画了画        [未读]",
    );
    const leave = fileById(chapter03, "leave-note").content ?? "";
    expect(leave).toContain("日期：6 月 4 日");
    expect(leave).toContain("审批：赵明（同意）");
    const remit = fileById(chapter03, "remit-slip").content ?? "";
    expect(remit).toContain("2003-09-05   陈玉兰    300.00    薇薇学费");
    expect(remit).not.toContain("出生");
    expect(remit).not.toContain("1998");
    const writeList = fileById(chapter03, "write-list").content ?? "";
    expect(writeList.split("\n")).toHaveLength(7);
    expect(writeList).toContain("5. filter_v09.cpp");
    expect(writeList).toContain("6. filter.cpp（旧版）   ← 已划掉");
    expect(fileById(chapter03, "资产处置单.txt").content).toContain(
      "时间：2003-10-24 09:12\n资产：林向东工位机\n申请人：赵明\n事由：开机取数",
    );

    // sys_events.log：唯一关键行 10-17 18:03，之后不再有 导出记录.csv 的写入记录（伪证矛盾）
    const events = fileById(chapter03, "sys_events.log").content ?? "";
    const exportLines = events.split("\n").filter((line) => line.includes("导出记录.csv"));
    expect(exportLines.length).toBeGreaterThan(0);
    expect(exportLines.at(-1)).toBe("2003-10-17 18:03  导出记录.csv  写入完成");
    expect(exportLines.filter((line) => line.includes("2003-11-14"))).toEqual([]);

    // 台历线索：2002-09-02 + 第一天（不写“入职”）
    const calendar = fileById(chapter03, "calendar").content ?? "";
    expect(calendar).toContain("2002-09-02 第一天");
    expect(calendar).not.toContain("入职");
  });

  it("T-433 生活痕迹：私人生活文件夹（桌面入口 + 13 个生活文件）", () => {
    const scene = chapter03.scenes![0];
    expect(scene.icons).toContain("life-folder");
    const folder = fileById(chapter03, "life-folder");
    expect(folder).toMatchObject({
      accountId: "chenhao",
      parentId: null,
      scene: "chen",
      type: "folder",
      name: "私人生活",
    });
    const children = chapter03.files.filter((file) => file.parentId === "life-folder");
    expect(children.map((file) => file.name).sort()).toEqual(
      [
        "记账本.txt",
        "汇款单存根.txt",
        "给薇薇的生日礼物清单.txt",
        "家人来信.txt",
        "电话卡充值记录.txt",
        "学习计划与VB笔记.txt",
        "今日无异常.txt",
        "浏览器历史.txt",
        "收藏夹.txt",
        "下载记录.txt",
        "聊天记录_同事.txt",
        "购物清单.txt",
        "待办便签.txt",
      ].sort(),
    );
    for (const child of children) {
      expect(child.type, child.id).toBe("text");
      expect(child.accountId).toBe("chenhao");
      expect(child.scene).toBe("chen");
      expect(typeof child.content).toBe("string");
      expect((child.content ?? "").length).toBeGreaterThan(30);
      expect(child.content, child.id).not.toContain("1998");
      expect(child.content, child.id).not.toMatch(/https?:\/\//);
      expect(child.content, child.id).not.toContain(".com");
    }

    const ledger = fileById(chapter03, "life-ledger").content ?? "";
    for (const kw of ["工资", "1,286.50", "寄回家", "300.00", "房租", "水电", "薇薇学费", "存起来"]) {
      expect(ledger, `记账本缺 ${kw}`).toContain(kw);
    }
    const stubs = fileById(chapter03, "life-remit-stubs").content ?? "";
    for (const kw of ["2003-06-05", "2003-11-05", "陈玉兰", "薇薇学费"]) {
      expect(stubs, `汇款单存根缺 ${kw}`).toContain(kw);
    }
    expect(stubs.split("陈玉兰    300.00").length - 1).toBeGreaterThanOrEqual(6);
    expect(stubs).not.toContain("出生");
    const gift = fileById(chapter03, "life-gift-list").content ?? "";
    for (const kw of ["粉色发卡", "蜡笔", "还没寄"]) expect(gift, `礼物清单缺 ${kw}`).toContain(kw);
    const letters = fileById(chapter03, "life-family-letters").content ?? "";
    for (const kw of ["妈", "姐", "薇薇", "广东"]) expect(letters, `家人来信缺 ${kw}`).toContain(kw);
    const phone = fileById(chapter03, "life-phone-card").content ?? "";
    expect(phone).toContain("201 电话卡");
    expect(phone).toContain("八点半");
    expect(phone).toContain("薇薇");
    const vb = fileById(chapter03, "life-vb-notes").content ?? "";
    for (const kw of ["做开发不用天天签字", "VB 程序设计入门", "Dim i As Integer", "抽屉"]) {
      expect(vb, `VB 笔记缺 ${kw}`).toContain(kw);
    }
    const duty = fileById(chapter03, "life-duty-log").content ?? "";
    expect(duty.split("今日无异常").length - 1).toBe(27);
    expect(duty).toContain("第 1 天   10-18   今日无异常");
    expect(duty).toContain("第 27 天   11-13   今日无异常");
    expect(duty).not.toContain("第 28 天");
    expect(duty).toContain("11-14 那页是空的");
    for (const id of ["life-browser-history", "life-favorites"]) {
      expect(fileById(chapter03, id).content ?? "", id).toContain("codehub.internal/sys-audit");
    }
    expect(fileById(chapter03, "life-downloads").content ?? "").toContain("CodeHub");
    const chat = fileById(chapter03, "life-chat-log").content ?? "";
    for (const kw of ["赵组长又让你签字", "流程而已吧", "拼单", "团建", "filter 那个签出先别撤销"]) {
      expect(chat, `聊天记录缺 ${kw}`).toContain(kw);
    }
    const shopping = fileById(chapter03, "life-shopping-list").content ?? "";
    expect(shopping).toContain("粉色发卡");
    expect(shopping).toContain("蜡笔");
    const todo = fileById(chapter03, "life-todo").content ?? "";
    for (const kw of ["周一早上别忘带保温杯", "给薇薇打电话", "把导出权限移交单交了"]) {
      expect(todo, `待办便签缺 ${kw}`).toContain(kw);
    }
  });

  it("T-433 公司资料文件夹（制度/行政通知/周报摘录）+ E 盘与私人文件润色保留关键事实", () => {
    const scene = chapter03.scenes![0];
    expect(scene.icons).toContain("company-folder");
    const folder = fileById(chapter03, "company-folder");
    expect(folder).toMatchObject({
      accountId: "chenhao",
      parentId: null,
      scene: "chen",
      type: "folder",
      name: "公司资料",
    });
    const children = chapter03.files.filter((file) => file.parentId === "company-folder");
    expect(children.map((file) => file.name).sort()).toEqual(["公司公告_制度汇编.txt", "行政通知.txt", "部门周报摘录.txt"].sort());
    const rules = fileById(chapter03, "company-rules").content ?? "";
    for (const kw of ["宏远科技", "保密", "导出记录", "一人一账号", "权限变更单"]) {
      expect(rules, `制度汇编缺 ${kw}`).toContain(kw);
    }
    const notices = fileById(chapter03, "company-notices").content ?? "";
    for (const kw of ["月饼券", "团建", "资产", "考勤", "体检", "加班餐券"]) {
      expect(notices, `行政通知缺 ${kw}`).toContain(kw);
    }
    const weekly = fileById(chapter03, "company-weekly").content ?? "";
    for (const kw of ["陈浩", "赵组长", "林工工位机已封存", "移交单签字后"]) {
      expect(weekly, `周报摘录缺 ${kw}`).toContain(kw);
    }
    for (const file of children) {
      expect(file.content, file.id).not.toContain("1998");
      expect(file.content, file.id).not.toContain("伪造");
    }

    // E 盘正文润色：关键事实不变
    const readme = fileById(chapter03, "zip-readme").content ?? "";
    for (const kw of ["11-13 晚上刻的", "写入清单.txt", "filter_v09.cpp", "进程占着", "剩下的没写完"]) {
      expect(readme, `README 缺 ${kw}`).toContain(kw);
    }
    const exportDoc = fileById(chapter03, "zip-export-doc").content ?? "";
    for (const name of ["HY-OA", "HY-ERP", "HY-DWH", "HY-MAIL", "HY-FIN", "HY-HR"]) expect(exportDoc).toContain(name);
    expect(exportDoc).not.toContain("NORTHBRIDGE");
    const seed = fileById(chapter03, "zip-seed").content ?? "";
    expect(seed).toContain("seed=0x7A3F19");
    expect(seed).toContain("batch=20030901");
    expect(seed).toContain("别删");
    expect(JSON.parse(fileById(chapter03, "zip-paths").content ?? "{}")).toMatchObject({
      archiveDir: "/vault/2003q4",
      exportLog: "D:\\exports\\export.csv",
      keepDays: 7,
      auditLogDir: "audit$",
    });

    // 请假单 / 寄钱单润色后关键线索仍在
    const leave = fileById(chapter03, "leave-note").content ?? "";
    for (const kw of ["姓名：陈浩", "事由：家里有事", "日期：6 月 4 日", "审批：赵明（同意）"]) {
      expect(leave, `请假单缺 ${kw}`).toContain(kw);
    }
    const remit = fileById(chapter03, "remit-slip").content ?? "";
    expect(remit).toContain("2003-09-05   陈玉兰    300.00    薇薇学费");
    expect(remit).toContain("2003-10-08   陈玉兰    300.00    薇薇学费");
    expect(remit).toContain("2003-11-05   陈玉兰    300.00    薇薇学费");
    expect(remit).not.toContain("出生");
    expect(remit).not.toContain("1998");
  });
});

describe("第三章 10 个谜题与容错校验", () => {
  it("谜题 id 顺序与 answer 逐字（§13.2 / 大结局 §10.2）", () => {
    expect(chapter03.puzzles.map((puzzle) => puzzle.id)).toEqual([
      "pz3-boot",
      "pz3-zip-session",
      "pz3-vss",
      "pz3-diff",
      "pz3-pivot",
      "pz3-forgery",
      "pz3-receipt",
      "pz3-signature",
      "pz3-audit",
      "pz3-bridge",
    ]);
    expect(puzzleById(chapter03, "pz3-boot").answer).toEqual({ type: "ci-exact", value: "980604" });
    expect(puzzleById(chapter03, "pz3-zip-session").answer).toEqual({
      type: "oneOf",
      values: ["filter_v09.cpp", "filter.cpp", "filter_v09"],
      ignoreCase: true,
    });
    expect(puzzleById(chapter03, "pz3-vss").answer).toEqual({
      type: "oneOf",
      values: ["20020902", "2002-09-02"],
      ignoreCase: true,
    });
    expect(puzzleById(chapter03, "pz3-diff").answer).toEqual({
      type: "oneOf",
      values: ["northbridge", "NORTHBRIDGE CONSULTING LTD."],
      ignoreCase: true,
    });
    expect(puzzleById(chapter03, "pz3-pivot").answer).toEqual({
      type: "oneOf",
      values: ["20031017", "2003-10-17", "1017"],
      ignoreCase: true,
    });
    expect(puzzleById(chapter03, "pz3-forgery").answer).toEqual({
      type: "oneOf",
      values: ["20031114", "2003-11-14", "1114"],
      ignoreCase: true,
    });
    expect(puzzleById(chapter03, "pz3-receipt").answer).toEqual({
      type: "oneOf",
      values: ["20031022", "2003-10-22", "1022"],
      ignoreCase: true,
    });
    // pz3-signature：保留契约两个值，并补 "1018"——signature.handwritingDate 为 "10-18"，
    // 按 §13.2“把 handwritingDate 去非数字作为 input 调 validate”会得到 "1018"。
    expect(puzzleById(chapter03, "pz3-signature").answer).toEqual({
      type: "oneOf",
      values: ["20031018", "2003-10-18", "1018"],
      ignoreCase: true,
    });
    expect(puzzleById(chapter03, "pz3-audit").answer).toEqual({
      type: "cardSet",
      required: [2, 3, 5],
      forbidden: [4],
    });
    expect(puzzleById(chapter03, "pz3-bridge").answer).toEqual({
      type: "choiceSet",
      values: ["A+B", "B+A", "A+C", "C+A", "A+D", "D+A", "B+C", "C+B", "B+D", "D+B", "C+D", "D+C"],
      canonical: "A+B",
    });
  });

  it("pz3-boot：980604 精确匹配（空白宽容），20010604 等错误输入不通过", () => {
    const answer = puzzleById(chapter03, "pz3-boot").answer;
    for (const ok of ["980604", " 980604 "]) expect(validateAnswer(answer, ok), ok).toBe(true);
    for (const bad of ["20010604", "980605", "98060", "19980604", "9806040", ""]) {
      expect(validateAnswer(answer, bad), bad).toBe(false);
    }
  });

  it("pz3-zip-session / pz3-vss / pz3-diff：答案容错", () => {
    const zip = puzzleById(chapter03, "pz3-zip-session").answer;
    for (const ok of ["filter_v09.cpp", "filter.cpp", "filter_v09", "FILTER_V09.CPP", " Filter.cpp "]) {
      expect(validateAnswer(zip, ok), ok).toBe(true);
    }
    for (const bad of ["README.txt", "seed.txt", "filter.cpp（旧版）", "filter_v09.cpp.bak", ""]) {
      expect(validateAnswer(zip, bad), bad).toBe(false);
    }

    const vss = puzzleById(chapter03, "pz3-vss").answer;
    for (const ok of ["20020902", "2002-09-02", " 20020902 "]) expect(validateAnswer(vss, ok), ok).toBe(true);
    for (const bad of ["2002.09.02", "20020901", "20020903", "2002-9-2", ""]) {
      expect(validateAnswer(vss, bad), bad).toBe(false);
    }

    const diff = puzzleById(chapter03, "pz3-diff").answer;
    for (const ok of [
      "NORTHBRIDGE",
      "northbridge",
      "NorthBridge",
      "NORTHBRIDGE CONSULTING LTD.",
      "northbridge consulting ltd.",
    ]) {
      expect(validateAnswer(diff, ok), ok).toBe(true);
    }
    for (const bad of ["赵明", "NORTHBRIDGE-CONSULTING", "north", ""]) {
      expect(validateAnswer(diff, bad), bad).toBe(false);
    }
  });

  it("pz3-pivot / pz3-forgery / pz3-receipt / pz3-signature：日期容错", () => {
    const pivot = puzzleById(chapter03, "pz3-pivot").answer;
    for (const ok of ["20031017", "2003-10-17", "1017"]) expect(validateAnswer(pivot, ok), ok).toBe(true);
    for (const bad of ["20031018", "10-17", "2003-10-16", ""]) expect(validateAnswer(pivot, bad), bad).toBe(false);

    const forgery = puzzleById(chapter03, "pz3-forgery").answer;
    for (const ok of ["20031114", "2003-11-14", "1114"]) expect(validateAnswer(forgery, ok), ok).toBe(true);
    for (const bad of ["20031017", "2003-10-17", "2003-11-13", ""]) {
      expect(validateAnswer(forgery, bad), bad).toBe(false);
    }

    const receipt = puzzleById(chapter03, "pz3-receipt").answer;
    for (const ok of ["20031022", "2003-10-22", "1022"]) expect(validateAnswer(receipt, ok), ok).toBe(true);
    for (const bad of ["20031017", "2003-10-21", "10-22", ""]) expect(validateAnswer(receipt, bad), bad).toBe(false);

    const signature = puzzleById(chapter03, "pz3-signature").answer;
    for (const ok of ["20031018", "2003-10-18", "1018"]) expect(validateAnswer(signature, ok), ok).toBe(true);
    for (const bad of ["10.20", "20031020", "2003-10-17", ""]) {
      expect(validateAnswer(signature, bad), bad).toBe(false);
    }
  });

  it("pz3-audit（cardSet）：2,3,5 通过；冗余 1/6/7 通过；缺 2/3/5 或含 4 失败", () => {
    const answer = puzzleById(chapter03, "pz3-audit").answer as Extract<PuzzleAnswer, { type: "cardSet" }>;
    for (const ok of ["2,3,5", "2 3 5", " 5, 3, 2 ", "[2,3,5]", "2,3,5,1", "1,2,3,5,6,7", "2,3,5,6,7"]) {
      expect(validateAnswer(answer, ok), ok).toBe(true);
    }
    for (const bad of [
      "2,3",
      "2,5",
      "3,5",
      "2,3,4,5",
      "4",
      "1,6,7",
      "2,3,5,4",
      "1,2,3,4,5,6,7",
      "",
      "abc",
      "2,x,5",
    ]) {
      expect(validateAnswer(answer, bad), bad).toBe(false);
    }
  });

  it("pz3-bridge（choiceSet）：六种组合及反序全部命中；非法格式/重复字母失败", () => {
    const answer = puzzleById(chapter03, "pz3-bridge").answer;
    const pairs = ["A+B", "B+A", "A+C", "C+A", "A+D", "D+A", "B+C", "C+B", "B+D", "D+B", "C+D", "D+C"];
    for (const ok of [...pairs, "a+b", "B + A", " d + b "]) {
      expect(validateAnswer(answer, ok), ok).toBe(true);
    }
    for (const bad of ["A+A", "A", "A+B+C", "A+E", "", "AB+CD", "1+2", "A+"]) {
      expect(validateAnswer(answer, bad), bad).toBe(false);
    }
  });
});

describe("第三章顶层配置：iomega / vss / diff", () => {
  it("iomega：写入会话 97% / 剩余 3 MB / 5 行文件（第 5 项 0 B 文件被占用）", () => {
    expect(ch3.iomega).toMatchObject({
      fileId: "iomega-tool",
      windowTitle: "Iomega — 写入会话",
      progressPercent: 97,
      remainingLabel: "3 MB",
      puzzleId: "pz3-zip-session",
      prompt: "写不进去的那个文件是：",
      flag: "sessionOpened",
      trayText: "Iomega — 已暂停",
      trayTooltip: "有 1 个写入会话未完成",
    });
    expect(ch3.iomega!.writtenFiles).toEqual([
      { name: "README.txt", size: "512 B", status: "完成" },
      { name: "config/paths.json", size: "128 B", status: "完成" },
      { name: "导出记录说明.txt", size: "1.2 KB", status: "完成" },
      { name: "seed.txt", size: "2.0 KB", status: "完成" },
      { name: "filter_v09.cpp", size: "0 B", status: "文件被占用" },
    ]);
    expect(String(ch3.iomega!.wrongText)).not.toContain("filter");
    expect(String(ch3.iomega!.wrongText)).not.toContain("缺少");
  });

  it("vss：签出状态、密码提示、失败计数与提交记录（含 2002-09-02 chenhao (0203)）", () => {
    expect(ch3.vss).toMatchObject({
      fileId: "sys-audit_ws",
      windowTitle: "sys-audit_ws — Visual SourceSafe",
      fileName: "filter.cpp",
      checkedOutBy: "chenhao",
      checkedOutAt: "2003-10-15",
      prompt: "VSS 密码：",
      puzzleId: "pz3-vss",
      failHintThreshold: 3,
      failHintText: "他所有密码都跟“第一次”有关。",
      flag: "vssRestored",
      failCountFlag: "vssFailCount",
    });
    expect(String(ch3.vss!.statusText)).toBe("已签出（chenhao，2003-10-15），未签入");
    // 原有 4 个工作副本文件保留；T-433 可增补无害项目文件
    const vssFiles = ch3.vss!.files as Array<{ name: string; status: string }>;
    expect(vssFiles).toEqual(
      expect.arrayContaining([
        { name: "filter.cpp", status: "已签出（chenhao，2003-10-15），未签入" },
        { name: "filter.js", status: "已签入" },
        { name: "routes/export.js", status: "已签入" },
        { name: "README.md", status: "已签入" },
      ]),
    );
    // 提交记录：最早一条仍是 2002-09-02 chenhao (0203)；10-17 chenhao 与 10-20 02:11 zhaoming v1.4 关键行保留
    const commits = ch3.vss!.commits as Array<{ hash: string; author: string; message: string; time: string }>;
    expect(commits[0]).toMatchObject({
      hash: "c1a0f01",
      author: "chenhao (0203)",
      message: "init: import sys-audit",
      time: "2002-09-02 09:40",
    });
    expect(commits).toEqual(
      expect.arrayContaining([
        { hash: "f5c2e18", author: "chenhao (0203)", message: "fix: export permission check", time: "2003-10-17 15:40" },
        { hash: "b8e2c07", author: "zhaoming", message: "update filter.cpp (v1.4)", time: "2003-10-20 02:11" },
      ]),
    );
    expect(commits.at(-1)!.hash).toBe("b8e2c07");
    // 提交记录按时间升序，且最早一条 date 唯一（pz3-vss 答案线索不被稀释）
    for (let i = 1; i < commits.length; i += 1) {
      expect(commits[i - 1].time <= commits[i].time).toBe(true);
    }
    expect(commits.filter((commit) => commit.time.startsWith("2002-09-02"))).toHaveLength(1);
  });

  it("diff：左右文本；v0.9 活的转发目标 NORTHBRIDGE，v1.4 三行过滤逻辑被注释且块尾含 NORTHBRIDGE；不含“赵明/上面的要求”", () => {
    expect(ch3.diff).toMatchObject({
      fileId: "diff-view",
      leftLabel: "filter.cpp (v0.9)",
      rightLabel: "filter.cpp (v1.4)",
      prompt: "这条通道通向谁？",
      puzzleId: "pz3-diff",
      flag: "filterDiffed",
    });
    const left = String(ch3.diff!.left);
    const right = String(ch3.diff!.right);
    // v0.9：活的转发目标
    expect(left).toContain('static const char* FORWARD_TARGET = "NORTHBRIDGE";');
    // v1.4：三行过滤逻辑包在注释块里，块尾一行 NORTHBRIDGE
    const blockStart = right.indexOf("/*");
    const blockEnd = right.indexOf("*/");
    expect(blockStart).toBeGreaterThanOrEqual(0);
    expect(blockEnd).toBeGreaterThan(blockStart);
    const block = right.slice(blockStart, blockEnd);
    expect(block).toContain("if (!is_internal(r.source) || !is_internal(r.dst)) return false;");
    expect(block).toContain("if (r.source == r.dst) return false;");
    expect(block).toContain("return true;");
    expect(block.trimEnd().split("\n").at(-1)!.trim()).toBe('static const char* FORWARD_TARGET = "NORTHBRIDGE";');
    // 防泄露：diff 中不得出现 赵明 / 上面的要求
    for (const word of ["赵明", "上面的要求", "篡改", "伪造"]) {
      expect(left, word).not.toContain(word);
      expect(right, word).not.toContain(word);
    }
    // 隐藏房间线索在恢复出的 filter.cpp（v0.9）里
    const filterCpp = fileById(chapter03, "filter-cpp").content ?? "";
    expect(filterCpp).toBe(left);
    expect(filterCpp).toContain("// TODO: remove before release");
    expect(filterCpp).toContain("audit> debug");
    // 答案容错值不出现在 diff 中（避免把完整答案写进提示文本）
    expect(right.toLowerCase()).not.toContain("northbridge consulting ltd.");
  });
});

describe("导出记录.csv（csvTable）：代表性数据与伪证线索", () => {
  it("约 300–600 行、列结构、覆盖 10-01..10-17、6 个内部白名单 + 唯一外部 NORTHBRIDGE-CONSULTING", () => {
    const table = ch3.csvTable!;
    expect(table.fileId).toBe("export.csv");
    expect(table.columns).toEqual(["时间", "操作人", "目的地", "条数"]);
    expect(table.rows.length).toBeGreaterThanOrEqual(300);
    expect(table.rows.length).toBeLessThanOrEqual(600);
    expect(table.whitelist).toEqual(["HY-OA", "HY-ERP", "HY-DWH", "HY-MAIL", "HY-FIN", "HY-HR"]);

    let prevTime = "";
    for (const row of table.rows) {
      expect(row).toHaveLength(4);
      expect(row[0]).toMatch(/^2003-10-(0[1-9]|1[0-7]) \d{2}:\d{2}$/);
      expect(row[0] >= prevTime, `需按时间升序：${row[0]}`).toBe(true);
      prevTime = row[0];
      expect(typeof row[1]).toBe("string");
      expect(typeof row[2]).toBe("string");
      expect(Number.isInteger(row[3])).toBe(true);
      expect(row[3]).toBeGreaterThan(0);
    }
    expect(table.rows[0][0].startsWith("2003-10-01")).toBe(true);
    expect(table.rows.at(-1)![0].startsWith("2003-10-17")).toBe(true);

    const destinations = new Set(table.rows.map((row) => row[2]));
    expect([...destinations].sort()).toEqual([...table.whitelist!, "NORTHBRIDGE-CONSULTING"].sort());
  });

  it("10-17 那笔 40 倍量：chenhao → NORTHBRIDGE-CONSULTING 160000（平时 4000）；全表唯一最大值", () => {
    const rows = ch3.csvTable!.rows;
    const max = rows.reduce((acc, row) => Math.max(acc, row[3]), 0);
    expect(max).toBe(160000);
    const hot = rows.filter((row) => row[3] === 160000);
    expect(hot).toEqual([["2003-10-17 17:48", "chenhao", "NORTHBRIDGE-CONSULTING", 160000]]);

    const external = rows.filter((row) => row[2] === "NORTHBRIDGE-CONSULTING");
    expect(external.length).toBeGreaterThanOrEqual(2);
    const baseline = external.filter((row) => row[3] !== 160000);
    expect(baseline.length).toBeGreaterThan(0);
    expect(new Set(baseline.map((row) => row[3]))).toEqual(new Set([4000]));
    // 40 倍
    expect(160000).toBe(4000 * 40);
    // 除了 NORTHBRIDGE-CONSULTING，其余行的条数均 < 4000（平时上限）
    const internalMax = rows.filter((row) => row[2] !== "NORTHBRIDGE-CONSULTING").reduce((a, r) => Math.max(a, r[3]), 0);
    expect(internalMax).toBeLessThan(4000);
  });

  it("pivot / forgery 配置与文案（诱饵只回“已标记”，不提示矛盾）", () => {
    expect(ch3.csvTable!.pivot).toMatchObject({
      hotDate: "2003-10-17",
      operator: "chenhao",
      destination: "NORTHBRIDGE-CONSULTING",
      prompt: "异常的那一天：",
      puzzleId: "pz3-pivot",
      flag: "pivotFound",
      successText: "已标记",
      forgedRowMarker: "[已标记为不可信]",
    });
    const pivotSuccess = String(ch3.csvTable!.pivot.successText);
    expect(pivotSuccess).toBe("已标记");
    for (const word of ["矛盾", "伪", "权", "属性"]) {
      expect(pivotSuccess, `pz3-pivot 成功文案不得提示矛盾：${word}`).not.toContain(word);
      expect(String(ch3.csvTable!.pivot.wrongText), `pz3-pivot 失败文案：${word}`).not.toContain(word);
    }

    expect(ch3.csvTable!.forgery).toMatchObject({
      prompt: "这张表最后一次被动过的日期：",
      puzzleId: "pz3-forgery",
      flag: "forgeryFound",
      unlockAuditLog: true,
    });
    expect(String(ch3.csvTable!.forgery.wrongText)).not.toContain("2003-11-14");
    expect(String(ch3.csvTable!.forgery.wrongText)).not.toContain("1114");
    // 导出记录说明.txt 提供白名单线索
    const doc = fileById(chapter03, "zip-export-doc").content ?? "";
    for (const name of ["HY-OA", "HY-ERP", "HY-DWH", "HY-MAIL", "HY-FIN", "HY-HR"]) {
      expect(doc).toContain(name);
    }
    expect(doc).not.toContain("NORTHBRIDGE");
  });

  it("sys_events 最后写入提示字段（T-435：窗口顶部固定显示，不改 rows/关键数据）", () => {
    const table = ch3.csvTable!;
    expect(table.sysEventsFileId).toBe("sys_events.log");
    expect(table.sysEventsLastWriteLabel).toBe("最后写入：2003-10-17 18:03");
    // 对应的系统事件日志存在，且确实含 10-17 18:03 那条写入记录
    const logFile = fileById(chapter03, "sys_events.log");
    expect(logFile).toBeTruthy();
    expect(logFile.content ?? "").toContain("2003-10-17 18:03");
    // 字段只做展示提示，不改变关键数据
    expect(table.rows.length).toBe(426);
    expect(table.stats).toMatchObject({ totalRows: 30000, displayRows: 426, dateRange: ["2003-10-01", "2003-10-17"] });
  });
});

describe("审计日志（auditLog）：代表性数据与真导出", () => {
  it("列结构、约 200–400 行、默认按时间升序、覆盖 10-01..10-31", () => {
    const log = ch3.auditLog!;
    expect(log.fileId).toBe("audit_2003.log");
    expect(log.columns).toEqual(["时间", "账号", "动作", "字节数"]);
    expect(log.rows.length).toBeGreaterThanOrEqual(200);
    expect(log.rows.length).toBeLessThanOrEqual(400);
    expect(log.defaultSort).toBe("时间");
    expect(log.sortable).toEqual(["字节数"]);
    expect(log.puzzleId).toBe("pz3-receipt");
    expect(log.flag).toBe("realExportFound");
    expect(log.wrongText).toBe("不是这一条。");
    expect(log.headerFlashAfterMs).toBe(180000);

    let prev = "";
    for (const row of log.rows) {
      expect(row).toHaveLength(4);
      expect(row[0]).toMatch(/^2003-10-(0[1-9]|[12]\d|3[01]) \d{2}:\d{2}$/);
      expect(row[0] >= prev, `需按时间升序：${row[0]}`).toBe(true);
      prev = row[0];
      expect(row[1].length).toBeGreaterThan(0);
      expect(row[2]).toMatch(/^[A-Z]+$/);
      expect(() => parseBytes(row[3]), row[3]).not.toThrow();
    }
    const days = new Set(log.rows.map((row) => row[0].slice(0, 10)));
    expect(days.has("2003-10-01")).toBe(true);
    expect(days.has("2003-10-31")).toBe(true);
  });

  it("关键行 `2003-10-22 04:07  chenhao  EXPORT  412MB`：唯一 10-22、唯一 412MB、全表字节数最大", () => {
    const rows = ch3.auditLog!.rows;
    const key = rows.filter((row) => row[0] === "2003-10-22 04:07");
    expect(key).toEqual([["2003-10-22 04:07", "chenhao", "EXPORT", "412MB"]]);
    expect(key.map((row) => row.join("  "))).toEqual(["2003-10-22 04:07  chenhao  EXPORT  412MB"]);

    // 10-22 只有这一条（点任何 10-22 的行都对应同一日期判定）
    expect(rows.filter((row) => row[0].startsWith("2003-10-22"))).toHaveLength(1);
    // 412MB 唯一且严格最大
    expect(rows.filter((row) => row[3] === "412MB")).toHaveLength(1);
    const maxParsed = Math.max(...rows.map((row) => parseBytes(row[3])));
    expect(maxParsed).toBe(parseBytes("412MB"));
    expect(rows.filter((row) => parseBytes(row[3]) === maxParsed)).toHaveLength(1);

    // 停用后 chenhao 仍在活动，但唯一的 EXPORT 是 10-22 04:07 那一条
    const chenhaoExportAfter = rows.filter(
      (row) => row[1] === "chenhao" && row[2] === "EXPORT" && row[0] > "2003-10-17 23:59",
    );
    expect(chenhaoExportAfter).toEqual([["2003-10-22 04:07", "chenhao", "EXPORT", "412MB"]]);
    expect(rows.some((row) => row[1] === "chenhao" && row[0] > "2003-10-17 23:59" && row[2] !== "EXPORT")).toBe(true);
  });
});

describe("审批单 / Outlook / 抽屉 / 合影对照", () => {
  it("signature：三处日期、热点、click 确认与页面图片", () => {
    const sig = ch3.signature!;
    expect(sig).toMatchObject({
      fileId: "审批单_扫描.pdf",
      title: "审批单_扫描.pdf",
      printedDate: "2003-10-18",
      pencilDate: "10.20",
      handwritingDate: "10-18",
      hotspot: { x: 0.74, y: 0.8, radius: 0.09 },
      trigger: "click",
      confirmHint: "点击确认",
      holdMs: 1500,
      puzzleId: "pz3-signature",
      flag: "signatureFound",
      noteLine: "他们连签字都是打印的。",
    });
    // 热点范围合理：能点中手写/印章区域，但不会大到整页都能点
    expect(sig.hotspot.radius).toBeGreaterThanOrEqual(0.07);
    expect(sig.hotspot.radius).toBeLessThanOrEqual(0.1);
    expect(sig.pages).toEqual([
      { page: 1, src: "/content-assets/chapter-03/approval_scan_p1.png", label: "第 1 页" },
      { page: 2, src: "/content-assets/chapter-03/approval_scan_p2.png", label: "第 2 页" },
    ]);
    // 手写日期去非数字与谜题容错一致
    expect(sig.handwritingDate.replace(/\D/g, "")).toBe("1018");
    expect(validateAnswer(puzzleById(chapter03, "pz3-signature").answer, sig.handwritingDate.replace(/\D/g, ""))).toBe(true);
    // 卡片文字（不可进入正文，但需与证据卡内容一致）
    expect(ch3.signature!.handwritingDate).not.toBe(ch3.signature!.printedDate);
    expect(ch3.signature!.pencilDate).not.toBe(ch3.signature!.handwritingDate);
  });

  it("outlook：3 封未读关键邮件 + 日常邮件 + 被删邮件 + scanpst 修复 + 通话记录", () => {
    const outlook = ch3.outlook!;
    expect(outlook.fileId).toBe("outlook");
    // 原 3 封关键/氛围邮件逐字保留
    const keyMails = [
      {
        from: "IT 服务台",
        to: "chenhao@hy-local.internal",
        subject: "关于导出权限移交的确认",
        time: "2003-11-14 09:05",
        body: "陈浩：你已确认将导出权限临时移交组内代管，自 10-17 起生效。",
        unread: true,
      },
      {
        from: "赵明",
        to: "chenhao@hy-local.internal",
        subject: "权限移交单",
        time: "2003-10-17 16:20",
        body: "小陈，按流程签一下，都是自己人。",
        unread: true,
      },
      {
        from: "薇薇（妈妈代发）",
        to: "chenhao@hy-local.internal",
        subject: "画",
        time: "2003-11-13 19:30",
        body: "舅舅你看我的画！",
        unread: true,
      },
    ];
    expect(outlook.inbox).toEqual(expect.arrayContaining(keyMails));
    // T-433：收件箱扩充为生活/行政/同事日常邮件（保留 3 封未读关键邮件）
    expect(outlook.inbox).toHaveLength(16);
    const unreadMails = outlook.inbox.filter((mail) => mail.unread === true);
    expect(unreadMails).toHaveLength(3);
    expect(unreadMails).toEqual(expect.arrayContaining(keyMails));
    // 收件箱按时间倒序（最新在上）
    for (let i = 1; i < outlook.inbox.length; i += 1) {
      expect(outlook.inbox[i - 1].time >= outlook.inbox[i].time).toBe(true);
    }
    for (const mail of outlook.inbox) {
      expect(mail.from.length).toBeGreaterThan(0);
      expect(mail.subject.length).toBeGreaterThan(0);
      expect(mail.body.length).toBeGreaterThan(0);
      expect(mail.to).toBe("chenhao@hy-local.internal");
      expect(mail.time).toMatch(/^2003-\d{2}-\d{2} \d{2}:\d{2}$/);
    }
    const allMail = outlook.inbox.map((mail) => `${mail.from}\n${mail.subject}\n${mail.body}`).join("\n");
    // 行政/IT
    for (const kw of [
      "月饼券",
      "团建",
      "考勤",
      "电脑资产登记",
      "加班餐券",
      "体检",
    ]) {
      expect(allMail, `缺行政/IT 日常：${kw}`).toContain(kw);
    }
    // 同事
    for (const kw of ["拼单", "导出记录怎么看", "第一个到", "周会材料"]) {
      expect(allMail, `缺同事日常：${kw}`).toContain(kw);
    }
    // 生活
    for (const kw of ["广东", "加班", "幼儿园", "粉色发卡", "工资", "房租", "水电", "云岭城市信用社"]) {
      expect(allMail, `缺生活日常：${kw}`).toContain(kw);
    }
    // 工作（林工/周工）
    for (const kw of ["导出权限那事你签了没", "过滤内部互传", "最近别用邮箱聊别的"]) {
      expect(allMail, `缺工作日常：${kw}`).toContain(kw);
    }
    // 新增邮件不泄露答案/真实外链
    for (const mail of outlook.inbox.filter((item) => item.unread === false)) {
      expect(mail.body).not.toContain("1998");
      expect(mail.body).not.toMatch(/https?:\/\//);
      expect(mail.body).not.toContain(".com");
    }
    expect(outlook.deletedMail).toMatchObject({
      from: "陈浩",
      to: "（未发送）",
      time: "2003-11-13 23:40",
      subject: "导出不是我做的",
      body: "导出不是我做的，我 17 号就没有权限了。",
      flag: "outlookRepaired",
    });
    expect(outlook.repair).toMatchObject({
      toolFileId: "scanpst.exe",
      label: "修复 outlook.pst",
      durationMs: 1500,
      flag: "outlookRepaired",
    });
    expect(chapter03.files.find((file) => file.id === "scanpst.exe")?.programId).toBe("scanpst");
    expect(outlook.callLog).toMatchObject({
      time: "2003-10-22 03:12",
      type: "呼出",
      duration: "4分12秒",
      number: "021-****-***",
    });
  });

  it("drawer 与 photoCompare（对照第一章 group_photo.png，要求第一章 clueEmailSent）", () => {
    expect(ch3.drawer).toMatchObject({
      fileId: "drawer",
      prompt: "抽屉挂了锁。密码：",
      code: "0203",
      wrongText: "锁没开。",
      flag: "drawerOpened",
      noteFileId: "lin-note",
    });
    expect(ch3.photoCompare).toMatchObject({
      fileId: "部门合影.bmp",
      otherChapterId: "chapter-01",
      otherFileId: "group_photo.png",
      label: "与第一章对照",
      line: "两张照片，同一天。",
      flag: "photoCompared",
      requireChapterFlag: { chapterId: "chapter-01", flag: "clueEmailSent" },
    });
    // 第一章确有该素材
    expect(chapter01.files.some((file) => file.src === "/content-assets/chapter-01/group_photo.png")).toBe(true);
    // 部门合影文件的 programId 与 src
    expect(fileById(chapter03, "部门合影.bmp").programId).toBe("image-compare");
    expect(fileById(chapter03, "部门合影.bmp").src).toBe("/content-assets/chapter-03/team_photo.png");
  });
});

describe("audit.exe 举证（pz3-audit）与隐藏房间", () => {
  it("7 张证据卡：标题/内容/check 回话；卡 4 带 forgedFlag", () => {
    const exe = ch3.auditExe!;
    expect(exe.fileId).toBe("audit.exe");
    expect(exe.title).toBe("audit.exe");
    expect(exe.prompt).toBe("audit>");
    expect(exe.puzzleId).toBe("pz3-audit");
    expect(exe.flag).toBe("chainBuilt");
    expect(exe.cards.map((card) => card.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(exe.cards.map((card) => [card.title, card.content, card.checkLine])).toEqual([
      ["林工提问", "林工问：“日志只留 7 天是规定吗？”", "可证：存在异议。不可证：任何具体行为。"],
      ["权限收回", "小陈的导出权限于 10-17 被收回。", "可证：该账号自 10-17 起不应具备导出权限。"],
      ["签字单", "赵明签字：10-18 日志清洗审批。", "可证：签字人知晓 10-17 的权限变更。"],
      ["假导出", "10-17 那笔 40 倍导出（操作人 chenhao）。", "警告：本条目已被标记为不可信（见文件属性）。"],
      ["真导出", "10-22 04:07 真实导出（412MB，chenhao）。", "可证：停用账号在 10-22 凌晨执行了 412MB 外发。"],
      ["退信", "林工外发被拦（退信）。", "可证：本人曾尝试外发。不可证：外发成功。"],
      ["通话记录", "10-22 03:12 通话 4 分 12 秒。", "与本案无直接关系。"],
    ]);
    expect(exe.cards.find((card) => card.id === 4)?.forgedFlag).toBe("forgeryFound");
    expect(exe.cards.filter((card) => card.forgedFlag !== undefined)).toHaveLength(1);
  });

  it("驳回文案 4 条各不相同；冗余卡允许；顺序 has4→missing2→missing3→missing5", () => {
    const exe = ch3.auditExe!;
    expect(exe.rejections).toEqual({
      missing2: "驳回：无法证明签字人知道账号已被停用。",
      missing3: "驳回：无法证明这次外发得到授权。",
      missing5: "驳回：唯一的相关记录已被标记为不可信。",
      has4: "驳回：伪证不能作为依据。你把假的那条也放上来了。",
    });
    expect(new Set(Object.values(exe.rejections)).size).toBe(4);
    expect(exe.rejectionOrder).toEqual(["has4", "missing2", "missing3", "missing5"]);
    expect(exe.redundant).toEqual([1, 6, 7]);
    expect(exe.successText).toBe("证据链成立。");
    expect(exe.redundantText).toBe("冗余项 {n} 个");
    // 驳回文案不含卡号组合提示（如 2,3,5 / 4 张 / 卡 4）
    for (const text of Object.values(exe.rejections)) {
      for (const leak of ["2,3,5", "2、3、5", "卡 4", "卡号", "[2,3,5]"]) {
        expect(text, `${text} 不应包含 ${leak}`).not.toContain(leak);
      }
    }
  });

  it("auditExe 配置不含 required/forbidden（组合仅在 puzzles[].answer）；debug 隐藏房间文案", () => {
    const exe = ch3.auditExe!;
    expect("required" in (exe as unknown as Record<string, unknown>)).toBe(false);
    expect("forbidden" in (exe as unknown as Record<string, unknown>)).toBe(false);
    const sanitized = sanitizeChapter(chapter03);
    const sanitizedJson = JSON.stringify(sanitized);
    expect(sanitizedJson).not.toContain('"answer"');
    expect(sanitizedJson).not.toContain('"required"');
    expect(sanitizedJson).not.toContain('"forbidden"');
    expect(sanitizedJson).not.toContain("[2,3,5]");
    expect(sanitizedJson).not.toContain("ignoreCase");

    expect(exe.debug.trigger).toBe("debug");
    expect(exe.debug.flag).toBe("debugSeen");
    expect(exe.debug.lines).toEqual([
      "[debug] 3 条被注释的规则",
      "  作者：zhaoming",
      "  时间：2003-10-20 02:11",
      "  message：按上面的要求",
      "[debug] notify()  — 已删除",
      "  原本会在每次导出发生时，通知内部收件人 1 名",
      "  残留输出：notify() -> 1 recipient, will retry...",
    ]);
    // 帮助里不列 debug
    expect(String(exe.helpText)).toBe("load evidence / check <n> / commit / exit");
    expect(String(exe.helpText)).not.toContain("debug");
    expect(exe.loadedText).toBe("已载入 7 张证据卡：1 林工提问 / 2 权限收回 / 3 签字单 / 4 假导出 / 5 真导出 / 6 退信 / 7 通话记录");
  });

  it("跨章回收 §5.7.1 文本（证据卡 4 背面）与 flag 名", () => {
    const back = (ch3.auditExe as unknown as { card4Back: Record<string, string> }).card4Back;
    expect(back.pencilLine).toBe("2003-10-20  02:11  filter.js  3 条规则被注释");
    expect(back.ch1Flag).toBe("commitForgedFound");
    expect(back.ch1Line).toBe("这条提交，作者写的是林工。");
    expect(back.ch2Flag).toBe("ghostEntryFound");
    expect(back.ch2Line).toBe("他先改了她的 10-19，再改了他的 filter.js。中间隔了三个半小时。");
    expect(back.bothCatLine).toBe("他每次动手，都在凌晨两点十一。");
    // 不出现“篡改/伪造证据/栽赃”等红线词
    for (const text of Object.values(back)) {
      for (const word of ["篡改", "伪造", "栽赃", "牺牲"]) {
        expect(text, `${text} 不应包含 ${word}`).not.toContain(word);
      }
    }
  });
});

describe("外发通道（pz3-bridge）", () => {
  it("通道屏文案、四个结论（各 8 字节）、仅选两项", () => {
    const bridge = ch3.bridge!;
    expect(bridge.title).toBe("外发通道");
    expect(bridge.headerLines).toEqual([
      "外发通道",
      "通道带宽 32 字节 · 摘要已占用 16 字节 · 剩余 16 字节",
    ]);
    expect(bridge.question).toBe("通道只够送两句话。你想让他们先看见什么？");
    expect(bridge.options).toEqual([
      { id: "A", bytes: 8, text: "有人用已停用的账号向外发送数据" },
      { id: "B", bytes: 8, text: "这项操作由一个在 10-18 签过清洗审批的人批准" },
      { id: "C", bytes: 8, text: "林工的机器在 10-24 被赵明开机取数" },
      { id: "D", bytes: 8, text: "周一的身份与代号" },
    ]);
    expect(bridge.maxSelect).toBe(2);
    expect(bridge.puzzleId).toBe("pz3-bridge");
    expect(bridge.flag).toBe("submitted");
    expect(bridge.choiceFlag).toBe("bridgeChoice");
  });

  it("2026 远程终端：只读、不支持粘贴、格式错误提示不计错", () => {
    expect(ch3.bridge!.terminal).toMatchObject({
      title: "2026 · 远程终端",
      notice: "此处不支持粘贴",
      prompt: "输入：",
      formatErrorText: "格式：A+B",
    });
  });

  it("回执、赵明邮件、三处置渠道与注销序列", () => {
    const bridge = ch3.bridge!;
    expect(bridge.receiptLines).toEqual([
      "材料已收录。编号 WK-01-C。",
      "依据：结论 2 项（已归档）",
    ]);
    expect(bridge.zhaomingMail).toMatchObject({
      from: "赵明",
      to: "周工",
      cc: "小陈",
      subject: "听说",
      body:
        "小周：\n\n听说有人在整理老林留下的东西。\n你我都清楚，材料是死的，人是活的。\n顺便说一句，你们查到的，是我们愿意让你们查到的。",
    });
    expect(bridge.channels.map((channel) => channel.id)).toEqual(["laok", "public", "keep"]);
    expect(bridge.channels.map((channel) => channel.label)).toEqual(["交给老K", "公开", "留着"]);
    const laok = bridge.channels.find((channel) => channel.id === "laok")!;
    expect(laok.receiptLines).toEqual(["材料收到。缺的部分我们会补上。", "她越界了。这一点我们知道。"]);
    expect((laok as unknown as Record<string, unknown>).address).toBe("k@agency.internal");
    const publicChannel = bridge.channels.find((channel) => channel.id === "public")!;
    expect(publicChannel.receiptLines).toEqual(["审核中"]);
    expect((publicChannel as unknown as Record<string, unknown>).postTitle).toBe("宏远科技日志系统问题");
    expect((publicChannel as unknown as Record<string, unknown>).publishLabel).toBe("发布");
    const keep = bridge.channels.find((channel) => channel.id === "keep")!;
    expect(keep.receiptLines).toEqual([]);
    expect(bridge.choiceFlagName).toBe("endingChosen");
    expect(bridge.logout).toEqual({ line: "她说她该走了。" });
    // 不出现“胜利”等字样
    expect(JSON.stringify(bridge)).not.toContain("胜利");
  });
});

describe("结局层（ending）与 clueEmail", () => {
  it("档案屏：仅“周工”或留空；涂黑处悬停文案；无效输入提示", () => {
    const archive = ch3.ending!.archive;
    expect(archive).toMatchObject({
      caseNo: "WK-01-C",
      lines: [
        "案件编号：WK-01-C",
        "送 交 人：（空）",
        "协助调查：WK-01",
        "姓　　名：（已涂黑）",
        "备　　注：（已涂黑）",
      ],
      nameHover: "不用记我。交给下一个。",
      remarkHover: "本人要求不记名。",
      placeholder: "（空）",
      options: [
        { id: "zhougong", label: "周工" },
        { id: "anonymous", label: "" },
      ],
      invalidText: "这一栏只写一个称呼。",
      flag: "archiveNamed",
    });
  });

  it("Claude 四句台词（顺序与逐字）", () => {
    expect(ch3.ending!.claudeLines).toEqual([
      "你回来了。",
      "2003 年之后的事，我读不到。但你可以查。",
      "去搜一下他们后来怎么样了。",
      "她把自己删掉了。",
    ]);
    expect(ch3.ending!.claudeLines.some((line) => line.includes("不在名单上"))).toBe(false);
  });

  it("搜索配置（§18.1）：新结构、24–30 篇语料、热搜词与里程碑、旧结构已移除", () => {
    const search = ch3.ending!.search;
    expect(search.placeholder).toBe("搜索…");
    expect(search.noResultText).toBe("没有找到相关结果");
    expect(search.resultCountTemplate).toBe("找到 {n} 条相关结果");
    const rawSearch = search as unknown as Record<string, unknown>;
    expect("mainKeywords" in rawSearch).toBe(false);
    expect("bonusKeywords" in rawSearch).toBe(false);
    expect("results" in rawSearch).toBe(false);

    expect(search.hotKeywords.length).toBeGreaterThanOrEqual(6);
    expect(search.hotKeywords.length).toBeLessThanOrEqual(10);
    expect(search.milestones).toEqual({
      hongyuan: "hongyuan-main",
      wk01: "wk01-notice",
      chenhao: "chenhao-post",
      zhougong: "ZERO_RESULT",
    });

    expect(search.pages.length).toBeGreaterThanOrEqual(24);
    expect(search.pages.length).toBeLessThanOrEqual(30);
    const ids = search.pages.map((page) => page.id);
    expect(new Set(ids).size).toBe(ids.length);

    for (const page of search.pages) {
      for (const key of ["id", "title", "source", "date", "url", "snippet"] as const) {
        expect(typeof page[key], `${page.id}.${key}`).toBe("string");
        expect((page[key] as string).trim().length, `${page.id}.${key}`).toBeGreaterThan(0);
      }
      expect(Array.isArray(page.tags), `${page.id}.tags`).toBe(true);
      expect(page.tags.length, `${page.id}.tags`).toBeGreaterThan(0);
      expect(page.tags.every((tag) => typeof tag === "string" && tag.trim().length > 0), `${page.id}.tags`).toBe(true);
      expect(Array.isArray(page.body), `${page.id}.body`).toBe(true);
      expect(page.body.length, `${page.id}.body 段数`).toBeGreaterThanOrEqual(2);
      expect(page.body.length, `${page.id}.body 段数`).toBeLessThanOrEqual(6);
      expect(page.body.every((p) => typeof p === "string" && p.trim().length > 0), `${page.id}.body`).toBe(true);
      expect(page.url, `${page.id}.url`).toMatch(/^http:\/\/[a-z0-9.-]+\.example\/\S*$/);
      expect(typeof page.kind, `${page.id}.kind`).toBe("string");
    }
  });

  it("搜索语料：关键三页（主报道 / WK-01 通报 / 陈浩帖）与主题覆盖", () => {
    const search = ch3.ending!.search;
    const pageText = (page: Ch3SearchPage): string =>
      [page.title, page.tags.join(" "), page.snippet, page.body.join(" "), page.source].join(" ").toLowerCase();
    const searchable = (query: string): Ch3SearchPage[] => {
      const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
      return search.pages.filter((page) => tokens.some((token) => pageText(page).includes(token)));
    };
    const pageById = (id: string): Ch3SearchPage => {
      const page = search.pages.find((item) => item.id === id);
      if (!page) throw new Error(`missing search page ${id}`);
      return page;
    };

    // 主报道：dynamic + kind main；静态内容包含足够可检索词，不锁结局定论
    const main = pageById("hongyuan-main");
    expect(main.dynamic).toBe(true);
    expect(main.kind).toBe("main");
    expect(main.dynamicTitleBody).toBe(true);
    expect(search.milestones.hongyuan).toBe(main.id);
    const mainText = JSON.stringify(main);
    for (const kw of ["宏远科技", "宏远", "日志系统", "数据外送", "一审", "开庭", "到庭", "未到庭", "审计", "赵明", "2004", "证据", "材料"]) {
      expect(mainText, `主报道静态索引缺少 ${kw}`).toContain(kw);
    }
    expect(mainText).not.toContain("三名责任人到庭");

    // WK-01 内部通报（逐字沿用）
    const wk01 = pageById("wk01-notice");
    expect(wk01.kind).toBe("notice");
    expect(search.milestones.wk01).toBe(wk01.id);
    expect(wk01.body.join("\n")).toBe(
      "内部通报\n编号：WK-01-C\n经查，2003 年 10 月至 11 月，宏远科技存在日志系统违规外送数据问题。\n相关材料由一名工作人员（编号 WK-01）协助提供。\n该人员已按要求注销身份。\n经办人：（空）",
    );
    expect(wk01.body.at(-1)).toBe("经办人：（空）");
    for (const tag of ["WK-01", "WK01", "内部通报", "协助调查", "编号"]) {
      expect(wk01.tags).toContain(tag);
    }

    // 陈浩 2019 旧论坛帖（逐字沿用）
    const chenhao = pageById("chenhao-post");
    expect(chenhao.kind).toBe("forum");
    expect(search.milestones.chenhao).toBe(chenhao.id);
    expect(chenhao.body.join("\n")).toBe(
      "主题：有没有在宏远科技待过的？\n楼主：老陈\n时间：2019-06-11\n那家公司啊，我待过。",
    );
    for (const tag of ["陈浩", "旧论坛", "老陈", "2019", "宏远科技"]) {
      expect(chenhao.tags).toContain(tag);
    }

    // 既有彩蛋落点保留（不同主题的静态页）
    expect(pageById("deregister-notice-2005").snippet).toBe("宏远科技已于 2005 年注销，清算完毕。");
    expect(pageById("baker-street-trip-2013").snippet).toBe("周末去贝克街转了转，人真多。");
    expect(pageById("catfood-ad-2011").snippet).toBe("我家煤球只吃这一款。");
    expect(pageById("donation-list-2016").snippet).toBe("陈玉兰 300 元");
    expect(pageById("cup-oldtrafford-2003").snippet).toBe("2003 年 2 月 15 日，老特拉福德，足总杯第五轮。");

    // 任意查询（按 §18.1 的任一 token 命中即入结果）都能搜到相关页面
    for (const query of [
      "宏远", "审计 宏远", "外送 数据", "WK01", "陈浩", "猫粮", "足总杯", "贝克街", "煤球",
      "陈玉兰", "老特拉福德", "清道夫", "咨询费", "机房", "注销", "经营异常", "招聘",
      "匿名材料", "番茄炒蛋", "MP3", "网吧", "林工", "周某",
    ]) {
      expect(searchable(query).length, `“${query}”应有结果`).toBeGreaterThan(0);
    }
    for (const hot of search.hotKeywords) {
      expect(searchable(hot).length, `热搜词“${hot}”应有结果`).toBeGreaterThan(0);
    }

    // “周工 / 周一” 在语料中 0 命中；still here / 林向东 保持 0 条；不得有任何联想词
    expect(searchable("周工")).toEqual([]);
    expect(searchable("周一")).toEqual([]);
    expect(searchable("still here")).toEqual([]);
    expect(searchable("林向东")).toEqual([]);
  });

  it("搜索语料硬性约束：pages/hotKeywords 不含周工/周一/still here/林向东/红线/答案串/真实域名", () => {
    const search = ch3.ending!.search;
    const corpus = JSON.stringify(search.pages) + JSON.stringify(search.hotKeywords);
    for (const word of ["周工", "周一", "still here", "林向东", "宏业科技"]) {
      expect(corpus.split(word).length - 1, `搜索语料不应出现 ${word}`).toBe(0);
    }
    expect(corpus.toLowerCase()).not.toContain("northbridge consulting ltd.");
    const forbidden = [
      "致敬", "英雄", "奉献", "不会被忘记", "国家不会忘记", "旗帜", "宣誓", "敬礼", "蜡烛",
      "纪念碑", "抓了", "判了", "牺牲", "篡改", "伪造证据", "栽赃", "记住她", "不要忘记", "胜利",
      "你是不是想搜", "相关搜索", "第二季", ".com",
    ];
    for (const word of forbidden) {
      expect(corpus.split(word).length - 1, `搜索语料不应出现 ${word}`).toBe(0);
    }
    for (const needle of [
      "980604", "20020902", "20031017", "20031114", "20031022", "20031018",
      "1017", "1114", "1022", "1018", "1998",
    ]) {
      expect(corpus.split(needle).length - 1, `搜索语料不应出现答案串 ${needle}`).toBe(0);
    }
  });

  it("新闻标题矩阵（4 条）、正文三档 × 4 组合（占位符 {来源}/{署名}，≤120 字）、来源/化名措辞", () => {
    const news = ch3.ending!.search.news;
    expect(news.titles).toEqual({
      AB: "2004 年 3 月，宏远科技“日志系统违规外送数据”案一审开庭，三名责任人到庭，一人未到庭。",
      AC: "2004 年 3 月，宏远科技封存物证被违规开启，责任人已停职。",
      AD: "2004 年 3 月，一名协助调查人员身份泄露，已失联。",
      default: "2004 年 3 月，宏远科技案证据不足，退回补充侦查。",
    });
    expect(Object.keys(news.bodies)).toEqual(["insight", "restore", "price"]);
    expect(news.sourcePrefix).toEqual({
      laok: "一份匿名材料",
      public: "网络帖所述",
      keep: "未见来源的材料",
    });
    // BUG-416-04：来源措辞不带“据”，模板以“据{来源}”开头，组合渲染后不得出现“据据”
    for (const source of Object.values(news.sourcePrefix)) {
      expect(source.startsWith("据"), source).toBe(false);
    }
    expect(news.nameText).toEqual({
      zhougong: "一名化名周工的工作人员",
      anonymous: "一名不愿具名的工作人员",
    });

    for (const tier of ["insight", "restore", "price"]) {
      expect(Object.keys(news.bodies[tier]).sort()).toEqual(["AB", "AC", "AD", "default"]);
      for (const combo of ["AB", "AC", "AD", "default"]) {
        const template = news.bodies[tier][combo];
        expect(template.startsWith("据{来源}，2004 年 3 月，")).toBe(true);
        // 用最长替换值检查字数 ≤ 120
        for (const [sourceKey, nameKey] of [
          ["keep", "zhougong"],
          ["laok", "anonymous"],
          ["public", "zhougong"],
        ] as const) {
          const rendered = template
            .replace("{来源}", news.sourcePrefix[sourceKey])
            .replace("{署名}", news.nameText[nameKey]);
          expect(rendered, `${tier}/${combo}/${sourceKey}/${nameKey}`).not.toContain("{");
          expect(rendered, `${tier}/${combo}/${sourceKey}/${nameKey}`).not.toContain("据据");
          expect(rendered.startsWith("据"), `${tier}/${combo}/${sourceKey}`).toBe(true);
          expect([...rendered].length, `${tier}/${combo} 字数 ≤120`).toBeLessThanOrEqual(120);
        }
      }
    }
    // 三档结尾句
    for (const combo of ["AB", "AC", "AD", "default"]) {
      expect(news.bodies.insight[combo].endsWith("该公司于 2005 年注销。")).toBe(true);
      expect(news.bodies.restore[combo].endsWith("案件后续未见公开报道。")).toBe(true);
      expect(news.bodies.price[combo].endsWith("相关情况未获进一步说明。")).toBe(true);
    }
    // 代价档包含“一名协助调查人员身份泄露，已失联（2004 年 4 月）。”
    for (const combo of ["AB", "AC", "AD", "default"]) {
      expect(news.bodies.price[combo]).toContain("一名协助调查人员身份泄露，已失联（2004 年 4 月）。");
    }
    // 洞察/还原档正文均不出现“胜利”
    expect(JSON.stringify(news)).not.toContain("胜利");

    // 动态矩阵全量替换：12 种通道组合 × 3 档 × 3 渠道 × 2 署名
    const comboToKey = (combo: string): string => {
      const pair = combo.split("+").sort().join("+");
      if (pair === "A+B") return "AB";
      if (pair === "A+C") return "AC";
      if (pair === "A+D" || pair === "B+D") return "AD";
      return "default";
    };
    const allCombos = [
      "A+B", "B+A", "A+C", "C+A", "A+D", "D+A",
      "B+C", "C+B", "B+D", "D+B", "C+D", "D+C",
    ];
    let renderedCount = 0;
    for (const combo of allCombos) {
      const key = comboToKey(combo);
      for (const tier of ["insight", "restore", "price"]) {
        const template = news.bodies[tier][key];
        for (const sourceKey of ["laok", "public", "keep"]) {
          for (const nameKey of ["zhougong", "anonymous"]) {
            const rendered = template
              .replaceAll("{来源}", news.sourcePrefix[sourceKey])
              .replaceAll("{署名}", news.nameText[nameKey]);
            const label = `${combo}/${tier}/${sourceKey}/${nameKey}`;
            expect(rendered, label).not.toContain("{");
            expect(rendered, label).not.toContain("}");
            expect(rendered, label).not.toContain("据据");
            expect(rendered.startsWith("据"), label).toBe(true);
            expect([...rendered].length, `${label} 字数 ≤120`).toBeLessThanOrEqual(120);
            renderedCount += 1;
          }
        }
      }
    }
    expect(renderedCount).toBe(12 * 3 * 3 * 2);
  });

  it("年度 commits 改版（§19.1）：2004–2026 共 23 条连续、每年内容不同、still here 仅 3 条、2026 自动化任务", () => {
    const ending = ch3.ending!;
    const commits = ending.commits;
    expect(commits.repoId).toBe("wk-01");
    expect(commits.date).toBe("02-15");
    expect(commits.time).toBe("03:12");
    expect(commits.entries).toHaveLength(23);
    expect(commits.entries.map((entry) => entry.year)).toEqual(
      Array.from({ length: 23 }, (_, index) => 2004 + index),
    );
    for (const entry of commits.entries) {
      expect(typeof entry.author, `${entry.year}.author`).toBe("string");
      expect(entry.author.trim().length, `${entry.year}.author`).toBeGreaterThan(0);
      expect(typeof entry.message, `${entry.year}.message`).toBe("string");
      expect(entry.message.trim().length, `${entry.year}.message`).toBeGreaterThan(0);
      expect(entry.date ?? commits.date, `${entry.year}.date`).toBe("02-15");
      expect(entry.time ?? commits.time, `${entry.year}.time`).toBe("03:12");
      if (entry.detail !== undefined) {
        expect(typeof entry.detail, `${entry.year}.detail`).toBe("string");
        expect(entry.detail.trim().length, `${entry.year}.detail`).toBeGreaterThan(0);
      }
    }

    const still = commits.entries.filter((entry) => entry.message === "still here");
    expect(still).toHaveLength(3);
    expect(still.map((entry) => entry.year)).toEqual([2004, 2013, 2026]);
    expect(still[0].author).toBe("zhouyi");
    expect(still[1].author).toBe("zhouyi");
    expect(still[2].author).toBe("（自动化任务）");

    const others = commits.entries.filter((entry) => entry.message !== "still here");
    expect(others).toHaveLength(20);
    expect(new Set(others.map((entry) => entry.message)).size).toBe(20);
    expect(others.every((entry) => entry.author === "zhouyi")).toBe(true);
    expect(commits.entries.at(-1)).toMatchObject({ year: 2026, author: "（自动化任务）", message: "still here" });

    // 其余年份与 wk-01 仓库文件呼应（detail 可选但存在时像真实维护提交）
    expect(others.filter((entry) => typeof entry.detail === "string").length).toBeGreaterThan(0);

    const commitText = JSON.stringify(commits);
    for (const word of ["周工", "周一", "林向东", "宏业科技", "致敬", "英雄", "奉献", "不会被忘记", "国家不会忘记", "旗帜", "宣誓", "敬礼", "蜡烛", "纪念碑", "抓了", "判了", "牺牲", "篡改", "伪造证据", "栽赃", "记住她", "不要忘记", "胜利", ".com", "http://", "https://"]) {
      expect(commitText.split(word).length - 1, `commits 不应出现 ${word}`).toBe(0);
    }
    for (const needle of ["980604", "20020902", "20031017", "20031114", "20031022", "20031018", "1017", "1114", "1022", "1018", "1998"]) {
      expect(commitText.split(needle).length - 1, `commits 不应出现答案串 ${needle}`).toBe(0);
    }
  });

  it("收束三行、三档末屏与阈值", () => {
    const ending = ch3.ending!;
    expect(ending.closingLines).toEqual(["资料里没有她的名字。", "她没想让谁记住。", "事做完了。"]);
    expect(ending.emptyChairLines).toEqual([
      "2003 年 11 月 14 日 16:41，有人在这张椅子上坐下，然后再没回来。",
      "2026 年，这张椅子上没有人。",
    ]);
    expect(ending.endings.insight.catLine).toBe("她让我告诉你，别找她。");
    expect(ending.endings.restore.catLine).toBe("她说猫认人。");
    expect(ending.endings.price.catLine).toBe("");
    expect(ending.endings.price.catSilent).toBe(true);
    expect(ending.scoreThresholds).toEqual({ insight: 96, restore: 75 });
    expect(JSON.stringify(ending.endings)).not.toContain("胜利");
  });

  it("2026 桌面配置（desktop）与黑猫第二季引子（seasonTwoHook）完整、合规", () => {
    const ending = ch3.ending!;
    expect(ending.desktop).toEqual({
      wallpaper: "modern-2026",
      taskbarLabel: "2026",
      icons: ["此电脑", "浏览器", "我的文档", "回收站", "猫.exe"],
    });
    expect(ending.desktop.icons).toContain("浏览器");
    expect(ending.desktop.icons).toContain("猫.exe");
    expect(ending.desktop.wallpaper).not.toBe("desk-frozen");
    expect(ending.desktop.taskbarLabel).toBe("2026");

    const hook = ending.seasonTwoHook;
    expect(hook).toEqual({
      triggerFlag: "closingSeen",
      flag: "seasonTwoHookSeen",
      windowTitle: "未知来源的邮件附件",
      documentTitle: "入职确认书",
      company: "启明信息科技有限公司",
      documentLines: [
        "新员工：________",
        "岗位：系统运维（试用期三个月）",
        "备注：",
        "“你我都清楚，按流程来就好。”",
        "“顺便说一句，你查到的，是我们愿意让你查到的。”",
      ],
      documentFooter: "（这封邮件没有发件人地址。）",
      stampText: "已阅",
      catLines: ["她把这双眼睛留给你了。", "下一个，换我陪你走。"],
      replayHint: "点击黑猫再听一次",
    });
    expect(hook.documentLines.join("")).toContain("按流程");
    expect(hook.documentLines.join("")).toContain("你我都清楚");
    expect(hook.catLines).toHaveLength(2);
    expect(ch3.flags).toContain(hook.flag);

    const hookText = JSON.stringify(hook);
    for (const word of ["第二季", "付费", "周工", "周一", "致敬", "英雄", "奉献", "不会被忘记", "国家不会忘记", "旗帜", "宣誓", "敬礼", "蜡烛", "纪念碑", "抓了", "判了", "牺牲", "篡改", "伪造证据", "栽赃", "记住她", "不要忘记", "胜利", ".com", "http://"]) {
      expect(hookText.split(word).length - 1, `seasonTwoHook 不应出现 ${word}`).toBe(0);
    }
  });

  it("clueEmail：主题“这台电脑我留着”、三行信（无署名）、headerText、requiredFlag=submitted", () => {
    expect(ch3.clueEmail).toEqual({
      subject: "这台电脑我留着",
      text: "这台电脑我留着，是因为我不敢开。\n现在你开了。\n猫你留着。它认人，不认电脑。",
      requiredFlag: "submitted",
      headerText: "这封信写于 2003 年。投递到 2026 年。收件人是此刻在看的你。",
    });
    expect(ch3.clueEmail!.text.split("\n")).toHaveLength(3);
    expect(ch3.clueEmail!.text).not.toContain("——");
  });

  it("flags 清单包含 §13.2 全部 flag + seasonTwoHookSeen（31 项）", () => {
    const expected = [
      "chenLoggedIn", "loginFailCount", "bootFirstTry", "sessionOpened", "vssRestored", "vssFailCount",
      "filterDiffed", "pivotFound", "forgeryFound", "realExportFound", "signatureFound", "outlookRepaired",
      "drawerOpened", "linNoteFound", "photoCompared", "chainBuilt", "bridgeChoice", "submitted",
      "endingChosen", "archiveNamed", "claudeSeen", "newsSearched", "commitSeen", "debugSeen", "catCarried",
      "endingSeen", "closingSeen", "clueEmailSent", "bridgeRevised", "auditRedundantCount", "seasonTwoHookSeen",
    ];
    expect(expected).toHaveLength(31);
    expect(ch3.flags).toEqual(expected);
    expect(ch3.flags).toContain("bridgeRevised");
    expect(ch3.flags).toContain("auditRedundantCount");
    expect(ch3.flags).toContain("seasonTwoHookSeen");
  });
});

describe("第三章红线与答案安全扫描", () => {
  it("反说教红线词全章 0 命中", () => {
    const forbidden = [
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
    for (const word of forbidden) {
      expect(rawChapter03Text.split(word).length - 1, `chapter-03 不应出现 ${word}`).toBe(0);
    }
    // 真实机构/真实域名不得出现：若出现链接，只能是虚构 .example 域名（§18.1 搜索语料）
    const urls = Array.from(rawChapter03Text.matchAll(/https?:\/\/[^\s"'<>\\]+/g)).map((match) => match[0]);
    expect(urls.length).toBeGreaterThanOrEqual(24);
    for (const url of urls) {
      const host = new URL(url).hostname;
      expect(host.endsWith(".example"), `非虚构域名：${url}`).toBe(true);
    }
    expect(rawChapter03Text).not.toContain(".com");
  });

  it("脱敏后：puzzles 只保留 id/title；答案值本身（无连字符）与 1998 均为 0 次", () => {
    const publicContent = sanitizeChapter(chapter03);
    const json = JSON.stringify(publicContent);
    expect(json).not.toContain('"answer"');
    expect(json).not.toContain("ignoreCase");
    expect(json).not.toContain('"required"');
    expect(json).not.toContain('"forbidden"');
    for (const puzzle of publicContent.puzzles) {
      expect(Object.keys(puzzle).sort()).toEqual(["id", "title"]);
    }

    // 答案值本身（无连字符 / 完整答案串）不得出现在脱敏内容任何位置
    const forbiddenNeedles = [
      "980604",
      "20020902",
      "20031017",
      "20031114",
      "20031022",
      "20031018",
      "1017",
      "1114",
      "1022",
      "1018",
      "1998",
      "northbridge consulting ltd.",
    ];
    for (const needle of forbiddenNeedles) {
      expect(json.toLowerCase().split(needle).length - 1, `脱敏内容不应包含 ${needle}`).toBe(0);
    }

    // 原始内容中：无连字符答案只存在于对应 puzzles[].answer（§21：walkthrough 为服务端专用，先排除后核对）
    const rawChapter03WithoutWalkthrough = JSON.stringify({ ...chapter03, walkthrough: undefined });
    const rawNeedleCounts: Record<string, number> = {
      "980604": 1,
      "20020902": 1,
      "20031017": 1,
      "20031114": 1,
      "20031022": 1,
      "20031018": 1,
    };
    for (const [needle, count] of Object.entries(rawNeedleCounts)) {
      expect(
        rawChapter03WithoutWalkthrough.split(needle).length - 1,
        `原始内容（不含 walkthrough）${needle} 次数`,
      ).toBe(count);
    }
    // walkthrough 含 pz3-boot / pz3-vss 的无连字符答案（仅服务端，脱敏后不下发）
    expect(JSON.stringify(chapter03.walkthrough)).toContain("980604");
    expect(JSON.stringify(chapter03.walkthrough)).toContain("20020902");
    expect(rawChapter03Text.split("1998").length - 1).toBe(0);
    // 原始内容里 NORTHBRIDGE CONSULTING LTD. 只在 pz3-diff answer
    expect(rawChapter03Text.split("NORTHBRIDGE CONSULTING LTD.").length - 1).toBe(1);
    expect(JSON.stringify(puzzleById(chapter03, "pz3-diff").answer)).toContain("NORTHBRIDGE CONSULTING LTD.");
  });

  it("允许作为线索出现的带连字符日期/名称仍在脱敏内容中；pz3-boot 三处线索可得但不算出 1998", () => {
    const json = JSON.stringify(sanitizeChapter(chapter03));
    expect(json).toContain("2002-09-02");
    expect(json).toContain("2003-10-17");
    expect(json).toContain("2003-11-14");
    expect(json).toContain("2003-10-22");
    expect(json).toContain("2003-10-18");
    expect(json).toContain("NORTHBRIDGE");
    // 生日三处线索
    expect(json).toContain("2001.06.04 薇薇 三岁");
    expect(json).toContain("6 月 4 日");
    expect(json).toContain("薇薇学费");
    // pz3-boot：桌面任何文件不得出现 1998
    expect(json).not.toContain("1998");
    // 登录失败提示不含密码
    expect(String(ch3.login!.failHintText)).not.toContain("980604");
    expect(String(ch3.login!.hintText)).not.toContain("980604");
  });

  it("hints 为空（第三章不给黑猫提示）；无 database", () => {
    expect(chapter03.hints).toEqual([]);
    expect(chapter03.database).toBeUndefined();
  });
});

describe("第二章 → 第三章入口增量（chapter-02）", () => {
  it("clueEmail：主题不变，正文两句话 + 去这里看看 + for-chen 链接（无署名）", () => {
    expect(chapter02.clueEmail).toEqual({
      subject: "名单上第二个人",
      text: "名单上第二个人，他的机器还在。\n开机密码是他女儿的生日。他没有女儿。\n\n去这里看看：\nhttp://codehub.internal/for-chen",
      requiredFlag: "filesRescued",
    });
    expect(chapter02.clueEmail!.text).toContain("http://codehub.internal/for-chen");
    expect(chapter02.clueEmail!.text).not.toContain("——老K");
  });

  it("CodeHub wk-01 增加 for-chen 分支（showIfFlag filesRescued，一条 commit + 附件）；保留 chapterEnd 与 master 提交", () => {
    const site = chapter02.websites![0];
    const wk01 = site.projects.find((project) => project.id === "wk-01")!;
    expect(wk01.visibility).toBe("private");
    expect(wk01.owner).toBe("wk01");
    // T-432/§15.1：wk-01 master 扩充实化（zhouyi 日常提交 + wk01 两条归档提交），核心交接提交保留
    const masterCommits = wk01.commits!;
    expect(masterCommits.length).toBeGreaterThanOrEqual(8);
    expect(masterCommits.filter((commit) => commit.author === "zhouyi").length).toBeGreaterThanOrEqual(6);
    expect(masterCommits.filter((commit) => commit.author === "wk01")).toHaveLength(2);
    expect(masterCommits.map((commit) => commit.message)).toEqual(
      expect.arrayContaining(["init: 私人归档", "add: handover.part1"]),
    );
    for (let i = 1; i < masterCommits.length; i += 1) {
      expect(masterCommits[i - 1].time <= masterCommits[i].time).toBe(true);
    }

    const branches = wk01.branches as unknown as Array<{
      name: string;
      showIfFlag?: string;
      commits: Array<{
        hash: string;
        author: string;
        message: string;
        time: string;
        attachment?: Record<string, string>;
      }>;
    }>;
    expect(branches).toHaveLength(1);
    expect(branches[0].name).toBe("for-chen");
    expect(branches[0].showIfFlag).toBe("filesRescued");
    expect(branches[0].commits).toHaveLength(1);
    expect(branches[0].commits[0]).toMatchObject({
      hash: "cf3a001",
      author: "zhouyi",
      message: "still here",
      time: "今天 03:12",
    });
    expect(branches[0].commits[0].attachment).toMatchObject({
      name: "chen_ws.img",
      sizeLabel: "1.4 GB",
      statusText: "上传中断，已校验",
      grantsFile: "chen_ws.img",
      flag: "chenImgDownloaded",
    });

    // chapterEnd 保留
    const raw02 = rawChapter02 as unknown as { chapterEnd?: Record<string, unknown> };
    expect(raw02.chapterEnd).toEqual({
      flag: "filesRescued",
      repoId: "wk-01",
      branch: "for-chen",
      commit: { author: "zhouyi", message: "still here", timeLabel: "今天 03:12" },
    });
  });

  it("files 新增 chen_ws.img（program / mount-image / showIf chenImgDownloaded / mountImage）并在周工场景图标内", () => {
    const file = fileById(chapter02, "chen_ws.img");
    expect(file.accountId).toBe("zhouyi");
    expect(file.parentId).toBeNull();
    expect(file.scene).toBe("zhou");
    expect(file.type).toBe("program");
    expect(file.programId).toBe("mount-image");
    expect(file.name).toBe("chen_ws.img");
    expect(file.content).toBeNull();
    expect(file.src).toBeNull();
    expect(file.showIf).toEqual({ flag: "chenImgDownloaded" });
    expect(file.mountImage).toEqual({
      enterChapterId: "chapter-03",
      flag: "imageMounted",
      durationMs: 2000,
      lines: ["正在挂载 chen_ws.img …", "1.4 GB · 校验通过 · 只读快照"],
    });
    expect(file.meta?.description).toBe("周工留下的快照（1.4 GB）");

    const zhou = chapter02.scenes!.find((scene) => scene.id === "zhou")!;
    expect(zhou.icons).toContain("chen_ws.img");
    const scene2026 = chapter02.scenes!.find((scene) => scene.id === "2026")!;
    expect(scene2026.icons).not.toContain("chen_ws.img");

    // chapter-02 仍 0 错误通过校验
    const result = validateChapterContent(JSON.parse(JSON.stringify(rawChapter02)), "chapter-02");
    expect(result.errors).toEqual([]);
  });
});

describe("第三章占位图片资产", () => {
  const expectedFiles = [
    "photo_2001_0604.jpg",
    "weiwei_drawing.png",
    "team_photo.png",
    "approval_scan_p1.png",
    "approval_scan_p2.png",
  ];

  it("全部存在、格式有效、≤500KB，且内容中引用的 /content-assets/chapter-03/* 均落盘", () => {
    for (const name of expectedFiles) {
      const full = path.join(CHAPTER_03_ASSETS, name);
      expect(fs.existsSync(full), `缺少资产 ${name}`).toBe(true);
      const buffer = fs.readFileSync(full);
      expect(buffer.length).toBeGreaterThan(1000);
      expect(buffer.length, `${name} ≤ 500KB`).toBeLessThanOrEqual(500 * 1024);
      if (name.endsWith(".png")) {
        expect(buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
        const size = pngSize(buffer);
        expect(size.width).toBeGreaterThan(100);
        expect(size.height).toBeGreaterThan(100);
      } else {
        const size = jpegSize(buffer);
        expect(size, `${name} 应为有效 JPEG`).not.toBeNull();
        expect(size!.width).toBeGreaterThan(100);
        expect(size!.height).toBeGreaterThan(100);
      }
    }

    // 尺寸约定
    expect(pngSize(fs.readFileSync(path.join(CHAPTER_03_ASSETS, "approval_scan_p1.png")))).toEqual({
      width: 800,
      height: 1100,
    });
    expect(pngSize(fs.readFileSync(path.join(CHAPTER_03_ASSETS, "approval_scan_p2.png")))).toEqual({
      width: 800,
      height: 1100,
    });
    // T-435 重画后的第 2 页（手写日期缩小、模糊并被公章覆盖）：只需确认已替换为新图，不绑定具体字节。
    const scanP2 = fs.readFileSync(path.join(CHAPTER_03_ASSETS, "approval_scan_p2.png"));
    const scanP2Hash = crypto.createHash("sha256").update(scanP2).digest("hex");
    expect(scanP2Hash).not.toBe("dc77feb52c48fa429c79845e42a46e29ed06e9060046eafba4172e3248fd5074");
    expect(pngSize(fs.readFileSync(path.join(CHAPTER_03_ASSETS, "team_photo.png")))).toEqual({
      width: 640,
      height: 360,
    });

    const json = JSON.stringify(chapter03);
    const refs = new Set(Array.from(json.matchAll(/\/content-assets\/chapter-03\/([A-Za-z0-9_.-]+)/g)).map((m) => m[1]));
    expect([...refs].sort()).toEqual([...expectedFiles].sort());
    for (const ref of refs) {
      expect(fs.existsSync(path.join(CHAPTER_03_ASSETS, ref)), `引用的资产不存在：${ref}`).toBe(true);
    }
  });
});

describe("validateChapterContent：chapter-03 内容引用完整性", () => {
  function errorsOf(mutate: (raw: Record<string, unknown>) => void): string[] {
    const raw = cloneRaw03();
    mutate(raw);
    return validateChapterContent(raw, "chapter-03").errors;
  }

  it("删除账户登录谜题 / 破坏 cardSet 结构 / 图标引用缺失文件时报错", () => {
    expect(
      errorsOf((raw) => {
        const puzzles = raw.puzzles as Array<Record<string, unknown>>;
        raw.puzzles = puzzles.filter((puzzle) => puzzle.id !== "pz3-boot");
      }).some((error) => error.includes("loginPuzzleId")),
    ).toBe(true);

    expect(
      errorsOf((raw) => {
        const puzzles = raw.puzzles as Array<Record<string, unknown>>;
        const audit = puzzles.find((puzzle) => puzzle.id === "pz3-audit")!;
        audit.answer = { type: "cardSet", required: "2,3,5" };
      }).some((error) => error.includes("pz3-audit")),
    ).toBe(true);

    expect(
      errorsOf((raw) => {
        const scenes = raw.scenes as Array<Record<string, unknown>>;
        (scenes[0].icons as string[]).push("不存在的图标");
      }).some((error) => error.includes("不存在的图标")),
    ).toBe(true);

    expect(
      errorsOf((raw) => {
        const files = raw.files as Array<Record<string, unknown>>;
        const img = files.find((file) => file.id === "薇薇的画.bmp")!;
        img.src = "";
      }).some((error) => error.includes("薇薇的画.bmp")),
    ).toBe(true);
  });
});
