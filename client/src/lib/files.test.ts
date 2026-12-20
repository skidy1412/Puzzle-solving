import { describe, expect, it } from "vitest";
import type { ChapterContent, GameFile } from "../api/types";
import {
  CAPTURE_FILE_ID,
  fileModifiedLabel,
  fileSizeLabel,
  fileTypeLabel,
  findAccountFile,
  getAccountFiles,
  getDesktopEntries,
  isAdFlyerFile,
  isShowIfSatisfied,
  parseMachineId,
} from "./files";

const files: GameFile[] = [
  { id: "guest-note", accountId: "guest", parentId: null, type: "text", name: "便签.txt", content: "abc" },
  { id: "guest-folder", accountId: "guest", parentId: null, type: "folder", name: "资料" },
  { id: "guest-inner", accountId: "guest", parentId: "guest-folder", type: "text", name: "内部.txt", content: "inner" },
  { id: "owner-note", accountId: "owner", parentId: null, type: "text", name: "笔记.txt", content: "owner only" },
  { id: "owner-ad", accountId: "owner", parentId: null, type: "text", name: "广告单页.txt", content: "广告" },
  {
    id: "owner-shot",
    accountId: "owner",
    parentId: null,
    type: "image",
    name: "旧截图.png",
    src: "/content-assets/chapter-01/debug_screenshot.png",
    meta: { modifiedAt: "2003-02-15 23:12", description: "早期项目调试界面" },
  },
];

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-01",
  title: "测试章节",
  boot: { lines: [{ text: "Machine ID: dev-lin-0713" }, { text: "other" }] },
  accounts: [
    {
      id: "guest",
      displayName: "访客",
      avatar: "guest",
      isGuest: true,
      loginPuzzleId: null,
      desktop: { wallpaper: "classic-blue", icons: ["guest-folder"] },
    },
    {
      id: "owner",
      displayName: "Owner",
      avatar: "owner",
      isGuest: false,
      loginPuzzleId: "pz-owner",
      desktop: { wallpaper: "classic-teal", icons: ["owner-note", "owner-shot"] },
    },
  ],
  files,
  puzzles: [],
  database: { name: "demo_db", databases: ["demo_db"], tables: [] },
  emails: [],
  websites: [
    {
      domain: "http://codehub.internal",
      title: "CodeHub",
      accounts: [],
      projects: [],
      zhouProjects: [],
      capture: { fileName: "capture.txt", content: "packet dump" },
    },
  ],
  hints: [],
};

describe("getAccountFiles 与动态 capture.txt", () => {
  it("只返回当前账户文件，不包含其他账户文件", () => {
    const guestFiles = getAccountFiles(content, "guest", {});
    expect(guestFiles.map((f) => f.id)).toEqual(["guest-note", "guest-folder", "guest-inner"]);
    expect(findAccountFile(content, "guest", {}, "owner-note")).toBeNull();
  });

  it("packetCaptured 为 true 时动态加入 capture.txt（属于当前账户桌面）", () => {
    const before = getAccountFiles(content, "owner", {});
    expect(before.some((f) => f.name === "capture.txt")).toBe(false);

    const after = getAccountFiles(content, "owner", { packetCaptured: true });
    const capture = after.find((f) => f.id === CAPTURE_FILE_ID);
    expect(capture).toBeDefined();
    expect(capture?.name).toBe("capture.txt");
    expect(capture?.parentId).toBeNull();
    expect(capture?.accountId).toBe("owner");
    expect(capture?.content).toBe("packet dump");
    expect(findAccountFile(content, "owner", { packetCaptured: true }, CAPTURE_FILE_ID)?.name).toBe("capture.txt");
  });
});

describe("getDesktopEntries", () => {
  it("按 desktop.icons 顺序排列，未列出的桌面根文件追加在后", () => {
    const guestEntries = getDesktopEntries(content, content.accounts[0]!, {});
    expect(guestEntries.map((f) => f.id)).toEqual(["guest-folder", "guest-note"]);
  });

  it("抓包后 capture.txt 出现在桌面末尾", () => {
    const ownerEntries = getDesktopEntries(content, content.accounts[1]!, { packetCaptured: true });
    expect(ownerEntries.map((f) => f.id)).toEqual(["owner-note", "owner-shot", "owner-ad", CAPTURE_FILE_ID]);
  });
});

describe("文件展示辅助", () => {
  it("识别 广告单页.txt（按名称或 id）", () => {
    expect(isAdFlyerFile(files[4]!)).toBe(true);
    expect(isAdFlyerFile({ ...files[4]!, id: "x", name: "广告单页.txt" })).toBe(true);
    expect(isAdFlyerFile(files[0]!)).toBe(false);
  });

  it("类型与大小/时间显示", () => {
    expect(fileTypeLabel("folder")).toBe("文件夹");
    expect(fileTypeLabel("text")).toBe("文本文件");
    expect(fileTypeLabel("image")).toBe("图片文件");
    expect(fileSizeLabel(files[0]!)).toBe("3 字节");
    expect(fileSizeLabel(files[1]!)).toBe("—");
    expect(fileSizeLabel(files[5]!)).toBe("—");
    expect(fileSizeLabel({ ...files[5]!, meta: { size: 1234 } })).toBe("1234 字节");
    expect(fileModifiedLabel(files[5]!)).toBe("2003-02-15 23:12");
    expect(fileModifiedLabel(files[0]!)).toBe("—");
  });
});

describe("parseMachineId", () => {
  it("从开机画面行解析机器编号，不硬编码", () => {
    expect(parseMachineId(content.boot.lines)).toBe("dev-lin-0713");
    expect(parseMachineId([{ text: "Memory Test OK" }])).toBeNull();
    expect(parseMachineId([])).toBeNull();
  });
});

describe("showIf 条件可见文件（M2）", () => {
  const gatedContent: ChapterContent = {
    ...content,
    files: [
      ...files,
      {
        id: "backup.img",
        accountId: "owner",
        parentId: null,
        type: "program",
        name: "backup.img",
        showIf: { flag: "demoDownloaded" },
      },
      {
        id: "always.txt",
        accountId: "owner",
        parentId: null,
        type: "text",
        name: "always.txt",
        content: "x",
        showIf: { flag: "demoMode", equals: "special" },
      },
    ],
    accounts: [
      content.accounts[0]!,
      {
        ...content.accounts[1]!,
        desktop: { wallpaper: "classic-teal", icons: ["always.txt", "owner-note", "backup.img"] },
      },
    ],
  };

  it("equals 缺省为 true，仅严格等于 true 时可见", () => {
    expect(isShowIfSatisfied(undefined, {})).toBe(true);
    expect(isShowIfSatisfied({ flag: "demoDownloaded" }, {})).toBe(false);
    expect(isShowIfSatisfied({ flag: "demoDownloaded" }, { demoDownloaded: false })).toBe(false);
    expect(isShowIfSatisfied({ flag: "demoDownloaded" }, { demoDownloaded: true })).toBe(true);
  });

  it("equals 指定其他值时按严格相等判断", () => {
    expect(isShowIfSatisfied({ flag: "demoMode", equals: "special" }, { demoMode: "special" })).toBe(true);
    expect(isShowIfSatisfied({ flag: "demoMode", equals: "special" }, { demoMode: true })).toBe(false);
    expect(isShowIfSatisfied({ flag: "demoMode", equals: "special" }, {})).toBe(false);
  });

  it("条件不满足的文件不出现在账户文件与桌面图标中；满足后按 icons 顺序出现", () => {
    const owner = gatedContent.accounts[1]!;
    const hiddenIds = getAccountFiles(gatedContent, "owner", {}).map((f) => f.id);
    expect(hiddenIds).not.toContain("backup.img");
    expect(hiddenIds).not.toContain("always.txt");

    const desktopHidden = getDesktopEntries(gatedContent, owner, {});
    expect(desktopHidden.map((f) => f.id)).not.toContain("backup.img");

    const flags = { demoDownloaded: true, demoMode: "special" };
    const visible = getAccountFiles(gatedContent, "owner", flags);
    expect(visible.map((f) => f.id)).toContain("backup.img");
    expect(visible.map((f) => f.id)).toContain("always.txt");

    const desktopVisible = getDesktopEntries(gatedContent, owner, flags);
    expect(desktopVisible.map((f) => f.id)).toEqual([
      "always.txt",
      "owner-note",
      "backup.img",
      "owner-ad",
      "owner-shot",
    ]);
  });

  it("BUG-416-02：program 文件（如 猫.exe）同样受 showIf 过滤，findAccountFile 不可见", () => {
    const programGated: ChapterContent = {
      ...gatedContent,
      files: [
        ...gatedContent.files,
        {
          id: "cat.exe",
          accountId: "owner",
          parentId: null,
          type: "program",
          name: "猫.exe",
          programId: "cat-exe",
          showIf: { flag: "endingSeen" },
        },
      ],
    };
    expect(getAccountFiles(programGated, "owner", {}).some((f) => f.programId === "cat-exe")).toBe(false);
    expect(findAccountFile(programGated, "owner", {}, "cat.exe")).toBeNull();
    expect(getDesktopEntries(programGated, programGated.accounts[1]!, {}).map((f) => f.id)).not.toContain("cat.exe");
    expect(getAccountFiles(programGated, "owner", { endingSeen: true }).some((f) => f.programId === "cat-exe")).toBe(true);
    expect(findAccountFile(programGated, "owner", { endingSeen: true }, "cat.exe")?.name).toBe("猫.exe");
  });

  it("新文件类型标签与图标映射", () => {
    expect(fileTypeLabel("archive")).toBe("压缩文件");
    expect(fileTypeLabel("worksheet")).toBe("表格文件");
    expect(fileTypeLabel("program")).toBe("程序");
  });
});
