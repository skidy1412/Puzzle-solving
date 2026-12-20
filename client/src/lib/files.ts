import type {
  Account,
  ChapterContent,
  Flags,
  GameFile,
  GameFileType,
  ShowIfCondition,
} from "../api/types";
import { utf8ByteLength } from "./format";
import { applyFloppyRestoreOverlay, applyRestoreOverlay } from "./restore";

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

/**
 * M2（8.3.1）：文件 showIf 可见性判定。
 * showIf = { flag, equals? }；equals 缺省为 true；条件不满足时文件/图标不显示、不可交互。
 */
export function isShowIfSatisfied(
  showIf: ShowIfCondition | undefined | null,
  flags: Flags | undefined | null,
): boolean {
  if (!showIf || typeof showIf.flag !== "string" || showIf.flag.trim().length === 0) return true;
  const expected = showIf.equals !== undefined ? showIf.equals : true;
  return flags?.[showIf.flag] === expected;
}

/** 当前系统账户可访问的全部文件（含动态文件；按 showIf 过滤条件可见文件）。 */
export function getAccountFiles(
  content: ChapterContent,
  accountId: string,
  flags: Flags | undefined | null,
): GameFile[] {
  // NOTE(T-204)：场景（scenes）渲染可复用本函数按 accountId + showIf 计算可见文件，再按 scene 分组。
  // 回收站文件还原成功后（restore.flag 为 true）通过 applyRestoreOverlay 回到桌面根并用 flag 中保存的名字显示。
  // M2 v0.3（10.2）：A: 软盘文件“取消删除”恢复后经 applyFloppyRestoreOverlay 回到桌面根（resultName）；
  // 尚未恢复时内容按 0 字节空文件处理。
  const own = (content.files ?? [])
    .filter((file) => file.accountId === accountId)
    .map((file) => applyRestoreOverlay(file, flags))
    .map((file) => applyFloppyRestoreOverlay(file, flags))
    .filter((file) => isShowIfSatisfied(file.showIf, flags));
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
    case "archive":
      return "压缩文件";
    case "worksheet":
      return "表格文件";
    case "program":
      return "程序";
    default:
      return "文件";
  }
}

/** 文件大小展示文本：优先 meta.sizeLabel（第三章），其次 meta.size，其次文本自动计算，其余显示 —。 */
export function fileSizeLabel(file: GameFile): string {
  if (file.type === "folder") return "—";
  if (typeof file.meta?.sizeLabel === "string" && file.meta.sizeLabel.trim().length > 0) {
    return file.meta.sizeLabel.trim();
  }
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
