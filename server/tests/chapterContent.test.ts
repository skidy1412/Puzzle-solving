import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  loadContentStore,
  resolveContentDir,
  validateChapterContent,
} from "../src/services/contentService.js";
import { sanitizeChapter } from "../src/services/sanitizeService.js";
import { validateAnswer } from "../src/services/validateService.js";
import type { Chapter } from "../src/types.js";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = path.resolve(TEST_DIR, "../../content");
const silentLogger = { warn: () => undefined, error: () => undefined };

describe("第一章真实内容加载", () => {
  const store = loadContentStore(CONTENT_DIR, silentLogger);

  it("无校验错误且加载 chapter-01 与 chapter-02（chapter-03 落盘后随之加载）", () => {
    expect(store.errors).toEqual([]);
    const ids = store.chapters.map((chapter) => chapter.id);
    expect(ids.slice(0, 2)).toEqual(["chapter-01", "chapter-02"]);
    if (ids.length > 2) {
      expect(ids).toEqual(["chapter-01", "chapter-02", "chapter-03"]);
    }
    const chapter = store.getChapter("chapter-01");
    expect(chapter).toBeDefined();
    expect(chapter?.schemaVersion).toBe(1);
    expect(chapter?.title).toBe("尘封的程序员旧电脑");
    expect(chapter?.order).toBe(1);
    expect(chapter?.description.length).toBeGreaterThan(0);
    const chapter02 = store.getChapter("chapter-02");
    expect(chapter02).toBeDefined();
    expect(chapter02?.schemaVersion).toBe(1);
    expect(chapter02?.title).toBe("第二章：我在楼下");
    expect(chapter02?.order).toBe(2);
  });

  it("章节列表按 order 升序返回摘要", () => {
    const list = store.getChapterList();
    expect(list.slice(0, 2)).toEqual([
      {
        id: "chapter-01",
        title: "尘封的程序员旧电脑",
        description: store.getChapter("chapter-01")?.description,
        order: 1,
      },
      {
        id: "chapter-02",
        title: "第二章：我在楼下",
        description: store.getChapter("chapter-02")?.description,
        order: 2,
      },
    ]);
    expect(list).toHaveLength(store.chapters.length);
    expect(list.map((c) => c.order)).toEqual([...list.map((c) => c.order)].sort((a, b) => a - b));
    const chapter03 = store.getChapter("chapter-03");
    if (chapter03) {
      expect(list[2]).toEqual({
        id: "chapter-03",
        title: chapter03.title,
        description: chapter03.description,
        order: 3,
      });
    }
  });

  it("boot.lines 包含 Machine ID: dev-lin-0713 与看门狗提示", () => {
    const boot = store.getChapter("chapter-01")!.boot;
    const texts = boot.lines.map((line) => line.text);
    expect(texts).toContain("Machine ID: dev-lin-0713");
    expect(texts.some((t) => t.includes("BIOS v4.51"))).toBe(true);
    expect(texts.some((t) => t.includes("do not erase project notes"))).toBe(true);
    for (const line of boot.lines) {
      expect(typeof line.delayMs).toBe("number");
    }
  });

  it("账户配置：guest 免密、owner 需密码，桌面图标均引用本账户根文件", () => {
    const chapter = store.getChapter("chapter-01")!;
    const guest = chapter.accounts.find((a) => a.id === "guest")!;
    const owner = chapter.accounts.find((a) => a.id === "owner")!;
    expect(guest).toMatchObject({
      displayName: "访客",
      avatar: "guest",
      isGuest: true,
      loginPuzzleId: null,
      desktop: { wallpaper: "classic-blue" },
    });
    expect(owner).toMatchObject({
      displayName: "林工",
      avatar: "owner",
      isGuest: false,
      loginPuzzleId: "pz-owner-password",
      desktop: { wallpaper: "classic-teal" },
    });
    expect(guest.desktop.icons).toEqual(["备忘录.txt", "合影.png", "加密备忘录.txt"]);
    // T-431：原有 11 个图标顺序不变，末尾追加 2 个生活/文档文件夹入口
    expect(owner.desktop.icons).toEqual([
      "邮箱配置笔记.txt",
      "工作日记.txt",
      "项目笔记",
      "草稿_未发送邮件.txt",
      "旧截图.png",
      "mysql_hint.png",
      "banner.txt",
      "广告单页.txt",
      "项目周报_1017.txt",
      "便签_生活.txt",
      "会议纪要_1016.txt",
      "我的文档",
      "生活琐事",
    ]);

    for (const account of chapter.accounts) {
      for (const iconId of account.desktop.icons) {
        const file = chapter.files.find((f) => f.id === iconId);
        expect(file, `图标 ${iconId} 应存在`).toBeDefined();
        expect(file?.accountId).toBe(account.id);
        expect(file?.parentId).toBeNull();
      }
    }
  });

  it("访客文件：备忘录、合影、加密备忘录完整", () => {
    const chapter = store.getChapter("chapter-01")!;
    const files = new Map(chapter.files.map((f) => [f.id, f]));

    const memo = files.get("备忘录.txt")!;
    expect(memo.accountId).toBe("guest");
    expect(memo.type).toBe("text");
    expect(memo.content).toContain("生日和自己写的第一行代码");
    expect(memo.content).toContain("终端");
    expect(memo.content).toContain("MySQL");
    expect(memo.content).toContain("权限最高");
    expect(memo.content).not.toContain("root:admin");

    const photo = files.get("合影.png")!;
    expect(photo.accountId).toBe("guest");
    expect(photo.type).toBe("image");
    expect(photo.src).toBe("/content-assets/chapter-01/group_photo.png");
    expect(photo.meta?.description).toBe("2001年大学机房，第一次写出hello-world，很难忘的一天");

    const locked = files.get("加密备忘录.txt")!;
    expect(locked.accountId).toBe("guest");
    expect(locked.type).toBe("text");
    expect(locked.lock).toEqual({
      puzzleId: "pz-encrypted-memo",
      prompt: "请输入密码",
      hint: "又和周工看比赛了啊",
    });
    expect(locked.content).toContain("加密备忘录");
    expect(locked.content).toContain("数据不是只在公司内部流动，有几条线路的出口在境外");
    expect(locked.content).toContain("这不是意外。");
    expect(locked.content).not.toContain("0215");
  });

  it("owner 文件：笔记/日记/todo/草稿/图片/banner/广告单页完整", () => {
    const chapter = store.getChapter("chapter-01")!;
    const files = new Map(chapter.files.map((f) => [f.id, f]));

    const mailNote = files.get("邮箱配置笔记.txt")!;
    expect(mailNote.accountId).toBe("owner");
    expect(mailNote.content).toContain("lin_gong@dev-local.internal");
    // v1.1：补充两个地址的区别（自己的账号 vs 公司统一发的别名，自己从不用）
    expect(mailNote.content).toContain("lin@hy-local.internal");
    expect(mailNote.content).toContain("别名");
    expect(mailNote.content).toContain("我从来不用");
    expect(mailNote.content).not.toContain("sys_2003lin");
    expect(mailNote.content).not.toMatch(/密码[：:]\s*\S*2003/);
    expect(mailNote.content).not.toMatch(/伪造|不是他写的/);

    const diary = files.get("工作日记.txt")!;
    expect(diary.content).toContain("2003-10-20");
    expect(diary.content).toContain("需求含糊不清");

    const folder = files.get("项目笔记")!;
    expect(folder.type).toBe("folder");
    expect(folder.accountId).toBe("owner");
    expect(folder.parentId).toBeNull();

    const todo = files.get("todo.txt")!;
    expect(todo.parentId).toBe("项目笔记");
    expect(todo.accountId).toBe("owner");
    expect(todo.content).toContain("那个被删掉的 sys 模块…先留着，别提交");
    expect(todo.content).toContain("- 周工又问 sys 日志去哪了，装傻");
    expect(todo.content.split("\n").at(-1)).toBe("- commit msg: wklv lv qrw dq dfflghqw");
    expect(todo.content).not.toContain("调试日志");

    const draft = files.get("草稿_未发送邮件.txt")!;
    expect(draft.accountId).toBe("owner");
    expect(draft.content).toContain("主题：有些事情我觉得不对劲");
    expect(draft.meta?.modifiedAt).toBeDefined();

    const shot = files.get("旧截图.png")!;
    expect(shot.type).toBe("image");
    expect(shot.src).toBe("/content-assets/chapter-01/debug_screenshot.png");
    expect(shot.meta?.description).toBe("早期项目调试界面，部分字段被涂抹遮挡");
    expect(shot.meta?.modifiedAt).toBe("2003-02-15 23:12");

    const hintImg = files.get("mysql_hint.png")!;
    expect(hintImg.type).toBe("image");
    expect(hintImg.src).toBe("/content-assets/chapter-01/mysql_hint.png");
    expect(hintImg.meta?.description).toBe("旧照片，背面好像有字");
    expect(JSON.stringify(hintImg)).not.toContain("admin");

    expect(files.has("彩蛋_ascii.txt")).toBe(false);
    const ascii = files.get("banner.txt")!;
    expect(ascii.accountId).toBe("owner");
    expect(ascii.parentId).toBeNull();
    expect(ascii.type).toBe("text");
    expect(ascii.name).toBe("banner.txt");
    expect(ascii.meta?.modifiedAt).toBe("2003-10-20 23:20");
    expect(ascii.content).toContain("###  #   #  ###");
    expect(ascii.content).toContain("0b11111111 = ?");
    expect(ascii.content).not.toContain("十进制");
    expect(ascii.content).not.toContain("彩蛋");

    const ad = files.get("广告单页.txt")!;
    const bodyLines = ad.content
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .slice(1); // 去掉标题行「宏远科技 2003 年内部推荐计划」
    expect(bodyLines).toEqual([
      "小编悄悄话：本次活动仅限本机用户参与，名额有限，先到先得。",
      "心动不如行动，欢迎加入宏远科技核心项目组，一起做点大事！",
      "项目助理 / 运维工程师热招中，待遇从优，需熟悉日志系统。",
      "目标只有一个：参与公司核心内部项目，严格保密，谢绝外传。",
      "组织推荐成功有奖，详情请联系周工报名。",
    ]);
    expect(bodyLines).toHaveLength(5);
    expect(bodyLines.map((line) => line[0]).join("")).toBe("小心项目组");
    expect(ad.content).toContain("宏远科技");
    expect(ad.content).toContain("周工");
    expect(ad.content).not.toContain("藏头");
    expect(ad.content).not.toContain("高亮");
  });

  it("剧情丰富新增文件：项目周报_1017.txt 与 便签_生活.txt 内容与设计 6.10/6.11 一致", () => {
    const chapter = store.getChapter("chapter-01")!;
    const files = new Map(chapter.files.map((f) => [f.id, f]));

    const weekly = files.get("项目周报_1017.txt")!;
    expect(weekly.accountId).toBe("owner");
    expect(weekly.parentId).toBeNull();
    expect(weekly.type).toBe("text");
    expect(weekly.name).toBe("项目周报_1017.txt");
    expect(weekly.content).toBe(
      [
        "宏远科技 · 内部项目周报",
        "项目：清道夫（内部代号 sys-audit）",
        "日期：2003-10-17",
        "负责人：赵组长（赵明）",
        "组员：林工、周工、小陈",
        "",
        "本周进展：",
        "1. sys 日志归档模块完成下线，历史数据已迁移至归档库。",
        "2. 按合规要求清理 2003-09 之前的操作日志，审计组已抽查通过。",
        "3. 小陈负责的导出权限已收回，相关账号停用。",
        "",
        "下周计划：",
        "- 配合公司内审，补充保密协议签署。",
        "- 统一回收本地代码副本，仓库权限另行调整。",
        "",
        "风险与备注：",
        "- 部分旧日志存在缺失，待确认原因。",
        "",
        "日常与其他：",
        "- 10-15 磁盘告警一次，已到场处理，处理记录在运维台账。",
        "- 10-16 周会纪要已发项目组邮箱，周工 10:05 到会。",
        "- 上月加班餐补与打车票请于本月底前交行政部，事由统一写“内部支持”。",
        "- 三楼饮水机滤芯更换，已报修。",
        "",
        "本周工时（大概）：",
        "林工 46h / 周工 41h / 小陈 44h / 赵组长 39h",
        "",
        "填报：林工（代）",
      ].join("\n"),
    );
    // T-431：润色后关键事实保持不变
    for (const phrase of [
      "小陈负责的导出权限已收回，相关账号停用。",
      "按合规要求清理 2003-09 之前的操作日志，审计组已抽查通过。",
      "部分旧日志存在缺失，待确认原因。",
    ]) {
      expect(weekly.content).toContain(phrase);
    }
    expect(weekly.content).not.toContain("0203");
    expect(weekly.content).not.toContain("卡号");

    const note = files.get("便签_生活.txt")!;
    expect(note.accountId).toBe("owner");
    expect(note.parentId).toBeNull();
    expect(note.type).toBe("text");
    expect(note.name).toBe("便签_生活.txt");
    expect(note.content).toBe(
      [
        "10-25 交房租",
        "周末和老周看球（他说这次他请）",
        "妈让周末回家吃饭",
        "记得把冰箱里的牛奶喝掉",
        "生日快到了，老周说请我吃烧烤",
        "水电费单子放桌上了，20 号前交",
        "老孙借的 20 块记得要回来",
        "降温了，把厚被子拿出来晒晒",
      ].join("\n"),
    );

    for (const file of [weekly, note]) {
      expect(JSON.stringify(file)).not.toMatch(/0215|sys_2003lin|matchday99|贝克街221b|stop/i);
    }
  });

  it("设计 6.12 伏笔内容：会议纪要_1016.txt、工作日记 9-26 与 todo 周工伏笔", () => {
    const chapter = store.getChapter("chapter-01")!;
    const files = new Map(chapter.files.map((f) => [f.id, f]));
    const owner = chapter.accounts.find((a) => a.id === "owner")!;

    const minutes = files.get("会议纪要_1016.txt")!;
    expect(minutes).toMatchObject({
      id: "会议纪要_1016.txt",
      name: "会议纪要_1016.txt",
      accountId: "owner",
      parentId: null,
      type: "text",
    });
    expect(owner.desktop.icons).toContain("会议纪要_1016.txt");
    expect(owner.desktop.icons).toHaveLength(13);
    expect(minutes.content).toBe(
      [
        "宏远科技 · 清道夫项目组 第 14 次周会纪要",
        "日期：2003-10-16 09:30",
        "地点：三层小会议室",
        "主持：赵明",
        "参会：赵明、林工、小陈、（周工迟到）",
        "",
        "一、审计进度",
        "1. 按合规要求，2003-09 之前的操作日志于本周内完成清理。",
        "2. 归档库权限收归项目组统一管理。",
        "",
        "二、仓库调整",
        "1. sys 模块下线，代码不再对外提供。",
        "2. 各成员本地副本于下周前统一回收。",
        "",
        "三、其他",
        "1. 保密协议签署情况由行政部跟进。",
        "2. 会上一人建议“保留一份完整日志便于追查”，未采纳。",
        "",
        "四、日常事务",
        "1. 小陈提出导出岗月末盘点人手不够，赵明表示“先放一放，审计完了再说”。",
        "2. 行政提醒：10-25 秋季团建报名，10-27 起年度体检，具体见邮件。",
        "3. 三楼茶水间咖啡机报修，维修期间去二楼接水。",
        "",
        "五、下阶段安排",
        "1. 审计组预计下周一进驻，工位上的纸质材料请收进抽屉，桌面保持整洁。",
        "2. 周报由林工汇总，周五下班前发赵组长。",
        "3. 散会前赵明再次提醒：对外口径统一，“不清楚、不掌握、不评论”。",
        "",
        "备注：周工 10:05 到会，称在楼下等人。",
      ].join("\n"),
    );
    for (const phrase of ["周会纪要", "周工迟到", "未采纳", "周工 10:05 到会"]) {
      expect(minutes.content).toContain(phrase);
    }
    expect(minutes.content).not.toMatch(/卧底|国安|调查/);
    expect(JSON.stringify(minutes)).not.toMatch(/0215|sys_2003lin|matchday99|贝克街221b|stop|root:admin|0713hello|hy_admin|oldtrafford/i);

    const diary = files.get("工作日记.txt")!;
    expect(diary.content).toBe(
      [
        "2003-07-13",
        "生日。本来想请半天假，结果线上出了个 bug，加班到九点。",
        "老周下班前放了个小蛋糕在我桌上，说是路过买的。这人平时话不多，倒挺有心。",
        "妈打电话来，让我别老吃泡面。",
        "",
        "2003-08-30",
        "周六来公司修构建脚本，整层楼就我一个人和保洁阿姨。",
        "空调关了，热得半死。修完顺手把 login 页在 IE6 下错位的问题也改了。",
        "",
        "2003-09-20",
        "周工帮我看了一段归档的代码，问得特别细：日志为什么只留 90 天，过期的是删掉还是挪走。",
        "我说都是上面定的，我只管按配置跑。她点点头就没再问了。",
        "这人问问题总像在做审计。",
        "",
        "2003-09-26",
        "今天那个顾问问我，为什么 9 月 11 日那天的日志只有 7 天。",
        "我说是规定。",
        "她说：规定是谁定的。",
        "我没答。",
        "",
        "2003-10-15",
        "归档目录改到 /vault/2003q4，旧的先留着没删。",
        "赵组长说这是上面的安排，别多问。",
        "总感觉最近有人在盯着我们组的机器看，希望是我想多了。",
        "",
        "2003-10-19",
        "昨晚把备份打包发出去，被退回来了。安全策略拦的。",
        "原来出口一直是关着的。那他们平时是怎么把东西送出去的？",
        "",
        "2003-10-20",
        "最近接手的这个内部项目有点奇怪。",
        "需求含糊不清，很多文档被要求删除。",
        "我把一些草稿留在本地硬盘，不敢直接提交服务器。",
        "如果哪天我不在，希望有人能发现这些记录。",
      ].join("\n"),
    );
    expect(diary.content).toContain("2003-09-26");
    expect(diary.content).toContain("今天那个顾问问我，为什么 9 月 11 日那天的日志只有 7 天。");
    expect(diary.content).toContain("她说：规定是谁定的。");
    expect(diary.content).toContain("我没答。");
    expect(diary.content).toContain("2003-10-20");
    expect(diary.content).toContain("我把一些草稿留在本地硬盘，不敢直接提交服务器。\n如果哪天我不在，希望有人能发现这些记录。");
    expect(diary.content.indexOf("2003-09-26")).toBeLessThan(diary.content.indexOf("2003-10-20"));

    const todo = files.get("todo.txt")!;
    expect(todo.content).toContain("- 周工又问 sys 日志去哪了，装傻");
    expect(todo.content).not.toMatch(/调试日志|密码/);
  });

  it("10 个谜题与设计文档一致，答案校验全部通过", () => {
    const chapter = store.getChapter("chapter-01")!;
    expect(chapter.puzzles.map((p) => p.id)).toEqual([
      "pz-owner-password",
      "pz-encrypted-memo",
      "pz-mysql-login",
      "pz-mail-login",
      "pz-mail-send",
      "pz-site-admin-login",
      "pz-site-zhou-login",
      "pz-zhou-mail-login",
      "pz-ddos-stop",
      "pz-commit-forge",
    ]);
    for (const puzzle of chapter.puzzles) {
      expect(puzzle.title?.length ?? 0).toBeGreaterThan(0);
    }
    expect(chapter.puzzles[0].answer).toEqual({
      type: "oneOf",
      values: ["0713hello-world", "0713hello world"],
      ignoreCase: true,
    });
    expect(chapter.puzzles[1].answer).toEqual({ type: "exact", value: "0215" });
    expect(chapter.puzzles[2].answer).toEqual({ type: "ci-exact", value: "root:admin" });
    expect(chapter.puzzles[3].answer).toEqual({ type: "ci-exact", value: "sys_2003lin" });
    expect(chapter.puzzles[4].answer).toEqual({ type: "ci-exact", value: "贝克街221B" });
    expect(chapter.puzzles[5].answer).toEqual({ type: "ci-exact", value: "admin:hy_admin" });
    expect(chapter.puzzles[6].answer).toEqual({ type: "ci-exact", value: "zhouyi:oldtrafford" });
    expect(chapter.puzzles[7].answer).toEqual({ type: "ci-exact", value: "matchday99" });
    expect(chapter.puzzles[8]).toEqual({
      id: "pz-ddos-stop",
      title: "全屏 DDoS 攻击停止密码（摩斯密码）",
      answer: { type: "ci-exact", value: "STOP" },
    });
    expect(chapter.puzzles[9]).toEqual({
      id: "pz-commit-forge",
      title: "哪一条提交不是他写的",
      answer: { type: "oneOf", values: ["a41f2c8"], ignoreCase: true },
    });

    const byId = new Map(chapter.puzzles.map((p) => [p.id, p.answer]));
    const cases: Array<[string, string, boolean]> = [
      ["pz-owner-password", "0713hello-world", true],
      ["pz-owner-password", "0713hello world", true],
      ["pz-owner-password", " 0713HELLO-WORLD ", true],
      ["pz-owner-password", "0713hello_world", false],
      ["pz-encrypted-memo", "0215", true],
      ["pz-encrypted-memo", " 0215 ", true],
      ["pz-encrypted-memo", "215", false],
      ["pz-mysql-login", "root:admin", true],
      ["pz-mysql-login", "ROOT:ADMIN", true],
      ["pz-mysql-login", "root", false],
      ["pz-mail-login", "sys_2003lin", true],
      ["pz-mail-login", "SYS_2003LIN", true],
      ["pz-mail-login", "sys2003lin", false],
      ["pz-mail-send", "贝克街221B", true],
      ["pz-mail-send", "贝克街221b", true],
      ["pz-mail-send", "贝克街221", false],
      ["pz-site-admin-login", "admin:hy_admin", true],
      ["pz-site-admin-login", "ADMIN:HY_ADMIN", true],
      ["pz-site-admin-login", "admin:admin", false],
      ["pz-site-zhou-login", "zhouyi:oldtrafford", true],
      ["pz-site-zhou-login", "ZhouYi:OldTrafford", true],
      ["pz-site-zhou-login", "zhouyi:zhouyi", false],
      ["pz-zhou-mail-login", "matchday99", true],
      ["pz-zhou-mail-login", "MATCHDAY99", true],
      ["pz-zhou-mail-login", "matchday", false],
      ["pz-ddos-stop", "STOP", true],
      ["pz-ddos-stop", "stop", true],
      ["pz-ddos-stop", "Stop", true],
      ["pz-ddos-stop", "  stop  ", true],
      ["pz-ddos-stop", "STPO", false],
      ["pz-ddos-stop", "START", false],
      ["pz-ddos-stop", "... - --- .--.", false],
      ["pz-ddos-stop", "", false],
      ["pz-commit-forge", "a41f2c8", true],
      ["pz-commit-forge", "A41F2C8", true],
      ["pz-commit-forge", "  a41f2c8  ", true],
      ["pz-commit-forge", "7d0b3e1", false],
      ["pz-commit-forge", "3e88aa0", false],
      ["pz-commit-forge", "a41f2c", false],
      ["pz-commit-forge", "", false],
    ];
    for (const [puzzleId, input, expected] of cases) {
      expect(validateAnswer(byId.get(puzzleId)!, input), `${puzzleId} <- ${input}`).toBe(expected);
    }
  });

  it("数据库 project_db 含 site_users（3 行）与 system_notes（3 行）", () => {
    const chapter = store.getChapter("chapter-01")!;
    const db = chapter.database!;
    expect(db.name).toBe("project_db");
    expect(db.databases).toEqual(["information_schema", "mysql", "project_db"]);
    const users = db.tables.find((t) => t.name === "site_users")!;
    expect(users.columns.map((c) => c.name)).toEqual(["id", "role", "username", "password", "note"]);
    expect(users.rows).toEqual([
      { id: 1, role: "admin", username: "admin", password: "hy_admin", note: "网站管理员账号" },
      { id: 2, role: "zhouyi", username: "zhouyi", password: "oldtrafford", note: "周工（zhouyi）的账号" },
      { id: 3, role: "user", username: "guest01", password: "guest01", note: "普通用户账号" },
    ]);
    const notes = db.tables.find((t) => t.name === "system_notes")!;
    expect(notes.rows).toHaveLength(3);
    expect(notes.rows[0]).toEqual({
      id: 1,
      key: "removed_module",
      value: "sys — 日志归档模块，2003-10 从仓库移除",
    });
    expect(notes.rows[1].key).toBe("alert");
    expect(notes.rows[2].value).toBe("日志清理工作由项目组长直接负责");
  });

  it("邮件数据：共 26 封（原有 5 封 + 剧情丰富 12 封 + T-431 生活化 9 封），关键邮件 id 与内容完整", () => {
    const chapter = store.getChapter("chapter-01")!;
    const emails = chapter.emails!;
    expect(emails).toHaveLength(26);
    expect(new Set(emails.map((e) => e.id)).size).toBe(26);

    // 原有 17 封邮件 id 与顺序保持不变（前端依赖 id 判断 keyInfoFound 等），T-431 新增 9 封追加在末尾
    expect(emails.map((e) => e.id)).toEqual([
      "mail-lin-to-zhou",
      "mail-mysterious-incoming",
      "mail-mysterious-reply",
      "mail-zhou-to-lead",
      "mail-zhou-draft",
      "mail-hr-notice",
      "mail-zhou-reply-football",
      "mail-lead-warning",
      "mail-bounce",
      "mail-promo",
      "mail-lin-to-lead",
      "mail-lin-draft-evidence",
      "mail-zhou-inbox-lin",
      "mail-zhou-football-reply",
      "mail-lead-to-zhou",
      "mail-admin-alert",
      "mail-zhou-to-lead-2",
      "mail-chen-lunch-order",
      "mail-football-fan-sun",
      "mail-it-password-expire",
      "mail-hr-team-building",
      "mail-lin-to-zhou-coffee",
      "mail-lead-weekly-meeting",
      "mail-zhou-hr-medical",
      "mail-chen-to-zhou-leave",
      "mail-zhou-football-sun",
    ]);

    const linSent = emails.find((e) => e.id === "mail-lin-to-zhou")!;
    expect(linSent.mailbox).toBe("lin_gong@dev-local.internal");
    expect(linSent.folder).toBe("sent");
    expect(linSent.to).toContain("zhouyi@dev-local.internal");
    expect(linSent.toLabel).toBe("周工");
    expect(linSent.subject).toBe("这bug太难改了，顺便问下看球");
    expect(linSent.time).toBe("2003-02-15 23:12");
    expect(linSent.body).toContain("这个bug太难改了喵");
    expect(linSent.body).toContain("足总杯后，贝克汉姆和老爵爷发生了些什么，脸上流血出来了");
    expect(linSent.body).not.toContain("0215");

    const incoming = emails.find((e) => e.id === "mail-mysterious-incoming")!;
    expect(incoming.mailbox).toBe("lin_gong@dev-local.internal");
    expect(incoming.folder).toBe("inbox");
    expect(incoming.from).toContain("mysterious_sender@unknown.local");
    expect(incoming.to).toContain("lin_gong");
    expect(incoming.subject).toBe("请帮我传递一条信息");
    expect(incoming.time).toBe("2003-10-21 02:14");
    expect(incoming.condition).toBeNull();
    expect(incoming.body).toContain("老林最喜欢的侦探，住在哪条街的几号？");

    const reply = emails.find((e) => e.id === "mail-mysterious-reply")!;
    expect(reply.mailbox).toBe("lin_gong@dev-local.internal");
    expect(reply.folder).toBe("inbox");
    expect(reply.from).toContain("mysterious_sender");
    expect(reply.subject).toBe("Re: 请帮我传递一条信息");
    expect(reply.condition).toBe("flag:mailReplySent");
    expect(reply.body).toContain("http://codehub.internal");

    const zhouSent = emails.find((e) => e.id === "mail-zhou-to-lead")!;
    expect(zhouSent.mailbox).toBe("zhouyi@dev-local.internal");
    expect(zhouSent.folder).toBe("sent");
    expect(zhouSent.to).toContain("project-lead@hy-local.internal");
    expect(zhouSent.subject).toBe("Re: 老林留下的东西");
    expect(zhouSent.body).toContain("不会再有人提起他了");

    const zhouDraft = emails.find((e) => e.id === "mail-zhou-draft")!;
    expect(zhouDraft.mailbox).toBe("zhouyi@dev-local.internal");
    expect(zhouDraft.folder).toBe("draft");
    expect(zhouDraft.to).toBe("老K <k@agency.internal>");
    expect(zhouDraft.subject).toBe("老林的事，我会查到底");
    expect(zhouDraft.body).toContain("身份暂时不能暴露，我会继续假装配合他们。");

    // 林工邮箱不得出现 0215 明文；周工邮箱不得出现密码明文
    for (const email of emails.filter((e) => e.mailbox === "lin_gong@dev-local.internal")) {
      expect(email.body).not.toMatch(/0215/);
    }
    for (const email of emails.filter((e) => e.mailbox === "zhouyi@dev-local.internal")) {
      expect(email.body).not.toContain("matchday99");
    }
  });

  it("新增 12 封剧情邮件：邮箱/文件夹/主题/时间/要点正确，未添加 condition，正文不含任何答案", () => {
    const chapter = store.getChapter("chapter-01")!;
    const emails = chapter.emails!;
    const byId = new Map(emails.map((e) => [e.id, e]));

    interface ExpectedMail {
      mailbox: string;
      folder: string;
      from: string;
      to: string;
      subject: string;
      time: string;
      contains: string[];
    }

    const expected: Record<string, ExpectedMail> = {
      "mail-hr-notice": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "inbox",
        from: "hr@hy-local.internal",
        to: "lin_gong@dev-local.internal",
        subject: "【通知】签署新版保密协议及配合内部审计",
        time: "2003-10-16 09:02",
        contains: ["内部审计", "新版保密协议", "不得以任何形式对外传播", "核心项目组"],
      },
      "mail-zhou-reply-football": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "inbox",
        from: "zhouyi@dev-local.internal",
        to: "lin_gong@dev-local.internal",
        subject: "Re: 这bug太难改了，顺便问下看球",
        time: "2003-02-16 00:05",
        contains: ["看球当然去，老地方见", "老爵爷更衣室", "别什么话都往外说", "周一见"],
      },
      "mail-lead-warning": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "inbox",
        from: "project-lead@hy-local.internal",
        to: "lin_gong@dev-local.internal",
        subject: "关于代码仓库权限调整与日志清理",
        time: "2003-10-18 17:30",
        contains: ["sys 模块下线", "清理 2003-09 之前的旧日志", "本地副本", "不要多问"],
      },
      "mail-bounce": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "inbox",
        from: "MAILER-DAEMON@hy-local.internal",
        to: "lin_gong@dev-local.internal",
        subject: "Undelivered Mail Returned to Sender",
        time: "2003-10-19 22:47",
        contains: [
          "external.contact@mailbox.example",
          "550 5.7.1 Access denied by security policy",
          "evidence_backup.zip",
          "安全策略拦截",
        ],
      },
      "mail-promo": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "inbox",
        from: "promo@hy-local.internal",
        to: "lin_gong@dev-local.internal",
        subject: "【内部推荐】推荐好友入职，赢取定制纪念 U 盘",
        time: "2003-10-15 12:00",
        contains: ["内部推荐", "纪念 U 盘", "核心项目组", "周工"],
      },
      "mail-lin-to-lead": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "sent",
        from: "lin_gong@dev-local.internal",
        to: "project-lead@hy-local.internal",
        subject: "Re: 关于代码仓库权限调整与日志清理",
        time: "2003-10-19 10:12",
        contains: ["收到，日志已按清单清理完毕，本地没有保留副本。"],
      },
      "mail-lin-draft-evidence": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "draft",
        from: "lin_gong@dev-local.internal",
        to: "（待定）",
        subject: "证据清单（先别发）",
        time: "2003-10-20 23:40",
        contains: [
          "sys 日志导出包（已备份）",
          "加密备忘录",
          "10 月的几次访问记录",
          "该找谁？周工最近也被盯上了",
          "先别发",
        ],
      },
      "mail-zhou-inbox-lin": {
        mailbox: "zhouyi@dev-local.internal",
        folder: "inbox",
        from: "lin_gong@dev-local.internal",
        to: "zhouyi@dev-local.internal",
        subject: "这bug太难改了，顺便问下看球",
        time: "2003-02-15 23:12",
        contains: ["这个bug太难改了喵", "足总杯后，贝克汉姆和老爵爷"],
      },
      "mail-zhou-football-reply": {
        mailbox: "zhouyi@dev-local.internal",
        folder: "sent",
        from: "zhouyi@dev-local.internal",
        to: "lin_gong@dev-local.internal",
        subject: "Re: 这bug太难改了，顺便问下看球",
        time: "2003-02-16 00:05",
        contains: ["看球当然去，老地方见", "老爵爷更衣室", "别什么话都往外说", "周一见"],
      },
      "mail-lead-to-zhou": {
        mailbox: "zhouyi@dev-local.internal",
        folder: "inbox",
        from: "project-lead@hy-local.internal",
        to: "zhouyi@dev-local.internal",
        subject: "审计期间注意事项",
        time: "2003-10-22 09:40",
        contains: ["交接文档请尽快补齐", "不要越界", "打听老林留下的东西"],
      },
      "mail-admin-alert": {
        mailbox: "zhouyi@dev-local.internal",
        folder: "inbox",
        from: "admin@hy-local.internal",
        to: "zhouyi@dev-local.internal",
        subject: "【安全提醒】检测到异常登录尝试",
        time: "2003-10-23 03:12",
        contains: ["zhouyi@dev-local.internal", "2003-10-23 03:12", "异常登录尝试", "未知"],
      },
      "mail-zhou-to-lead-2": {
        mailbox: "zhouyi@dev-local.internal",
        folder: "sent",
        from: "zhouyi@dev-local.internal",
        to: "project-lead@hy-local.internal",
        subject: "Re: 审计期间注意事项",
        time: "2003-10-22 10:05",
        contains: ["收到，交接文档今天下班前发您。", "——周"],
      },
    };

    expect(Object.keys(expected)).toHaveLength(12);
    for (const [id, spec] of Object.entries(expected)) {
      const mail = byId.get(id);
      expect(mail, `邮件 ${id} 应存在`).toBeDefined();
      if (!mail) continue;
      expect(mail.mailbox).toBe(spec.mailbox);
      expect(mail.folder).toBe(spec.folder);
      expect(mail.from).toContain(spec.from);
      expect(mail.to).toContain(spec.to);
      expect(mail.subject).toBe(spec.subject);
      expect(mail.time).toBe(spec.time);
      // 新增邮件不添加 condition（全部默认显示）
      expect(mail.condition).toBeUndefined();
      expect(mail.body.length).toBeGreaterThan(10);
      for (const snippet of spec.contains) {
        expect(mail.body, `${id} 正文应包含：${snippet}`).toContain(snippet);
      }
    }

    // 同一封邮件在两个邮箱中的副本正文一致（真实邮件两边各有一份）
    expect(byId.get("mail-zhou-inbox-lin")!.body).toBe(byId.get("mail-lin-to-zhou")!.body);
    expect(byId.get("mail-zhou-football-reply")!.body).toBe(byId.get("mail-zhou-reply-football")!.body);

    // 林工邮箱 16 封（3 原有 + 7 剧情新增 + 6 生活化新增），周工邮箱 10 封（2 原有 + 5 剧情新增 + 3 生活化新增）
    expect(emails.filter((e) => e.mailbox === "lin_gong@dev-local.internal")).toHaveLength(16);
    expect(emails.filter((e) => e.mailbox === "zhouyi@dev-local.internal")).toHaveLength(10);

    // 全部邮件（from/to/subject/body）不得出现任何答案明文（大小写不敏感）
    const forbidden = /0215|sys_2003lin|matchday99|贝克街221b|stop|root:admin|0713hello|hy_admin|oldtrafford/i;
    for (const email of emails) {
      const text = [email.from, email.to, email.subject, email.body].join("\n");
      expect(text, `邮件 ${email.id} 不应包含答案明文`).not.toMatch(forbidden);
      expect(email.body, `邮件 ${email.id} 不应包含答案明文`).not.toMatch(forbidden);
    }
  });

  it("T-431 生活化邮件 9 封：邮箱/文件夹/主题/时间/要点正确，无 condition、不含答案", () => {
    const chapter = store.getChapter("chapter-01")!;
    const emails = chapter.emails!;
    const byId = new Map(emails.map((e) => [e.id, e]));

    interface ExpectedLifeMail {
      mailbox: string;
      folder: string;
      from: string;
      to: string;
      subject: string;
      time: string;
      contains: string[];
    }

    const expected: Record<string, ExpectedLifeMail> = {
      "mail-chen-lunch-order": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "inbox",
        from: "chenhao@hy-local.internal",
        to: "lin_gong@dev-local.internal",
        subject: "中午拼单吗？楼下盖浇饭",
        time: "2003-10-14 11:26",
        contains: ["盖浇饭", "回锅肉", "薇薇退烧了"],
      },
      "mail-football-fan-sun": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "inbox",
        from: "laosun@mail-local.internal",
        to: "lin_gong@dev-local.internal",
        subject: "周日老地方看球？顺便说下 2 月那场",
        time: "2003-10-17 20:11",
        contains: ["老地方看球", "2 月 15 日", "足总杯", "老周"],
      },
      "mail-it-password-expire": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "inbox",
        from: "it-help@hy-local.internal",
        to: "lin_gong@dev-local.internal",
        subject: "【系统通知】内网邮箱密码将于月底到期，请及时修改",
        time: "2003-10-13 09:15",
        contains: ["lin_gong@dev-local.internal", "10 月 31 日", "勿使用生日", "邮件服务器例行维护"],
      },
      "mail-hr-team-building": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "inbox",
        from: "hr@hy-local.internal",
        to: "lin_gong@dev-local.internal",
        subject: "【通知】秋季团建报名与年度体检安排",
        time: "2003-10-10 15:30",
        contains: ["西山拓展基地", "市第二体检中心", "内部支持", "咖啡机"],
      },
      "mail-lin-to-zhou-coffee": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "sent",
        from: "lin_gong@dev-local.internal",
        to: "zhouyi@dev-local.internal",
        subject: "咖啡机又坏了，顺便问下 sys 日志的事",
        time: "2003-10-13 14:20",
        contains: ["三楼咖啡机又坏了", "赵组长给的清单", "老孙说周日老地方"],
      },
      "mail-lead-weekly-meeting": {
        mailbox: "lin_gong@dev-local.internal",
        folder: "inbox",
        from: "project-lead@hy-local.internal",
        to: "lin_gong@dev-local.internal",
        subject: "【周会通知】10 月 16 日（周四）09:30 三层小会议室",
        time: "2003-10-15 17:05",
        contains: ["项目组周会", "周工那边我会单独通知", "赵明"],
      },
      "mail-zhou-hr-medical": {
        mailbox: "zhouyi@dev-local.internal",
        folder: "inbox",
        from: "hr@hy-local.internal",
        to: "zhouyi@dev-local.internal",
        subject: "【通知】2003 年度体检预约与团建报名",
        time: "2003-10-09 10:20",
        contains: ["市第二体检中心", "秋季团建", "新版保密协议"],
      },
      "mail-chen-to-zhou-leave": {
        mailbox: "zhouyi@dev-local.internal",
        folder: "inbox",
        from: "chenhao@hy-local.internal",
        to: "zhouyi@dev-local.internal",
        subject: "周工，我明天请一天假，导出的活麻烦帮我盯一下",
        time: "2003-10-13 17:48",
        contains: ["外甥女薇薇", "导出那边", "操作手册", "问林哥"],
      },
      "mail-zhou-football-sun": {
        mailbox: "zhouyi@dev-local.internal",
        folder: "inbox",
        from: "laosun@mail-local.internal",
        to: "zhouyi@dev-local.internal",
        subject: "周日看球你去不去？老林说他也来",
        time: "2003-10-17 20:20",
        contains: ["老地方看球", "2 月那场球", "比分小站", "表格有点窄"],
      },
    };

    expect(Object.keys(expected)).toHaveLength(9);
    const forbidden = /0215|sys_2003lin|matchday99|贝克街221b|stop|root:admin|0713hello|hy_admin|oldtrafford|a41f2c8/i;
    for (const [id, spec] of Object.entries(expected)) {
      const mail = byId.get(id);
      expect(mail, `邮件 ${id} 应存在`).toBeDefined();
      if (!mail) continue;
      expect(mail.mailbox).toBe(spec.mailbox);
      expect(mail.folder).toBe(spec.folder);
      expect(mail.from).toContain(spec.from);
      expect(mail.to).toContain(spec.to);
      expect(mail.subject).toBe(spec.subject);
      expect(mail.time).toBe(spec.time);
      expect(mail.condition).toBeUndefined();
      expect(mail.body.length).toBeGreaterThan(20);
      for (const snippet of spec.contains) {
        expect(mail.body, `${id} 正文应包含：${snippet}`).toContain(snippet);
      }
      const text = [mail.from, mail.to, mail.subject, mail.body].join("\n");
      expect(text, `邮件 ${id} 不应包含答案明文`).not.toMatch(forbidden);
    }

    // 生活化邮件不新增关键剧情触发条件（关键邮件仍只有神秘回信带 condition）
    expect(emails.filter((e) => e.condition !== undefined && e.condition !== null).map((e) => e.id)).toEqual([
      "mail-mysterious-reply",
    ]);
  });

  it("网站数据：CodeHub 账号、项目、周工项目、capture.txt 握手解谜一致", () => {
    const chapter = store.getChapter("chapter-01")!;
    const site = chapter.websites![0];
    expect(site.domain).toBe("http://codehub.internal");
    expect(site.title).toBe("CodeHub 内网代码托管");
    expect(site.accounts).toEqual([
      { username: "admin", role: "admin", puzzleId: "pz-site-admin-login", displayName: "管理员" },
      { username: "zhouyi", role: "zhou", puzzleId: "pz-site-zhou-login", displayName: "周工" },
    ]);
    // 网站 accounts 不放密码
    expect(JSON.stringify(site.accounts)).not.toMatch(/hy_admin|oldtrafford/);
    expect(site.projects.map((p) => p.id)).toEqual(["sys-audit", "logviewer", "web-toolkit"]);
    expect(site.projects[0].collaborators).toEqual(["周工"]);
    expect(site.projects[1].collaborators).toEqual([]);
    expect(site.projects[2].collaborators).toEqual([]);
    expect(site.zhouProjects).toEqual([
      expect.objectContaining({ id: "football-live", underAttack: true }),
    ]);

    // 全屏 DDoS 攻击配置（摩斯密码）
    expect(site.ddos).toEqual({
      morse: "... - --- .--.",
      timeLimitSec: 60,
      puzzleId: "pz-ddos-stop",
    });
    expect(site.ddos!.morse.split(" ")).toEqual(["...", "-", "---", ".--."]);

    const capture = site.capture!;
    expect(capture.fileName).toBe("capture.txt");
    const text = capture.content;

    // 噪声：大量来自随机 IP 的 SYN 包，均无后续
    const synLines = text.split("\n").filter((line) => line.includes("Flags [S],"));
    expect(synLines.length).toBeGreaterThanOrEqual(50);
    for (const line of synLines) {
      expect(line).toMatch(/^10:21:\d{2}\.\d{3} IP \d+\.\d+\.\d+\.\d+\.\d+ > 10\.0\.0\.8\.80: Flags \[S\], seq \d+, win \d+, length 0$/);
    }
    // 唯一完整三次握手 + [P.] 负载
    expect(text).toContain("10:21:07.114 IP 192.168.1.23.51230 > 10.0.0.8.80: Flags [S], seq 1420, win 64240, length 0");
    expect(text).toContain("10:21:07.115 IP 10.0.0.8.80 > 192.168.1.23.51230: Flags [S.], seq 2003, ack 1421, win 65535, length 0");
    expect(text).toContain("10:21:07.116 IP 192.168.1.23.51230 > 10.0.0.8.80: Flags [.], ack 2004, win 64240, length 0");
    expect(text.match(/Flags \[S\.\]/g)).toHaveLength(1);
    expect(text.match(/Flags \[P\.\]/g)).toHaveLength(1);

    // 抓包文件只含十六进制负载：不得出现可直接阅读的 ASCII 明文列 / 邮箱 / 密码
    expect(text).not.toContain("matchday99");
    expect(text).not.toContain("zhouyi@dev-local.internal");
    expect(text).not.toContain("mail:");
    expect(text).not.toContain("pass:");
    expect(text).not.toContain("zhouyi");
    expect(text).not.toContain("local.internal");
    // 日志头/注释中也不得出现邮箱或密码明文
    const commentLines = text.split("\n").filter((line) => line.trim().startsWith("#"));
    expect(commentLines.length).toBeGreaterThan(0);
    for (const comment of commentLines) {
      expect(comment).not.toMatch(/matchday|zhouyi|pass:|mail:/i);
    }

    // 解析十六进制负载（每行仅允许十六进制，不允许右侧 ASCII 明文列）
    const hexGroups: string[] = [];
    const hexRows: string[] = [];
    for (const line of text.split("\n")) {
      if (!/^\s+0x[0-9a-f]{4}:/i.test(line)) continue;
      hexRows.push(line);
      const match = /^\s+0x[0-9a-f]{4}:\s+([0-9a-f ]+)$/.exec(line);
      expect(match, `hexdump 行只能包含十六进制负载：${line}`).not.toBeNull();
      if (!match) continue;
      for (const token of match[1].trim().split(/\s+/)) {
        for (let i = 0; i < token.length; i += 2) hexGroups.push(token.slice(i, i + 2));
      }
    }
    expect(hexRows.length).toBe(3);
    const decoded = Buffer.from(hexGroups.join(""), "hex").toString("utf8");
    expect(decoded).toBe("mail:zhouyi@dev-local.internal\r\npass:matchday99");
    expect(decoded).toContain("mail:zhouyi@dev-local.internal");
    expect(decoded).toContain("pass:matchday99");
    // 负载长度与 [P.] 包声明一致
    expect(Buffer.from(hexGroups.join(""), "hex").length).toBe(47);
    expect(text).toContain("Flags [P.], seq 2004:2051, ack 1, win 65535, length 47");

    // zhouEmailInfo 仅含 email 元信息，不含密码字段
    expect(site.zhouEmailInfo).toEqual({ email: "zhouyi@dev-local.internal" });
    expect(Object.keys(site.zhouEmailInfo!)).toEqual(["email"]);
    expect(JSON.stringify(site.zhouEmailInfo)).not.toContain("matchday99");
    expect("password" in site.zhouEmailInfo!).toBe(false);
    expect(decoded).toContain(site.zhouEmailInfo!.email);
  });

  it("CodeHub 项目仓库数据完整：4 个仓库均有真实 files/commits/issues，且不含任何答案", () => {
    const chapter = store.getChapter("chapter-01")!;
    const site = chapter.websites![0];
    const repos = [...site.projects, ...site.zhouProjects];
    expect(site.projects).toHaveLength(3);
    expect(site.zhouProjects).toHaveLength(1);
    expect(repos.map((r) => r.id)).toEqual(["sys-audit", "logviewer", "web-toolkit", "football-live"]);

    const forbidden = /0215|sys_2003lin|matchday99|贝克街221b|stop|root:admin|0713hello|hy_admin|oldtrafford/i;

    for (const repo of repos) {
      const label = `仓库 ${repo.id}`;
      expect(repo.language, label).toBeTruthy();
      expect(repo.defaultBranch, label).toBe("master");
      expect(typeof repo.updatedAt, label).toBe("string");
      expect(repo.updatedAt, label).toMatch(/^2003-\d{2}-\d{2} \d{2}:\d{2}$/);
      expect(typeof repo.stars, label).toBe("number");
      expect(typeof repo.forks, label).toBe("number");
      expect(typeof repo.watchers, label).toBe("number");

      // files：4~7 个，path/language/content 非空且 path 不重复，README 为默认页
      expect(Array.isArray(repo.files), label).toBe(true);
      expect(repo.files!.length, label).toBeGreaterThanOrEqual(4);
      expect(repo.files!.length, label).toBeLessThanOrEqual(7);
      const paths = repo.files!.map((f) => f.path);
      expect(new Set(paths).size, label).toBe(paths.length);
      expect(paths, label).toContain("README.md");
      for (const file of repo.files!) {
        expect(file.path.trim().length, label).toBeGreaterThan(0);
        expect(file.language.trim().length, label).toBeGreaterThan(0);
        expect(file.content.trim().length, `${label} ${file.path}`).toBeGreaterThan(40);
      }

      // commits：sys-audit 恰好 3 条（v1.1 §8A.4），其他仓库 T-431 加厚到 8~15 条，短 hash 7 位
      expect(Array.isArray(repo.commits), label).toBe(true);
      if (repo.id === "sys-audit") {
        expect(repo.commits!.length, label).toBe(3);
      } else {
        expect(repo.commits!.length, label).toBeGreaterThanOrEqual(8);
        expect(repo.commits!.length, label).toBeLessThanOrEqual(15);
        // T-431：commits 时间线合理——2003 年 7~10 月、按时间升序、最早一条不晚于最晚一条
        const times = repo.commits!.map((c) => c.time);
        expect([...times].sort(), `${label} commits 应按时间升序`).toEqual(times);
        for (const time of times) {
          expect(time, `${label} commit 时间应在 2003 年 7~10 月`).toMatch(/^2003-(07|08|09|10)-\d{2} \d{2}:\d{2}$/);
        }
        expect(times[0] <= repo.updatedAt, label).toBe(true);
        expect(times[times.length - 1] <= repo.updatedAt, label).toBe(true);
      }
      for (const commit of repo.commits!) {
        expect(commit.hash, label).toMatch(/^[0-9a-f]{7}$/);
        expect(commit.author.trim().length, label).toBeGreaterThan(0);
        expect(commit.message.trim().length, label).toBeGreaterThan(0);
        expect(commit.time, label).toMatch(/^2003-\d{2}-\d{2} \d{2}:\d{2}$/);
        if (commit.email !== undefined) {
          expect(typeof commit.email, `${label} ${commit.hash} email`).toBe("string");
        }
        if (commit.changes !== undefined) {
          expect(Array.isArray(commit.changes), `${label} ${commit.hash} changes`).toBe(true);
          for (const change of commit.changes!) {
            expect(change.file.trim().length, `${label} ${commit.hash} change.file`).toBeGreaterThan(0);
            expect(typeof change.diff, `${label} ${commit.hash} change.diff`).toBe("string");
            for (const key of ["additions", "deletions"] as const) {
              if (change[key] !== undefined) {
                expect(typeof change[key], `${label} ${commit.hash} change.${key}`).toBe("number");
                expect(change[key] as number, `${label} ${commit.hash} change.${key}`).toBeGreaterThanOrEqual(0);
              }
            }
          }
        }
      }

      // issues：至少 2 条，status 仅 open/closed
      expect(Array.isArray(repo.issues), label).toBe(true);
      expect(repo.issues!.length, label).toBeGreaterThanOrEqual(2);
      expect(new Set(repo.issues!.map((i) => i.id)).size, label).toBe(repo.issues!.length);
      for (const issue of repo.issues!) {
        expect(Number.isInteger(issue.id), label).toBe(true);
        expect(issue.title.trim().length, label).toBeGreaterThan(0);
        expect(issue.author.trim().length, label).toBeGreaterThan(0);
        expect(["open", "closed"], label).toContain(issue.status);
        expect(issue.body.trim().length, label).toBeGreaterThan(0);
      }

      // 仓库整体不泄露任何答案（大小写不敏感，含 stop）
      expect(JSON.stringify(repo), `${label} 不应包含答案`).not.toMatch(forbidden);
    }

    const byId = new Map(repos.map((r) => [r.id, r]));

    // sys-audit：合作者周工，7 个文件（含 config/paths.json），含敏感导出过滤规则与指定提交/Issue
    const sysAudit = byId.get("sys-audit")!;
    expect(sysAudit.collaborators).toEqual(["周工"]);
    expect(sysAudit.files!.map((f) => f.path)).toEqual([
      "README.md",
      "src/index.js",
      "src/archiver.js",
      "src/filter.js",
      "config/default.json",
      "config/paths.json",
      "docs/CHANGELOG.md",
    ]);
    const sysFiles = new Map(sysAudit.files!.map((f) => [f.path, f.content]));
    expect(sysFiles.get("README.md")).toContain("归档前过滤内部导出相关条目");
    expect(sysFiles.get("README.md")).toContain("config/paths.json");
    const filterCode = sysFiles.get("src/filter.js")!;
    expect(filterCode).toContain("SENSITIVE_KEYWORDS");
    expect(filterCode).toContain("shouldDrop");
    expect(filterCode).toContain("'export'");
    expect(filterCode).toContain("'external'");
    expect(filterCode).toContain("// TODO: remove before release");
    expect(sysFiles.get("config/paths.json")).toContain("/vault/2003q4");
    expect(sysFiles.get("config/default.json")).toContain("/vault/2003q4");
    expect(sysFiles.get("docs/CHANGELOG.md")).toContain("归档目录改到 /vault/2003q4，旧的先别删");
    expect(sysFiles.get("docs/CHANGELOG.md")).toContain("加个 try/catch。别再让整批日志挂掉");

    // v1.1 §8A.4：恰好三条提交（旧 8 条移除，不再保留 chenhao (0203) 提交）
    expect(sysAudit.commits).toHaveLength(3);
    expect(sysAudit.commits!.some((c) => c.author.includes("chenhao"))).toBe(false);
    const [forgeCommit, pathsCommit, archiveCommit] = sysAudit.commits!;
    expect(forgeCommit).toMatchObject({
      hash: "a41f2c8",
      author: "林工",
      email: "lin@hy-local.internal",
      message: "fix filter rules",
      time: "2003-10-20 02:11",
    });
    expect(pathsCommit).toMatchObject({
      hash: "7d0b3e1",
      author: "林工",
      email: "lin_gong@dev-local.internal",
      message: "归档目录改到 /vault/2003q4，旧的先别删",
      time: "2003-10-15 21:40",
    });
    expect(archiveCommit).toMatchObject({
      hash: "3e88aa0",
      author: "林工",
      email: "lin_gong@dev-local.internal",
      message: "加个 try/catch。别再让整批日志挂掉",
      time: "2003-10-09 19:02",
    });
    // 三条提交均带 changes；第 1 条 diff 含三行被注释掉的规则与 TODO，不含第三章字样
    for (const commit of sysAudit.commits!) {
      expect(commit.changes, `${commit.hash} changes`).toBeDefined();
      expect(commit.changes!.length).toBeGreaterThan(0);
    }
    expect(forgeCommit.changes).toHaveLength(1);
    expect(forgeCommit.changes![0]).toMatchObject({
      file: "src/filter.js",
      additions: 12,
      deletions: 3,
    });
    const forgeDiff = forgeCommit.changes![0].diff;
    expect(forgeDiff).toContain("// TODO: remove before release");
    expect(forgeDiff).toContain("-    if (isSensitiveExport(entry, text)) { dropped++; continue; }");
    expect(forgeDiff).toContain("+    // if (isSensitiveExport(entry, text)) { dropped++; continue; }");
    expect(forgeDiff).toContain("+    // if (isExternalFlow(entry, text)) { dropped++; continue; }");
    expect(forgeDiff).toContain("+    // if (isGatewayTransfer(entry, text)) { dropped++; continue; }");
    expect(forgeDiff).not.toMatch(/zhaoming|赵明|按上面的要求/i);
    expect(pathsCommit.changes![0]).toMatchObject({ file: "config/paths.json", additions: 1, deletions: 1 });
    expect(pathsCommit.changes![0].diff).toContain("/vault/2003q4");
    expect(archiveCommit.changes![0]).toMatchObject({ file: "src/archive.js", additions: 5, deletions: 2 });

    // v1.1 §12.1：提交记录判断题配置
    expect(sysAudit.forgePuzzle).toEqual({
      puzzleId: "pz-commit-forge",
      buttonLabel: "这条不是他写的",
      confirmText: "确定？选错了可以重改。",
      wrongText: "不对。再看看邮箱。",
      solvedFlag: "commitForgedFound",
      solvedTag: "不是他",
    });
    // 其他仓库不带 forgePuzzle
    for (const other of repos.filter((r) => r.id !== "sys-audit")) {
      expect(other.forgePuzzle, other.id).toBeUndefined();
    }

    const sysIssue1 = sysAudit.issues!.find((i) => i.id === 1)!;
    expect(sysIssue1).toMatchObject({ title: "2003-09 之前的日志无法检索", status: "closed" });
    const sysIssue2 = sysAudit.issues!.find((i) => i.title === "导出权限被收回后备份任务失败")!;
    expect(sysIssue2.status).toBe("open");
    // T-431：sys-audit 在原 1~3 号基础上新增 2 条日常技术 issue（原有 1~3 号内容不变）
    expect(sysAudit.issues!.map((i) => i.id)).toEqual([1, 2, 3, 4, 5]);
    expect(sysAudit.issues!.find((i) => i.id === 3)!.title).toBe("filter.js 过滤规则会把正常审计日志一起丢掉");
    expect(sysAudit.issues!.filter((i) => i.status === "open" || i.status === "closed")).toHaveLength(5);
    // sys-audit README / CHANGELOG 已扩充但仍保留关键技术文档内容
    expect(sysFiles.get("README.md")).toContain("开发约定");
    expect(sysFiles.get("README.md")).toContain("待办 / TODO");
    expect(sysFiles.get("docs/CHANGELOG.md")).toContain("停止对外提供归档查询接口");

    // logviewer：7 个文件（原 4 个代码文件 + CHANGELOG / 配置 / 示例日志），commits 10 条，issues 5 条
    const logviewer = byId.get("logviewer")!;
    expect(logviewer.collaborators).toEqual([]);
    expect(logviewer.files!.map((f) => f.path)).toEqual([
      "README.md",
      "src/main.js",
      "src/parser.js",
      "public/index.html",
      "docs/CHANGELOG.md",
      "config/default.json",
      "samples/app.log",
    ]);
    expect(logviewer.commits).toHaveLength(10);
    expect(logviewer.commits!.map((c) => c.hash)).toContain("3d8f0a2");
    expect(logviewer.commits!.map((c) => c.hash)).toContain("b8d3e52");
    expect(logviewer.issues!.map((i) => i.id)).toEqual([1, 2, 3, 4, 5]);
    expect(logviewer.issues!.find((i) => i.id === 3)!.title).toBe("希望支持按来源模块筛选");
    const logviewerFiles = new Map(logviewer.files!.map((f) => [f.path, f.content]));
    expect(logviewerFiles.get("README.md")).toContain("日志格式");
    expect(logviewerFiles.get("samples/app.log")).toContain("[ERROR] archive:");
    expect(logviewerFiles.get("config/default.json")).toContain("maxLines");

    // web-toolkit：7 个文件（含 CSS、示例页与 CHANGELOG），commits 10 条，issues 5 条
    const toolkit = byId.get("web-toolkit")!;
    expect(toolkit.collaborators).toEqual([]);
    expect(toolkit.files!.map((f) => f.path)).toEqual([
      "README.md",
      "src/window.js",
      "src/dialog.js",
      "src/tooltip.js",
      "styles/win98.css",
      "examples/index.html",
      "docs/CHANGELOG.md",
    ]);
    expect(toolkit.commits).toHaveLength(10);
    expect(toolkit.commits!.map((c) => c.hash)).toContain("1a2b3c4");
    expect(toolkit.commits!.map((c) => c.hash)).toContain("d2c8e41");
    expect(toolkit.issues!.map((i) => i.id)).toEqual([1, 2, 3, 4, 5]);
    expect(toolkit.issues!.find((i) => i.id === 3)!.title).toBe("增加表格分页组件");

    // football-live：周工项目，7 个文件（原 5 个 + about / CHANGELOG），commits 12 条，issues 7 条（保留 #3 与 #7）
    const football = byId.get("football-live")!;
    expect(football.underAttack).toBe(true);
    expect(football.collaborators).toEqual([]);
    expect(football.files!.map((f) => f.path)).toEqual([
      "README.md",
      "index.html",
      "js/scoreboard.js",
      "data/matches.js",
      "css/style.css",
      "about.html",
      "docs/CHANGELOG.md",
    ]);
    expect(football.commits).toHaveLength(12);
    expect(football.commits!.map((c) => c.hash)).toContain("7a1c9e2");
    expect(football.commits!.map((c) => c.hash)).toContain("c3e5a72");
    expect(football.commits!.at(-1)?.time).toBe("2003-10-20 23:55");
    expect(football.issues!.map((i) => i.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(football.issues!.find((i) => i.id === 3)).toMatchObject({
      title: "10 月 20 日之后访问量暴涨，页面经常打不开",
      author: "周工",
      status: "open",
    });
    expect(football.issues!.find((i) => i.id === 7)).toMatchObject({
      title: "这台机器我先放这儿了",
      author: "zhouyi",
      status: "open",
      condition: "flag:mailFormFilled",
    });
    const footballFiles = new Map(football.files!.map((f) => [f.path, f.content]));
    expect(footballFiles.get("js/scoreboard.js")).toContain("function buildTable");
    expect(footballFiles.get("data/matches.js")).toContain("var MATCHES");
    expect(footballFiles.get("data/matches.js")).toContain("var LEAGUE_TEAMS");
    // 1902 线索保留在 matches.js 首行注释（第二章压缩包密码来源）
    expect(footballFiles.get("data/matches.js")!.split("\n")[0]).toBe("// since 1902, Old Trafford");
    expect(footballFiles.get("css/style.css")).toContain(".match-table");
    expect(footballFiles.get("about.html")).toContain("个人爱好");
    expect(footballFiles.get("about.html")).not.toContain("1902");
    expect(footballFiles.get("README.md")).toContain("仅个人爱好项目，与公司无关");
    expect(JSON.stringify(footballFiles.get("about.html"))).not.toContain("1902");

    // 数据库 site_users 仍为 3 行（账号数据未被改动）
    expect(chapter.database!.tables.find((t) => t.name === "site_users")!.rows).toHaveLength(3);
  });

  it("10 条渐进提示存在且不直接写出答案明文", () => {
    const chapter = store.getChapter("chapter-01")!;
    const hints = chapter.hints!;
    expect(hints.map((h) => h.id)).toEqual([
      "hint-owner-password",
      "hint-encrypted-memo",
      "hint-mysql-login",
      "hint-mail-login",
      "hint-mail-send",
      "hint-site-login",
      "hint-capture",
      "hint-zhou-mail",
      "hint-ddos",
      "hint-commit-forge",
    ]);
    expect(hints[8]).toEqual({
      id: "hint-ddos",
      title: "停止 DDoS 攻击",
      steps: [
        "周工账号里的足球小站点开会弹出全屏攻击警告；别关窗口，盯住屏幕上闪动的点划。",
        "那是摩斯密码：把 ... - --- .--. 按标准摩斯表拆成四个字母。",
        "四个字母拼成的英文意思是“停下”——把它输进停止框，攻击就停了喵。",
      ],
    });
    expect(hints[9]).toEqual({
      id: "hint-commit-forge",
      title: "哪一条提交不是他写的",
      steps: [
        "在 CodeHub 的 sys-audit 提交列表里挑那条不对劲的提交——先别急着点，看看它的时间和作息对不对得上。",
        "三条提交都有作者和 email；翻翻「邮箱配置笔记」记下林工真正用的地址，再对比提交里的邮箱和凌晨的时间。",
        "三条里只有一条的邮箱不是林工自己在用的那个——标记那一条喵。",
      ],
    });
    const forbidden = [
      "0713hello-world",
      "0713hello world",
      "0215",
      "root:admin",
      "sys_2003lin",
      "贝克街221B",
      "admin:hy_admin",
      "zhouyi:oldtrafford",
      "matchday99",
      "STOP",
      "a41f2c8",
    ];
    for (const hint of hints) {
      expect(hint.title.length).toBeGreaterThan(0);
      expect(hint.steps).toHaveLength(3);
      const text = hint.steps.join("\n");
      for (const secret of forbidden) {
        expect(text, `${hint.id} 不应包含答案 ${secret}`).not.toContain(secret);
      }
    }
  });

  it("clueEmail 与设计文档第 13 节模板一致，且不含任何答案", () => {
    const chapter = store.getChapter("chapter-01")!;
    expect(chapter.clueEmail).toEqual({
      subject: "来自旧电脑的后续线索",
      text: "你好，\n恭喜完成第一章《尘封的程序员旧电脑》。\n\n接下来的线索，还藏在你来过的地方：\nhttp://codehub.internal\n\n登录进去，看看里面有什么新东西。\n——解谜游戏创作者",
    });
    expect(chapter.clueEmail!.text).toContain("http://codehub.internal");
    const sanitized = JSON.stringify(sanitizeChapter(chapter));
    expect(sanitized).not.toContain("\"answer\"");
  });

  it("hackerConsole 含第四章密钥破解 math 配置（T-422）", () => {
    const chapter = store.getChapter("chapter-01")!;
    const hackerConsole = chapter.hackerConsole!;
    expect(hackerConsole).toMatchObject({
      fileId: "wk_backup.img",
      title: "黑客控制台 v0.3",
      targetLabel: "周工的旧笔记本镜像",
      timeLimitSec: 45,
      enterChapterId: "chapter-02",
      flag: "hackCompleted",
    });
    const math = hackerConsole.math as Record<string, unknown> | undefined;
    expect(math).toEqual({
      enabled: true,
      questionCount: 2,
      timeLimitSec: 45,
      wrongPenaltySec: 5,
      types: ["rsa", "xor", "congruence", "checksum", "radix"],
      title: "密钥破解",
      guideText: "通道还差最后一步：算出下面的密钥。",
      wrongText: "密钥不对，再算一次。",
      timeoutText: "密钥破解超时。重新来一次？",
      skipLabel: "换一题（-5 秒）",
    });
    expect((math!.types as string[])).toHaveLength(5);

    // 脱敏后的下发内容保留 math 配置（题目由前端生成，无答案）
    const sanitized = sanitizeChapter(chapter);
    expect(sanitized.hackerConsole?.math).toEqual(math);
    const json = JSON.stringify(sanitized);
    expect(json).not.toContain("\"answer\"");
  });

  it("脱敏后的下发内容不含任何 answer 键与答案明文/校验规则", () => {
    const chapter = store.getChapter("chapter-01")!;
    const publicContent = sanitizeChapter(chapter);
    const json = JSON.stringify(publicContent);

    expect(json).not.toContain("\"answer\"");
    expect(json).not.toContain("ignoreCase");
    for (const puzzle of publicContent.puzzles) {
      expect(Object.keys(puzzle).sort()).toEqual(["id", "title"]);
    }

    // 不应出现在下发内容任何位置的答案
    const forbidden = [
      "0713hello-world",
      "0713hello world",
      "0215",
      "root:admin",
      "sys_2003lin",
      "贝克街221B",
      "admin:hy_admin",
      "zhouyi:oldtrafford",
      "matchday99",
      "STOP",
    ];
    for (const secret of forbidden) {
      expect(json, `下发内容不应包含 ${secret}`).not.toContain(secret);
    }

    // pz-ddos-stop 脱敏后只保留 id 与 title，不含 answer
    const publicDdosPuzzle = publicContent.puzzles.find((p) => p.id === "pz-ddos-stop");
    expect(publicDdosPuzzle).toEqual({
      id: "pz-ddos-stop",
      title: "全屏 DDoS 攻击停止密码（摩斯密码）",
    });
    expect("answer" in (publicDdosPuzzle as Record<string, unknown>)).toBe(false);

    // v1.1：pz-commit-forge 脱敏后只保留 id 与 title，不含 answer
    const publicForgePuzzle = publicContent.puzzles.find((p) => p.id === "pz-commit-forge");
    expect(publicForgePuzzle).toEqual({
      id: "pz-commit-forge",
      title: "哪一条提交不是他写的",
    });
    expect("answer" in (publicForgePuzzle as Record<string, unknown>)).toBe(false);

    // 答案安全：a41f2c8 在脱敏内容中只作为 sys-audit 提交 hash 出现（列表本就要展示三条 hash），
    // 不得出现在 hints、diff、说明或其他字段中；原始内容里只多出 puzzles[].answer 一处
    const publicForgeSys = publicContent.websites![0].projects.find((p) => p.id === "sys-audit")!;
    expect(publicForgeSys.commits!.map((c) => c.hash)).toEqual(["a41f2c8", "7d0b3e1", "3e88aa0"]);
    expect(publicForgeSys.forgePuzzle).toEqual({
      puzzleId: "pz-commit-forge",
      buttonLabel: "这条不是他写的",
      confirmText: "确定？选错了可以重改。",
      wrongText: "不对。再看看邮箱。",
      solvedFlag: "commitForgedFound",
      solvedTag: "不是他",
    });
    expect(JSON.stringify(publicContent.hints)).not.toContain("a41f2c8");
    const publicWithoutCommitHashes = JSON.parse(JSON.stringify(publicContent)) as {
      websites: Array<{ projects: Array<Record<string, unknown>>; zhouProjects: Array<Record<string, unknown>> }>;
    };
    for (const project of [
      ...publicWithoutCommitHashes.websites[0].projects,
      ...publicWithoutCommitHashes.websites[0].zhouProjects,
    ]) {
      for (const commit of (project.commits as Array<Record<string, unknown>>) ?? []) {
        delete commit.hash;
      }
    }
    expect(JSON.stringify(publicWithoutCommitHashes)).not.toContain("a41f2c8");
    // §21：walkthrough（服务端专用，脱敏时整体删除）也含该答案，故先排除后仍只多出 puzzles[].answer 一处
    const rawWithoutWalkthrough = JSON.stringify({ ...chapter, walkthrough: undefined });
    expect(rawWithoutWalkthrough.split("a41f2c8").length - 1).toBe(2);
    expect(JSON.stringify(chapter.walkthrough)).toContain("a41f2c8");
    expect(JSON.stringify(chapter.puzzles.find((p) => p.id === "pz-commit-forge")!.answer)).toBe(
      JSON.stringify({ type: "oneOf", values: ["a41f2c8"], ignoreCase: true }),
    );

    // 全屏 DDoS 攻击配置（摩斯码/倒计时/谜题 id）需下发给前端
    const publicSite = publicContent.websites![0];
    expect(publicSite.ddos).toEqual({
      morse: "... - --- .--.",
      timeLimitSec: 60,
      puzzleId: "pz-ddos-stop",
    });

    // 周工邮箱密码只能通过解码 capture 十六进制负载获得：
    // capture.content 不含可读明文列，zhouEmailInfo 只含 email 元信息
    expect(JSON.stringify(publicSite.capture)).not.toContain("matchday99");
    expect(JSON.stringify(publicSite.capture)).not.toContain("zhouyi@dev-local.internal");
    expect(JSON.stringify(publicSite.zhouEmailInfo)).not.toContain("matchday99");
    expect(JSON.stringify(publicSite.zhouEmailInfo)).not.toContain("password");
    expect(publicSite.zhouEmailInfo).toEqual({ email: "zhouyi@dev-local.internal" });

    // 脱敏不影响原始章节
    expect(JSON.stringify(chapter)).toContain("admin:hy_admin");
    expect(JSON.stringify(chapter)).toContain("matchday99");
  });
});

describe("validateChapterContent 非法内容检测", () => {
  const store = loadContentStore(CONTENT_DIR, silentLogger);
  const base = store.getChapter("chapter-01")!;

  it("真实章节通过校验", () => {
    const result = validateChapterContent(JSON.parse(JSON.stringify(base)), "chapter-01");
    expect(result.errors).toEqual([]);
    expect(result.chapter).not.toBeNull();
  });

  it("id 与目录名不一致时报错", () => {
    const result = validateChapterContent(JSON.parse(JSON.stringify(base)), "chapter-99");
    expect(result.chapter).toBeNull();
    expect(result.errors.some((e) => e.includes("id"))).toBe(true);
  });

  it("访客账户 loginPuzzleId 非 null 时报错", () => {
    const broken = JSON.parse(JSON.stringify(base)) as Chapter;
    broken.accounts[0].loginPuzzleId = "pz-owner-password";
    const result = validateChapterContent(broken, "chapter-01");
    expect(result.chapter).toBeNull();
    expect(result.errors.some((e) => e.includes("loginPuzzleId"))).toBe(true);
  });

  it("桌面图标引用不存在的文件时报错", () => {
    const broken = JSON.parse(JSON.stringify(base)) as Chapter;
    broken.accounts[0].desktop.icons.push("不存在.txt");
    const result = validateChapterContent(broken, "chapter-01");
    expect(result.chapter).toBeNull();
    expect(result.errors.some((e) => e.includes("不存在的文件"))).toBe(true);
  });

  it("非法 answer 类型时报错", () => {
    const broken = JSON.parse(JSON.stringify(base)) as unknown as { puzzles: Array<Record<string, unknown>> };
    broken.puzzles[0].answer = { type: "magic", value: "x" };
    const result = validateChapterContent(broken, "chapter-01");
    expect(result.chapter).toBeNull();
    expect(result.errors.some((e) => e.includes("answer"))).toBe(true);
  });

  it("image 文件缺少 src 时报错", () => {
    const broken = JSON.parse(JSON.stringify(base)) as Chapter;
    const image = broken.files.find((f) => f.type === "image")!;
    image.src = "";
    const result = validateChapterContent(broken, "chapter-01");
    expect(result.chapter).toBeNull();
    expect(result.errors.some((e) => e.includes("src"))).toBe(true);
  });

  it("parentId 指向不存在文件时报错", () => {
    const broken = JSON.parse(JSON.stringify(base)) as Chapter;
    broken.files.find((f) => f.id === "todo.txt")!.parentId = "no-such-folder";
    const result = validateChapterContent(broken, "chapter-01");
    expect(result.chapter).toBeNull();
    expect(result.errors.some((e) => e.includes("parentId"))).toBe(true);
  });

  it("zhouEmailInfo 不得包含 password 字段", () => {
    const broken = JSON.parse(JSON.stringify(base)) as unknown as {
      websites: Array<{ zhouEmailInfo: Record<string, unknown> }>;
    };
    broken.websites[0].zhouEmailInfo = {
      email: "zhouyi@dev-local.internal",
      password: "matchday99",
    };
    const result = validateChapterContent(broken, "chapter-01");
    expect(result.chapter).toBeNull();
    expect(result.errors.some((e) => e.includes("zhouEmailInfo") && e.includes("password"))).toBe(true);
  });

  it("websites[].ddos 非空 morse 与正数 timeLimitSec 校验", () => {
    const brokenEmpty = JSON.parse(JSON.stringify(base)) as unknown as {
      websites: Array<{ ddos: Record<string, unknown> }>;
    };
    brokenEmpty.websites[0].ddos.morse = "   ";
    const emptyResult = validateChapterContent(brokenEmpty, "chapter-01");
    expect(emptyResult.chapter).toBeNull();
    expect(emptyResult.errors.some((e) => e.includes("ddos.morse"))).toBe(true);

    const brokenLimit = JSON.parse(JSON.stringify(base)) as unknown as {
      websites: Array<{ ddos: Record<string, unknown> }>;
    };
    brokenLimit.websites[0].ddos.timeLimitSec = 0;
    const limitResult = validateChapterContent(brokenLimit, "chapter-01");
    expect(limitResult.chapter).toBeNull();
    expect(limitResult.errors.some((e) => e.includes("ddos.timeLimitSec"))).toBe(true);

    const brokenNegative = JSON.parse(JSON.stringify(base)) as unknown as {
      websites: Array<{ ddos: Record<string, unknown> }>;
    };
    brokenNegative.websites[0].ddos.timeLimitSec = -5;
    expect(validateChapterContent(brokenNegative, "chapter-01").errors.some((e) => e.includes("timeLimitSec"))).toBe(true);
  });

  it("websites[].ddos.puzzleId 指向不存在的谜题时报错", () => {
    const broken = JSON.parse(JSON.stringify(base)) as unknown as {
      websites: Array<{ ddos: Record<string, unknown> }>;
    };
    broken.websites[0].ddos.puzzleId = "pz-not-exist";
    const result = validateChapterContent(broken, "chapter-01");
    expect(result.chapter).toBeNull();
    expect(result.errors.some((e) => e.includes("ddos.puzzleId"))).toBe(true);
  });

  it("项目仓库字段非法（files/commits/issues/统计字段）时报错", () => {
    const emptyFileContent = JSON.parse(JSON.stringify(base)) as {
      websites: Array<{ projects: Array<{ files: Array<{ content: string }> }> }>;
    };
    emptyFileContent.websites[0].projects[0].files[0].content = "   ";
    const fileResult = validateChapterContent(emptyFileContent, "chapter-01");
    expect(fileResult.chapter).toBeNull();
    expect(fileResult.errors.some((e) => e.includes("files[0]"))).toBe(true);

    const badCommit = JSON.parse(JSON.stringify(base)) as {
      websites: Array<{ projects: Array<{ commits: Array<{ hash: string }> }> }>;
    };
    badCommit.websites[0].projects[0].commits[0].hash = "";
    const commitResult = validateChapterContent(badCommit, "chapter-01");
    expect(commitResult.chapter).toBeNull();
    expect(commitResult.errors.some((e) => e.includes("commits[0]"))).toBe(true);

    const badIssue = JSON.parse(JSON.stringify(base)) as unknown as {
      websites: Array<{ zhouProjects: Array<{ issues: Array<{ status: string }> }> }>;
    };
    badIssue.websites[0].zhouProjects[0].issues[0].status = "pending";
    const issueResult = validateChapterContent(badIssue, "chapter-01");
    expect(issueResult.chapter).toBeNull();
    expect(issueResult.errors.some((e) => e.includes("issues[0]"))).toBe(true);

    const badStats = JSON.parse(JSON.stringify(base)) as unknown as {
      websites: Array<{ projects: Array<Record<string, unknown>> }>;
    };
    badStats.websites[0].projects[0].stars = -1;
    badStats.websites[0].projects[0].files = "not-an-array";
    const statsResult = validateChapterContent(badStats, "chapter-01");
    expect(statsResult.chapter).toBeNull();
    expect(statsResult.errors.some((e) => e.includes("stars"))).toBe(true);
    expect(statsResult.errors.some((e) => e.includes("files 必须是数组"))).toBe(true);
  });

  it("v1.1 新字段校验：commits[].email / commits[].changes / forgePuzzle", () => {
    type RawWebsites = {
      websites: Array<{ projects: Array<Record<string, unknown>> }>;
    };
    const mutateProject = (mutate: (project: Record<string, unknown>) => void, dirName = "chapter-01"): string[] => {
      const raw = JSON.parse(JSON.stringify(base)) as unknown as RawWebsites;
      mutate(raw.websites[0].projects[0]);
      return validateChapterContent(raw, dirName).errors;
    };

    // email 非字符串
    expect(mutateProject((project) => {
      (project.commits as Array<Record<string, unknown>>)[0].email = 123;
    }).some((e) => e.includes("commits[0].email"))).toBe(true);

    // changes 非数组
    expect(mutateProject((project) => {
      (project.commits as Array<Record<string, unknown>>)[0].changes = "not-an-array";
    }).some((e) => e.includes("commits[0].changes 必须是数组"))).toBe(true);

    // changes[] 项非对象 / file 为空 / diff 非字符串 / additions 负数 / deletions 非数字
    const changeErrors = mutateProject((project) => {
      (project.commits as Array<Record<string, unknown>>)[0].changes = [
        "bad",
        { file: "  ", diff: "x", additions: -1, deletions: "2" },
        { file: "a.js", diff: 1, additions: 1, deletions: 0 },
      ];
    });
    expect(changeErrors.some((e) => e.includes("commits[0].changes[0] 必须是对象"))).toBe(true);
    expect(changeErrors.some((e) => e.includes("commits[0].changes[1].file"))).toBe(true);
    expect(changeErrors.some((e) => e.includes("commits[0].changes[1].additions"))).toBe(true);
    expect(changeErrors.some((e) => e.includes("commits[0].changes[1].deletions"))).toBe(true);
    expect(changeErrors.some((e) => e.includes("commits[0].changes[2].diff"))).toBe(true);

    // forgePuzzle：非对象 / puzzleId 不存在 / 必填文案为空 / solvedTag 非字符串
    expect(mutateProject((project) => {
      project.forgePuzzle = "not-an-object";
    }).some((e) => e.includes("forgePuzzle 必须是对象"))).toBe(true);

    expect(mutateProject((project) => {
      (project.forgePuzzle as Record<string, unknown>).puzzleId = "pz-missing";
    }).some((e) => e.includes("forgePuzzle.puzzleId"))).toBe(true);

    const forgeErrors = mutateProject((project) => {
      const forge = project.forgePuzzle as Record<string, unknown>;
      forge.buttonLabel = "";
      forge.confirmText = 1;
      delete forge.wrongText;
      forge.solvedFlag = "   ";
      forge.solvedTag = 5;
    });
    for (const key of ["buttonLabel", "confirmText", "wrongText", "solvedFlag", "solvedTag"]) {
      expect(forgeErrors.some((e) => e.includes(`forgePuzzle.${key}`)), key).toBe(true);
    }

    // 可选字段可整体缺省（向后兼容）
    const withoutOptional = JSON.parse(JSON.stringify(base)) as unknown as RawWebsites;
    const project = withoutOptional.websites[0].projects[0];
    delete project.forgePuzzle;
    for (const commit of project.commits as Array<Record<string, unknown>>) {
      delete commit.email;
      delete commit.changes;
    }
    expect(validateChapterContent(withoutOptional, "chapter-01").errors).toEqual([]);
  });

  it("clueEmail 非法结构/空 subject/空 text 时报错", () => {
    const notObject = JSON.parse(JSON.stringify(base)) as unknown as { clueEmail: unknown };
    notObject.clueEmail = "来自旧电脑的后续线索";
    const notObjectResult = validateChapterContent(notObject, "chapter-01");
    expect(notObjectResult.chapter).toBeNull();
    expect(notObjectResult.errors.some((e) => e.includes("clueEmail"))).toBe(true);

    const emptySubject = JSON.parse(JSON.stringify(base)) as {
      clueEmail: { subject: string; text: string };
    };
    emptySubject.clueEmail.subject = "   ";
    const subjectResult = validateChapterContent(emptySubject, "chapter-01");
    expect(subjectResult.chapter).toBeNull();
    expect(subjectResult.errors.some((e) => e.includes("clueEmail.subject"))).toBe(true);

    const emptyText = JSON.parse(JSON.stringify(base)) as {
      clueEmail: { subject: string; text: string };
    };
    emptyText.clueEmail.text = "";
    const textResult = validateChapterContent(emptyText, "chapter-01");
    expect(textResult.chapter).toBeNull();
    expect(textResult.errors.some((e) => e.includes("clueEmail.text"))).toBe(true);

    const wrongType = JSON.parse(JSON.stringify(base)) as unknown as {
      clueEmail: { subject: unknown; text: unknown };
    };
    wrongType.clueEmail = { subject: 1, text: null };
    const wrongTypeResult = validateChapterContent(wrongType, "chapter-01");
    expect(wrongTypeResult.chapter).toBeNull();
    expect(wrongTypeResult.errors.some((e) => e.includes("clueEmail.subject"))).toBe(true);
    expect(wrongTypeResult.errors.some((e) => e.includes("clueEmail.text"))).toBe(true);

    // clueEmail 为可选字段：移除后仍合法
    const without = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
    delete without.clueEmail;
    const withoutResult = validateChapterContent(without, "chapter-01");
    expect(withoutResult.errors).toEqual([]);
    expect(withoutResult.chapter).not.toBeNull();
  });

  it("非法章节会被 loadContentStore 跳过并记录错误", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "chapter-invalid-"));
    try {
      fs.mkdirSync(path.join(tmp, "chapters", "chapter-bad"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "chapters", "chapter-bad", "chapter.json"), "{ not json", "utf8");
      fs.mkdirSync(path.join(tmp, "chapters", "chapter-ok"), { recursive: true });
      fs.writeFileSync(path.join(tmp, "chapters", "chapter-ok", "chapter.json"), JSON.stringify(base), "utf8");
      const tmpStore = loadContentStore(tmp, silentLogger);
      // chapter-ok 的 id 是 chapter-01，与目录名不一致，也非法；两个目录都被跳过
      expect(tmpStore.chapters).toHaveLength(0);
      expect(tmpStore.errors).toHaveLength(2);

      // 修正目录名后应加载成功
      fs.renameSync(path.join(tmp, "chapters", "chapter-ok"), path.join(tmp, "chapters", "chapter-01"));
      const tmpStore2 = loadContentStore(tmp, silentLogger);
      expect(tmpStore2.chapters.map((c) => c.id)).toEqual(["chapter-01"]);
      expect(tmpStore2.errors).toHaveLength(1);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("resolveContentDir 解析顺序", () => {
  it("优先使用 CONTENT_DIR，其次 ./content，再次 ../content", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "content-resolve-"));
    try {
      fs.mkdirSync(path.join(root, "content", "chapters"), { recursive: true });
      fs.mkdirSync(path.join(root, "env-content", "chapters"), { recursive: true });
      const nested = path.join(root, "server");
      fs.mkdirSync(nested, { recursive: true });

      // 1) CONTENT_DIR 存在时优先
      const withEnv = resolveContentDir(nested, path.join(root, "env-content"));
      expect(withEnv).toEqual({ dir: path.join(root, "env-content"), source: "CONTENT_DIR" });

      // 2) 无 CONTENT_DIR，cwd 下有 ./content
      const withLocal = resolveContentDir(root, undefined);
      expect(withLocal).toEqual({ dir: path.join(root, "content"), source: "./content" });

      // 3) cwd 下没有，回退 ../content
      const withParent = resolveContentDir(nested, undefined);
      expect(withParent).toEqual({ dir: path.join(root, "content"), source: "../content" });

      // 4) 都不存在返回 null
      const empty = fs.mkdtempSync(path.join(os.tmpdir(), "content-empty-"));
      try {
        expect(resolveContentDir(empty, undefined)).toBeNull();
        // CONTENT_DIR 指向不存在目录时继续回退
        expect(resolveContentDir(root, path.join(root, "missing"))).toEqual({
          dir: path.join(root, "content"),
          source: "./content",
        });
      } finally {
        fs.rmSync(empty, { recursive: true, force: true });
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
