import { describe, expect, it } from "vitest";
import type { GameFile } from "../api/types";
import { canExplorerGoUp } from "./FileExplorer";

const folder: GameFile = {
  id: "work",
  accountId: "u1",
  parentId: null,
  type: "folder",
  name: "工作文件夹",
};

describe("BUG-306-05：文件管理器“↑ 向上 / 此电脑”可用条件", () => {
  it("桌面根目录（无当前文件夹且非虚拟根）不可用", () => {
    expect(canExplorerGoUp(null, false, false)).toBe(false);
  });

  it("普通文件夹内可用", () => {
    expect(canExplorerGoUp(folder, false, false)).toBe(true);
  });

  it("回收站根目录可返回桌面", () => {
    expect(canExplorerGoUp(null, true, false)).toBe(true);
  });

  it("A: 软盘根目录可返回桌面（与“此电脑”一致）", () => {
    expect(canExplorerGoUp(null, false, true)).toBe(true);
  });
});
