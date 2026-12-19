import type { Account, ChapterContent, Flags, GameFile, GameFileType } from "../api/types";
import { utf8ByteLength } from "./format";

/**
 * 虚拟文件系统辅助函数：按账户过滤文件、桌面图标排序、动态 capture.txt。
 */

export const CAPTURE_FILE_ID = "__virtual_capture__";
export const AD_FLYER_NAME = "广告单页.txt";

/** 动态文件：抓包完成后出现在当前登录系统账户桌面的 capture.txt。 */
export function getVirtualFiles(content: ChapterContent, flags: Flags | undefined | null): GameFile[] {
  const files: GameFile[] = [];
  if (flags?.packetCaptured === true) {
    const capture = content.websites?.[0]?.capture;
    if (capture && capture.fileName) {
      files.push({
        id: CAPTURE_FILE_ID,
        accountId: "",
        parentId: null,
        type: "text",
        name: capture.fileName,
        content: capture.content,
        meta: { description: "网络抓包记录" },
      });
    }
  }
  return files;
}

/** 当前系统账户可访问的全部文件（含动态文件）。 */
export function getAccountFiles(
  content: ChapterContent,
  accountId: string,
  flags: Flags | undefined | null,
): GameFile[] {
  const own = (content.files ?? []).filter((file) => file.accountId === accountId);
  const virtual = getVirtualFiles(content, flags).map((file) => ({ ...file, accountId }));
  return [...own, ...virtual];
}

/** 按 id 查找当前账户可见文件（含动态文件）。 */
export function findAccountFile(
  content: ChapterContent,
  accountId: string,
  flags: Flags | undefined | null,
  fileId: string,
): GameFile | null {
  const files = getAccountFiles(content, accountId, flags);
  return files.find((file) => file.id === fileId) ?? null;
}

/**
 * 桌面图标条目：按 account.desktop.icons 顺序排列；
 * 未列入 icons 的桌面根文件（如动态出现的 capture.txt）追加在末尾，确保不会缺失。
 */
export function getDesktopEntries(
  content: ChapterContent,
  account: Account,
  flags: Flags | undefined | null,
): GameFile[] {
  const files = getAccountFiles(content, account.id, flags);
  const byId = new Map(files.map((file) => [file.id, file]));
  const ordered: GameFile[] = [];
  const seen = new Set<string>();
  for (const id of account.desktop?.icons ?? []) {
    const file = byId.get(id);
    if (file && !seen.has(file.id) && file.parentId === null) {
      ordered.push(file);
      seen.add(file.id);
    }
  }
  for (const file of files) {
    if (file.parentId === null && !seen.has(file.id)) {
      ordered.push(file);
      seen.add(file.id);
    }
  }
  return ordered;
}

export function isAdFlyerFile(file: GameFile): boolean {
  return file.name === AD_FLYER_NAME || file.id === AD_FLYER_NAME;
}

export function fileTypeLabel(type: GameFileType): string {
  switch (type) {
    case "folder":
      return "文件夹";
    case "text":
      return "文本文件";
    case "image":
      return "图片文件";
    default:
      return "文件";
  }
}

/** 文件大小展示文本：优先 meta.size，其次文本自动计算，其余显示 —。 */
export function fileSizeLabel(file: GameFile): string {
  if (file.type === "folder") return "—";
  if (typeof file.meta?.size === "number" && Number.isFinite(file.meta.size)) {
    return `${file.meta.size} 字节`;
  }
  if (file.type === "text" && typeof file.content === "string") {
    return `${utf8ByteLength(file.content)} 字节`;
  }
  return "—";
}

export function fileModifiedLabel(file: GameFile): string {
  return file.meta?.modifiedAt ?? "—";
}

/** 从开机画面文字中解析机器编号（如 dev-lin-0713），不硬编码具体编号。 */
export function parseMachineId(bootLines: { text: string }[] | undefined): string | null {
  for (const line of bootLines ?? []) {
    const match = /dev-lin-\d+/i.exec(line.text);
    if (match) return match[0];
  }
  return null;
}
