import type { Flags, GameFile, RestoreConfig } from "../api/types";

/**
 * M2（8.3.1）：回收站乱码文件还原 / 编码转换小工具纯逻辑。
 * - 乱码文件名按 Latin-1 取字节，再用目标编码（GBK / Latin-1 …）实时解码出预览；
 * - 正确文件名由玩家在重命名框输入并交给后端 validate 校验，本模块不包含任何答案。
 */

/** 双击尚未还原的乱码文件时的提示（文案草案 §4.5）。 */
export const UNREADABLE_FILENAME_MESSAGE = "该文件名包含无法识别的字符。";

/** 还原成功后保存“玩家输入的文件名主干”的 flag 键（按文件 id 区分，持久化显示）。 */
export function restoredNameFlagKey(fileId: string): string {
  return `restoredName:${fileId}`;
}

/** 还原成功标志的 flag 键：restore.flag 优先，否则 restored:<puzzleId>。 */
export function restoreFlagKey(restore: RestoreConfig): string {
  const explicit = typeof restore.flag === "string" ? restore.flag.trim() : "";
  return explicit || `restored:${restore.puzzleId}`;
}

/** 该文件是否已还原完成（对应 flag 严格为 true）。 */
export function isFileRestored(file: GameFile, flags: Flags | undefined | null): boolean {
  if (!file.restore) return false;
  return flags?.[restoreFlagKey(file.restore)] === true;
}

/** 拆分文件名主干与扩展名（无扩展名时 ext 为空串）。 */
export function splitExtension(name: string): { base: string; ext: string } {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return { base: name, ext: "" };
  return { base: name.slice(0, dot), ext: name.slice(dot) };
}

/** 用玩家输入的主干 + 原文件扩展名拼出还原后的显示名（输入去首尾空白）。 */
export function buildRestoredFileName(input: string, originalName: string): string {
  const base = input.trim();
  const { ext } = splitExtension(originalName);
  return `${base}${ext}`;
}

/**
 * 已还原文件的显示覆盖：回到场景桌面根目录（parentId=null），名字取 flag 中保存的主干 + 原扩展名。
 * 未还原或 flag 缺失时原样返回。
 */
export function applyRestoreOverlay(file: GameFile, flags: Flags | undefined | null): GameFile {
  if (!file.restore || !isFileRestored(file, flags)) return file;
  const saved = flags?.[restoredNameFlagKey(file.id)];
  const name =
    typeof saved === "string" && saved.trim().length > 0 ? buildRestoredFileName(saved, file.name) : file.name;
  return { ...file, parentId: null, name };
}

/** M2 v0.3（10.2）：A: 软盘内文件是否已“取消删除”恢复（floppyRestore.flag 严格为 true）。 */
export function isFloppyFileRestored(file: GameFile, flags: Flags | undefined | null): boolean {
  const flag = file.floppyRestore?.flag;
  if (typeof flag !== "string" || flag.trim().length === 0) return false;
  return flags?.[flag] === true;
}

/**
 * M2 v0.3（10.2）：A: 软盘文件覆盖：
 * - 已恢复：视为回到场景桌面根（parentId=null），显示名改为 floppyRestore.resultName，正文可读；
 * - 未恢复：按 0 字节空文件处理（content 置空），界面层拿不到原文，避免泄露未恢复内容。
 * 无 floppyRestore 配置的文件原样返回。
 */
export function applyFloppyRestoreOverlay(file: GameFile, flags: Flags | undefined | null): GameFile {
  const restore = file.floppyRestore;
  if (!restore) return file;
  if (isFloppyFileRestored(file, flags)) {
    const resultName = typeof restore.resultName === "string" && restore.resultName.trim().length > 0 ? restore.resultName : file.name;
    return { ...file, parentId: null, name: resultName };
  }
  return { ...file, content: "", meta: file.meta ? { ...file.meta, size: 0 } : file.meta };
}

/** 字符串按 Latin-1 取字节（0x00–0xFF 的低字节；超出范围的字符以 '?' 兜底）。 */
export function stringToLatin1Bytes(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    bytes[index] = code <= 0xff ? code : 0x3f;
  }
  return bytes;
}

/** 字节按 Latin-1 逐字节映射为字符串。 */
export function latin1BytesToString(bytes: Uint8Array): string {
  let out = "";
  for (let index = 0; index < bytes.length; index += 1) {
    out += String.fromCharCode(bytes[index] as number);
  }
  return out;
}

/** 规范化编码标签（便于比较与 TextDecoder 选择）。 */
export function normalizeEncodingLabel(label: string): string {
  const normalized = label
    .trim()
    .toLowerCase()
    .replace(/[\s_]/g, "-");
  if (normalized === "latin1" || normalized === "latin-1" || normalized === "iso-8859-1" || normalized === "iso8859-1") {
    return "latin1";
  }
  if (
    normalized === "gbk" ||
    normalized === "gb2312" ||
    normalized === "gb-2312" ||
    normalized === "cp936" ||
    normalized === "gb18030"
  ) {
    return "gbk";
  }
  if (normalized === "utf-8" || normalized === "utf8") return "utf8";
  return normalized;
}

export interface DecodeResult {
  text: string | null;
  supported: boolean;
}

/**
 * 用指定编码解码字节：Latin-1 直接逐字节映射；GBK 优先 TextDecoder("gbk")，
 * 不可用时回退 gb18030；仍不可用则返回 supported=false（由 UI 给出兜底提示）。
 */
export function decodeBytesWithEncoding(bytes: Uint8Array, encoding: string): DecodeResult {
  const norm = normalizeEncodingLabel(encoding);
  if (norm === "latin1") return { text: latin1BytesToString(bytes), supported: true };
  if (norm === "utf8") {
    try {
      return { text: new TextDecoder("utf-8").decode(bytes), supported: true };
    } catch {
      return { text: null, supported: false };
    }
  }
  const candidates = norm === "gbk" ? ["gbk", "gb18030"] : [encoding.trim().toLowerCase()];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const decoder = new TextDecoder(candidate);
      return { text: decoder.decode(bytes), supported: true };
    } catch {
      // 该编码不被当前运行环境支持：继续尝试下一个候选
    }
  }
  return { text: null, supported: false };
}

export interface EncodingPreview {
  /** 原始目标编码标签（来自内容，用于展示与切换） */
  encoding: string;
  /** 预览文本；不支持该编码时为 null */
  text: string | null;
  supported: boolean;
}

/**
 * 编码转换小工具：把乱码文件名按 sourceEncoding 取字节，再按每个 targetEncoding 计算预览。
 * 不修改入参，不包含任何答案明文。
 */
export function buildEncodingPreviews(
  fileName: string,
  sourceEncoding: string,
  targetEncodings: string[] | undefined | null,
): EncodingPreview[] {
  const targets = (targetEncodings ?? []).filter((item): item is string => typeof item === "string" && item.trim().length > 0);
  const sourceNorm = normalizeEncodingLabel(sourceEncoding || "latin1");
  let bytes: Uint8Array;
  if (sourceNorm === "utf8") {
    bytes = new TextEncoder().encode(fileName);
  } else {
    bytes = stringToLatin1Bytes(fileName);
  }
  return targets.map((encoding) => {
    const norm = normalizeEncodingLabel(encoding);
    if (norm === sourceNorm) {
      return { encoding, text: fileName, supported: true };
    }
    const result = decodeBytesWithEncoding(bytes, encoding);
    return { encoding, text: result.text, supported: result.supported };
  });
}
