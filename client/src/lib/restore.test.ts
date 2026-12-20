import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChapterContent, GameFile } from "../api/types";
import { findAccountFile, getAccountFiles } from "./files";
import {
  UNREADABLE_FILENAME_MESSAGE,
  applyRestoreOverlay,
  buildEncodingPreviews,
  buildRestoredFileName,
  decodeBytesWithEncoding,
  isFileRestored,
  latin1BytesToString,
  normalizeEncodingLabel,
  restoredNameFlagKey,
  restoreFlagKey,
  splitExtension,
  stringToLatin1Bytes,
} from "./restore";

/** 单元测试用假数据：GBK 字节（B2 E2 CA D4）按 Latin-1 显示为 4 个字符 + 扩展名（并非章节谜题答案）。 */
const FAKE_GARBLED_NAME = "\u00B2\u00E2\u00CA\u00D4.txt";
const FAKE_GBK_TEXT = "\u6D4B\u8BD5.txt";

const restoreFile: GameFile = {
  id: "fake-garbled",
  accountId: "u1",
  parentId: "recycle-bin",
  type: "text",
  name: FAKE_GARBLED_NAME,
  content: "正文",
  restore: {
    puzzleId: "pz-fake-restore",
    renamePrompt: "输入文件名：",
    wrongText: "不对。",
    flag: "fakeMemoRestored",
  },
};

const content: ChapterContent = {
  schemaVersion: 1,
  id: "chapter-fake",
  title: "单元测试",
  boot: { lines: [] },
  accounts: [{ id: "u1", displayName: "测试", avatar: "owner", isGuest: true, loginPuzzleId: null }],
  files: [restoreFile],
  puzzles: [],
  database: { name: "unit_db", databases: ["unit_db"], tables: [] },
  emails: [],
  websites: [],
  hints: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("文件扩展名与还原显示名", () => {
  it("拆分扩展名并拼接玩家输入（去首尾空白）", () => {
    expect(splitExtension("a.txt")).toEqual({ base: "a", ext: ".txt" });
    expect(splitExtension("noext")).toEqual({ base: "noext", ext: "" });
    expect(splitExtension(".hidden")).toEqual({ base: ".hidden", ext: "" });
    expect(buildRestoredFileName("  新名字  ", FAKE_GARBLED_NAME)).toBe("新名字.txt");
    expect(buildRestoredFileName(" 无扩展名 ", "readme")).toBe("无扩展名");
  });

  it("还原标志键：restore.flag 优先，否则 restored:<puzzleId>", () => {
    expect(restoreFlagKey(restoreFile.restore!)).toBe("fakeMemoRestored");
    expect(restoreFlagKey({ puzzleId: "pz-x" })).toBe("restored:pz-x");
    expect(restoredNameFlagKey("f1")).toBe("restoredName:f1");
    expect(UNREADABLE_FILENAME_MESSAGE.length).toBeGreaterThan(0);
  });

  it("applyRestoreOverlay：未还原不变；还原后回到根目录并用玩家输入 + 原扩展名显示", () => {
    expect(applyRestoreOverlay(restoreFile, {})).toBe(restoreFile);
    const restored = applyRestoreOverlay(restoreFile, {
      fakeMemoRestored: true,
      "restoredName:fake-garbled": "  草稿  ",
    });
    expect(restored.parentId).toBeNull();
    expect(restored.name).toBe("草稿.txt");
    expect(isFileRestored(restoreFile, { fakeMemoRestored: true })).toBe(true);
  });

  it("getAccountFiles / findAccountFile 应用还原覆盖并保留 showIf 过滤", () => {
    const before = getAccountFiles(content, "u1", {});
    expect(before.find((file) => file.id === "fake-garbled")?.parentId).toBe("recycle-bin");
    const after = getAccountFiles(content, "u1", {
      fakeMemoRestored: true,
      "restoredName:fake-garbled": "草稿",
    });
    const found = findAccountFile(content, "u1", {
      fakeMemoRestored: true,
      "restoredName:fake-garbled": "草稿",
    }, "fake-garbled");
    expect(after.find((file) => file.id === "fake-garbled")?.parentId).toBeNull();
    expect(found?.name).toBe("草稿.txt");
  });
});

describe("编码转换预览（M2 8.3.1）", () => {
  it("Latin-1 字节映射可逆，编码标签归一化", () => {
    const bytes = stringToLatin1Bytes(FAKE_GARBLED_NAME);
    expect(bytes[0]).toBe(0xb2);
    expect(latin1BytesToString(bytes)).toBe(FAKE_GARBLED_NAME);
    expect(normalizeEncodingLabel("Latin-1")).toBe("latin1");
    expect(normalizeEncodingLabel("latin1")).toBe("latin1");
    expect(normalizeEncodingLabel("GBK")).toBe("gbk");
    expect(normalizeEncodingLabel("gb2312")).toBe("gbk");
    expect(normalizeEncodingLabel("utf-8")).toBe("utf8");
  });

  it("按 GBK / Latin-1 计算预览：GBK 解码出中文，Latin-1 保持乱码", () => {
    const previews = buildEncodingPreviews(FAKE_GARBLED_NAME, "latin1", ["GBK", "Latin-1"]);
    expect(previews).toHaveLength(2);
    expect(previews[0]).toEqual({ encoding: "GBK", text: FAKE_GBK_TEXT, supported: true });
    expect(previews[1]).toEqual({ encoding: "Latin-1", text: FAKE_GARBLED_NAME, supported: true });
  });

  it("未知/不支持的编码返回 supported=false，不抛出异常", () => {
    const previews = buildEncodingPreviews(FAKE_GARBLED_NAME, "latin1", ["no-such-encoding-xyz"]);
    expect(previews[0]).toEqual({ encoding: "no-such-encoding-xyz", text: null, supported: false });
    expect(decodeBytesWithEncoding(new Uint8Array([0x41]), "no-such-encoding-xyz")).toEqual({
      text: null,
      supported: false,
    });
  });

  it("TextDecoder('gbk') 不可用时回退 gb18030", () => {
    const Original = globalThis.TextDecoder;
    class FakeTextDecoder {
      private inner: { decode: (bytes: Uint8Array) => string };
      constructor(label?: string) {
        if (label === "gbk") throw new RangeError("gbk not supported in test");
        this.inner = new Original(label);
      }
      decode(bytes: Uint8Array): string {
        return this.inner.decode(bytes);
      }
    }
    vi.stubGlobal("TextDecoder", FakeTextDecoder as unknown as typeof TextDecoder);
    const result = decodeBytesWithEncoding(stringToLatin1Bytes(FAKE_GARBLED_NAME), "gbk");
    expect(result).toEqual({ text: FAKE_GBK_TEXT, supported: true });
  });

  it("空目标列表返回空数组；源编码与目标相同直接返回原文件名", () => {
    expect(buildEncodingPreviews(FAKE_GARBLED_NAME, "latin1", undefined)).toEqual([]);
    expect(buildEncodingPreviews(FAKE_GARBLED_NAME, "latin1", ["latin-1"])).toEqual([
      { encoding: "latin-1", text: FAKE_GARBLED_NAME, supported: true },
    ]);
  });
});
