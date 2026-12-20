import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/db/database.js";
import { createClueMailLogService } from "../src/services/clueMailService.js";
import { hasChapterFlag, resolveRequiredFlag } from "../src/services/clueMailValidator.js";
import {
  BUILTIN_SCENE_ICONS,
  loadContentStore,
  validateChapterContent,
} from "../src/services/contentService.js";
import {
  createMailService,
  parseSmtpConfig,
  type MailTransporter,
  type OutgoingMail,
} from "../src/services/mailService.js";
import { createPlayerService } from "../src/services/playerService.js";

const silentLogger = { warn: () => undefined, error: () => undefined };
const FAKE_PASS = "fake-auth-code-for-tests";

// ---------------------------------------------------------------------------
// 测试夹具：不依赖真实 content/chapter-02（由 T-202 并行编写）
// ---------------------------------------------------------------------------

/** 最小合法第一章夹具（含 clueEmail，无 requiredFlag → 缺省 keyInfoFound） */
function makeChapter01(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: "chapter-01",
    title: "第一章：测试",
    description: "测试用第一章",
    order: 1,
    boot: { lines: [{ text: "BIOS v4.51 ...", delayMs: 100 }] },
    accounts: [
      {
        id: "guest",
        displayName: "访客",
        avatar: "guest",
        isGuest: true,
        loginPuzzleId: null,
        desktop: { wallpaper: "classic-blue", icons: ["note.txt"] },
      },
    ],
    files: [
      {
        id: "note.txt",
        accountId: "guest",
        parentId: null,
        type: "text",
        name: "便签.txt",
        content: "测试便签",
      },
    ],
    puzzles: [{ id: "pz-01", title: "测试谜题", answer: { type: "ci-exact", value: "secret" } }],
    clueEmail: { subject: "第一章后续线索", text: "第一章邮件正文" },
  };
}

/** 覆盖 8.3 全部新可选字段的第二章夹具（结构合法） */
function makeChapter02(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    id: "chapter-02",
    title: "第二章：我在楼下（测试）",
    description: "测试用第二章",
    order: 2,
    boot: { lines: [{ text: "BIOS v4.51 (laptop) ...", delayMs: 100 }] },
    accounts: [
      {
        id: "zhouyi",
        displayName: "周工",
        avatar: "owner",
        isGuest: false,
        loginPuzzleId: null,
        autoLogin: true,
        // scenes 存在时 desktop 可省略
      },
    ],
    scenes: [
      {
        id: "zhou",
        label: "周工的笔记本",
        taskbarLabel: "2003 · 周工的笔记本",
        wallpaper: "pitch-old",
        icons: [
          "backup",
          "cat-exe",
          "recycle-bin",
          "值班表.xls",
          "keys.txt",
          "handover.part1",
          "handover.part2",
          "roster.md",
          "jump-pc-reenter",
          "mail",
        ],
        clock: { mode: "fixed", text: "2003-11-02 03:12" },
      },
      {
        id: "2026",
        label: "2026 · 你的电脑",
        taskbarLabel: "2026 · 你的电脑",
        wallpaper: "terminal-2026",
        icons: ["browser-2026", "jump-pc", "return-exe"],
        clock: { mode: "real" },
      },
    ],
    files: [
      { id: "backup", accountId: "zhouyi", parentId: null, type: "folder", name: "备份" },
      {
        id: "wk_private.zip",
        accountId: "zhouyi",
        parentId: "backup",
        type: "archive",
        name: "wk_private.zip",
        archive: {
          puzzleId: "pz2-zip-password",
          prompt: "请输入解压密码。",
          hint: "我用什么记住每一场比赛。",
          wrongText: "密码不正确。",
          successText: "解压成功。",
          flag: "zipOpened",
        },
      },
      {
        id: "cat-exe",
        accountId: "zhouyi",
        parentId: null,
        type: "program",
        name: "小猫.exe",
        programId: "white-cat",
      },
      {
        id: "值班表.xls",
        accountId: "zhouyi",
        parentId: null,
        type: "text",
        name: "值班表.xls",
        content: "值班表（测试表格）",
        showIf: { flag: "zipOpened", equals: true },
        worksheet: {
          puzzleId: "pz2-duty-table",
          puzzleTitle: "算出 10-21 的值班人",
          promptLabel: "请填写 10-21 当天的值班人：",
          wrongText: "不对。",
          solvedFlag: "dutySolved",
          unlockedContent: "（批注）",
          glitchTrigger: true,
        },
      },
      {
        id: "keys.txt",
        accountId: "zhouyi",
        parentId: null,
        type: "text",
        name: "keys.txt",
        content: "wk01",
        showIf: { flag: "zipOpened" },
      },
      {
        id: "handover.part2",
        accountId: "zhouyi",
        parentId: null,
        type: "text",
        name: "handover.part2",
        content: "part2",
        showIf: { flag: "zipOpened" },
      },
      {
        id: "handover.part1",
        accountId: "zhouyi",
        parentId: null,
        type: "text",
        name: "handover.part1",
        content: "part1",
        showIf: { flag: "downloaded:handover.part1" },
      },
      {
        id: "roster.md",
        accountId: "zhouyi",
        parentId: null,
        type: "text",
        name: "名单.md",
        content: "名单",
        showIf: { flag: "handoverMerged" },
      },
      {
        id: "¼ÇÒä.txt",
        accountId: "zhouyi",
        parentId: "recycle-bin",
        type: "text",
        name: "¼ÇÒä.txt",
        content: "我记性不好，所以什么都记下来。",
        scene: "zhou",
        restore: {
          puzzleId: "pz2-recycle-name",
          encodingTool: {
            title: "编码转换小工具",
            description: "检测到文件名使用了其他编码。请选择预览：",
            sourceEncoding: "latin1",
            targetEncodings: ["GBK", "Latin-1"],
            confirmLabel: "确认并重命名",
          },
          renamePrompt: "请输入正确的文件名（不含扩展名）：",
          wrongText: "这个名字不对。再看看工具里的预览。",
          flag: "memoRestored",
        },
      },
      {
        id: "jump-pc",
        accountId: "zhouyi",
        parentId: null,
        type: "text",
        name: "跳转电脑",
        content: "2026",
        scene: "2026",
      },
      {
        id: "return-exe",
        accountId: "zhouyi",
        parentId: null,
        type: "program",
        name: "回程.exe",
        programId: "return-exe",
        scene: "2026",
        showIf: { flag: "returnProgramGiven" },
      },
    ],
    puzzles: [
      { id: "pz2-recycle-name", title: "回收站文件名", answer: { type: "ci-exact", value: "记忆" } },
      { id: "pz2-zip-password", title: "压缩包密码", answer: { type: "ci-exact", value: "1902" } },
      { id: "pz2-duty-table", title: "排班表", answer: { type: "oneOf", values: ["赵明", "赵组长"] } },
      { id: "pz2-passphrase", title: "口令", answer: { type: "ci-exact", value: "我在楼下" } },
      { id: "pz2-shadow-account", title: "影子账号", answer: { type: "ci-exact", value: "wk01:matchday99" } },
    ],
    emails: [
      {
        id: "mail-1",
        mailbox: "zhouyi@mail.hongyuan.internal",
        folder: "inbox",
        from: "林工 <lin@mail.hongyuan.internal>",
        to: "周工 <zhouyi@mail.hongyuan.internal>",
        subject: "明天见",
        body: "氛围邮件正文",
        time: "2003-10-20 23:40",
      },
    ],
    mail: { mode: "open", title: "内网邮箱", accountLabel: "周工 <zhouyi@mail.hongyuan.internal>" },
    websites: [
      {
        domain: "http://codehub.internal",
        title: "CodeHub 内网代码托管",
        accounts: [
          { username: "zhouyi", role: "zhou", puzzleId: "pz2-passphrase", displayName: "周工" },
          { username: "wk01", role: "wk", puzzleId: "pz2-shadow-account", displayName: "wk01" },
        ],
        projects: [
          {
            id: "football-live",
            name: "football-live 球迷比分小站",
            visibility: "public",
            owner: "zhouyi",
            files: [{ path: "README.md", language: "Markdown", content: "测试说明" }],
            commits: [{ hash: "abc1234", author: "周工", message: "init", time: "2003-10-20 23:55" }],
            issues: [
              {
                id: 7,
                title: "这台机器我先放这儿了",
                author: "zhouyi",
                status: "open",
                condition: "flag:mailFormFilled",
                body: "东西在附件里。",
                attachment: {
                  name: "wk_backup.img",
                  sizeLabel: "4.7 MB",
                  grantsFile: "wk_backup.img",
                  flag: "wkBackupDownloaded",
                },
              },
            ],
          },
          {
            id: "wk-01",
            name: "wk-01 私有仓库",
            visibility: "private",
            owner: "wk01",
            files: [
              {
                path: "handover.part1",
                language: "Markdown",
                content: "测试交接文件",
                downloadable: true,
                fileId: "handover.part1",
                downloadLabel: "下载",
              },
            ],
            commits: [],
            issues: [],
          },
        ],
        zhouProjects: [],
        chapterEnd: {
          flag: "filesRescued",
          repoId: "wk-01",
          branch: "for-chen",
          commit: { author: "zhouyi", message: "still here", timeLabel: "今天 03:12" },
        },
      },
    ],
    whiteCat: {
      fileId: "cat-exe",
      name: "小猫.exe",
      openingLines: ["……我不认识你。", "……"],
      twistLines: ["（猫站起来）", "你走到这里了。"],
      twistTriggerFlag: "handoverMerged",
      twistSeenFlag: "twistSeen",
    },
    glitch: {
      triggerPuzzleId: "pz2-duty-table",
      delayMs: 1000,
      flag: "glitchedTo2026",
      toScene: "2026",
      lines: ["CONNECTION LOST", "保护程序已中断会话", "SYSTEM ERROR 0x2003"],
      durationMs: 2600,
    },
    jumpPc: {
      fileId: "jump-pc",
      title: "跳转电脑",
      infoLines: ["目标：周工的笔记本（2003）"],
      closeLabel: "关闭",
      connectLabel: "连接",
      returnProgram: {
        fileId: "return-exe",
        name: "回程.exe",
        description: "回程程序（黑猫给的）",
        flag: "returnProgramGiven",
        progressLines: ["正在通过回程程序重建连接…"],
        toScene: "zhou",
        durationMs: 2000,
        returnedFlag: "returnedToZhou",
      },
      reenter: {
        iconId: "jump-pc-reenter",
        name: "跳转电脑",
        text: "连接正常。正在前往 2026 …",
        toScene: "2026",
        showIfFlag: "returnedToZhou",
      },
    },
    merge: {
      fileIds: ["handover.part1", "handover.part2"],
      flag: "handoverMerged",
      resultFileId: "roster.md",
      missingText: "还有一半。",
      mergingText: "正在合并…",
      doneText: "合并完成。",
    },
    webSearch: {
      engineName: "旧闻检索",
      placeholder: "搜索 2003 年的旧闻…",
      searchLabel: "搜索",
      hotKeywords: ["宏远科技", "咨询费", "机房", "审计"],
      noResultText: "没有找到相关内容。换个关键词试试。",
      gate: {
        requiresCollected: ["news-1", "news-2", "news-3", "news-4"],
        lockedKeywords: ["周工", "周某"],
        lockMessage: "相关资料不足：先去收集当年的相关报道（{n}/4）。",
        unlockPageId: "zhouyi-log",
      },
      pages: [
        {
          id: "news-1",
          url: "http://newsarchive.example/1",
          title: "《宏远科技前员工深夜失联》",
          source: "滨海晚报",
          date: "2003-11-05",
          snippet: "摘要",
          keywords: ["宏远", "宏远科技"],
          collectible: true,
          html: "<article>测试新闻正文</article>",
        },
        {
          id: "zhouyi-log",
          url: "http://oldweb.example/~zhouyi/2003/",
          title: "《周工的工作记录（2003 归档）》",
          source: "旧网页存档",
          date: "2003",
          snippet: "摘要",
          keywords: ["周工", "周某"],
          collectible: false,
          html: "<h1>没什么可看的</h1>",
          sourceHtml: "<!DOCTYPE html><html><!-- 源码注释 --></html>",
          viewSourceLabel: "查看源代码",
          sourceHint: "查看源代码",
        },
      ],
      clipping: {
        title: "剪报夹",
        countLabel: "剪报夹 ({n}/4)",
        completeText: "事件脉络已拼合完整",
        incompleteText: "还差 {n} 篇报道",
        emptyText: "还没有收藏任何线索。",
      },
    },
    passphrase: {
      puzzleId: "pz2-passphrase",
      scene: "2026",
      successFlag: "passphraseAccepted",
      programFlag: "returnProgramGiven",
      programFileId: "return-exe",
      successText: "……你找到她了。",
      wrongText: "不对。她留给你的，不是这句话。",
      notNowText: "……你在说什么？",
    },
    hints: [{ id: "hint-recycle", title: "回收站", steps: ["第一步", "第二步"] }],
    clueEmail: {
      subject: "名单上第二个人",
      text: "名单上第二个人，他的机器还在。\n开机密码是他女儿的生日。他没有女儿。\n\n——老K",
      requiredFlag: "filesRescued",
    },
    triggers: [],
  };
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

interface TestContentDir {
  dir: string;
  cleanup(): void;
}

/** 创建临时内容目录；chapters 为 { 目录名: chapter 对象或原始字符串 } */
function createTempContentDir(chapters: Record<string, unknown>): TestContentDir {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "m2-content-"));
  for (const [chapterDir, content] of Object.entries(chapters)) {
    const target = path.join(dir, "chapters", chapterDir);
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(
      path.join(target, "chapter.json"),
      typeof content === "string" ? content : JSON.stringify(content, null, 2),
      "utf8",
    );
  }
  return {
    dir,
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

// ---------------------------------------------------------------------------
// HTTP 测试上下文（mock SMTP，不发起真实外网请求）
// ---------------------------------------------------------------------------

class MockTransporter implements MailTransporter {
  calls = 0;
  messages: OutgoingMail[] = [];
  failures: Error[] = [];
  gate: Promise<void> | null = null;

  async sendMail(message: OutgoingMail): Promise<unknown> {
    this.calls += 1;
    if (this.gate) await this.gate;
    const failure = this.failures.shift();
    if (failure) throw failure;
    this.messages.push(message);
    return { messageId: "mock-message-id" };
  }
}

interface TestResponse {
  status: number;
  text: string;
  body: unknown;
}

interface TestContext {
  baseUrl: string;
  db: DatabaseSync;
  dbPath: string;
  transporter: MockTransporter;
  server: Server;
  request(
    method: string,
    urlPath: string,
    options?: { token?: string; body?: unknown },
  ): Promise<TestResponse>;
}

const cleanups: Array<() => Promise<void> | void> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const cleanup = cleanups.pop();
    if (!cleanup) continue;
    try {
      await cleanup();
    } catch {
      // 忽略清理异常
    }
  }
});

async function createHttpContext(contentDir: string): Promise<TestContext> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "m2-db-"));
  const dbPath = path.join(tmpDir, "test.db");
  const db = openDatabase(dbPath);
  const contentStore = loadContentStore(contentDir, silentLogger);
  const playerService = createPlayerService(db);
  const clueMailLogService = createClueMailLogService(db);
  const transporter = new MockTransporter();
  const mailConfig = parseSmtpConfig({ SMTP_USER: "creator@test.local", SMTP_PASS: FAKE_PASS });
  const mailService = createMailService(mailConfig, transporter);
  const app = createApp({
    contentDir,
    contentStore,
    playerService,
    clueMailLogService,
    mailService,
    // 本文件聚焦存档/邮件业务逻辑，同一 IP 会连发多次 clue-email：禁用应用级限流
    rateLimit: { disabled: true },
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  cleanups.push(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const request = async (
    method: string,
    urlPath: string,
    opts: { token?: string; body?: unknown } = {},
  ): Promise<TestResponse> => {
    const headers: Record<string, string> = {};
    if (opts.token !== undefined) headers.Authorization = `Bearer ${opts.token}`;
    let body: string | undefined;
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.body);
    }
    const response = await fetch(`${baseUrl}${urlPath}`, { method, headers, body });
    const text = await response.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = null;
    }
    return { status: response.status, text, body: parsed };
  };

  return { baseUrl, db, dbPath, transporter, server, request };
}

function asObject(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected object");
  }
  return value as Record<string, unknown>;
}

function errorCode(body: unknown): unknown {
  return asObject(asObject(body).error).code;
}

function makeMultiState(
  flagsByChapter: Record<string, Record<string, unknown>>,
): Record<string, unknown> {
  const chapters: Record<string, unknown> = {};
  for (const [chapterId, flags] of Object.entries(flagsByChapter)) {
    chapters[chapterId] = {
      unlockedAccounts: [],
      solvedPuzzles: [],
      currentAccountId: null,
      readEmails: [],
      flags,
      notes: "",
      stats: { wrongAttempts: 0, hintsUsed: 0 },
    };
  }
  return {
    schemaVersion: 1,
    currentChapterId: Object.keys(flagsByChapter)[0] ?? "chapter-01",
    settings: { volume: 0.8, muted: false },
    chapters,
  };
}

async function createPlayerWithState(
  ctx: TestContext,
  state: Record<string, unknown> | null,
): Promise<{ playerId: string; token: string }> {
  const created = await ctx.request("POST", "/api/players");
  expect(created.status).toBe(201);
  const createdBody = asObject(created.body);
  const playerId = String(createdBody.playerId);
  const token = String(createdBody.token);
  if (state !== null) {
    const saved = await ctx.request("PUT", `/api/players/${playerId}/state`, {
      token,
      body: { state },
    });
    expect(saved.status).toBe(200);
  }
  return { playerId, token };
}

function clueMailLogRows(
  db: DatabaseSync,
): Array<{ player_id: string; chapter_id: string; sent_at: string }> {
  return db
    .prepare("SELECT player_id, chapter_id, sent_at FROM clue_mail_log ORDER BY chapter_id")
    .all() as unknown as Array<{
    player_id: string;
    chapter_id: string;
    sent_at: string;
  }>;
}

// ---------------------------------------------------------------------------
// 1. clue_mail_log 旧库迁移
// ---------------------------------------------------------------------------

describe("clue_mail_log 旧库迁移（player_id → (player_id, chapter_id)）", () => {
  it("旧表数据保留并映射 chapter-01；重复启动幂等；新记录可写入；外键级联有效", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "m2-migrate-"));
    const dbPath = path.join(tmpDir, "legacy.db");
    try {
      // 旧版 schema（M1）：仅 player_id / sent_at
      const legacy = new DatabaseSync(dbPath);
      legacy.exec(`
        PRAGMA foreign_keys = ON;
        CREATE TABLE players (
          id TEXT PRIMARY KEY,
          token TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE TABLE saves (
          player_id TEXT PRIMARY KEY,
          state_json TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
        );
        CREATE TABLE clue_mail_log (
          player_id TEXT PRIMARY KEY,
          sent_at TEXT NOT NULL,
          FOREIGN KEY (player_id) REFERENCES players(id) ON DELETE CASCADE
        );
      `);
      legacy
        .prepare("INSERT INTO players (id, token, created_at) VALUES (?, ?, ?)")
        .run("legacy-player", "token-1", "2026-01-01T00:00:00.000Z");
      legacy
        .prepare("INSERT INTO clue_mail_log (player_id, sent_at) VALUES (?, ?)")
        .run("legacy-player", "2026-01-02T03:04:05.000Z");
      legacy.close();

      // 首次启动：自动迁移
      const db = openDatabase(dbPath);
      const columns = db.prepare("PRAGMA table_info(clue_mail_log)").all() as unknown as Array<{
        name: string;
        pk: number;
      }>;
      expect(columns.map((column) => column.name)).toEqual(["player_id", "chapter_id", "sent_at"]);
      expect(
        columns
          .filter((column) => column.pk > 0)
          .sort((a, b) => a.pk - b.pk)
          .map((column) => column.name),
      ).toEqual(["player_id", "chapter_id"]);

      const migrated = clueMailLogRows(db);
      expect(migrated).toEqual([
        {
          player_id: "legacy-player",
          chapter_id: "chapter-01",
          sent_at: "2026-01-02T03:04:05.000Z",
        },
      ]);

      // 旧记录占用了 chapter-01，但 chapter-02 仍可占位（每玩家每章一次）
      const logService = createClueMailLogService(db);
      expect(logService.hasSent("legacy-player", "chapter-01")).toBe(true);
      expect(logService.hasSent("legacy-player", "chapter-02")).toBe(false);
      expect(logService.tryReserve("legacy-player", "chapter-02", "2026-02-01T00:00:00.000Z")).toBe(true);
      expect(logService.tryReserve("legacy-player", "chapter-01")).toBe(false);
      expect(clueMailLogRows(db)).toHaveLength(2);
      db.close();

      // 重复启动：幂等，不丢数据（映射后的 chapter-01 + 新写入的 chapter-02 均在）
      const db2 = openDatabase(dbPath);
      expect(clueMailLogRows(db2)).toEqual([
        {
          player_id: "legacy-player",
          chapter_id: "chapter-01",
          sent_at: "2026-01-02T03:04:05.000Z",
        },
        {
          player_id: "legacy-player",
          chapter_id: "chapter-02",
          sent_at: "2026-02-01T00:00:00.000Z",
        },
      ]);
      // 外键仍生效（删除玩家级联清理发送记录）
      const foreignKeys = db2.prepare("PRAGMA foreign_keys").get() as { foreign_keys: number };
      expect(foreignKeys.foreign_keys).toBe(1);
      db2.prepare("DELETE FROM players WHERE id = ?").run("legacy-player");
      expect(clueMailLogRows(db2)).toHaveLength(0);
      db2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// 2. 每章一次线索邮件（chapter-01 / chapter-02）
// ---------------------------------------------------------------------------

describe("POST /api/players/:playerId/clue-email（多章节 / 每章一次）", () => {
  it("缺省 chapterId 兼容旧客户端（chapter-01）；每章各自可发一次；邮件内容按章节取 clueEmail", async () => {
    const content = createTempContentDir({
      "chapter-01": makeChapter01(),
      "chapter-02": makeChapter02(),
    });
    cleanups.push(content.cleanup);
    const ctx = await createHttpContext(content.dir);
    const { playerId, token } = await createPlayerWithState(
      ctx,
      makeMultiState({
        "chapter-01": { keyInfoFound: true },
        "chapter-02": { filesRescued: true },
      }),
    );
    const url = `/api/players/${playerId}/clue-email`;

    // 1) 旧客户端：不传 chapterId → 默认 chapter-01
    const first = await ctx.request("POST", url, {
      token,
      body: { email: "Player.One@Example.com" },
    });
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ sent: true });
    expect(first.text).not.toContain("Player.One@Example.com");
    expect(ctx.transporter.messages).toHaveLength(1);
    expect(ctx.transporter.messages[0]).toMatchObject({
      to: "Player.One@Example.com",
      subject: "第一章后续线索",
      text: "第一章邮件正文",
    });

    // 2) 第二章：显式 chapterId，使用第二章 clueEmail
    const second = await ctx.request("POST", url, {
      token,
      body: { email: "player.two@example.com", chapterId: "chapter-02" },
    });
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ sent: true });
    expect(ctx.transporter.messages).toHaveLength(2);
    expect(ctx.transporter.messages[1]).toMatchObject({
      to: "player.two@example.com",
      subject: "名单上第二个人",
    });
    expect(ctx.transporter.messages[1]?.text).toContain("开机密码是他女儿的生日");

    // 3) 两章各自已发送 → 再次发送均 409，不再调用 SMTP
    const again1 = await ctx.request("POST", url, {
      token,
      body: { email: "a@example.com", chapterId: "chapter-01" },
    });
    expect(again1.status).toBe(409);
    expect(errorCode(again1.body)).toBe("CLUE_ALREADY_SENT");

    const again2 = await ctx.request("POST", url, {
      token,
      body: { email: "b@example.com", chapterId: "chapter-02" },
    });
    expect(again2.status).toBe(409);
    expect(errorCode(again2.body)).toBe("CLUE_ALREADY_SENT");
    expect(ctx.transporter.calls).toBe(2);

    // 4) DB：同玩家两行，按章节区分；不存邮箱
    const rows = clueMailLogRows(ctx.db);
    expect(rows.map((row) => [row.player_id, row.chapter_id])).toEqual([
      [playerId, "chapter-01"],
      [playerId, "chapter-02"],
    ]);
    const rawDb = fs.readFileSync(ctx.dbPath).toString("latin1");
    for (const email of ["Player.One@Example.com", "player.two@example.com", "a@example.com", "b@example.com"]) {
      expect(rawDb).not.toContain(email);
      expect(rawDb).not.toContain(email.toLowerCase());
    }
  });

  it("第二章 requiredFlag（filesRescued）：未满足 403 KEY_INFO_NOT_FOUND；缺省 flag 仍为 keyInfoFound", async () => {
    const content = createTempContentDir({
      "chapter-01": makeChapter01(),
      "chapter-02": makeChapter02(),
    });
    cleanups.push(content.cleanup);
    const ctx = await createHttpContext(content.dir);

    // chapter-02：只设 keyInfoFound 不算（第二章 requiredFlag=filesRescued）
    const wrongFlag = await createPlayerWithState(
      ctx,
      makeMultiState({ "chapter-02": { keyInfoFound: true } }),
    );
    const resWrong = await ctx.request(
      "POST",
      `/api/players/${wrongFlag.playerId}/clue-email`,
      { token: wrongFlag.token, body: { email: "player@example.com", chapterId: "chapter-02" } },
    );
    expect(resWrong.status).toBe(403);
    expect(errorCode(resWrong.body)).toBe("KEY_INFO_NOT_FOUND");

    // filesRescued 非布尔 true（字符串 "true"）也不算
    const stringFlag = await createPlayerWithState(
      ctx,
      makeMultiState({ "chapter-02": { filesRescued: "true" } }),
    );
    const resString = await ctx.request(
      "POST",
      `/api/players/${stringFlag.playerId}/clue-email`,
      { token: stringFlag.token, body: { email: "player@example.com", chapterId: "chapter-02" } },
    );
    expect(resString.status).toBe(403);
    expect(errorCode(resString.body)).toBe("KEY_INFO_NOT_FOUND");

    // 用于校验顺序：即使已发送过，前置条件不满足仍先返回 403（403 先于 409）
    const okPlayer = await createPlayerWithState(
      ctx,
      makeMultiState({ "chapter-02": { filesRescued: true } }),
    );
    const okUrl = `/api/players/${okPlayer.playerId}/clue-email`;
    const ok = await ctx.request("POST", okUrl, {
      token: okPlayer.token,
      body: { email: "player@example.com", chapterId: "chapter-02" },
    });
    expect(ok.status).toBe(200);

    const stateReset = await ctx.request("PUT", `/api/players/${okPlayer.playerId}/state`, {
      token: okPlayer.token,
      body: { state: makeMultiState({ "chapter-02": { filesRescued: false } }) },
    });
    expect(stateReset.status).toBe(200);
    const afterReset = await ctx.request("POST", okUrl, {
      token: okPlayer.token,
      body: { email: "player@example.com", chapterId: "chapter-02" },
    });
    expect(afterReset.status).toBe(403);
    expect(errorCode(afterReset.body)).toBe("KEY_INFO_NOT_FOUND");

    // chapter-01 缺省 requiredFlag=keyInfoFound：只有 filesRescued 不够
    const onlyMerged = await createPlayerWithState(
      ctx,
      makeMultiState({ "chapter-01": { filesRescued: true }, "chapter-02": { filesRescued: true } }),
    );
    const resCh1 = await ctx.request("POST", `/api/players/${onlyMerged.playerId}/clue-email`, {
      token: onlyMerged.token,
      body: { email: "player@example.com" },
    });
    expect(resCh1.status).toBe(403);
    expect(errorCode(resCh1.body)).toBe("KEY_INFO_NOT_FOUND");

    expect(ctx.transporter.calls).toBe(1);
    expect(clueMailLogRows(ctx.db)).toHaveLength(1);
  });

  it("校验顺序：鉴权 401/404 → body 400 → 章节 404 → 前置 403 → 重复 409", async () => {
    const content = createTempContentDir({
      "chapter-01": makeChapter01(),
      "chapter-02": makeChapter02(),
    });
    cleanups.push(content.cleanup);
    const ctx = await createHttpContext(content.dir);
    const { playerId, token } = await createPlayerWithState(
      ctx,
      makeMultiState({ "chapter-01": { keyInfoFound: true } }),
    );
    const url = `/api/players/${playerId}/clue-email`;

    // 1) 鉴权优先：无 token + 非法邮箱 + 未知章节 → 401
    const noAuth = await ctx.request("POST", url, {
      body: { email: "bad", chapterId: "chapter-99" },
    });
    expect(noAuth.status).toBe(401);
    expect(errorCode(noAuth.body)).toBe("UNAUTHORIZED");

    const wrongToken = await ctx.request("POST", url, {
      token: "wrong-token",
      body: { email: "bad", chapterId: "chapter-99" },
    });
    expect(wrongToken.status).toBe(401);

    const noPlayer = await ctx.request("POST", "/api/players/missing-player/clue-email", {
      token,
      body: { email: "bad", chapterId: "chapter-99" },
    });
    expect(noPlayer.status).toBe(404);
    expect(errorCode(noPlayer.body)).toBe("PLAYER_NOT_FOUND");

    // 2) body 400 先于章节 404：非法邮箱 + 未知章节 → 400 INVALID_EMAIL
    const badEmail = await ctx.request("POST", url, {
      token,
      body: { email: "not-an-email", chapterId: "chapter-99" },
    });
    expect(badEmail.status).toBe(400);
    expect(errorCode(badEmail.body)).toBe("INVALID_EMAIL");

    // 3) 章节 404 先于前置 403：合法邮箱 + 不存在的章节 / 非法 chapterId（未满足任何 flag）
    const unknownChapter = await ctx.request("POST", url, {
      token,
      body: { email: "player@example.com", chapterId: "chapter-99" },
    });
    expect(unknownChapter.status).toBe(404);
    expect(errorCode(unknownChapter.body)).toBe("CHAPTER_NOT_FOUND");

    for (const badChapterId of [123, null, "", "   ", "chapter/02", "chapter 02", {}]) {
      const res = await ctx.request("POST", url, {
        token,
        body: { email: "player@example.com", chapterId: badChapterId },
      });
      expect(res.status, JSON.stringify(badChapterId)).toBe(404);
      expect(errorCode(res.body)).toBe("CHAPTER_NOT_FOUND");
      expect(res.text).not.toContain("player@example.com");
    }

    // 4) 前置 403（章节存在但 flag 未满足）
    const noFlag = await ctx.request("POST", url, {
      token,
      body: { email: "player@example.com", chapterId: "chapter-02" },
    });
    expect(noFlag.status).toBe(403);
    expect(errorCode(noFlag.body)).toBe("KEY_INFO_NOT_FOUND");

    // 5) 成功一次后重复 → 409
    const first = await ctx.request("POST", url, {
      token,
      body: { email: "player@example.com", chapterId: "chapter-01" },
    });
    expect(first.status).toBe(200);
    const dup = await ctx.request("POST", url, {
      token,
      body: { email: "player@example.com", chapterId: "chapter-01" },
    });
    expect(dup.status).toBe(409);
    expect(errorCode(dup.body)).toBe("CLUE_ALREADY_SENT");

    expect(ctx.transporter.calls).toBe(1);
    expect(clueMailLogRows(ctx.db)).toHaveLength(1);
  });

  it("发送失败只释放当前章节占位：不删除其他章节记录，重试可成功", async () => {
    const content = createTempContentDir({
      "chapter-01": makeChapter01(),
      "chapter-02": makeChapter02(),
    });
    cleanups.push(content.cleanup);
    const ctx = await createHttpContext(content.dir);
    const { playerId, token } = await createPlayerWithState(
      ctx,
      makeMultiState({
        "chapter-01": { keyInfoFound: true },
        "chapter-02": { filesRescued: true },
      }),
    );
    const url = `/api/players/${playerId}/clue-email`;

    // 第一章发送成功
    const sent1 = await ctx.request("POST", url, {
      token,
      body: { email: "first@example.com", chapterId: "chapter-01" },
    });
    expect(sent1.status).toBe(200);

    // 第二章发送失败（原始错误包含邮箱与凭据，不得外泄）
    ctx.transporter.failures.push(new Error("535 auth failed for retry@example.com pass=fake"));
    const failed = await ctx.request("POST", url, {
      token,
      body: { email: "retry@example.com", chapterId: "chapter-02" },
    });
    expect(failed.status).toBe(502);
    expect(errorCode(failed.body)).toBe("MAIL_SEND_FAILED");
    expect(failed.text).not.toContain("retry@example.com");
    expect(failed.text).not.toContain("535");
    expect(failed.text).not.toContain(FAKE_PASS);

    // 第一章记录未被释放/删除；第二章占位已释放
    let rows = clueMailLogRows(ctx.db);
    expect(rows.map((row) => row.chapter_id)).toEqual(["chapter-01"]);

    // 重试第二章成功
    const retried = await ctx.request("POST", url, {
      token,
      body: { email: "retry@example.com", chapterId: "chapter-02" },
    });
    expect(retried.status).toBe(200);
    rows = clueMailLogRows(ctx.db);
    expect(rows.map((row) => row.chapter_id)).toEqual(["chapter-01", "chapter-02"]);
    expect(ctx.transporter.messages).toHaveLength(2);
  });

  it("并发发送同一章节：只有一个成功，另一个 409；不同章节互不阻塞", async () => {
    const content = createTempContentDir({
      "chapter-01": makeChapter01(),
      "chapter-02": makeChapter02(),
    });
    cleanups.push(content.cleanup);
    const ctx = await createHttpContext(content.dir);
    const { playerId, token } = await createPlayerWithState(
      ctx,
      makeMultiState({
        "chapter-01": { keyInfoFound: true },
        "chapter-02": { filesRescued: true },
      }),
    );
    const url = `/api/players/${playerId}/clue-email`;

    let releaseGate: () => void = () => undefined;
    ctx.transporter.gate = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });

    const p1 = ctx.request("POST", url, {
      token,
      body: { email: "a@example.com", chapterId: "chapter-02" },
    });
    const p2 = ctx.request("POST", url, {
      token,
      body: { email: "b@example.com", chapterId: "chapter-02" },
    });
    while (ctx.transporter.calls < 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    releaseGate();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect([r1.status, r2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    expect(errorCode(r1.status === 409 ? r1.body : r2.body)).toBe("CLUE_ALREADY_SENT");
    expect(ctx.transporter.calls).toBe(1);

    // 另一章节不受影响
    ctx.transporter.gate = null;
    const ch1 = await ctx.request("POST", url, {
      token,
      body: { email: "c@example.com", chapterId: "chapter-01" },
    });
    expect(ch1.status).toBe(200);
    expect(clueMailLogRows(ctx.db).map((row) => row.chapter_id)).toEqual([
      "chapter-01",
      "chapter-02",
    ]);
  });

  it("clueMailValidator 辅助函数：hasChapterFlag / resolveRequiredFlag", () => {
    expect(hasChapterFlag(null, "chapter-02", "handoverMerged")).toBe(false);
    expect(hasChapterFlag(makeMultiState({ "chapter-02": { handoverMerged: true } }), "chapter-02", "handoverMerged")).toBe(true);
    expect(hasChapterFlag(makeMultiState({ "chapter-02": { handoverMerged: true } }), "chapter-01", "handoverMerged")).toBe(false);
    expect(hasChapterFlag(makeMultiState({ "chapter-02": { handoverMerged: 1 } }), "chapter-02", "handoverMerged")).toBe(false);

    expect(resolveRequiredFlag(undefined)).toBe("keyInfoFound");
    expect(resolveRequiredFlag({})).toBe("keyInfoFound");
    expect(resolveRequiredFlag({ requiredFlag: "" })).toBe("keyInfoFound");
    expect(resolveRequiredFlag({ requiredFlag: 123 })).toBe("keyInfoFound");
    expect(resolveRequiredFlag({ requiredFlag: "handoverMerged" })).toBe("handoverMerged");
  });
});

// ---------------------------------------------------------------------------
// 3. 多章节发现 / 排序 / 脱敏
// ---------------------------------------------------------------------------

describe("多章节：GET /api/chapters、GET /api/chapters/:id/content 与脱敏", () => {
  it("按 order 升序加载多章节；脱敏只移除 puzzles[].answer，8.3 新字段原样下发；非法章节被跳过", async () => {
    const chapter01 = makeChapter01();
    chapter01.order = 3; // 故意让目录名顺序与 order 顺序不同
    const chapter02 = makeChapter02();
    chapter02.order = 2;

    const content = createTempContentDir({
      "chapter-01": chapter01,
      "chapter-02": chapter02,
      "chapter-03": "{ not json",
    });
    cleanups.push(content.cleanup);

    const store = loadContentStore(content.dir, silentLogger);
    expect(store.errors).toHaveLength(1);
    expect(store.errors[0]).toContain("chapter-03");
    expect(store.listChapterIds()).toEqual(["chapter-02", "chapter-01"]);

    const ctx = await createHttpContext(content.dir);

    // GET /api/chapters：按 order 升序，只含合法章节
    const list = await ctx.request("GET", "/api/chapters");
    expect(list.status).toBe(200);
    const chapters = asObject(list.body).chapters as Array<Record<string, unknown>>;
    expect(chapters.map((item) => item.id)).toEqual(["chapter-02", "chapter-01"]);
    expect(chapters.map((item) => item.order)).toEqual([2, 3]);
    expect(chapters[0]).toEqual({
      id: "chapter-02",
      title: "第二章：我在楼下（测试）",
      description: "测试用第二章",
      order: 2,
    });

    // GET chapter-02 content：200，脱敏且新字段原样保留
    const res02 = await ctx.request("GET", "/api/chapters/chapter-02/content");
    expect(res02.status).toBe(200);
    const public02 = asObject(res02.body);
    expect(res02.text).not.toContain('"answer"');
    for (const puzzle of public02.puzzles as Array<Record<string, unknown>>) {
      expect(Object.keys(puzzle).sort()).toEqual(["id", "title"]);
    }
    const raw02 = clone(chapter02);
    const expected02 = clone(raw02);
    (expected02.puzzles as Array<Record<string, unknown>>).forEach((puzzle) => delete puzzle.answer);
    expect(public02).toEqual(expected02);

    // 关键新字段均在响应中
    expect(Array.isArray(public02.scenes)).toBe(true);
    expect(public02.whiteCat).toBeDefined();
    expect(public02.glitch).toBeDefined();
    expect(public02.mail).toBeDefined();
    expect(public02.merge).toBeDefined();
    expect(public02.jumpPc).toBeDefined();
    expect(public02.webSearch).toBeDefined();
    expect(public02.passphrase).toBeDefined();
    expect(asObject(public02.clueEmail).requiredFlag).toBe("filesRescued");
    const firstAccount = (public02.accounts as Array<Record<string, unknown>>)[0];
    expect(firstAccount.autoLogin).toBe(true);
    expect(firstAccount.desktop).toBeUndefined();
    const files = public02.files as Array<Record<string, unknown>>;
    expect(files.find((file) => file.id === "值班表.xls")?.showIf).toEqual({ flag: "zipOpened", equals: true });
    expect(files.find((file) => file.id === "值班表.xls")?.worksheet).toBeDefined();
    expect(files.find((file) => file.id === "wk_private.zip")?.archive).toBeDefined();
    expect(files.find((file) => file.id === "¼ÇÒä.txt")?.restore).toBeDefined();
    expect(files.find((file) => file.id === "¼ÇÒä.txt")?.parentId).toBe("recycle-bin");
    expect(files.find((file) => file.id === "cat-exe")?.programId).toBe("white-cat");
    const site = (public02.websites as Array<Record<string, unknown>>)[0];
    expect(site.chapterEnd).toBeDefined();
    const projects = site.projects as Array<Record<string, unknown>>;
    expect(projects[1].visibility).toBe("private");
    expect(projects[1].owner).toBe("wk01");
    expect((projects[1].files as Array<Record<string, unknown>>)[0].downloadable).toBe(true);
    expect((projects[0].issues as Array<Record<string, unknown>>)[0].condition).toBe("flag:mailFormFilled");
    expect((projects[0].issues as Array<Record<string, unknown>>)[0].attachment).toBeDefined();

    // 原始章节未被修改（服务端仍保留 answer）
    const stored = store.getChapter("chapter-02")!;
    expect(stored.puzzles.find((puzzle) => puzzle.id === "pz2-passphrase")?.answer).toEqual({
      type: "ci-exact",
      value: "我在楼下",
    });

    // GET chapter-03（非法）：404 CHAPTER_NOT_FOUND
    const res03 = await ctx.request("GET", "/api/chapters/chapter-03/content");
    expect(res03.status).toBe(404);
    expect(errorCode(res03.body)).toBe("CHAPTER_NOT_FOUND");

    // 第二章谜题校验走通用 validate 接口
    const ok = await ctx.request("POST", "/api/chapters/chapter-02/validate", {
      body: { puzzleId: "pz2-passphrase", input: " 我在楼下 " },
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ success: true });
    const wrong = await ctx.request("POST", "/api/chapters/chapter-02/validate", {
      body: { puzzleId: "pz2-passphrase", input: "我在楼上" },
    });
    expect(wrong.body).toEqual({ success: false });
    const okShadow = await ctx.request("POST", "/api/chapters/chapter-02/validate", {
      body: { puzzleId: "pz2-shadow-account", input: "wk01:matchday99" },
    });
    expect(okShadow.body).toEqual({ success: true });
  });
});

// ---------------------------------------------------------------------------
// 4. contentService 新字段校验
// ---------------------------------------------------------------------------

describe("validateChapterContent：8.3 新字段接受与第二章基本结构校验", () => {
  it("完整第二章夹具（含全部 8.3 新字段与未知字段 chat）通过校验", () => {
    const chapter = makeChapter02();
    chapter.chat = { mode: "future", anything: [1, 2, 3] };
    const result = validateChapterContent(chapter, "chapter-02");
    expect(result.errors).toEqual([]);
    expect(result.chapter).not.toBeNull();
  });

  it("未知字段不会被拒绝（顶层/账户/文件/项目内部均可携带额外字段）", () => {
    const chapter = makeChapter02();
    chapter.futureTopLevel = { a: 1 };
    const accounts = chapter.accounts as Array<Record<string, unknown>>;
    accounts[0].futureAccountField = "ok";
    const files = chapter.files as Array<Record<string, unknown>>;
    files[0].futureFileField = { nested: true };
    const result = validateChapterContent(chapter, "chapter-02");
    expect(result.errors).toEqual([]);
  });

  it("scenes 内置特殊图标全部允许；引用不存在的图标/文件报错", () => {
    expect([...BUILTIN_SCENE_ICONS].sort()).toEqual(
      ["browser-2026", "floppy-a", "jump-pc", "jump-pc-reenter", "mail", "recycle-bin"].sort(),
    );

    const withBuiltins = makeChapter02();
    const scenes = withBuiltins.scenes as Array<Record<string, unknown>>;
    scenes[0].icons = [
      "recycle-bin",
      "browser-2026",
      "jump-pc",
      "jump-pc-reenter",
      "mail",
      "floppy-a",
      "cat-exe",
    ];
    expect(validateChapterContent(withBuiltins, "chapter-02").errors).toEqual([]);

    const broken = makeChapter02();
    const brokenScenes = broken.scenes as Array<Record<string, unknown>>;
    (brokenScenes[0].icons as string[]).push("不存在的图标");
    const result = validateChapterContent(broken, "chapter-02");
    expect(result.chapter).toBeNull();
    expect(result.errors.some((e) => e.includes("scenes[0].icons") && e.includes("不存在的图标"))).toBe(true);
  });

  it("files[].scene 必须属于 scenes id（缺省允许）；files[].parentId 允许 null / recycle-bin / 已存在文件夹", () => {
    // 缺省 scene 合法
    const withoutScene = makeChapter02();
    (withoutScene.files as Array<Record<string, unknown>>).forEach((file) => delete file.scene);
    expect(validateChapterContent(withoutScene, "chapter-02").errors).toEqual([]);

    // 非法 scene
    const badScene = makeChapter02();
    (badScene.files as Array<Record<string, unknown>>)[0].scene = "mars";
    const sceneResult = validateChapterContent(badScene, "chapter-02");
    expect(sceneResult.chapter).toBeNull();
    expect(sceneResult.errors.some((e) => e.includes("scene") && e.includes("mars"))).toBe(true);

    // 非法 parentId
    const badParent = makeChapter02();
    (badParent.files as Array<Record<string, unknown>>)[0].parentId = "no-such-folder";
    const parentResult = validateChapterContent(badParent, "chapter-02");
    expect(parentResult.chapter).toBeNull();
    expect(parentResult.errors.some((e) => e.includes("parentId") && e.includes("no-such-folder"))).toBe(true);

    // 回收站父级允许
    const recycle = makeChapter02();
    const recycleFile = (recycle.files as Array<Record<string, unknown>>).find((file) => file.id === "¼ÇÒä.txt");
    expect(recycleFile?.parentId).toBe("recycle-bin");
    expect(validateChapterContent(recycle, "chapter-02").errors).toEqual([]);
  });

  it("webSearch.pages id 唯一；gate.unlockPageId 必须存在", () => {
    const dup = makeChapter02();
    const pages = (dup.webSearch as Record<string, unknown>).pages as Array<Record<string, unknown>>;
    pages[1].id = pages[0].id;
    const dupResult = validateChapterContent(dup, "chapter-02");
    expect(dupResult.chapter).toBeNull();
    expect(dupResult.errors.some((e) => e.includes("webSearch.pages") && e.includes("重复 id"))).toBe(true);

    const badGate = makeChapter02();
    ((badGate.webSearch as Record<string, unknown>).gate as Record<string, unknown>).unlockPageId =
      "no-such-page";
    const gateResult = validateChapterContent(badGate, "chapter-02");
    expect(gateResult.chapter).toBeNull();
    expect(gateResult.errors.some((e) => e.includes("unlockPageId"))).toBe(true);
  });

  it("第二章必填 scenes；id/目录名一致、puzzles id 唯一与 answer 合法", () => {
    const noScenes = makeChapter02();
    delete noScenes.scenes;
    const scenesResult = validateChapterContent(noScenes, "chapter-02");
    expect(scenesResult.chapter).toBeNull();
    expect(scenesResult.errors.some((e) => e.includes("scenes"))).toBe(true);

    // 第一章（无 scenes）仍合法
    expect(validateChapterContent(makeChapter01(), "chapter-01").errors).toEqual([]);

    const wrongId = makeChapter02();
    const idResult = validateChapterContent(wrongId, "chapter-99");
    expect(idResult.chapter).toBeNull();
    expect(idResult.errors.some((e) => e.includes("id"))).toBe(true);

    const dupPuzzle = makeChapter02();
    const puzzles = dupPuzzle.puzzles as Array<Record<string, unknown>>;
    puzzles[1].id = puzzles[0].id;
    const dupPuzzleResult = validateChapterContent(dupPuzzle, "chapter-02");
    expect(dupPuzzleResult.chapter).toBeNull();
    expect(dupPuzzleResult.errors.some((e) => e.includes("重复 id"))).toBe(true);

    const badAnswer = makeChapter02();
    (badAnswer.puzzles as Array<Record<string, unknown>>)[0].answer = { type: "magic", value: "x" };
    const badAnswerResult = validateChapterContent(badAnswer, "chapter-02");
    expect(badAnswerResult.chapter).toBeNull();
    expect(badAnswerResult.errors.some((e) => e.includes("answer"))).toBe(true);
  });

  it("可选扩展字段的类型校验（autoLogin / clueEmail.requiredFlag / visibility / showIf / archive / restore / whiteCat / glitch / merge / passphrase）", () => {
    const cases: Array<{ name: string; mutate: (chapter: Record<string, unknown>) => void; expectText: string }> = [
      {
        name: "autoLogin 非布尔",
        mutate: (c) => {
          (c.accounts as Array<Record<string, unknown>>)[0].autoLogin = "yes";
        },
        expectText: "autoLogin",
      },
      {
        name: "clueEmail.requiredFlag 空",
        mutate: (c) => {
          (c.clueEmail as Record<string, unknown>).requiredFlag = "   ";
        },
        expectText: "clueEmail.requiredFlag",
      },
      {
        name: "项目 visibility 非法",
        mutate: (c) => {
          const projects = (c.websites as Array<Record<string, unknown>>)[0].projects as Array<
            Record<string, unknown>
          >;
          projects[0].visibility = "secret";
        },
        expectText: "visibility",
      },
      {
        name: "项目文件 downloadable 非布尔",
        mutate: (c) => {
          const projects = (c.websites as Array<Record<string, unknown>>)[0].projects as Array<
            Record<string, unknown>
          >;
          (projects[1].files as Array<Record<string, unknown>>)[0].downloadable = "true";
        },
        expectText: "downloadable",
      },
      {
        name: "issue condition 非字符串",
        mutate: (c) => {
          const projects = (c.websites as Array<Record<string, unknown>>)[0].projects as Array<
            Record<string, unknown>
          >;
          (projects[0].issues as Array<Record<string, unknown>>)[0].condition = 1;
        },
        expectText: "condition",
      },
      {
        name: "issue attachment 缺少 flag",
        mutate: (c) => {
          const projects = (c.websites as Array<Record<string, unknown>>)[0].projects as Array<
            Record<string, unknown>
          >;
          ((projects[0].issues as Array<Record<string, unknown>>)[0].attachment as Record<string, unknown>).flag = "";
        },
        expectText: "attachment.flag",
      },
      {
        name: "showIf.flag 缺失",
        mutate: (c) => {
          (c.files as Array<Record<string, unknown>>)[0].showIf = { flag: "" };
        },
        expectText: "showIf.flag",
      },
      {
        name: "archive.puzzleId 不存在",
        mutate: (c) => {
          const archiveFile = (c.files as Array<Record<string, unknown>>).find((file) => file.id === "wk_private.zip");
          (archiveFile?.archive as Record<string, unknown>).puzzleId = "pz-missing";
        },
        expectText: "archive.puzzleId",
      },
      {
        name: "worksheet.puzzleId 不存在",
        mutate: (c) => {
          const worksheetFile = (c.files as Array<Record<string, unknown>>).find((file) => file.id === "值班表.xls");
          (worksheetFile?.worksheet as Record<string, unknown>).puzzleId = "pz-missing";
        },
        expectText: "worksheet.puzzleId",
      },
      {
        name: "restore.puzzleId 不存在",
        mutate: (c) => {
          const restoreFile = (c.files as Array<Record<string, unknown>>).find((file) => file.id === "¼ÇÒä.txt");
          (restoreFile?.restore as Record<string, unknown>).puzzleId = "pz-missing";
        },
        expectText: "restore.puzzleId",
      },
      {
        name: "whiteCat.fileId 不存在",
        mutate: (c) => {
          (c.whiteCat as Record<string, unknown>).fileId = "no-cat";
        },
        expectText: "whiteCat.fileId",
      },
      {
        name: "glitch.toScene 不存在",
        mutate: (c) => {
          (c.glitch as Record<string, unknown>).toScene = "nowhere";
        },
        expectText: "glitch.toScene",
      },
      {
        name: "merge.fileIds 引用不存在",
        mutate: (c) => {
          (c.merge as Record<string, unknown>).fileIds = ["handover.part1", "handover.part3"];
        },
        expectText: "merge.fileIds",
      },
      {
        name: "jumpPc.returnProgram.toScene 不存在",
        mutate: (c) => {
          ((c.jumpPc as Record<string, unknown>).returnProgram as Record<string, unknown>).toScene = "nowhere";
        },
        expectText: "returnProgram.toScene",
      },
      {
        name: "passphrase.puzzleId 不存在",
        mutate: (c) => {
          (c.passphrase as Record<string, unknown>).puzzleId = "pz-missing";
        },
        expectText: "passphrase.puzzleId",
      },
      {
        name: "passphrase.scene 不存在",
        mutate: (c) => {
          (c.passphrase as Record<string, unknown>).scene = "nowhere";
        },
        expectText: "passphrase.scene",
      },
      {
        name: "mail.mode 非法",
        mutate: (c) => {
          (c.mail as Record<string, unknown>).mode = "login";
        },
        expectText: "mail.mode",
      },
      {
        name: "website chapterEnd.flag 缺失",
        mutate: (c) => {
          const site = (c.websites as Array<Record<string, unknown>>)[0];
          (site.chapterEnd as Record<string, unknown>).flag = "";
        },
        expectText: "chapterEnd.flag",
      },
      {
        name: "type 非法",
        mutate: (c) => {
          (c.files as Array<Record<string, unknown>>)[0].type = "symlink";
        },
        expectText: "type 非法",
      },
    ];

    for (const testCase of cases) {
      const chapter = makeChapter02();
      testCase.mutate(chapter);
      const result = validateChapterContent(chapter, "chapter-02");
      expect(result.chapter, testCase.name).toBeNull();
      expect(
        result.errors.some((error) => error.includes(testCase.expectText)),
        `${testCase.name}: ${result.errors.join("；")}`,
      ).toBe(true);
    }
  });

  it("非法章节被 loadContentStore 跳过并记录错误，不影响其他章节提供", async () => {
    const chapter01 = makeChapter01();
    const chapter02 = makeChapter02();
    chapter02.order = 2;
    // 破坏 chapter-02：webSearch.pages 重复 id
    const pages = (chapter02.webSearch as Record<string, unknown>).pages as Array<Record<string, unknown>>;
    pages[1].id = pages[0].id;

    const content = createTempContentDir({
      "chapter-01": chapter01,
      "chapter-02": chapter02,
    });
    cleanups.push(content.cleanup);

    const store = loadContentStore(content.dir, silentLogger);
    expect(store.errors).toHaveLength(1);
    expect(store.errors[0]).toContain("chapter-02");
    expect(store.errors[0]).toContain("重复 id");
    expect(store.listChapterIds()).toEqual(["chapter-01"]);
    expect(store.getPublicContent("chapter-02")).toBeUndefined();

    const ctx = await createHttpContext(content.dir);
    const list = await ctx.request("GET", "/api/chapters");
    expect(list.status).toBe(200);
    const chapters = asObject(list.body).chapters as Array<Record<string, unknown>>;
    expect(chapters.map((item) => item.id)).toEqual(["chapter-01"]);
    const res02 = await ctx.request("GET", "/api/chapters/chapter-02/content");
    expect(res02.status).toBe(404);
    expect(errorCode(res02.body)).toBe("CHAPTER_NOT_FOUND");
    const res01 = await ctx.request("GET", "/api/chapters/chapter-01/content");
    expect(res01.status).toBe(200);
  });
});
