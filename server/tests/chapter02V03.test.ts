import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  BUILTIN_SCENE_ICONS,
  loadContentStore,
  validateChapterContent,
} from "../src/services/contentService.js";
import { sanitizeChapter } from "../src/services/sanitizeService.js";
import { validateAnswer } from "../src/services/validateService.js";
import type { Chapter, GameFile } from "../src/types.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = path.resolve(TEST_DIR, "../../content");
const CHAPTER_01_FILE = path.join(CONTENT_DIR, "chapters", "chapter-01", "chapter.json");
const CHAPTER_02_FILE = path.join(CONTENT_DIR, "chapters", "chapter-02", "chapter.json");
const CHAPTER_02_ASSETS = path.join(CONTENT_DIR, "chapters", "chapter-02", "assets");
const silentLogger = { warn: () => undefined, error: () => undefined };

const store = loadContentStore(CONTENT_DIR, silentLogger);
const chapter01 = store.getChapter("chapter-01")!;
const chapter02 = store.getChapter("chapter-02")!;
const rawChapter01 = JSON.parse(fs.readFileSync(CHAPTER_01_FILE, "utf8")) as Record<string, unknown>;
const rawChapter02 = JSON.parse(fs.readFileSync(CHAPTER_02_FILE, "utf8")) as Record<string, unknown>;

function cloneRaw02(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(rawChapter02)) as Record<string, unknown>;
}

function cloneRaw01(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(rawChapter01)) as Record<string, unknown>;
}

function fileById(id: string): GameFile {
  const file = chapter02.files.find((item) => item.id === id);
  if (!file) throw new Error(`missing file ${id}`);
  return file;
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

describe("第二章 v0.3 真实内容加载与谜题", () => {
  it("真实章节加载 0 错误，chapter-02 通过 validateChapterContent", () => {
    expect(store.errors).toEqual([]);
    expect(chapter01.id).toBe("chapter-01");
    expect(chapter02.id).toBe("chapter-02");
    const result = validateChapterContent(cloneRaw02(), "chapter-02");
    expect(result.errors).toEqual([]);
    expect(result.chapter).not.toBeNull();
  });

  it("谜题表包含 pz2-log-gap（10-13）与 pz2-access-card（陈浩/小陈）", () => {
    const gap = chapter02.puzzles.find((puzzle) => puzzle.id === "pz2-log-gap");
    const card = chapter02.puzzles.find((puzzle) => puzzle.id === "pz2-access-card");
    expect(gap?.title).toBeTruthy();
    expect(gap?.answer).toEqual({ type: "ci-exact", value: "10-13" });
    expect(card?.title).toBeTruthy();
    expect(card?.answer).toEqual({ type: "oneOf", values: ["陈浩", "小陈"], ignoreCase: true });

    // pz2-log-gap 校验
    expect(validateAnswer(gap!.answer, "10-13")).toBe(true);
    expect(validateAnswer(gap!.answer, " 10-13 ")).toBe(true);
    expect(validateAnswer(gap!.answer, "10-14")).toBe(false);
    expect(validateAnswer(gap!.answer, "1013")).toBe(false);
    expect(validateAnswer(gap!.answer, "10-13.txt")).toBe(false);

    // pz2-access-card 校验
    for (const ok of ["陈浩", "小陈", " 陈浩 ", " 小陈 "]) {
      expect(validateAnswer(card!.answer, ok), ok).toBe(true);
    }
    for (const bad of ["赵明", "赵组长", "陈浩（已离职）", "陈浩？", "chenhao", ""]) {
      expect(validateAnswer(card!.answer, bad), bad).toBe(false);
    }
  });

  it("工作文件夹 dateLookup 配置与 10-13 隐藏日志（23 份初始可见 + 1 份隐藏）", () => {
    const work = fileById("work");
    expect(work.type).toBe("folder");
    expect(work.dateLookup).toEqual({
      puzzleId: "pz2-log-gap",
      label: "按日期打开",
      placeholder: "如 10-01",
      notFoundText: "没有找到这一天的日志。",
      successFlag: "logGapSolved",
      extension: ".txt",
    });

    const children = chapter02.files.filter((file) => file.parentId === "work");
    const initialVisible = children.filter((file) => file.showIf === undefined);
    const hidden = children.filter((file) => file.showIf !== undefined);
    expect(initialVisible).toHaveLength(23);
    expect(hidden).toHaveLength(1);

    const expectedInitialNames: string[] = [];
    for (let day = 1; day <= 24; day += 1) {
      if (day === 13) continue;
      expectedInitialNames.push(`10-${String(day).padStart(2, "0")}.txt`);
    }
    expect(initialVisible.map((file) => file.name).sort()).toEqual(expectedInitialNames.sort());
    expect(initialVisible.map((file) => file.name)).not.toContain("10-13.txt");

    const hiddenLog = hidden[0];
    expect(hiddenLog.id).toBe("work-10-13");
    expect(hiddenLog.name).toBe("10-13.txt");
    expect(hiddenLog.showIf).toEqual({ flag: "logGapSolved" });
    // v1.2：恢复后正文仅 `（今天不记）` 一行
    expect(hiddenLog.content).toBe("（今天不记）");
  });

  it("v1.2：工作文件夹 ghostEntry 配置与 24 页日志统一体例（10-19 为唯一不合体例页）", () => {
    const work = fileById("work");
    expect(work.type).toBe("folder");
    expect(work.ghostEntry).toEqual({
      puzzleId: "pz2-ghost-entry",
      buttonLabel: "这页不是她写的",
      confirmText: "确定？可以改。",
      wrongText: "再看看她平时怎么写。",
      solvedFlag: "ghostEntryFound",
      revealedText: "这一页不是她写的。",
      minReadCount: 23,
    });
    // 配置本身不得指明目标日期
    expect(JSON.stringify(work.ghostEntry)).not.toContain("10-19");

    const logs = chapter02.files.filter((file) => file.parentId === "work" && file.name.endsWith(".txt"));
    expect(logs).toHaveLength(24);
    const byName = new Map(logs.map((file) => [file.name, file]));

    // 逐份校验：初始 23 份体例（四行 / 10-21 三行 / 10-19 单行），以及 10-13 隐藏页
    for (let day = 1; day <= 24; day += 1) {
      const dayText = `10-${String(day).padStart(2, "0")}`;
      const file = byName.get(`${dayText}.txt`);
      expect(file, dayText).toBeDefined();
      const content = file!.content ?? "";
      const lines = content.split("\n");

      if (day === 13) {
        expect(file!.showIf).toEqual({ flag: "logGapSolved" });
        expect(lines).toEqual(["（今天不记）"]);
        continue;
      }
      if (day === 19) {
        // 唯一不合体例：无 03:00、无“今天”、无猫、无署名
        expect(lines).toEqual(["10-19  林工说他清理完了。他复制东西的时候，手很稳。"]);
        expect(content).not.toContain("03:00");
        expect(content).not.toContain("今天");
        expect(content).not.toContain("煤球");
        expect(content).not.toContain("——周");
        continue;
      }

      if (day === 21) {
        expect(lines).toEqual(["10-21  02:20", "我在楼下。", "——周"]);
        expect(content).not.toContain("03:00");
        expect(lines[0]).toMatch(/^10-21\s+02:20$/);
        expect(content).not.toContain("今天");
        expect(content).not.toContain("煤球");
        continue;
      }

      // 其余 21 份（10-01..10-12、10-14..10-18、10-20、10-22..10-24）：四行体例
      expect(lines, dayText).toHaveLength(4);
      expect(lines[0], dayText).toBe(`${dayText}  03:00`);
      expect(lines[1].startsWith("今天"), dayText).toBe(true);
      // 最后一句写猫（10-24 用“它”指煤球，其余写“煤球”）
      if (day === 24) {
        expect(lines[2], dayText).toBe("它现在睡在软盘盒上。");
      } else {
        expect(lines[2], dayText).toContain("煤球");
      }
      expect(lines[3], dayText).toBe("——周");
    }

    // 10-16 合并了原 10-13 的保密协议信息
    expect(byName.get("10-16.txt")!.content).toBe(
      [
        "10-16  03:00",
        "今天全员会：保密协议 + 审计通知。行政发了新的保密协议。",
        "煤球被关在门外，叫了一下午。",
        "——周",
      ].join("\n"),
    );
    // 10-13.txt 正文保持只有一句
    expect(byName.get("10-13.txt")!.content).toBe("（今天不记）");

    // 逐字抽查 10-01 / 10-18 / 10-20 / 10-24（与文案草案 §4.3 表格一致）
    expect(byName.get("10-01.txt")!.content).toBe(
      ["10-01  03:00", "今天小陈提前走了，没打卡。", "煤球睡在打印机出纸口，出来一张它按一张。", "——周"].join("\n"),
    );
    expect(byName.get("10-18.txt")!.content).toBe(
      [
        "10-18  03:00",
        "今天我又签了一张清理单。想碰到真正的记录，就得先变成他们的人。",
        "煤球看着我签，一直看着。",
        "——周",
      ].join("\n"),
    );
    expect(byName.get("10-20.txt")!.content).toBe(
      ["10-20  03:00", "今天林工问我“规定是谁定的”。我没敢回答。", "煤球在场，它也没出声。", "——周"].join("\n"),
    );
    expect(byName.get("10-24.txt")!.content).toBe(
      [
        "10-24  03:00",
        "今天东西都放好了。如果我不在，煤球会知道该带谁去。",
        "它现在睡在软盘盒上。",
        "——周",
      ].join("\n"),
    );

    // 署名统计：24 页里只有 10-19（和 10-13）没有 ——周
    const withoutSign = logs.filter((file) => !(file.content ?? "").includes("——周")).map((file) => file.name).sort();
    expect(withoutSign).toEqual(["10-13.txt", "10-19.txt"]);
  });

  it("v1.2：pz2-ghost-entry 谜题与答案容错（10-19 / 1019 / 10月19日）", () => {
    const ghost = chapter02.puzzles.find((puzzle) => puzzle.id === "pz2-ghost-entry");
    expect(ghost).toEqual({
      id: "pz2-ghost-entry",
      title: "这页不是她写的",
      answer: { type: "oneOf", values: ["10-19", "1019", "10月19日"], ignoreCase: false },
    });
    expect(chapter02.puzzles.map((p) => p.id)).toEqual([
      "pz2-recycle-name",
      "pz2-zip-password",
      "pz2-log-gap",
      "pz2-duty-table",
      "pz2-access-card",
      "pz2-shadow-account",
      "pz2-passphrase",
      "pz2-ghost-entry",
    ]);
    for (const ok of ["10-19", "1019", "10月19日", " 10-19 ", " 1019 ", " 10月19日 "]) {
      expect(validateAnswer(ghost!.answer, ok), ok).toBe(true);
    }
    for (const bad of ["10-13", "10-20", "10-18", "10-21", "1018", "10月18日", "10-19.txt", "19", "1020", ""]) {
      expect(validateAnswer(ghost!.answer, bad), bad).toBe(false);
    }
  });

  it("clean.log 初始可见：标题行 + 三条 DELETE 记录", () => {
    const clean = fileById("clean.log");
    expect(clean.parentId).toBeNull();
    expect(clean.scene).toBe("zhou");
    expect(clean.type).toBe("text");
    expect(clean.showIf).toBeUndefined();
    expect(chapter02.scenes!.find((scene) => scene.id === "zhou")!.icons).toContain("clean.log");

    const lines = (clean.content ?? "").split("\n");
    expect(lines).toHaveLength(4);
    expect(lines[0]).toBe("[SYSTEM] 远程维护客户端 v1.2 — 操作日志");
    expect(lines[1]).toMatch(/^2003-10-22 \d{2}:\d{2}\s+DELETE\s+1204 files\s+\(user: admin\)$/);
    expect(lines[2]).toMatch(/^2003-10-23 \d{2}:\d{2}\s+DELETE\s+318 files\s+\(user: admin\)$/);
    expect(lines[3]).toMatch(/^2003-11-02 \d{2}:\d{2}\s+DELETE\s+97 files\s+\(user: admin\)\s+\.\.\. 中断$/);
    expect(clean.content).not.toContain("陈浩");
    expect(clean.content).not.toContain("小陈");
  });

  it("门禁记录.txt：worksheet 配置、三条时间记录、不含归属姓名", () => {
    const gate = fileById("门禁记录.txt");
    expect(gate.parentId).toBeNull();
    expect(gate.scene).toBe("zhou");
    expect(gate.type).toBe("worksheet");
    expect(gate.name).toBe("门禁记录.txt");
    expect(gate.showIf).toEqual({ flag: "zipOpened" });
    expect(gate.worksheet).toEqual({
      puzzleId: "pz2-access-card",
      puzzleTitle: "卡号 0203 的登记人",
      promptLabel: "卡号 0203 的登记人是：",
      wrongText: "不对。再看看别处有没有提到这张卡。",
      solvedFlag: "cardIdentified",
      unlockedContent: "卡号 0203 登记人：陈浩（已离职）",
      glitchTrigger: false,
    });
    const content = gate.content ?? "";
    expect(content).toContain("宏远科技 · 三层机房 门禁记录（2003-10-21）");
    expect(content.split("\n").filter((line) => /^\d{2}:\d{2}/.test(line))).toHaveLength(3);
    expect(content).toContain("01:58  卡号 0203  入  机房");
    expect(content).toContain("02:47  卡号 0203  出  机房");
    expect(content).toContain("02:49  卡号 0203  入  机房");
    // 正文不标注卡号归属
    expect(content).not.toContain("陈浩");
    expect(content).not.toContain("小陈");
    expect(content).not.toContain("陈");
    // 解锁后可见文案
    expect(gate.worksheet!.unlockedContent).toContain("陈浩");
    expect(chapter02.scenes!.find((scene) => scene.id === "zhou")!.icons).toContain("门禁记录.txt");
  });

  it("交接清单.txt：zipOpened 显示，收件人为周工，不含答案", () => {
    const checklist = fileById("交接清单.txt");
    expect(checklist.parentId).toBeNull();
    expect(checklist.scene).toBe("zhou");
    expect(checklist.type).toBe("text");
    expect(checklist.name).toBe("交接清单.txt");
    expect(checklist.showIf).toEqual({ flag: "zipOpened" });
    const content = checklist.content ?? "";
    expect(content).toContain("交接物品清单");
    expect(content).toContain("台式机一台");
    expect(content).toContain("收件人：周");
    expect(content).toContain("门禁卡一张");
    expect(content).toContain("如果我没能寄出去，请转交给第 1 条上的人。");
    expect(content).not.toContain("陈浩");
    expect(content).not.toContain("小陈");
    expect(content).not.toContain("10-13");
    expect(chapter02.scenes!.find((scene) => scene.id === "zhou")!.icons).toContain("交接清单.txt");
  });

  it("A: 软盘：内置图标、README.txt 与 ~$temp（floppyRestore）；wk_private.zip 不直接释放 part2", () => {
    expect([...BUILTIN_SCENE_ICONS]).toContain("floppy-a");
    expect(chapter02.scenes!.find((scene) => scene.id === "zhou")!.icons).toContain("floppy-a");

    const floppyFiles = chapter02.files.filter((file) => file.parentId === "floppy-a");
    expect(floppyFiles.map((file) => file.id).sort()).toEqual([
      "floppy-backup-memo",
      "floppy-match-tapes",
      "floppy-photo-notes",
      "floppy-readme.txt",
      "handover.part2",
    ]);
    // 新增的三个生活化文件：仅 ~$temp 带 floppyRestore，其余不可“取消删除”
    expect(floppyFiles.filter((file) => file.floppyRestore !== undefined).map((file) => file.id)).toEqual([
      "handover.part2",
    ]);
    for (const id of ["floppy-match-tapes", "floppy-photo-notes", "floppy-backup-memo"]) {
      const extra = fileById(id);
      expect(extra.parentId).toBe("floppy-a");
      expect(extra.scene).toBe("zhou");
      expect(extra.type).toBe("text");
      expect(extra.showIf).toBeUndefined();
      expect(extra.floppyRestore).toBeUndefined();
      expect("restore" in (extra as unknown as Record<string, unknown>)).toBe(false);
    }
    expect(fileById("floppy-match-tapes").name).toBe("看球录像清单.txt");
    expect(fileById("floppy-photo-notes").name).toBe("旧照片说明.txt");
    expect(fileById("floppy-backup-memo").name).toBe("备份_便签.txt");

    const readme = fileById("floppy-readme.txt");
    expect(readme.name).toBe("README.txt");
    expect(readme.type).toBe("text");
    expect(readme.parentId).toBe("floppy-a");
    expect(readme.content).toBe("这张盘我用了三年，里面只有一件事没删。\n（空白）");

    const part2 = fileById("handover.part2");
    expect(part2.parentId).toBe("floppy-a");
    expect(part2.name).toBe("~$temp");
    expect(part2.type).toBe("text");
    expect(part2.showIf).toBeUndefined();
    expect(part2.floppyRestore).toEqual({
      menuLabel: "取消删除",
      resultName: "handover.part2",
      flag: "floppyRecovered",
    });
    expect(part2.content).toContain("4. 如果以上都不在了，找他。");
    expect(part2.content).toContain("密码我已经交给煤球了。它知道该带谁去。");
    expect(part2.content).toContain("他的卡在我这儿。");
    expect(part2.content!.trimEnd().endsWith("他的卡在我这儿。我用不上，你拿去。")).toBe(true);
    // 仍保留在 zhou icons 中，由前端按 flag 控制显示
    expect(chapter02.scenes!.find((scene) => scene.id === "zhou")!.icons).toContain("handover.part2");

    // wk_private.zip 不再释放 handover.part2
    const zip = fileById("wk_private.zip");
    expect(zip.archive).toBeDefined();
    expect("releases" in (zip.archive as Record<string, unknown>)).toBe(false);
    for (const id of ["duty-table.xls", "keys.txt", "门禁记录.txt", "交接清单.txt"]) {
      expect(fileById(id).showIf, id).toEqual({ flag: "zipOpened" });
    }
    expect(fileById("roster.md").showIf).toEqual({ flag: "handoverMerged" });
  });

  it("名单碎片化（§15.1）：part1 仅名字半张、part2 仅描述半张、roster 为完整名单（含末段）", () => {
    const part1 = fileById("handover.part1").content ?? "";
    const part2 = fileById("handover.part2").content ?? "";
    const roster = fileById("roster.md").content ?? "";
    const names = ["赵明", "小陈", "林工", "老K"];
    const descriptions = [
      "清道夫项目负责人，负责“收尾”。",
      "导出权限的经手人。他电脑里有一份原始版本。",
      "他已经知道了，但他什么都没说。别让他卷进来。",
      "如果以上都不在了，找他。",
    ];

    // part1：只有名字半张
    expect(part1).toContain("如果我出了事，请从这几个人查起。");
    expect(part1).toContain("—— 前半张：名字");
    for (const name of names) {
      expect(part1, `part1 应包含姓名 ${name}`).toContain(`${names.indexOf(name) + 1}. ${name}`);
    }
    for (const desc of descriptions) {
      expect(part1, `part1 不应包含描述 ${desc}`).not.toContain(desc);
    }
    expect(part1).not.toContain("密码我已经交给煤球了");
    expect(part1).not.toContain("他的卡在我这儿");

    // part2：只有描述半张，不含四个人名
    expect(part2).toContain("—— 后半张：他们各自负责什么");
    for (const desc of descriptions) {
      expect(part2, `part2 应包含描述 ${desc}`).toContain(desc);
    }
    for (const name of names) {
      expect(part2, `part2 不应包含姓名 ${name}`).not.toContain(name);
    }
    expect(part2).toContain("密码我已经交给煤球了。它知道该带谁去。");

    // roster：完整名单（四项姓名 + 四段描述 + 末段）
    for (const name of names) {
      expect(roster, `roster 应包含姓名 ${name}`).toContain(name);
    }
    for (const desc of descriptions) {
      expect(roster, `roster 应包含描述 ${desc}`).toContain(desc);
    }
    expect(roster).toContain("密码我已经交给煤球了。它知道该带谁去。");
    expect(roster.split("\n").at(-1)).toBe("另：他的卡在我这儿。我用不上，你拿去。");
    // 不再要求 roster 等于机械拼接
    expect(roster).not.toBe(`${part1}\n${part2}`);
  });

  it("票根.png：回收站内图像，描述与资源引用正确，无答案", () => {
    const ticket = fileById("票根.png");
    expect(ticket.parentId).toBe("recycle-bin");
    expect(ticket.scene).toBe("zhou");
    expect(ticket.type).toBe("image");
    expect(ticket.name).toBe("票根.png");
    expect(ticket.src).toBe("/content-assets/chapter-02/ticket_stub.png");
    expect(ticket.meta?.description).toBe("2003-02-15 · 老特拉福德 · 东看台");
    expect(ticket.showIf).toBeUndefined();
    expect(ticket.lock).toBeUndefined();
    expect(ticket.restore).toBeUndefined();
    expect(JSON.stringify(ticket)).not.toMatch(/陈浩|小陈|10-13|记忆|1902|matchday99/);
    expect(chapter02.scenes!.find((scene) => scene.id === "zhou")!.icons).not.toContain("票根.png");
  });

  it("card_0203.jpg：合并后显示、描述正确、不含姓名", () => {
    const card = fileById("card_0203.jpg");
    expect(card.parentId).toBeNull();
    expect(card.scene).toBe("zhou");
    expect(card.type).toBe("image");
    expect(card.name).toBe("card_0203.jpg");
    expect(card.src).toBe("/content-assets/chapter-02/card_0203.jpg");
    expect(card.showIf).toEqual({ flag: "handoverMerged" });
    expect(card.meta?.description).toBe("工牌复印件 · 卡号 0203");
    expect(JSON.stringify(card)).not.toContain("陈浩");
    expect(JSON.stringify(card)).not.toContain("小陈");
    expect(chapter02.scenes!.find((scene) => scene.id === "zhou")!.icons).toContain("card_0203.jpg");
  });

  it("cleanup 配置与 ARCHITECTURE §10.2 完全一致；chapterEnd/clueEmail 条件改为 filesRescued", () => {
    expect(chapter02.cleanup).toEqual({
      triggerFlag: "twistSeen",
      flag: "filesRescued",
      requiredFileIds: ["roster.md", "card_0203.jpg"],
      targetIconId: "floppy-a",
      durationSec: 30,
      wrongOnTimeout: 1,
      title: "远程清理程序正在运行",
      runningLines: ["正在删除：我的文档/工作/…", "正在删除：我的文档/公司资料/…"],
      stopPercent: 87,
      successText: "已复制 2 个文件",
      stoppedText: "CONNECTION LOST",
      timeoutText: "清理未完成。东西还在——再试一次。",
      retryLabel: "再试一次",
      failCleanLogLine: "[SYSTEM] 2003-11-02 03:12  RESCUE 未完成  (user: admin)",
    });
    for (const id of chapter02.cleanup!.requiredFileIds) {
      expect(chapter02.files.some((file) => file.id === id), id).toBe(true);
    }
    expect([...BUILTIN_SCENE_ICONS]).toContain(chapter02.cleanup!.targetIconId);

    expect(chapter02.chapterEnd?.flag).toBe("filesRescued");
    expect(chapter02.clueEmail?.requiredFlag).toBe("filesRescued");
    expect(chapter02.whiteCat?.twistTriggerFlag).toBe("handoverMerged");
    expect(chapter02.whiteCat?.twistSeenFlag).toBe("twistSeen");
    expect(chapter02.merge?.fileIds).toEqual(["handover.part1", "handover.part2"]);
    expect(chapter02.merge?.resultFileId).toBe("roster.md");
  });

  it("新闻③正文增补“该卡登记人为已离职员工”，不含姓名；公司名统一为宏远科技", () => {
    const news3 = chapter02.webSearch!.pages.find((page) => page.id === "news-3")!;
    expect(news3.html).toContain("该卡登记人为已离职员工");
    expect(news3.snippet).toContain("该卡登记人为已离职员工");
    expect(news3.html).toContain("赵明");
    expect(news3.html).toContain("宏远科技");
    expect(news3.keywords).toContain("0203");
    expect(JSON.stringify(news3)).not.toContain("陈浩");
    expect(JSON.stringify(news3)).not.toContain("小陈");

    const raw02 = fs.readFileSync(CHAPTER_02_FILE, "utf8");
    expect(raw02).not.toContain("宏业科技");
  });

  it("内嵌 CodeHub：公开 sys-audit（chenhao (0203)）可无登录可见；wk-01 保持私有", () => {
    const site = chapter02.websites![0];
    const projects = site.projects;
    const sysAudit = projects.find((project) => project.id === "sys-audit");
    expect(sysAudit).toBeDefined();
    expect(sysAudit!.visibility).toBe("public");
    expect(sysAudit!.owner).not.toBe("wk01");
    expect(sysAudit!.files!.map((file) => file.path)).toContain("README.md");
    expect(sysAudit!.files!.length).toBeGreaterThanOrEqual(2);
    expect(sysAudit!.commits!.some((commit) => commit.author === "chenhao (0203)")).toBe(true);

    const wk01 = projects.find((project) => project.id === "wk-01")!;
    expect(wk01.visibility).toBe("private");
    expect(wk01.owner).toBe("wk01");
    // §15.1：wk-01 已扩充实化（README / notes / tools / docs / handover.part1）
    expect(wk01.files!.length).toBeGreaterThanOrEqual(8);
    const wkPaths = wk01.files!.map((file) => file.path);
    for (const p of ["README.md", "notes/看球笔记.md", "tools/backup_notes.sh", "docs/交接说明.md", "handover.part1"]) {
      expect(wkPaths, p).toContain(p);
    }
    const part1File = wk01.files!.find((file) => file.path === "handover.part1");
    expect(part1File).toMatchObject({
      path: "handover.part1",
      downloadable: true,
      fileId: "handover.part1",
    });
    expect(part1File!.content).toBe(fileById("handover.part1").content);
    // §15.1：commits 为 2002–2003 的日常提交 + 末尾 wk01 交接提交
    expect(wk01.commits!.length).toBe(8);
    expect(wk01.commits!.slice(0, 6).every((commit) => commit.author === "zhouyi")).toBe(true);
    expect(wk01.commits!.slice(0, 6).map((commit) => commit.time)).toEqual([
      "2002-09-14 23:40",
      "2003-02-15 23:58",
      "2003-04-12 22:10",
      "2003-06-21 21:33",
      "2003-08-09 20:15",
      "2003-10-23 03:05",
    ]);
    expect(wk01.commits!.slice(6).map((commit) => commit.author)).toEqual(["wk01", "wk01"]);
    expect(wk01.commits!.some((commit) => commit.author === "wk01" && commit.message.includes("handover.part1"))).toBe(true);
    expect(wk01.commits!.some((commit) => commit.author === "wk01")).toBe(true);
    // issues 1–3 条，且 wk-01 内不出现任何谜题答案
    expect(wk01.issues!.length).toBeGreaterThanOrEqual(1);
    expect(wk01.issues!.length).toBeLessThanOrEqual(3);
    const wkJson = JSON.stringify(wk01);
    for (const secret of ["记忆", "1902", "matchday99", "10-13", "10-19", "1019", "10月19日"]) {
      expect(wkJson, `wk-01 不应包含 ${secret}`).not.toContain(secret);
    }
  });

  it("第一章 sys-audit 恰好三条提交（无 chenhao (0203)）；项目周报_1017.txt 不加卡号", () => {
    const site = chapter01.websites![0];
    const sysAudit = site.projects.find((project) => project.id === "sys-audit")!;
    // v1.1（用户已确认）：第一章 sys-audit 只保留 §8A.4 三条提交，工号线索以第二章内嵌 sys-audit 为准
    expect(sysAudit.commits).toHaveLength(3);
    expect(sysAudit.commits!.map((commit) => commit.hash)).toEqual(["a41f2c8", "7d0b3e1", "3e88aa0"]);
    expect(sysAudit.commits!.some((commit) => commit.author === "chenhao (0203)")).toBe(false);

    const weekly = chapter01.files.find((file) => file.id === "项目周报_1017.txt")!;
    expect(weekly.content).not.toContain("0203");
    expect(weekly.content).not.toContain("卡号");

    // 项目文件与谜题其余内容不变：matches.js 首行 1902 注释保留
    const football = site.zhouProjects.find((project) => project.id === "football-live")!;
    const matches = football.files!.find((file) => file.path === "data/matches.js")!;
    expect(matches.content.split("\n")[0]).toBe("// since 1902, Old Trafford");
  });

  it("脱敏后不泄露谜题答案：记忆 / 1902 / matchday99 不出现在 chapter-02 下发内容", () => {
    const publicContent = sanitizeChapter(chapter02);
    const json = JSON.stringify(publicContent);
    expect(json).not.toContain('"answer"');
    expect(json).not.toContain("ignoreCase");
    for (const puzzle of publicContent.puzzles) {
      expect(Object.keys(puzzle).sort()).toEqual(["id", "title"]);
    }
    for (const secret of ["记忆", "1902", "matchday99", "wk01:matchday99"]) {
      expect(json, `下发内容不应包含 ${secret}`).not.toContain(secret);
    }

    // 答案明文只存在于原始内容对应位置（§21：walkthrough 为服务端专用，脱敏时整体删除）
    const raw02 = fs.readFileSync(CHAPTER_02_FILE, "utf8");
    const raw02WithoutWalkthrough = JSON.stringify({ ...rawChapter02, walkthrough: undefined });
    expect(raw02WithoutWalkthrough.split("记忆").length - 1).toBe(1);
    expect(raw02WithoutWalkthrough.split("1902").length - 1).toBe(1);
    expect(raw02WithoutWalkthrough.split("matchday99").length - 1).toBe(1);
    expect(JSON.stringify(chapter02.walkthrough)).toContain("记忆");
    expect(JSON.stringify(chapter02.walkthrough)).toContain("1902");
    expect(JSON.stringify(chapter02.walkthrough)).toContain("matchday99");

    // v1.2：pz2-ghost-entry 脱敏后只保留 id 与 title；答案只存在原始 puzzles[].answer
    const publicGhostPuzzle = publicContent.puzzles.find((p) => p.id === "pz2-ghost-entry");
    expect(publicGhostPuzzle).toEqual({ id: "pz2-ghost-entry", title: "这页不是她写的" });
    expect("answer" in (publicGhostPuzzle as Record<string, unknown>)).toBe(false);
    expect(publicContent.puzzles.map((p) => p.id)).toEqual([
      "pz2-recycle-name",
      "pz2-zip-password",
      "pz2-log-gap",
      "pz2-duty-table",
      "pz2-access-card",
      "pz2-shadow-account",
      "pz2-passphrase",
      "pz2-ghost-entry",
    ]);
    const rawGhost = chapter02.puzzles.find((p) => p.id === "pz2-ghost-entry")!;
    expect(rawGhost.answer).toEqual({
      type: "oneOf",
      values: ["10-19", "1019", "10月19日"],
      ignoreCase: false,
    });
    expect(raw02WithoutWalkthrough.split("1019").length - 1).toBe(1);
    expect(raw02WithoutWalkthrough.split("10月19日").length - 1).toBe(1);
    expect(raw02WithoutWalkthrough.split("10-19").length - 1).toBe(8);
    expect(
      raw02WithoutWalkthrough.split("10-19").length - 1 - (JSON.stringify(rawGhost.answer).split("10-19").length - 1),
    ).toBe(7);

    // 脱敏后：ghostEntry / hints 不含 10-19；1019/10月19日 只存在于原始答案
    const publicWork = publicContent.files.find((file) => file.id === "work")!;
    expect(publicWork.ghostEntry).toEqual({
      puzzleId: "pz2-ghost-entry",
      buttonLabel: "这页不是她写的",
      confirmText: "确定？可以改。",
      wrongText: "再看看她平时怎么写。",
      solvedFlag: "ghostEntryFound",
      revealedText: "这一页不是她写的。",
      minReadCount: 23,
    });
    expect(JSON.stringify(publicWork.ghostEntry)).not.toContain("10-19");
    expect(JSON.stringify(publicContent.hints)).not.toContain("10-19");
    expect(json).not.toContain("1019");
    expect(json).not.toContain("10月19日");
    // 下发内容中的 10-19 仅为既有：work-10-19 的 id/文件名/正文/修改时间 + 第二章内嵌 sys-audit 的既有日期
    expect(json.split("10-19").length - 1).toBe(7);

    // 原始内容里 ghostEntry 与 hints 同样不含 10-19
    const rawWork = (cloneRaw02().files as Array<Record<string, unknown>>).find((file) => file.id === "work")!;
    expect(JSON.stringify(rawWork.ghostEntry)).not.toContain("10-19");
    for (const hint of chapter02.hints!) {
      expect(JSON.stringify(hint), hint.id).not.toContain("10-19");
    }
  });

  it("hackConsole 配置（ARCHITECTURE §16.1）：字段齐全/值正确、脱敏保留、无答案；chen_ws.img 挂载配置保留", () => {
    const expectedHackConsole = {
      enabled: true,
      fileId: "chen_ws.img",
      title: "入侵程序 · CHEN-WS",
      targetLabel: "陈浩的工位机（2003-11-14 16:40 冻结）",
      successText: "会话已建立。正在挂载 chen_ws.img …",
      flag: "hackCompleted",
      stages: [
        {
          id: "process",
          title: "[1/3] 进程清理",
          guideText: "目标机被冻结保护占用。在倒计时内点掉所有闪烁的异常进程，避开正常进程（误点扣 3 秒）。",
          timeLimitSec: 20,
          failText: "清理超时。重新试一次？",
          retryLabel: "重试",
          processCount: 9,
          anomalyCount: 3,
          wrongPenaltySec: 3,
          processNames: [
            "kernel_tick",
            "iomega_svc",
            "outlook_agent",
            "audit_guard",
            "frozen_guard",
            "win_logon",
            "print_spooler",
            "disk_index",
            "clock_daemon",
            "vss_helper",
            "net_mount",
            "shell_ui",
          ],
        },
        {
          id: "sequence",
          title: "[2/3] 恢复会话",
          guideText: "按闪烁顺序依次点出十六进制信号，重建会话序列。",
          timeLimitSec: 30,
          failText: "会话序列错乱。重新来一次？",
          retryLabel: "重试",
          rounds: 3,
          startLength: 4,
          lengthIncrement: 1,
          flashMs: 550,
          gapMs: 180,
          wrongPenaltySec: 3,
          alphabet: "0123456789ABCDEF",
        },
        {
          id: "math",
          title: "[3/3] 密钥破解",
          guideText: "通道还差最后一步：算出下面的密钥。",
          timeLimitSec: 45,
          failText: "密钥破解超时。重新来一次？",
          retryLabel: "重试",
          questionCount: 2,
          wrongPenaltySec: 5,
          wrongText: "密钥不对，再算一次。",
          skipLabel: "换一题（-5 秒）",
          types: ["xor", "congruence", "checksum", "radix", "modinv"],
        },
      ],
    };

    // 内容文件与加载后的章节对象都含 hackConsole，且与 §16.1 逐字段一致
    expect(rawChapter02.hackConsole).toEqual(expectedHackConsole);
    const loadedHackConsole = (chapter02 as unknown as Record<string, unknown>).hackConsole;
    expect(loadedHackConsole).toEqual(expectedHackConsole);
    // 加载 0 errors（contentService 宽容未知顶层字段）
    expect(store.errors).toEqual([]);

    // 脱敏保留 hackConsole
    const publicContent = sanitizeChapter(chapter02);
    const publicJson = JSON.stringify(publicContent);
    expect((publicContent as unknown as Record<string, unknown>).hackConsole).toEqual(expectedHackConsole);
    expect(publicJson).toContain('"hackConsole"');
    expect(publicJson).toContain('"modinv"');

    // hackConsole 内不含答案/校验规则字段
    const hackJson = JSON.stringify(expectedHackConsole);
    for (const forbidden of [
      '"answer"',
      "ignoreCase",
      "记忆",
      "1902",
      "matchday99",
      "10-13",
      "10-19",
      "1019",
      "10月19日",
    ]) {
      expect(hackJson, `hackConsole 不应包含 ${forbidden}`).not.toContain(forbidden);
    }
    expect(hackJson.split("陈浩").length - 1).toBe(1);

    // processNames 数量足够支持 processCount / anomalyCount，且互不重复
    const processStage = expectedHackConsole.stages[0];
    expect(new Set(processStage.processNames).size).toBe(processStage.processNames.length);
    expect(processStage.processNames.length).toBeGreaterThanOrEqual(processStage.processCount);
    expect(processStage.anomalyCount).toBeLessThan(processStage.processCount);

    // 既有 chen_ws.img 的 mountImage 配置与 clueEmail 保留
    const chenWs = fileById("chen_ws.img");
    expect(chenWs.programId).toBe("mount-image");
    expect(chenWs.mountImage).toEqual({
      enterChapterId: "chapter-03",
      flag: "imageMounted",
      durationMs: 2000,
      lines: ["正在挂载 chen_ws.img …", "1.4 GB · 校验通过 · 只读快照"],
    });
    expect(chapter02.clueEmail?.requiredFlag).toBe("filesRescued");
  });

  it("提示文案保持 12 个 id（原 8 条顺序不变 + v0.3 新增 3 条 + v1.2 新增 1 条），且不含任何答案明文或“缺失/少了一天/10-19”", () => {
    const hints = chapter02.hints!;
    expect(hints.map((hint) => hint.id)).toEqual([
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
    ]);
    const forbidden = [
      "记忆",
      "1902",
      "10-13",
      "10-19",
      "1019",
      "10月19日",
      "赵明",
      "赵组长",
      "陈浩",
      "小陈",
      "wk01",
      "matchday99",
      "我在楼下",
      "缺失",
      "少了一天",
      "篡改",
      "不是她写的",
      "证据链",
    ];
    for (const hint of hints) {
      const text = `${hint.title}\n${hint.steps.join("\n")}`;
      for (const secret of forbidden) {
        expect(text, `${hint.id} 不应包含 ${secret}`).not.toContain(secret);
      }
    }
    const mergeHint = hints.find((hint) => hint.id === "hint-merge")!;
    expect(mergeHint.steps.join("\n")).toContain("A: 软盘");

    // v1.2：hint-ghost-entry 追加在末尾，文案逐字一致（§21 重写为递进逻辑 + 煤球口吻），不出现禁用词/答案
    expect(hints[11]).toEqual({
      id: "hint-ghost-entry",
      title: "每一页的写法",
      steps: [
        "工作文件夹里的日志一页页看过去，留意每一页是不是都照着同一个写法。",
        "对照每一页的开头时间、正文里提到了谁、最后落款的“——周”是不是都齐全。",
        "找出写法跟其他页完全对不上的那一页，读够页数后点文件夹上的判断按钮，填它的日期喵。",
      ],
    });
    const ghostHintText = `${hints[11].title}\n${hints[11].steps.join("\n")}`;
    for (const word of ["10-19", "1019", "10月19日", "篡改", "被篡改", "不是她写的", "缺失", "证据链"]) {
      expect(ghostHintText, `hint-ghost-entry 不应包含 ${word}`).not.toContain(word);
    }
  });

  it("v0.3 新增三条提示：总数 12（含 v1.2 追加 1 条），含 hint-log-gap / hint-access-card / hint-cleanup，且不含红线和答案", () => {
    const hints = chapter02.hints!;
    expect(hints).toHaveLength(12);

    const newIds = ["hint-log-gap", "hint-access-card", "hint-cleanup"];
    for (const id of newIds) {
      expect(hints.some((hint) => hint.id === id), id).toBe(true);
    }

    const forbidden = [
      "10-13",
      "陈浩",
      "小陈",
      "缺失",
      "少了一天",
      "缺",
      "记忆",
      "1902",
      "赵明",
      "赵组长",
      "wk01",
      "matchday99",
      "我在楼下",
    ];
    for (const id of newIds) {
      const hint = hints.find((item) => item.id === id)!;
      expect(hint.title.trim().length, `${id} title`).toBeGreaterThan(0);
      expect(hint.steps, `${id} steps`).toHaveLength(3);
      for (const step of hint.steps) {
        expect(step.trim().length, `${id} step`).toBeGreaterThan(0);
      }
      const text = `${hint.title}\n${hint.steps.join("\n")}`;
      for (const word of forbidden) {
        expect(text, `${id} 不应包含 ${word}`).not.toContain(word);
      }
    }

    // 弱引导定位（不泄露答案）
    const logGap = hints.find((hint) => hint.id === "hint-log-gap")!;
    expect(logGap.steps.join("\n")).toContain("按日期打开");
    const accessCard = hints.find((hint) => hint.id === "hint-access-card")!;
    expect(accessCard.steps.join("\n")).toContain("sys-audit");
    const cleanup = hints.find((hint) => hint.id === "hint-cleanup")!;
    expect(cleanup.steps.join("\n")).toContain("A: 软盘");
    expect(cleanup.steps.join("\n")).toContain("再试一次");
  });

  it("答案安全检查：门禁记录正文、新闻③、card 资源均不含姓名；陈浩只出现在允许位置", () => {
    // §21：walkthrough 为服务端专用（含陈浩答案，脱敏删除），先排除 walkthrough 再核对原有出现位置
    const raw02 = JSON.stringify({ ...rawChapter02, walkthrough: undefined });
    // “陈浩”仅：pz2-access-card answer、门禁记录.txt worksheet.unlockedContent、既有新闻 4（2 处）、hackConsole.targetLabel（§16.1 契约文案）
    expect(raw02.split("陈浩").length - 1).toBe(5);
    const occurrences: string[] = [];
    for (const file of chapter02.files) {
      if ((file.content ?? "").includes("陈浩")) occurrences.push(`file:${file.id}#content`);
      if ((file.worksheet?.unlockedContent ?? "").includes("陈浩")) occurrences.push(`file:${file.id}#unlockedContent`);
    }
    for (const page of chapter02.webSearch!.pages) {
      if (JSON.stringify(page).includes("陈浩")) occurrences.push(`page:${page.id}`);
    }
    for (const puzzle of chapter02.puzzles) {
      if (JSON.stringify(puzzle.answer).includes("陈浩")) occurrences.push(`puzzle:${puzzle.id}`);
    }
    const hackConsole = rawChapter02.hackConsole as { targetLabel: string };
    if (JSON.stringify(hackConsole).includes("陈浩")) occurrences.push("hackConsole.targetLabel");
    expect(occurrences.sort()).toEqual([
      "file:门禁记录.txt#unlockedContent",
      "hackConsole.targetLabel",
      "page:news-4",
      "puzzle:pz2-access-card",
    ]);
  });
});

describe("第二章 v0.3 新增图片资产", () => {
  it("ticket_stub.png 与 card_0203.jpg 为真实有效图片且 ≤ 500KB", () => {
    const ticketPath = path.join(CHAPTER_02_ASSETS, "ticket_stub.png");
    const cardPath = path.join(CHAPTER_02_ASSETS, "card_0203.jpg");
    expect(fs.existsSync(ticketPath)).toBe(true);
    expect(fs.existsSync(cardPath)).toBe(true);

    const ticket = fs.readFileSync(ticketPath);
    expect(ticket.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true);
    expect(pngSize(ticket)).toEqual({ width: 640, height: 360 });
    expect(ticket.length).toBeGreaterThan(1000);
    expect(ticket.length).toBeLessThanOrEqual(500 * 1024);

    const card = fs.readFileSync(cardPath);
    expect(card[0]).toBe(0xff);
    expect(card[1]).toBe(0xd8);
    expect(jpegSize(card)).toEqual({ width: 640, height: 400 });
    expect(card.length).toBeGreaterThan(2000);
    expect(card.length).toBeLessThanOrEqual(500 * 1024);

    // 内容引用的资源路径与文件名一致
    expect(fileById("票根.png").src).toBe("/content-assets/chapter-02/ticket_stub.png");
    expect(fileById("card_0203.jpg").src).toBe("/content-assets/chapter-02/card_0203.jpg");
  });
});

describe("validateChapterContent：v0.3 新字段校验", () => {
  function errorsOf(mutate: (raw: Record<string, unknown>) => void, dirName = "chapter-02"): string[] {
    const raw = dirName === "chapter-02" ? cloneRaw02() : cloneRaw01();
    mutate(raw);
    return validateChapterContent(raw, dirName).errors;
  }

  function filesOf(raw: Record<string, unknown>): Array<Record<string, unknown>> {
    return raw.files as Array<Record<string, unknown>>;
  }

  it("dateLookup 基本形状与 puzzleId 引用校验", () => {
    expect(errorsOf((raw) => {
      const work = filesOf(raw).find((file) => file.id === "work")!;
      (work.dateLookup as Record<string, unknown>).puzzleId = "pz-missing";
    }).some((error) => error.includes("dateLookup.puzzleId"))).toBe(true);

    expect(errorsOf((raw) => {
      const work = filesOf(raw).find((file) => file.id === "work")!;
      (work.dateLookup as Record<string, unknown>).successFlag = "  ";
    }).some((error) => error.includes("dateLookup.successFlag"))).toBe(true);

    expect(errorsOf((raw) => {
      const work = filesOf(raw).find((file) => file.id === "work")!;
      (work.dateLookup as Record<string, unknown>).label = "";
    }).some((error) => error.includes("dateLookup.label"))).toBe(true);

    expect(errorsOf((raw) => {
      const work = filesOf(raw).find((file) => file.id === "work")!;
      work.dateLookup = "not-an-object";
    }).some((error) => error.includes("dateLookup 必须是对象"))).toBe(true);
  });

  it("floppyRestore 基本形状校验", () => {
    expect(errorsOf((raw) => {
      const part2 = filesOf(raw).find((file) => file.id === "handover.part2")!;
      (part2.floppyRestore as Record<string, unknown>).flag = "";
    }).some((error) => error.includes("floppyRestore.flag"))).toBe(true);

    expect(errorsOf((raw) => {
      const part2 = filesOf(raw).find((file) => file.id === "handover.part2")!;
      delete (part2.floppyRestore as Record<string, unknown>).resultName;
    }).some((error) => error.includes("floppyRestore.resultName"))).toBe(true);

    expect(errorsOf((raw) => {
      const part2 = filesOf(raw).find((file) => file.id === "handover.part2")!;
      (part2.floppyRestore as Record<string, unknown>).menuLabel = 1;
    }).some((error) => error.includes("floppyRestore.menuLabel"))).toBe(true);
  });

  it("parentId 允许 floppy-a（仅 scenes 章节）；其他虚拟父级仍报错", () => {
    expect(errorsOf((raw) => {
      const readme = filesOf(raw).find((file) => file.id === "floppy-readme.txt")!;
      readme.parentId = "floppy-b";
    }).some((error) => error.includes("floppy-b"))).toBe(true);

    // 第一章无 scenes：不允许 floppy-a
    expect(errorsOf((raw) => {
      const memo = filesOf(raw).find((file) => file.id === "备忘录.txt")!;
      memo.parentId = "floppy-a";
    }, "chapter-01").some((error) => error.includes("parentId") && error.includes("floppy-a"))).toBe(true);
  });

  it("scenes 内置图标包含 floppy-a（真实 chapter-02 含该图标且通过校验）", () => {
    expect([...BUILTIN_SCENE_ICONS]).toContain("floppy-a");
    expect(validateChapterContent(cloneRaw02(), "chapter-02").errors).toEqual([]);
  });

  it("cleanup 字段校验：triggerFlag/flag/引用文件/目标图标/时长/错误计数/百分比/文案类型", () => {
    const cases: Array<{ name: string; mutate: (cleanup: Record<string, unknown>) => void; expectText: string }> = [
      { name: "triggerFlag", mutate: (c) => { c.triggerFlag = ""; }, expectText: "cleanup.triggerFlag" },
      { name: "flag", mutate: (c) => { c.flag = "   "; }, expectText: "cleanup.flag" },
      { name: "requiredFileIds 非数组", mutate: (c) => { c.requiredFileIds = "roster.md"; }, expectText: "cleanup.requiredFileIds" },
      { name: "requiredFileIds 空数组", mutate: (c) => { c.requiredFileIds = []; }, expectText: "cleanup.requiredFileIds" },
      {
        name: "requiredFileIds 引用不存在",
        mutate: (c) => { c.requiredFileIds = ["roster.md", "no-such-file"]; },
        expectText: "cleanup.requiredFileIds 引用了不存在的文件",
      },
      { name: "targetIconId 非法", mutate: (c) => { c.targetIconId = "no-such-icon"; }, expectText: "cleanup.targetIconId" },
      { name: "durationSec 0", mutate: (c) => { c.durationSec = 0; }, expectText: "cleanup.durationSec" },
      { name: "durationSec 负数", mutate: (c) => { c.durationSec = -5; }, expectText: "cleanup.durationSec" },
      { name: "wrongOnTimeout 负数", mutate: (c) => { c.wrongOnTimeout = -1; }, expectText: "cleanup.wrongOnTimeout" },
      { name: "stopPercent 越界", mutate: (c) => { c.stopPercent = 101; }, expectText: "cleanup.stopPercent" },
      { name: "runningLines 非字符串数组", mutate: (c) => { c.runningLines = "正在删除"; }, expectText: "cleanup.runningLines" },
      { name: "title 非字符串", mutate: (c) => { c.title = 123; }, expectText: "cleanup.title" },
      { name: "timeoutText 非字符串", mutate: (c) => { c.timeoutText = null; }, expectText: "cleanup.timeoutText" },
    ];
    for (const testCase of cases) {
      const errors = errorsOf((raw) => {
        const cleanup = raw.cleanup as Record<string, unknown>;
        testCase.mutate(cleanup);
      });
      expect(
        errors.some((error) => error.includes(testCase.expectText)),
        `${testCase.name}: ${errors.join("；")}`,
      ).toBe(true);
    }

    expect(errorsOf((raw) => {
      raw.cleanup = "not-an-object";
    }).some((error) => error.includes("cleanup 必须是对象"))).toBe(true);
  });

  it("v1.2 ghostEntry 字段校验：非对象/puzzleId 不存在/文案非空/minReadCount 正整数", () => {
    expect(errorsOf((raw) => {
      const work = filesOf(raw).find((file) => file.id === "work")!;
      work.ghostEntry = "not-an-object";
    }).some((error) => error.includes("ghostEntry 必须是对象"))).toBe(true);

    expect(errorsOf((raw) => {
      const work = filesOf(raw).find((file) => file.id === "work")!;
      (work.ghostEntry as Record<string, unknown>).puzzleId = "pz-missing";
    }).some((error) => error.includes("ghostEntry.puzzleId"))).toBe(true);

    const textErrors = errorsOf((raw) => {
      const work = filesOf(raw).find((file) => file.id === "work")!;
      const ghost = work.ghostEntry as Record<string, unknown>;
      ghost.buttonLabel = "";
      ghost.confirmText = 1;
      delete ghost.wrongText;
      ghost.solvedFlag = "   ";
      ghost.revealedText = null;
    });
    for (const key of ["buttonLabel", "confirmText", "wrongText", "solvedFlag", "revealedText"]) {
      expect(textErrors.some((error) => error.includes(`ghostEntry.${key}`)), key).toBe(true);
    }

    for (const badMin of [0, -1, 1.5, "23", null]) {
      const errors = errorsOf((raw) => {
        const work = filesOf(raw).find((file) => file.id === "work")!;
        (work.ghostEntry as Record<string, unknown>).minReadCount = badMin;
      });
      expect(errors.some((error) => error.includes("ghostEntry.minReadCount")), String(badMin)).toBe(true);
    }
  });

  it("合法 cleanup 与 dateLookup/floppyRestore/ghostEntry 缺失时可省略（向后兼容）", () => {
    const without = cloneRaw02();
    delete without.cleanup;
    for (const file of filesOf(without)) {
      delete file.dateLookup;
      delete file.floppyRestore;
      delete file.ghostEntry;
    }
    expect(validateChapterContent(without, "chapter-02").errors).toEqual([]);
  });
});
