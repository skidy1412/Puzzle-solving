import { describe, expect, it } from "vitest";
import type { ChapterContent, Flags, GameFile, SceneConfig } from "../api/types";
import {
  fileScene,
  formatRealClock,
  getRealSceneId,
  getRecycleBinFiles,
  getSceneById,
  getSceneClock,
  getSceneDesktopEntries,
  getSceneEndFlag,
  getSceneFiles,
  getSceneRootFiles,
  getSceneTaskbarLabel,
  isSpecialIconId,
  reconcileSceneFlags,
  resolveActiveScene,
  specialIconLabel,
} from "./scenes";

const scenes: SceneConfig[] = [
  {
    id: "alpha",
    label: "旧笔记本",
    taskbarLabel: "2003 · 旧笔记本",
    wallpaper: "pitch-old",
    icons: ["folder-main", "recycle-bin", "mail", "gated-doc", "hidden-doc", "restored-file", "jump-pc-reenter"],
    clock: { mode: "fixed", text: "2003-01-01 03:00" },
  },
  {
    id: "beta",
    label: "新主机",
    taskbarLabel: "2026 · 新主机",
    wallpaper: "terminal-2026",
    icons: ["browser-2026", "jump-pc", "exe-return"],
    clock: { mode: "real" },
  },
];

const files: GameFile[] = [
  { id: "folder-main", accountId: "u1", parentId: null, scene: "alpha", type: "folder", name: "资料" },
  { id: "inner-doc", accountId: "u1", parentId: "folder-main", scene: "alpha", type: "text", name: "内文.txt", content: "x" },
  { id: "gated-doc", accountId: "u1", parentId: null, scene: "alpha", type: "text", name: "解锁.txt", content: "y", showIf: { flag: "opened" } },
  { id: "hidden-doc", accountId: "u1", parentId: null, scene: "alpha", type: "text", name: "隐藏.txt", content: "z", showIf: { flag: "secret" } },
  {
    id: "restored-file",
    accountId: "u1",
    parentId: "recycle-bin",
    scene: "alpha",
    type: "text",
    name: "\u00B2\u00E2\u00CA\u00D4.txt",
    content: "body",
    restore: { puzzleId: "pz-fake", flag: "fakeRestored" },
  },
  { id: "trash-temp", accountId: "u1", parentId: "recycle-bin", scene: "alpha", type: "text", name: "temp1.log", content: "" },
  { id: "exe-return", accountId: "u1", parentId: null, scene: "beta", type: "program", programId: "return-stub", name: "回程单元.exe", showIf: { flag: "given" } },
  { id: "beta-note", accountId: "u1", parentId: null, scene: "beta", type: "text", name: "便签.txt", content: "n" },
];

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-fake",
  title: "章节单元测试",
  boot: { lines: [] },
  accounts: [{ id: "u1", displayName: "测试", avatar: "owner", isGuest: true, loginPuzzleId: null }],
  files,
  puzzles: [],
  database: { name: "unit_db", databases: ["unit_db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
  scenes,
  mail: { mode: "open", title: "测试邮箱", accountLabel: "测试账户" },
  glitch: { toScene: "beta", flag: "glitched" },
  merge: { fileIds: ["gated-doc", "hidden-doc"], flag: "merged" },
  whiteCat: { twistTriggerFlag: "merged", twistSeenFlag: "seen", twistLines: ["line"] },
  jumpPc: {
    title: "跳转单元",
    reenter: { name: "再次前往", showIfFlag: "returned" },
  },
};

describe("场景解析与 flags 同步（M2 8.3.1/8.3.3）", () => {
  it("无 scenes 的章节返回 null（第一章保持原行为）", () => {
    expect(resolveActiveScene({ ...content, scenes: undefined }, {})).toBeNull();
    expect(reconcileSceneFlags({ ...content, scenes: undefined }, {})).toBeNull();
  });

  it("按 flags.activeScene 解析当前场景，缺失/非法回退首场景", () => {
    expect(resolveActiveScene(content, {})?.id).toBe("alpha");
    expect(resolveActiveScene(content, { activeScene: "beta" })?.id).toBe("beta");
    expect(resolveActiveScene(content, { activeScene: "unknown" })?.id).toBe("alpha");
    expect(getSceneById(content, "beta")?.label).toBe("新主机");
    expect(getRealSceneId(content)).toBe("beta");
  });

  it("reconcileSceneFlags：以 activeScene 为准同步 on2026", () => {
    expect(reconcileSceneFlags(content, {})).toEqual({ activeScene: "alpha" });
    expect(reconcileSceneFlags(content, { activeScene: "alpha" })).toBeNull();
    expect(reconcileSceneFlags(content, { activeScene: "beta" })).toEqual({ on2026: true });
    expect(reconcileSceneFlags(content, { activeScene: "beta", on2026: true })).toBeNull();
    expect(reconcileSceneFlags(content, { activeScene: "beta", on2026: false })).toEqual({ on2026: true });
    expect(reconcileSceneFlags(content, { activeScene: "alpha", on2026: true })).toEqual({ on2026: false });
    // activeScene 非法但 on2026 为真 → 修正为真实 2026 场景（on2026 已一致，无需重复写入）
    expect(reconcileSceneFlags(content, { activeScene: "bogus", on2026: true })).toEqual({
      activeScene: "beta",
    });
  });

  it("任务栏标识优先 taskbarLabel", () => {
    expect(getSceneTaskbarLabel(scenes[0] ?? null)).toBe("2003 · 旧笔记本");
    expect(getSceneTaskbarLabel({ ...scenes[0]!, taskbarLabel: "" })).toBe("旧笔记本");
    expect(getSceneTaskbarLabel(null)).toBeNull();
  });
});

describe("场景时钟（M2 8.3.1/8.3.5）", () => {
  const now = new Date(2026, 11, 20, 9, 5, 30);

  it("fixed 显示固定文本；real 显示现实时间（HH:MM）", () => {
    expect(formatRealClock(now)).toBe("09:05");
    expect(getSceneClock(scenes[0]!, content, {}, now)).toEqual({ text: "2003-01-01 03:00", isReal: false });
    expect(getSceneClock(scenes[1]!, content, {}, now)).toEqual({ text: "09:05", isReal: true });
  });

  it("章末 flag（合并）为 true 后，默认场景时钟切到现实时间", () => {
    expect(getSceneEndFlag(content)).toBe("merged");
    expect(getSceneClock(scenes[0]!, content, { merged: true }, now)).toEqual({ text: "09:05", isReal: true });
    // 非默认场景的 fixed 时钟不受章末 flag 影响
    const fixedBeta: SceneConfig = { ...scenes[1]!, clock: { mode: "fixed", text: "2099-01-01 00:00" } };
    expect(getSceneClock(fixedBeta, content, { merged: true }, now)).toEqual({ text: "2099-01-01 00:00", isReal: false });
  });

  it("无场景时返回现实时间", () => {
    expect(getSceneClock(null, content, {}, now)).toEqual({ text: "09:05", isReal: true });
  });

  it("M2 v0.3（10.3）：章末/清理 flag（如 filesRescued）优先于合并 flag 决定时钟跳转", () => {
    const withCleanupAndEnd: ChapterContent = {
      ...content,
      chapterEnd: { flag: "rescuedFlag", repoId: "repo-unit" },
      cleanup: {
        triggerFlag: "seen",
        flag: "rescuedFlag",
        requiredFileIds: ["a", "b"],
        targetIconId: "floppy-a",
        durationSec: 30,
      },
    };
    expect(getSceneEndFlag(withCleanupAndEnd)).toBe("rescuedFlag");
    // 仅完成合并/看过反转：时钟仍为固定剧情时间
    expect(getSceneClock(scenes[0]!, withCleanupAndEnd, { merged: true, seen: true }, now)).toEqual({
      text: "2003-01-01 03:00",
      isReal: false,
    });
    // 清理成功（filesRescued 类 flag 为 true）：时钟切到现实时间
    expect(getSceneClock(scenes[0]!, withCleanupAndEnd, { merged: true, rescuedFlag: true }, now)).toEqual({
      text: "09:05",
      isReal: true,
    });
    // 仅配置 cleanup（无 chapterEnd）时同样以 cleanup.flag 为准
    const cleanupOnly: ChapterContent = { ...content, chapterEnd: undefined, cleanup: withCleanupAndEnd.cleanup };
    expect(getSceneEndFlag(cleanupOnly)).toBe("rescuedFlag");
    // cleanup.flag 与 chapterEnd.flag 不同时，时钟以清理存活 flag 为准（10.3）
    const different: ChapterContent = {
      ...content,
      chapterEnd: { flag: "endOnly" },
      cleanup: { ...withCleanupAndEnd.cleanup!, flag: "cleanupOnlyFlag" },
    };
    expect(getSceneEndFlag(different)).toBe("cleanupOnlyFlag");
    expect(getSceneClock(scenes[0]!, different, { merged: true, endOnly: true }, now)).toEqual({
      text: "2003-01-01 03:00",
      isReal: false,
    });
    expect(getSceneClock(scenes[0]!, different, { cleanupOnlyFlag: true }, now)).toEqual({
      text: "09:05",
      isReal: true,
    });
  });

  it("M2 v0.3（10.2）：floppy-a 是内置特殊图标", () => {
    expect(isSpecialIconId("floppy-a")).toBe(true);
    expect(specialIconLabel("floppy-a", content)).toBe("A: 软盘");
  });
});

describe("场景桌面图标与文件过滤（M2 8.3.1）", () => {
  it("内置特殊图标与文件按 scenes[].icons 顺序排列，showIf 不满足的隐藏", () => {
    const entries = getSceneDesktopEntries(content, scenes[0]!, "u1", {});
    expect(entries.map((entry) => entry.id)).toEqual(["folder-main", "recycle-bin", "mail"]);
    expect(entries.find((entry) => entry.id === "recycle-bin")).toEqual({
      kind: "special",
      id: "recycle-bin",
      name: "回收站",
    });
    expect(entries.find((entry) => entry.id === "mail")?.name).toBe("邮件");
    expect(isSpecialIconId("recycle-bin")).toBe(true);
    expect(isSpecialIconId("folder-main")).toBe(false);
    expect(specialIconLabel("jump-pc-reenter", content)).toBe("再次前往");
  });

  it("showIf 满足后 gated-doc 出现在 icons 指定位置", () => {
    const entries = getSceneDesktopEntries(content, scenes[0]!, "u1", { opened: true });
    expect(entries.map((entry) => entry.id)).toEqual(["folder-main", "recycle-bin", "mail", "gated-doc"]);
  });

  it("jump-pc-reenter 仅在 returned 时显示", () => {
    const entries = getSceneDesktopEntries(content, scenes[0]!, "u1", { returned: true });
    expect(entries.some((entry) => entry.id === "jump-pc-reenter")).toBe(true);
    expect(entries.find((entry) => entry.id === "jump-pc-reenter")?.name).toBe("再次前往");
  });

  it("还原后的回收站文件回到场景桌面根并追加在 icons 之后", () => {
    const restoredFlags: Flags = { fakeRestored: true, "restoredName:restored-file": "测试稿" };
    const entries = getSceneDesktopEntries(content, scenes[0]!, "u1", restoredFlags);
    const restored = entries.find((entry) => entry.id === "restored-file");
    expect(restored?.kind).toBe("file");
    expect(restored?.name).toBe("测试稿.txt");
    expect(entries.map((entry) => entry.id)).toEqual(["folder-main", "recycle-bin", "mail", "restored-file"]);
    expect(getSceneRootFiles(content, scenes[0]!, "u1", restoredFlags).map((file) => file.id)).toContain("restored-file");
  });

  it("回收站列表只含 parentId=recycle-bin 且未还原文件", () => {
    expect(
      getRecycleBinFiles(content, scenes[0]!, "u1", {})
        .map((file) => file.id)
        .sort(),
    ).toEqual(["restored-file", "trash-temp"]);
    expect(
      getRecycleBinFiles(content, scenes[0]!, "u1", { fakeRestored: true }).map((file) => file.id),
    ).toEqual(["trash-temp"]);
  });

  it("其他场景（2026）只显示本场景文件与特殊图标", () => {
    const entries = getSceneDesktopEntries(content, scenes[1]!, "u1", {});
    expect(entries.map((entry) => entry.id)).toEqual(["browser-2026", "jump-pc", "beta-note"]);
    const given = getSceneDesktopEntries(content, scenes[1]!, "u1", { given: true });
    expect(given.map((entry) => entry.id)).toEqual(["browser-2026", "jump-pc", "exe-return", "beta-note"]);
  });

  it("getSceneFiles 按 scene 过滤（含子文件夹文件）", () => {
    expect(getSceneFiles(content, scenes[0]!, "u1", { opened: true }).map((file) => file.id)).toContain("inner-doc");
    expect(getSceneFiles(content, scenes[1]!, "u1", {}).map((file) => file.id)).not.toContain("inner-doc");
    expect(fileScene(content, files[0]!)).toBe("alpha");
    expect(fileScene(prepareContentWithoutScenes(), { ...(files[0] as GameFile), scene: undefined })).toBe("");
  });
});

function prepareContentWithoutScenes(): ChapterContent {
  return { ...content, scenes: undefined };
}
