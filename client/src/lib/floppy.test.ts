import { describe, expect, it } from "vitest";
import type { ChapterContent, GameFile, SceneConfig } from "../api/types";
import { findAccountFile, getAccountFiles } from "./files";
import { applyFloppyRestoreOverlay, isFloppyFileRestored } from "./restore";
import {
  FLOPPY_ROOT_ID,
  getFloppyFiles,
  getSceneDesktopEntries,
  getSceneRootFiles,
  isSpecialIconId,
  specialIconKey,
  specialIconLabel,
} from "./scenes";

const secretBody = "恢复后才应可见的正文";

const floppyFile: GameFile = {
  id: "secret-doc",
  accountId: "u1",
  parentId: FLOPPY_ROOT_ID,
  scene: "old",
  type: "text",
  name: "~$tmp",
  content: secretBody,
  meta: { size: 99, modifiedAt: "2001-01-01 00:00" },
  floppyRestore: { menuLabel: "取消删除", resultName: "recovered.txt", flag: "fakeRecovered" },
};

const readmeFile: GameFile = {
  id: "floppy-readme",
  accountId: "u1",
  parentId: FLOPPY_ROOT_ID,
  scene: "old",
  type: "text",
  name: "README.txt",
  content: "说明",
};

const rootFile: GameFile = {
  id: "root-note",
  accountId: "u1",
  parentId: null,
  scene: "old",
  type: "text",
  name: "便签.txt",
  content: "x",
};

const scene: SceneConfig = {
  id: "old",
  label: "旧机",
  wallpaper: "pitch-old",
  icons: ["root-note", "floppy-a", "secret-doc"],
  clock: { mode: "fixed", text: "2001-01-01 00:00" },
};

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-fake",
  title: "单元测试",
  boot: { lines: [] },
  accounts: [{ id: "u1", displayName: "测试", avatar: "owner", isGuest: true, loginPuzzleId: null }],
  files: [floppyFile, readmeFile, rootFile],
  puzzles: [],
  database: { name: "db", databases: [], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  scenes: [scene],
};

describe("A: 软盘 特殊图标与虚拟目录", () => {
  it("floppy-a 是内置特殊图标：显示名与像素图标", () => {
    expect(isSpecialIconId("floppy-a")).toBe(true);
    expect(specialIconLabel("floppy-a", content)).toBe("A: 软盘");
    expect(specialIconKey("floppy-a")).toBe("floppy");
    const entries = getSceneDesktopEntries(content, scene, "u1", {});
    expect(entries.map((entry) => entry.id)).toEqual(["root-note", "floppy-a"]);
    expect(entries[1]).toEqual({ kind: "special", id: "floppy-a", name: "A: 软盘" });
  });

  it("软盘目录列出 parentId=floppy-a 的文件（按名称排序），恢复后不再列出", () => {
    expect(getFloppyFiles(content, scene, "u1", {}).map((file) => file.id)).toEqual(["secret-doc", "floppy-readme"]);
    expect(getFloppyFiles(content, scene, "u1", { fakeRecovered: true }).map((file) => file.id)).toEqual([
      "floppy-readme",
    ]);
  });
});

describe("A: 软盘 取消删除恢复覆盖", () => {
  it("未恢复：视为 0 字节空文件，不暴露正文与原始大小；不显示在桌面根", () => {
    expect(isFloppyFileRestored(floppyFile, {})).toBe(false);
    const hidden = applyFloppyRestoreOverlay(floppyFile, {});
    expect(hidden.parentId).toBe(FLOPPY_ROOT_ID);
    expect(hidden.name).toBe("~$tmp");
    expect(hidden.content).toBe("");
    expect(hidden.meta?.size).toBe(0);
    expect(floppyFile.content).toBe(secretBody); // 入参未被修改

    const files = getAccountFiles(content, "u1", {});
    const viaAccount = findAccountFile(content, "u1", {}, "secret-doc");
    expect(viaAccount?.content).toBe("");
    expect(viaAccount?.parentId).toBe(FLOPPY_ROOT_ID);
    expect(files.some((file) => file.content === secretBody)).toBe(false);

    const desktopIds = getSceneDesktopEntries(content, scene, "u1", {}).map((entry) => entry.id);
    expect(desktopIds).toEqual(["root-note", "floppy-a"]);
    expect(getSceneRootFiles(content, scene, "u1", {}).map((file) => file.id)).toEqual(["root-note"]);
  });

  it("恢复后：回到桌面根、显示名改为 resultName、正文可读；软盘目录不再列出", () => {
    expect(isFloppyFileRestored(floppyFile, { fakeRecovered: true })).toBe(true);
    const restored = applyFloppyRestoreOverlay(floppyFile, { fakeRecovered: true });
    expect(restored.parentId).toBeNull();
    expect(restored.name).toBe("recovered.txt");
    expect(restored.content).toBe(secretBody);

    const viaAccount = findAccountFile(content, "u1", { fakeRecovered: true }, "secret-doc");
    expect(viaAccount?.parentId).toBeNull();
    expect(viaAccount?.name).toBe("recovered.txt");
    expect(viaAccount?.content).toBe(secretBody);

    const desktop = getSceneDesktopEntries(content, scene, "u1", { fakeRecovered: true });
    expect(desktop.map((entry) => entry.id)).toEqual(["root-note", "floppy-a", "secret-doc"]);
    const entry = desktop.find((item) => item.id === "secret-doc");
    expect(entry?.kind).toBe("file");
    expect(entry?.name).toBe("recovered.txt");
    // 排在 icons 指定的位置（在 floppy-a 之后）
    expect(desktop.map((item) => item.id).indexOf("secret-doc")).toBeGreaterThan(desktop.map((item) => item.id).indexOf("floppy-a"));
    expect(getFloppyFiles(content, scene, "u1", { fakeRecovered: true }).map((file) => file.id)).toEqual([
      "floppy-readme",
    ]);
  });

  it("无 floppyRestore 配置的文件不受影响", () => {
    expect(applyFloppyRestoreOverlay(readmeFile, {})).toBe(readmeFile);
    expect(applyFloppyRestoreOverlay(readmeFile, { fakeRecovered: true })).toBe(readmeFile);
    expect(isFloppyFileRestored(readmeFile, { fakeRecovered: true })).toBe(false);
  });
});
