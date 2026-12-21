/**
 * 章节内容加载、校验与访问。
 * 契约依据：docs/ARCHITECTURE.md 第 2、4 节。
 */
import fs from "node:fs";
import path from "node:path";
import type {
  Chapter,
  ChapterSummary,
  PublicChapter,
} from "../types.js";
import { sanitizeChapter } from "./sanitizeService.js";
import { isPlainObject, isValidAnswer } from "./validateService.js";

export interface ResolvedContentDir {
  dir: string;
  source: string;
}

function isDirectory(target: string): boolean {
  try {
    return fs.statSync(target).isDirectory();
  } catch {
    return false;
  }
}

/**
 * 内容目录解析顺序：CONTENT_DIR 环境变量 → ./content → ../content（相对 cwd）。
 * 返回第一个存在且包含 chapters 子目录的候选；找不到返回 null。
 */
export function resolveContentDir(
  cwd: string = process.cwd(),
  envContentDir: string | undefined = process.env.CONTENT_DIR,
): ResolvedContentDir | null {
  const candidates: ResolvedContentDir[] = [];
  if (typeof envContentDir === "string" && envContentDir.trim().length > 0) {
    candidates.push({ dir: path.resolve(cwd, envContentDir.trim()), source: "CONTENT_DIR" });
  }
  candidates.push({ dir: path.resolve(cwd, "content"), source: "./content" });
  candidates.push({ dir: path.resolve(cwd, "../content"), source: "../content" });

  for (const candidate of candidates) {
    if (isDirectory(candidate.dir) && isDirectory(path.join(candidate.dir, "chapters"))) {
      return candidate;
    }
  }
  return null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

/** 第二章可用的内置特殊桌面图标（8.3.1 / v0.3 10.2），不需要在 files[] 中存在 */
export const BUILTIN_SCENE_ICONS: readonly string[] = [
  "recycle-bin",
  "browser-2026",
  "jump-pc",
  "jump-pc-reenter",
  "mail",
  "floppy-a",
];

const BUILTIN_SCENE_ICON_SET = new Set<string>(BUILTIN_SCENE_ICONS);

const ALLOWED_FILE_TYPES = new Set<string>([
  "folder",
  "text",
  "image",
  "archive",
  "program",
  "worksheet",
]);

/** 校验 files[].showIf（可选）：{ flag: 非空字符串, equals?: boolean } */
function validateShowIf(value: unknown, label: string, errors: string[]): void {
  if (!isPlainObject(value)) {
    errors.push(`${label}.showIf 必须是对象`);
    return;
  }
  if (!isNonEmptyString(value.flag)) {
    errors.push(`${label}.showIf.flag 必须是非空字符串`);
  }
  if (value.equals !== undefined && typeof value.equals !== "boolean") {
    errors.push(`${label}.showIf.equals 必须是布尔值`);
  }
}

/**
 * 校验项目提交记录（projects[].commits 与 branches[].commits 共用）。
 * 含 v1.1（§12.1）email/changes 与 §13.1 attachment 基本字段校验。
 */
function validateCommitEntry(commit: unknown, label: string, errors: string[]): void {
  if (
    !isPlainObject(commit) ||
    !isNonEmptyString(commit.hash) ||
    !isNonEmptyString(commit.author) ||
    !isNonEmptyString(commit.message) ||
    !isNonEmptyString(commit.time)
  ) {
    errors.push(`${label} 必须包含非空 hash、author、message、time`);
    return;
  }
  // v1.1（§12.1）：提交者邮箱（可选字符串）
  if (commit.email !== undefined && typeof commit.email !== "string") {
    errors.push(`${label}.email 必须是字符串`);
  }
  // v1.1（§12.1）：提交改动列表（可选数组）
  if (commit.changes !== undefined) {
    if (!Array.isArray(commit.changes)) {
      errors.push(`${label}.changes 必须是数组`);
    } else {
      commit.changes.forEach((change, chIndex) => {
        const changeLabel = `${label}.changes[${chIndex}]`;
        if (!isPlainObject(change)) {
          errors.push(`${changeLabel} 必须是对象`);
          return;
        }
        if (!isNonEmptyString(change.file)) {
          errors.push(`${changeLabel}.file 必须是非空字符串`);
        }
        if (typeof change.diff !== "string") {
          errors.push(`${changeLabel}.diff 必须是字符串`);
        }
        for (const key of ["additions", "deletions"] as const) {
          if (
            change[key] !== undefined &&
            (typeof change[key] !== "number" ||
              !Number.isFinite(change[key]) ||
              (change[key] as number) < 0)
          ) {
            errors.push(`${changeLabel}.${key} 必须是非负数字`);
          }
        }
      });
    }
  }
  // 第三章入口（§13.1）：提交附件（可选对象；name/grantsFile/flag 非空字符串，sizeLabel/statusText 字符串）
  if (commit.attachment !== undefined) {
    const attachmentLabel = `${label}.attachment`;
    if (!isPlainObject(commit.attachment)) {
      errors.push(`${attachmentLabel} 必须是对象`);
    } else {
      if (!isNonEmptyString(commit.attachment.name)) {
        errors.push(`${attachmentLabel}.name 必须是非空字符串`);
      }
      for (const key of ["sizeLabel", "statusText"] as const) {
        if (commit.attachment[key] !== undefined && typeof commit.attachment[key] !== "string") {
          errors.push(`${attachmentLabel}.${key} 必须是字符串`);
        }
      }
      for (const key of ["grantsFile", "flag"] as const) {
        if (commit.attachment[key] !== undefined && !isNonEmptyString(commit.attachment[key])) {
          errors.push(`${attachmentLabel}.${key} 必须是非空字符串`);
        }
      }
    }
  }
}

/**
 * 校验章节内容结构与引用完整性（纯函数，便于测试）。
 * 规则见 docs/ARCHITECTURE.md 4.2 与第 8.3 节（M2 可选扩展字段）。
 */
export function validateChapterContent(
  raw: unknown,
  dirName: string,
): { chapter: Chapter | null; errors: string[] } {
  const errors: string[] = [];
  if (!isPlainObject(raw)) {
    return { chapter: null, errors: ["章节内容必须是 JSON 对象"] };
  }
  const hasScenesField = raw.scenes !== undefined;

  if (raw.schemaVersion !== 1) errors.push(`schemaVersion 必须为 1，实际为 ${String(raw.schemaVersion)}`);
  if (raw.id !== dirName) errors.push(`id（${String(raw.id)}）必须与目录名（${dirName}）一致`);
  if (!isNonEmptyString(raw.title)) errors.push("title 必须是非空字符串");
  if (typeof raw.description !== "string") errors.push("description 必须是字符串");
  if (typeof raw.order !== "number" || !Number.isFinite(raw.order)) errors.push("order 必须是数字");

  // boot
  if (!isPlainObject(raw.boot) || !Array.isArray(raw.boot.lines)) {
    errors.push("boot.lines 必须是数组");
  } else {
    raw.boot.lines.forEach((line, index) => {
      if (!isPlainObject(line) || typeof line.text !== "string") {
        errors.push(`boot.lines[${index}].text 必须是字符串`);
      } else if (
        line.delayMs !== undefined &&
        (typeof line.delayMs !== "number" || !Number.isFinite(line.delayMs) || line.delayMs < 0)
      ) {
        errors.push(`boot.lines[${index}].delayMs 必须是非负数字`);
      }
    });
  }

  // puzzles（先校验，供账户/锁/网站引用）
  const puzzleIds = new Set<string>();
  if (!Array.isArray(raw.puzzles)) {
    errors.push("puzzles 必须是数组");
  } else {
    raw.puzzles.forEach((puzzle, index) => {
      if (!isPlainObject(puzzle)) {
        errors.push(`puzzles[${index}] 必须是对象`);
        return;
      }
      if (!isNonEmptyString(puzzle.id)) {
        errors.push(`puzzles[${index}].id 必须是非空字符串`);
      } else if (puzzleIds.has(puzzle.id)) {
        errors.push(`puzzles 中存在重复 id：${puzzle.id}`);
      } else {
        puzzleIds.add(puzzle.id);
      }
      if (puzzle.title !== undefined && typeof puzzle.title !== "string") {
        errors.push(`puzzles[${index}].title 必须是字符串`);
      }
      if (!isValidAnswer(puzzle.answer)) {
        errors.push(`puzzles[${index}].answer（${String(puzzle.id)}）校验规则非法`);
      }
    });
  }

  // accounts
  const accountIds = new Set<string>();
  const accounts = Array.isArray(raw.accounts) ? raw.accounts : [];
  if (!Array.isArray(raw.accounts) || raw.accounts.length === 0) {
    errors.push("accounts 至少需要 1 个账户");
  } else {
    raw.accounts.forEach((account, index) => {
      if (!isPlainObject(account)) {
        errors.push(`accounts[${index}] 必须是对象`);
        return;
      }
      if (!isNonEmptyString(account.id)) {
        errors.push(`accounts[${index}].id 必须是非空字符串`);
      } else if (accountIds.has(account.id)) {
        errors.push(`accounts 中存在重复 id：${account.id}`);
      } else {
        accountIds.add(account.id);
      }
      if (!isNonEmptyString(account.displayName)) errors.push(`accounts[${index}].displayName 必须是非空字符串`);
      if (!isNonEmptyString(account.avatar)) errors.push(`accounts[${index}].avatar 必须是非空字符串`);
      if (account.autoLogin !== undefined && typeof account.autoLogin !== "boolean") {
        errors.push(`accounts[${index}].autoLogin 必须是布尔值`);
      }
      if (typeof account.isGuest !== "boolean") {
        errors.push(`accounts[${index}].isGuest 必须是布尔值`);
      } else if (account.isGuest) {
        if (account.loginPuzzleId !== null) {
          errors.push(`accounts[${index}]（访客账户）的 loginPuzzleId 必须为 null`);
        }
      } else if (account.autoLogin === true) {
        // M2（8.1.1）：自动登录账户免密，loginPuzzleId 可为 null/省略或指向已存在的谜题
        if (
          account.loginPuzzleId !== null &&
          account.loginPuzzleId !== undefined &&
          (typeof account.loginPuzzleId !== "string" || !puzzleIds.has(account.loginPuzzleId))
        ) {
          errors.push(`accounts[${index}].loginPuzzleId 必须为 null 或指向已存在的谜题`);
        }
      } else if (typeof account.loginPuzzleId !== "string" || !puzzleIds.has(account.loginPuzzleId)) {
        errors.push(`accounts[${index}].loginPuzzleId 必须指向已存在的谜题`);
      }
      // M2（8.3.1）：有 scenes 时可忽略 account.desktop
      if (account.desktop === undefined && hasScenesField) {
        // 允许省略
      } else if (!isPlainObject(account.desktop)) {
        errors.push(`accounts[${index}].desktop 必须是对象`);
      } else {
        if (!isNonEmptyString(account.desktop.wallpaper)) {
          errors.push(`accounts[${index}].desktop.wallpaper 必须是非空字符串`);
        }
        if (
          !Array.isArray(account.desktop.icons) ||
          !account.desktop.icons.every((icon) => typeof icon === "string")
        ) {
          errors.push(`accounts[${index}].desktop.icons 必须是字符串数组`);
        }
      }
    });
  }

  // scenes（M2 / 8.3.1；第二章必填）
  const sceneIds = new Set<string>();
  if (raw.scenes === undefined) {
    if (dirName === "chapter-02") {
      errors.push("scenes 为第二章必填字段（必须是非空数组）");
    }
  } else if (!Array.isArray(raw.scenes) || raw.scenes.length === 0) {
    errors.push("scenes 必须是非空数组");
  } else {
    raw.scenes.forEach((scene, index) => {
      if (!isPlainObject(scene)) {
        errors.push(`scenes[${index}] 必须是对象`);
        return;
      }
      if (!isNonEmptyString(scene.id)) {
        errors.push(`scenes[${index}].id 必须是非空字符串`);
      } else if (sceneIds.has(scene.id)) {
        errors.push(`scenes 中存在重复 id：${scene.id}`);
      } else {
        sceneIds.add(scene.id);
      }
      for (const key of ["label", "taskbarLabel"] as const) {
        if (scene[key] !== undefined && typeof scene[key] !== "string") {
          errors.push(`scenes[${index}].${key} 必须是字符串`);
        }
      }
      if (scene.wallpaper !== undefined && !isNonEmptyString(scene.wallpaper)) {
        errors.push(`scenes[${index}].wallpaper 必须是非空字符串`);
      }
      if (!Array.isArray(scene.icons) || !scene.icons.every((icon) => typeof icon === "string")) {
        errors.push(`scenes[${index}].icons 必须是字符串数组`);
      }
      if (scene.clock !== undefined) {
        if (!isPlainObject(scene.clock)) {
          errors.push(`scenes[${index}].clock 必须是对象`);
        } else if (scene.clock.mode !== "fixed" && scene.clock.mode !== "real") {
          errors.push(`scenes[${index}].clock.mode 必须是 fixed 或 real`);
        } else if (scene.clock.mode === "fixed" && typeof scene.clock.text !== "string") {
          errors.push(`scenes[${index}].clock.text 必须是字符串`);
        }
      }
    });
  }

  // files
  interface FileInfo {
    id: string;
    accountId: string;
    parentId: string | null;
    type: string;
  }
  const fileMap = new Map<string, FileInfo>();
  const files = Array.isArray(raw.files) ? raw.files : [];
  if (!Array.isArray(raw.files)) {
    errors.push("files 必须是数组");
  } else {
    raw.files.forEach((file, index) => {
      if (!isPlainObject(file)) {
        errors.push(`files[${index}] 必须是对象`);
        return;
      }
      const label = `files[${index}]（${String(file.id)}）`;
      if (!isNonEmptyString(file.id)) {
        errors.push(`files[${index}].id 必须是非空字符串`);
        return;
      }
      if (fileMap.has(file.id)) {
        errors.push(`files 中存在重复 id：${file.id}`);
        return;
      }
      if (!isNonEmptyString(file.accountId) || !accountIds.has(file.accountId)) {
        errors.push(`${label} 的 accountId 无效`);
      }
      if (file.parentId !== null && !isNonEmptyString(file.parentId)) {
        errors.push(`${label} 的 parentId 必须为 null 或字符串`);
      }
      if (typeof file.type !== "string" || !ALLOWED_FILE_TYPES.has(file.type)) {
        errors.push(`${label} 的 type 非法：${String(file.type)}`);
      }
      if (file.type === "text" && typeof file.content !== "string") {
        errors.push(`${label} 为 text 类型时必须提供字符串 content`);
      }
      if (file.type === "image" && !isNonEmptyString(file.src)) {
        errors.push(`${label} 为 image 类型时必须提供非空 src`);
      }
      if (!isNonEmptyString(file.name)) {
        errors.push(`${label} 的 name 必须是非空字符串`);
      }
      if (file.meta !== undefined && !isPlainObject(file.meta)) {
        errors.push(`${label} 的 meta 必须是对象`);
      }
      if (file.hidden !== undefined && typeof file.hidden !== "boolean") {
        errors.push(`${label} 的 hidden 必须是布尔值`);
      }
      // M2（8.3.1）：files[].scene 必须属于 scenes id（缺省为第一个场景）
      if (file.scene !== undefined) {
        if (!isNonEmptyString(file.scene)) {
          errors.push(`${label} 的 scene 必须是非空字符串`);
        } else if (!sceneIds.has(file.scene)) {
          errors.push(`${label} 的 scene 指向不存在的场景：${file.scene}`);
        }
      }
      if (file.showIf !== undefined) validateShowIf(file.showIf, label, errors);
      if (file.lock !== undefined) {
        if (!isPlainObject(file.lock)) {
          errors.push(`${label} 的 lock 必须是对象`);
        } else {
          if (typeof file.lock.puzzleId !== "string" || !puzzleIds.has(file.lock.puzzleId)) {
            errors.push(`${label} 的 lock.puzzleId 必须指向已存在的谜题`);
          }
          if (!isNonEmptyString(file.lock.prompt)) {
            errors.push(`${label} 的 lock.prompt 必须是非空字符串`);
          }
          if (file.lock.hint !== undefined && typeof file.lock.hint !== "string") {
            errors.push(`${label} 的 lock.hint 必须是字符串`);
          }
        }
      }
      // M2（8.3.1）：压缩包解压配置
      if (file.archive !== undefined) {
        if (!isPlainObject(file.archive)) {
          errors.push(`${label} 的 archive 必须是对象`);
        } else {
          if (typeof file.archive.puzzleId !== "string" || !puzzleIds.has(file.archive.puzzleId)) {
            errors.push(`${label} 的 archive.puzzleId 必须指向已存在的谜题`);
          }
          if (!isNonEmptyString(file.archive.flag)) {
            errors.push(`${label} 的 archive.flag 必须是非空字符串`);
          }
          for (const key of ["prompt", "hint", "wrongText", "successText"] as const) {
            if (file.archive[key] !== undefined && typeof file.archive[key] !== "string") {
              errors.push(`${label} 的 archive.${key} 必须是字符串`);
            }
          }
        }
      }
      // M2（8.3.1）：可填写工作表配置
      if (file.worksheet !== undefined) {
        if (!isPlainObject(file.worksheet)) {
          errors.push(`${label} 的 worksheet 必须是对象`);
        } else {
          if (typeof file.worksheet.puzzleId !== "string" || !puzzleIds.has(file.worksheet.puzzleId)) {
            errors.push(`${label} 的 worksheet.puzzleId 必须指向已存在的谜题`);
          }
          if (file.worksheet.solvedFlag !== undefined && !isNonEmptyString(file.worksheet.solvedFlag)) {
            errors.push(`${label} 的 worksheet.solvedFlag 必须是非空字符串`);
          }
          if (file.worksheet.glitchTrigger !== undefined && typeof file.worksheet.glitchTrigger !== "boolean") {
            errors.push(`${label} 的 worksheet.glitchTrigger 必须是布尔值`);
          }
          for (const key of ["puzzleTitle", "promptLabel", "wrongText", "unlockedContent"] as const) {
            if (file.worksheet[key] !== undefined && typeof file.worksheet[key] !== "string") {
              errors.push(`${label} 的 worksheet.${key} 必须是字符串`);
            }
          }
        }
      }
      // M2（8.3.1）：回收站文件还原配置
      if (file.restore !== undefined) {
        if (!isPlainObject(file.restore)) {
          errors.push(`${label} 的 restore 必须是对象`);
        } else {
          if (typeof file.restore.puzzleId !== "string" || !puzzleIds.has(file.restore.puzzleId)) {
            errors.push(`${label} 的 restore.puzzleId 必须指向已存在的谜题`);
          }
          if (!isNonEmptyString(file.restore.flag)) {
            errors.push(`${label} 的 restore.flag 必须是非空字符串`);
          }
          for (const key of ["renamePrompt", "wrongText"] as const) {
            if (file.restore[key] !== undefined && typeof file.restore[key] !== "string") {
              errors.push(`${label} 的 restore.${key} 必须是字符串`);
            }
          }
          if (file.restore.encodingTool !== undefined) {
            if (!isPlainObject(file.restore.encodingTool)) {
              errors.push(`${label} 的 restore.encodingTool 必须是对象`);
            } else {
              if (
                file.restore.encodingTool.targetEncodings !== undefined &&
                (!Array.isArray(file.restore.encodingTool.targetEncodings) ||
                  !file.restore.encodingTool.targetEncodings.every((item) => typeof item === "string"))
              ) {
                errors.push(`${label} 的 restore.encodingTool.targetEncodings 必须是字符串数组`);
              }
            }
          }
        }
      }
      // M2 v0.3（10.2）：文件夹“按日期打开”配置
      if (file.dateLookup !== undefined) {
        if (!isPlainObject(file.dateLookup)) {
          errors.push(`${label} 的 dateLookup 必须是对象`);
        } else {
          if (typeof file.dateLookup.puzzleId !== "string" || !puzzleIds.has(file.dateLookup.puzzleId)) {
            errors.push(`${label} 的 dateLookup.puzzleId 必须指向已存在的谜题`);
          }
          if (!isNonEmptyString(file.dateLookup.label)) {
            errors.push(`${label} 的 dateLookup.label 必须是非空字符串`);
          }
          if (!isNonEmptyString(file.dateLookup.successFlag)) {
            errors.push(`${label} 的 dateLookup.successFlag 必须是非空字符串`);
          }
          for (const key of ["placeholder", "notFoundText", "extension"] as const) {
            if (file.dateLookup[key] !== undefined && typeof file.dateLookup[key] !== "string") {
              errors.push(`${label} 的 dateLookup.${key} 必须是字符串`);
            }
          }
        }
      }
      // M2 v0.3（10.2）：A: 软盘内文件“取消删除”恢复配置
      if (file.floppyRestore !== undefined) {
        if (!isPlainObject(file.floppyRestore)) {
          errors.push(`${label} 的 floppyRestore 必须是对象`);
        } else {
          for (const key of ["menuLabel", "resultName", "flag"] as const) {
            if (!isNonEmptyString(file.floppyRestore[key])) {
              errors.push(`${label} 的 floppyRestore.${key} 必须是非空字符串`);
            }
          }
        }
      }
      // M2 v1.2（§12.2）：文件夹“这页不是她写的”判断题配置
      if (file.ghostEntry !== undefined) {
        if (!isPlainObject(file.ghostEntry)) {
          errors.push(`${label} 的 ghostEntry 必须是对象`);
        } else {
          if (typeof file.ghostEntry.puzzleId !== "string" || !puzzleIds.has(file.ghostEntry.puzzleId)) {
            errors.push(`${label} 的 ghostEntry.puzzleId 必须指向已存在的谜题`);
          }
          for (const key of ["buttonLabel", "confirmText", "wrongText", "solvedFlag", "revealedText"] as const) {
            if (!isNonEmptyString(file.ghostEntry[key])) {
              errors.push(`${label} 的 ghostEntry.${key} 必须是非空字符串`);
            }
          }
          if (
            typeof file.ghostEntry.minReadCount !== "number" ||
            !Number.isInteger(file.ghostEntry.minReadCount) ||
            file.ghostEntry.minReadCount <= 0
          ) {
            errors.push(`${label} 的 ghostEntry.minReadCount 必须是正整数`);
          }
        }
      }
      // M2（8.3.1）：type=program 的程序标识（如 "white-cat" | "return-exe"）
      if (file.programId !== undefined && !isNonEmptyString(file.programId)) {
        errors.push(`${label} 的 programId 必须是非空字符串`);
      }
      // 第三章（§13.2）：打开该文件时写入的 flag（可选非空字符串）
      if (file.onOpenFlag !== undefined && !isNonEmptyString(file.onOpenFlag)) {
        errors.push(`${label} 的 onOpenFlag 必须是非空字符串`);
      }
      // 第三章入口（§13.1）：chen_ws.img 挂载进度配置（可选）
      if (file.mountImage !== undefined) {
        if (!isPlainObject(file.mountImage)) {
          errors.push(`${label} 的 mountImage 必须是对象`);
        } else {
          if (!isNonEmptyString(file.mountImage.enterChapterId)) {
            errors.push(`${label} 的 mountImage.enterChapterId 必须是非空字符串`);
          }
          if (!isNonEmptyString(file.mountImage.flag)) {
            errors.push(`${label} 的 mountImage.flag 必须是非空字符串`);
          }
          if (
            typeof file.mountImage.durationMs !== "number" ||
            !Number.isFinite(file.mountImage.durationMs) ||
            file.mountImage.durationMs <= 0
          ) {
            errors.push(`${label} 的 mountImage.durationMs 必须是正数`);
          }
          if (
            !Array.isArray(file.mountImage.lines) ||
            !file.mountImage.lines.every((line: unknown) => typeof line === "string")
          ) {
            errors.push(`${label} 的 mountImage.lines 必须是字符串数组`);
          }
        }
      }
      fileMap.set(file.id, {
        id: file.id,
        accountId: typeof file.accountId === "string" ? file.accountId : "",
        parentId: typeof file.parentId === "string" ? file.parentId : null,
        type: typeof file.type === "string" ? file.type : "",
      });
    });

    // 第二遍：parentId 引用（M2：允许 "recycle-bin" 虚拟回收站与 null；v0.3：允许 "floppy-a" 虚拟软盘）
    for (const file of fileMap.values()) {
      if (file.parentId === null) continue;
      if (file.parentId === "recycle-bin") {
        if (!hasScenesField) {
          errors.push(`文件 ${file.id} 的 parentId 指向不存在的文件：recycle-bin`);
        }
        continue;
      }
      if (file.parentId === "floppy-a") {
        if (!hasScenesField) {
          errors.push(`文件 ${file.id} 的 parentId 指向不存在的文件：floppy-a`);
        }
        continue;
      }
      const parent = fileMap.get(file.parentId);
      if (!parent) {
        errors.push(`文件 ${file.id} 的 parentId 指向不存在的文件：${file.parentId}`);
      } else if (parent.type !== "folder") {
        errors.push(`文件 ${file.id} 的 parentId 不是文件夹：${file.parentId}`);
      } else if (parent.accountId !== file.accountId) {
        errors.push(`文件 ${file.id} 与父文件夹 ${file.parentId} 不属于同一账户`);
      } else if (parent.id === file.id) {
        errors.push(`文件 ${file.id} 不能以自身为父级`);
      }
    }
  }

  // scenes[].icons：引用已存在的 files[].id 或允许的内置特殊图标（8.3.1）
  if (Array.isArray(raw.scenes)) {
    raw.scenes.forEach((scene, index) => {
      if (!isPlainObject(scene) || !Array.isArray(scene.icons)) return;
      const seen = new Set<string>();
      scene.icons.forEach((iconId) => {
        if (typeof iconId !== "string") return;
        if (seen.has(iconId)) {
          errors.push(`scenes[${index}].icons 存在重复项：${iconId}`);
          return;
        }
        seen.add(iconId);
        if (BUILTIN_SCENE_ICON_SET.has(iconId)) return;
        if (!fileMap.has(iconId)) {
          errors.push(`scenes[${index}].icons 引用了不存在的文件或内置图标：${iconId}`);
        }
      });
    });
  }

  // desktop.icons 引用（有 scenes 的章节以 scenes[].icons 为准，account.desktop 可忽略）
  if (Array.isArray(accounts)) {
    accounts.forEach((account, index) => {
      if (!isPlainObject(account) || !isPlainObject(account.desktop)) return;
      if (hasScenesField) return;
      const icons = account.desktop.icons;
      if (!Array.isArray(icons)) return;
      const seen = new Set<string>();
      icons.forEach((iconId) => {
        if (typeof iconId !== "string") return;
        if (seen.has(iconId)) {
          errors.push(`accounts[${index}].desktop.icons 存在重复项：${iconId}`);
          return;
        }
        seen.add(iconId);
        const file = fileMap.get(iconId);
        if (!file) {
          errors.push(`accounts[${index}].desktop.icons 引用了不存在的文件：${iconId}`);
        } else if (file.accountId !== account.id) {
          errors.push(`accounts[${index}].desktop.icons 引用了其他账户的文件：${iconId}`);
        } else if (file.parentId !== null) {
          errors.push(`accounts[${index}].desktop.icons 引用的文件不在桌面（parentId 非 null）：${iconId}`);
        }
      });
    });
  }

  // database（可选）
  if (raw.database !== undefined) {
    if (!isPlainObject(raw.database)) {
      errors.push("database 必须是对象");
    } else {
      if (!isNonEmptyString(raw.database.name)) errors.push("database.name 必须是非空字符串");
      if (
        !Array.isArray(raw.database.databases) ||
        !raw.database.databases.every((db) => typeof db === "string")
      ) {
        errors.push("database.databases 必须是字符串数组");
      }
      if (!Array.isArray(raw.database.tables)) {
        errors.push("database.tables 必须是数组");
      } else {
        raw.database.tables.forEach((table, tIndex) => {
          if (!isPlainObject(table)) {
            errors.push(`database.tables[${tIndex}] 必须是对象`);
            return;
          }
          if (!isNonEmptyString(table.name)) errors.push(`database.tables[${tIndex}].name 必须是非空字符串`);
          const columnNames: string[] = [];
          if (!Array.isArray(table.columns) || table.columns.length === 0) {
            errors.push(`database.tables[${tIndex}].columns 必须是非空数组`);
          } else {
            table.columns.forEach((column, cIndex) => {
              if (!isPlainObject(column) || !isNonEmptyString(column.name) || !isNonEmptyString(column.type)) {
                errors.push(`database.tables[${tIndex}].columns[${cIndex}] 必须包含 name 与 type`);
              } else {
                columnNames.push(column.name);
              }
            });
          }
          if (!Array.isArray(table.rows)) {
            errors.push(`database.tables[${tIndex}].rows 必须是数组`);
          } else {
            table.rows.forEach((row, rIndex) => {
              if (!isPlainObject(row)) {
                errors.push(`database.tables[${tIndex}].rows[${rIndex}] 必须是对象`);
                return;
              }
              for (const columnName of columnNames) {
                if (!(columnName in row)) {
                  errors.push(`database.tables[${tIndex}].rows[${rIndex}] 缺少列 ${columnName}`);
                }
              }
            });
          }
        });
      }
    }
  }

  // emails（可选）
  if (raw.emails !== undefined) {
    if (!Array.isArray(raw.emails)) {
      errors.push("emails 必须是数组");
    } else {
      const emailIds = new Set<string>();
      raw.emails.forEach((email, index) => {
        if (!isPlainObject(email)) {
          errors.push(`emails[${index}] 必须是对象`);
          return;
        }
        if (!isNonEmptyString(email.id)) {
          errors.push(`emails[${index}].id 必须是非空字符串`);
        } else if (emailIds.has(email.id)) {
          errors.push(`emails 中存在重复 id：${email.id}`);
        } else {
          emailIds.add(email.id);
        }
        if (!isNonEmptyString(email.mailbox)) errors.push(`emails[${index}].mailbox 必须是非空字符串`);
        if (email.folder !== "inbox" && email.folder !== "sent" && email.folder !== "draft") {
          errors.push(`emails[${index}].folder 非法：${String(email.folder)}`);
        }
        for (const field of ["from", "to", "subject", "body", "time"] as const) {
          if (typeof email[field] !== "string") errors.push(`emails[${index}].${field} 必须是字符串`);
        }
        for (const field of ["fromLabel", "toLabel"] as const) {
          if (email[field] !== undefined && typeof email[field] !== "string") {
            errors.push(`emails[${index}].${field} 必须是字符串`);
          }
        }
        if (email.condition !== undefined && email.condition !== null && typeof email.condition !== "string") {
          errors.push(`emails[${index}].condition 必须是字符串或 null`);
        }
      });
    }
  }

  // websites（可选）
  if (raw.websites !== undefined) {
    if (!Array.isArray(raw.websites)) {
      errors.push("websites 必须是数组");
    } else {
      raw.websites.forEach((site, index) => {
        if (!isPlainObject(site)) {
          errors.push(`websites[${index}] 必须是对象`);
          return;
        }
        if (!isNonEmptyString(site.domain)) errors.push(`websites[${index}].domain 必须是非空字符串`);
        if (!isNonEmptyString(site.title)) errors.push(`websites[${index}].title 必须是非空字符串`);
        if (!Array.isArray(site.accounts)) {
          errors.push(`websites[${index}].accounts 必须是数组`);
        } else {
          site.accounts.forEach((account, aIndex) => {
            if (
              !isPlainObject(account) ||
              !isNonEmptyString(account.username) ||
              !isNonEmptyString(account.role) ||
              typeof account.puzzleId !== "string" ||
              !puzzleIds.has(account.puzzleId)
            ) {
              errors.push(`websites[${index}].accounts[${aIndex}] 非法或 puzzleId 不存在`);
            } else if (account.displayName !== undefined && typeof account.displayName !== "string") {
              errors.push(`websites[${index}].accounts[${aIndex}].displayName 必须是字符串`);
            }
          });
        }
        for (const field of ["projects", "zhouProjects"] as const) {
          if (!Array.isArray(site[field])) {
            errors.push(`websites[${index}].${field} 必须是数组`);
            continue;
          }
          site[field].forEach((project, pIndex) => {
            const label = `websites[${index}].${field}[${pIndex}]`;
            if (!isPlainObject(project) || !isNonEmptyString(project.id) || !isNonEmptyString(project.name)) {
              errors.push(`${label} 必须包含 id 与 name`);
              return;
            }
            for (const key of ["language", "defaultBranch", "updatedAt"] as const) {
              if (project[key] !== undefined && !isNonEmptyString(project[key])) {
                errors.push(`${label}.${key} 必须是非空字符串`);
              }
            }
            for (const key of ["stars", "forks", "watchers"] as const) {
              if (
                project[key] !== undefined &&
                (typeof project[key] !== "number" || !Number.isFinite(project[key]) || project[key] < 0)
              ) {
                errors.push(`${label}.${key} 必须是非负数字`);
              }
            }
            if (
              project.collaborators !== undefined &&
              (!Array.isArray(project.collaborators) ||
                !project.collaborators.every((item) => typeof item === "string"))
            ) {
              errors.push(`${label}.collaborators 必须是字符串数组`);
            }
            // M2（8.3.5）：visibility（public/private）与 owner
            if (
              project.visibility !== undefined &&
              project.visibility !== "public" &&
              project.visibility !== "private"
            ) {
              errors.push(`${label}.visibility 必须是 public 或 private`);
            }
            if (project.owner !== undefined && !isNonEmptyString(project.owner)) {
              errors.push(`${label}.owner 必须是非空字符串`);
            }
            if (project.files !== undefined) {
              if (!Array.isArray(project.files)) {
                errors.push(`${label}.files 必须是数组`);
              } else {
                project.files.forEach((file, fIndex) => {
                  if (
                    !isPlainObject(file) ||
                    !isNonEmptyString(file.path) ||
                    !isNonEmptyString(file.language) ||
                    !isNonEmptyString(file.content)
                  ) {
                    errors.push(`${label}.files[${fIndex}] 必须包含非空 path、language、content`);
                    return;
                  }
                  // M2（8.3.5）：可下载文件字段
                  if (file.downloadable !== undefined && typeof file.downloadable !== "boolean") {
                    errors.push(`${label}.files[${fIndex}].downloadable 必须是布尔值`);
                  }
                  if (file.fileId !== undefined && !isNonEmptyString(file.fileId)) {
                    errors.push(`${label}.files[${fIndex}].fileId 必须是非空字符串`);
                  }
                  if (file.downloadLabel !== undefined && typeof file.downloadLabel !== "string") {
                    errors.push(`${label}.files[${fIndex}].downloadLabel 必须是字符串`);
                  }
                });
              }
            }
            if (project.commits !== undefined) {
              if (!Array.isArray(project.commits)) {
                errors.push(`${label}.commits 必须是数组`);
              } else {
                project.commits.forEach((commit, cIndex) => {
                  validateCommitEntry(commit, `${label}.commits[${cIndex}]`, errors);
                });
              }
            }
            // 第三章入口（§13.1）：项目分支（可选；如 wk-01 的 for-chen）
            if (project.branches !== undefined) {
              if (!Array.isArray(project.branches)) {
                errors.push(`${label}.branches 必须是数组`);
              } else {
                project.branches.forEach((branch, bIndex) => {
                  const branchLabel = `${label}.branches[${bIndex}]`;
                  if (!isPlainObject(branch)) {
                    errors.push(`${branchLabel} 必须是对象`);
                    return;
                  }
                  if (!isNonEmptyString(branch.name)) {
                    errors.push(`${branchLabel}.name 必须是非空字符串`);
                  }
                  if (branch.showIfFlag !== undefined && !isNonEmptyString(branch.showIfFlag)) {
                    errors.push(`${branchLabel}.showIfFlag 必须是非空字符串`);
                  }
                  if (!Array.isArray(branch.commits)) {
                    errors.push(`${branchLabel}.commits 必须是数组`);
                  } else {
                    branch.commits.forEach((commit, cIndex) => {
                      validateCommitEntry(commit, `${branchLabel}.commits[${cIndex}]`, errors);
                    });
                  }
                });
              }
            }
            // v1.1（§12.1）：提交记录判断题配置（可选）
            if (project.forgePuzzle !== undefined) {
              if (!isPlainObject(project.forgePuzzle)) {
                errors.push(`${label}.forgePuzzle 必须是对象`);
              } else {
                if (
                  typeof project.forgePuzzle.puzzleId !== "string" ||
                  !puzzleIds.has(project.forgePuzzle.puzzleId)
                ) {
                  errors.push(`${label}.forgePuzzle.puzzleId 必须指向已存在的谜题`);
                }
                for (const key of ["buttonLabel", "confirmText", "wrongText", "solvedFlag"] as const) {
                  if (!isNonEmptyString(project.forgePuzzle[key])) {
                    errors.push(`${label}.forgePuzzle.${key} 必须是非空字符串`);
                  }
                }
                if (
                  project.forgePuzzle.solvedTag !== undefined &&
                  typeof project.forgePuzzle.solvedTag !== "string"
                ) {
                  errors.push(`${label}.forgePuzzle.solvedTag 必须是字符串`);
                }
              }
            }
            if (project.issues !== undefined) {
              if (!Array.isArray(project.issues)) {
                errors.push(`${label}.issues 必须是数组`);
              } else {
                project.issues.forEach((issue, iIndex) => {
                  if (
                    !isPlainObject(issue) ||
                    typeof issue.id !== "number" ||
                    !Number.isInteger(issue.id) ||
                    !isNonEmptyString(issue.title) ||
                    !isNonEmptyString(issue.author) ||
                    (issue.status !== "open" && issue.status !== "closed") ||
                    !isNonEmptyString(issue.body)
                  ) {
                    errors.push(`${label}.issues[${iIndex}] 必须包含 id、title、author、status（open/closed）、body`);
                    return;
                  }
                  // M2（8.2 / 8.3.5）：condition 与 attachment
                  if (
                    issue.condition !== undefined &&
                    issue.condition !== null &&
                    typeof issue.condition !== "string"
                  ) {
                    errors.push(`${label}.issues[${iIndex}].condition 必须是字符串或 null`);
                  }
                  if (issue.attachment !== undefined) {
                    if (!isPlainObject(issue.attachment)) {
                      errors.push(`${label}.issues[${iIndex}].attachment 必须是对象`);
                    } else {
                      if (!isNonEmptyString(issue.attachment.name)) {
                        errors.push(`${label}.issues[${iIndex}].attachment.name 必须是非空字符串`);
                      }
                      if (
                        issue.attachment.sizeLabel !== undefined &&
                        typeof issue.attachment.sizeLabel !== "string"
                      ) {
                        errors.push(`${label}.issues[${iIndex}].attachment.sizeLabel 必须是字符串`);
                      }
                      if (!isNonEmptyString(issue.attachment.grantsFile)) {
                        errors.push(`${label}.issues[${iIndex}].attachment.grantsFile 必须是非空字符串`);
                      }
                      if (!isNonEmptyString(issue.attachment.flag)) {
                        errors.push(`${label}.issues[${iIndex}].attachment.flag 必须是非空字符串`);
                      }
                    }
                  }
                });
              }
            }
          });
        }
        if (site.ddos !== undefined) {
          if (!isPlainObject(site.ddos)) {
            errors.push(`websites[${index}].ddos 必须是对象`);
          } else {
            if (!isNonEmptyString(site.ddos.morse)) {
              errors.push(`websites[${index}].ddos.morse 必须是非空字符串`);
            }
            if (
              typeof site.ddos.timeLimitSec !== "number" ||
              !Number.isFinite(site.ddos.timeLimitSec) ||
              site.ddos.timeLimitSec <= 0
            ) {
              errors.push(`websites[${index}].ddos.timeLimitSec 必须是正数`);
            }
            if (typeof site.ddos.puzzleId !== "string" || !puzzleIds.has(site.ddos.puzzleId)) {
              errors.push(`websites[${index}].ddos.puzzleId 必须指向已存在的谜题`);
            }
          }
        }
        if (site.capture !== undefined) {
          if (
            !isPlainObject(site.capture) ||
            !isNonEmptyString(site.capture.fileName) ||
            typeof site.capture.content !== "string"
          ) {
            errors.push(`websites[${index}].capture 必须包含 fileName 与 content`);
          }
        }
        if (site.zhouEmailInfo !== undefined) {
          if (!isPlainObject(site.zhouEmailInfo) || typeof site.zhouEmailInfo.email !== "string") {
            errors.push(`websites[${index}].zhouEmailInfo 必须包含字符串 email`);
          } else if ("password" in site.zhouEmailInfo) {
            // 契约：zhouEmailInfo 只含元信息 email；密码只能通过解码 capture.txt 十六进制负载获得
            errors.push(`websites[${index}].zhouEmailInfo 不得包含 password 字段`);
          }
        }
        // M2（8.3.5）：章末动态 chapterEnd
        if (site.chapterEnd !== undefined) {
          if (!isPlainObject(site.chapterEnd)) {
            errors.push(`websites[${index}].chapterEnd 必须是对象`);
          } else {
            if (!isNonEmptyString(site.chapterEnd.flag)) {
              errors.push(`websites[${index}].chapterEnd.flag 必须是非空字符串`);
            }
            if (site.chapterEnd.repoId !== undefined && !isNonEmptyString(site.chapterEnd.repoId)) {
              errors.push(`websites[${index}].chapterEnd.repoId 必须是非空字符串`);
            }
            if (site.chapterEnd.branch !== undefined && !isNonEmptyString(site.chapterEnd.branch)) {
              errors.push(`websites[${index}].chapterEnd.branch 必须是非空字符串`);
            }
            if (site.chapterEnd.commit !== undefined) {
              if (!isPlainObject(site.chapterEnd.commit)) {
                errors.push(`websites[${index}].chapterEnd.commit 必须是对象`);
              } else {
                for (const key of ["author", "message", "timeLabel"] as const) {
                  if (!isNonEmptyString(site.chapterEnd.commit[key])) {
                    errors.push(`websites[${index}].chapterEnd.commit.${key} 必须是非空字符串`);
                  }
                }
              }
            }
          }
        }
      });
    }
  }

  // hints（可选）
  if (raw.hints !== undefined) {
    if (!Array.isArray(raw.hints)) {
      errors.push("hints 必须是数组");
    } else {
      const hintIds = new Set<string>();
      raw.hints.forEach((hint, index) => {
        if (!isPlainObject(hint)) {
          errors.push(`hints[${index}] 必须是对象`);
          return;
        }
        if (!isNonEmptyString(hint.id)) {
          errors.push(`hints[${index}].id 必须是非空字符串`);
        } else if (hintIds.has(hint.id)) {
          errors.push(`hints 中存在重复 id：${hint.id}`);
        } else {
          hintIds.add(hint.id);
        }
        if (!isNonEmptyString(hint.title)) errors.push(`hints[${index}].title 必须是非空字符串`);
        if (
          !Array.isArray(hint.steps) ||
          hint.steps.length === 0 ||
          !hint.steps.every((step) => typeof step === "string")
        ) {
          errors.push(`hints[${index}].steps 必须是非空字符串数组`);
        }
      });
    }
  }

  // walkthrough（§21，可选；服务端专用攻略答案与解析，脱敏时整体删除）
  if (raw.walkthrough !== undefined) {
    if (!Array.isArray(raw.walkthrough)) {
      errors.push("walkthrough 必须是数组");
    } else {
      const walkthroughIds = new Set<string>();
      raw.walkthrough.forEach((entry, index) => {
        if (!isPlainObject(entry)) {
          errors.push(`walkthrough[${index}] 必须是对象`);
          return;
        }
        if (!isNonEmptyString(entry.id)) {
          errors.push(`walkthrough[${index}].id 必须是非空字符串`);
        } else if (walkthroughIds.has(entry.id)) {
          errors.push(`walkthrough 中存在重复 id：${entry.id}`);
        } else {
          walkthroughIds.add(entry.id);
        }
        for (const key of ["title", "where", "answer"] as const) {
          if (!isNonEmptyString(entry[key])) {
            errors.push(`walkthrough[${index}].${key} 必须是非空字符串`);
          }
        }
        if (
          !Array.isArray(entry.explanation) ||
          entry.explanation.length === 0 ||
          !entry.explanation.every((line: unknown) => isNonEmptyString(line))
        ) {
          errors.push(`walkthrough[${index}].explanation 必须是非空字符串数组`);
        }
      });
    }
  }

  // clueEmail（可选）：存在时须为对象且 subject/text 为非空字符串；M2 可选 requiredFlag
  if (raw.clueEmail !== undefined) {
    if (!isPlainObject(raw.clueEmail)) {
      errors.push("clueEmail 必须是对象");
    } else {
      if (!isNonEmptyString(raw.clueEmail.subject)) {
        errors.push("clueEmail.subject 必须是非空字符串");
      }
      if (!isNonEmptyString(raw.clueEmail.text)) {
        errors.push("clueEmail.text 必须是非空字符串");
      }
      if (raw.clueEmail.requiredFlag !== undefined && !isNonEmptyString(raw.clueEmail.requiredFlag)) {
        errors.push("clueEmail.requiredFlag 必须是非空字符串");
      }
      // 第三章（§13.2）：邮件页顶部系统说明文字（可选字符串）
      if (raw.clueEmail.headerText !== undefined && typeof raw.clueEmail.headerText !== "string") {
        errors.push("clueEmail.headerText 必须是字符串");
      }
    }
  }

  if (raw.triggers !== undefined && !Array.isArray(raw.triggers)) {
    errors.push("triggers 必须是数组");
  }

  // ---- M2 可选扩展字段（8.3）----
  // 说明：未在此列出的新字段一律原样接受，不因未知字段拒绝章节。

  // whiteCat（8.3.2）
  if (raw.whiteCat !== undefined) {
    if (!isPlainObject(raw.whiteCat)) {
      errors.push("whiteCat 必须是对象");
    } else {
      if (!isNonEmptyString(raw.whiteCat.fileId)) {
        errors.push("whiteCat.fileId 必须是非空字符串");
      } else if (!fileMap.has(raw.whiteCat.fileId)) {
        errors.push(`whiteCat.fileId 指向不存在的文件：${raw.whiteCat.fileId}`);
      }
      for (const key of ["openingLines", "twistLines"] as const) {
        if (
          raw.whiteCat[key] !== undefined &&
          (!Array.isArray(raw.whiteCat[key]) || !raw.whiteCat[key].every((line) => typeof line === "string"))
        ) {
          errors.push(`whiteCat.${key} 必须是字符串数组`);
        }
      }
    }
  }

  // glitch（8.3.3）
  if (raw.glitch !== undefined) {
    if (!isPlainObject(raw.glitch)) {
      errors.push("glitch 必须是对象");
    } else {
      if (
        raw.glitch.triggerPuzzleId !== undefined &&
        (typeof raw.glitch.triggerPuzzleId !== "string" || !puzzleIds.has(raw.glitch.triggerPuzzleId))
      ) {
        errors.push("glitch.triggerPuzzleId 必须指向已存在的谜题");
      }
      if (
        raw.glitch.toScene !== undefined &&
        (typeof raw.glitch.toScene !== "string" || !sceneIds.has(raw.glitch.toScene))
      ) {
        errors.push("glitch.toScene 必须指向已存在的场景");
      }
      if (
        raw.glitch.lines !== undefined &&
        (!Array.isArray(raw.glitch.lines) || !raw.glitch.lines.every((line) => typeof line === "string"))
      ) {
        errors.push("glitch.lines 必须是字符串数组");
      }
    }
  }

  // mail（8.3.4）
  if (raw.mail !== undefined) {
    if (!isPlainObject(raw.mail)) {
      errors.push("mail 必须是对象");
    } else {
      if (raw.mail.mode !== undefined && raw.mail.mode !== "open") {
        errors.push(`mail.mode 非法：${String(raw.mail.mode)}`);
      }
    }
  }

  // merge（8.3.8）
  if (raw.merge !== undefined) {
    if (!isPlainObject(raw.merge)) {
      errors.push("merge 必须是对象");
    } else {
      if (
        !Array.isArray(raw.merge.fileIds) ||
        raw.merge.fileIds.length < 2 ||
        !raw.merge.fileIds.every((id) => typeof id === "string")
      ) {
        errors.push("merge.fileIds 必须是至少包含 2 个文件 id 的字符串数组");
      } else {
        for (const id of raw.merge.fileIds) {
          if (!fileMap.has(id)) errors.push(`merge.fileIds 引用了不存在的文件：${id}`);
        }
      }
      if (raw.merge.flag !== undefined && !isNonEmptyString(raw.merge.flag)) {
        errors.push("merge.flag 必须是非空字符串");
      }
      if (
        raw.merge.resultFileId !== undefined &&
        (typeof raw.merge.resultFileId !== "string" || !fileMap.has(raw.merge.resultFileId))
      ) {
        errors.push(`merge.resultFileId 指向不存在的文件：${String(raw.merge.resultFileId)}`);
      }
    }
  }

  // jumpPc（8.3.7）
  if (raw.jumpPc !== undefined) {
    if (!isPlainObject(raw.jumpPc)) {
      errors.push("jumpPc 必须是对象");
    } else {
      if (raw.jumpPc.returnProgram !== undefined) {
        if (!isPlainObject(raw.jumpPc.returnProgram)) {
          errors.push("jumpPc.returnProgram 必须是对象");
        } else {
          const toScene = raw.jumpPc.returnProgram.toScene;
          if (toScene !== undefined && (typeof toScene !== "string" || !sceneIds.has(toScene))) {
            errors.push("jumpPc.returnProgram.toScene 必须指向已存在的场景");
          }
        }
      }
      if (raw.jumpPc.reenter !== undefined) {
        if (!isPlainObject(raw.jumpPc.reenter)) {
          errors.push("jumpPc.reenter 必须是对象");
        } else {
          const toScene = raw.jumpPc.reenter.toScene;
          if (toScene !== undefined && (typeof toScene !== "string" || !sceneIds.has(toScene))) {
            errors.push("jumpPc.reenter.toScene 必须指向已存在的场景");
          }
        }
      }
    }
  }

  // webSearch（8.3.6）
  if (raw.webSearch !== undefined) {
    if (!isPlainObject(raw.webSearch)) {
      errors.push("webSearch 必须是对象");
    } else {
      const webPageIds = new Set<string>();
      if (raw.webSearch.hotKeywords !== undefined) {
        if (
          !Array.isArray(raw.webSearch.hotKeywords) ||
          !raw.webSearch.hotKeywords.every((item) => typeof item === "string")
        ) {
          errors.push("webSearch.hotKeywords 必须是字符串数组");
        }
      }
      if (!Array.isArray(raw.webSearch.pages) || raw.webSearch.pages.length === 0) {
        errors.push("webSearch.pages 必须是非空数组");
      } else {
        raw.webSearch.pages.forEach((page, pIndex) => {
          if (!isPlainObject(page)) {
            errors.push(`webSearch.pages[${pIndex}] 必须是对象`);
            return;
          }
          if (!isNonEmptyString(page.id)) {
            errors.push(`webSearch.pages[${pIndex}].id 必须是非空字符串`);
          } else if (webPageIds.has(page.id)) {
            errors.push(`webSearch.pages 中存在重复 id：${page.id}`);
          } else {
            webPageIds.add(page.id);
          }
          for (const key of [
            "url",
            "title",
            "source",
            "date",
            "snippet",
            "html",
            "sourceHtml",
          ] as const) {
            if (page[key] !== undefined && typeof page[key] !== "string") {
              errors.push(`webSearch.pages[${pIndex}].${key} 必须是字符串`);
            }
          }
          if (
            page.keywords !== undefined &&
            (!Array.isArray(page.keywords) || !page.keywords.every((item) => typeof item === "string"))
          ) {
            errors.push(`webSearch.pages[${pIndex}].keywords 必须是字符串数组`);
          }
          if (page.collectible !== undefined && typeof page.collectible !== "boolean") {
            errors.push(`webSearch.pages[${pIndex}].collectible 必须是布尔值`);
          }
        });
      }
      if (raw.webSearch.gate !== undefined) {
        if (!isPlainObject(raw.webSearch.gate)) {
          errors.push("webSearch.gate 必须是对象");
        } else {
          const unlockPageId = raw.webSearch.gate.unlockPageId;
          if (
            unlockPageId !== undefined &&
            (typeof unlockPageId !== "string" || !webPageIds.has(unlockPageId))
          ) {
            errors.push("webSearch.gate.unlockPageId 必须指向已存在的页面 id");
          }
        }
      }
    }
  }

  // passphrase（8.3.10）
  if (raw.passphrase !== undefined) {
    if (!isPlainObject(raw.passphrase)) {
      errors.push("passphrase 必须是对象");
    } else {
      if (
        raw.passphrase.puzzleId !== undefined &&
        (typeof raw.passphrase.puzzleId !== "string" || !puzzleIds.has(raw.passphrase.puzzleId))
      ) {
        errors.push("passphrase.puzzleId 必须指向已存在的谜题");
      }
      if (
        raw.passphrase.scene !== undefined &&
        (typeof raw.passphrase.scene !== "string" || !sceneIds.has(raw.passphrase.scene))
      ) {
        errors.push("passphrase.scene 必须指向已存在的场景");
      }
    }
  }

  // hackerConsole（8.2，第一章入口）
  if (raw.hackerConsole !== undefined) {
    if (!isPlainObject(raw.hackerConsole)) {
      errors.push("hackerConsole 必须是对象");
    } else {
      if (raw.hackerConsole.fileId !== undefined && !isNonEmptyString(raw.hackerConsole.fileId)) {
        errors.push("hackerConsole.fileId 必须是非空字符串");
      }
      if (
        raw.hackerConsole.enterChapterId !== undefined &&
        !isNonEmptyString(raw.hackerConsole.enterChapterId)
      ) {
        errors.push("hackerConsole.enterChapterId 必须是非空字符串");
      }
      if (raw.hackerConsole.flag !== undefined && !isNonEmptyString(raw.hackerConsole.flag)) {
        errors.push("hackerConsole.flag 必须是非空字符串");
      }
      if (
        raw.hackerConsole.timeLimitSec !== undefined &&
        (typeof raw.hackerConsole.timeLimitSec !== "number" ||
          !Number.isFinite(raw.hackerConsole.timeLimitSec) ||
          raw.hackerConsole.timeLimitSec <= 0)
      ) {
        errors.push("hackerConsole.timeLimitSec 必须是正数");
      }
    }
  }

  // 顶层 chapterEnd（若内容放在顶层而非 websites[] 内，同样校验）
  if (raw.chapterEnd !== undefined) {
    if (!isPlainObject(raw.chapterEnd)) {
      errors.push("chapterEnd 必须是对象");
    } else {
      if (!isNonEmptyString(raw.chapterEnd.flag)) {
        errors.push("chapterEnd.flag 必须是非空字符串");
      }
    }
  }

  // cleanup（v0.3 10.2）：章末清理倒计时抢救配置
  if (raw.cleanup !== undefined) {
    if (!isPlainObject(raw.cleanup)) {
      errors.push("cleanup 必须是对象");
    } else {
      if (!isNonEmptyString(raw.cleanup.triggerFlag)) {
        errors.push("cleanup.triggerFlag 必须是非空字符串");
      }
      if (!isNonEmptyString(raw.cleanup.flag)) {
        errors.push("cleanup.flag 必须是非空字符串");
      }
      if (
        !Array.isArray(raw.cleanup.requiredFileIds) ||
        raw.cleanup.requiredFileIds.length === 0 ||
        !raw.cleanup.requiredFileIds.every((id) => typeof id === "string")
      ) {
        errors.push("cleanup.requiredFileIds 必须是非空字符串数组");
      } else {
        for (const id of raw.cleanup.requiredFileIds) {
          if (!fileMap.has(id)) {
            errors.push(`cleanup.requiredFileIds 引用了不存在的文件：${id}`);
          }
        }
      }
      if (
        typeof raw.cleanup.targetIconId !== "string" ||
        !BUILTIN_SCENE_ICON_SET.has(raw.cleanup.targetIconId)
      ) {
        errors.push(`cleanup.targetIconId 必须是允许的内置特殊图标：${String(raw.cleanup.targetIconId)}`);
      }
      if (
        typeof raw.cleanup.durationSec !== "number" ||
        !Number.isFinite(raw.cleanup.durationSec) ||
        raw.cleanup.durationSec <= 0
      ) {
        errors.push("cleanup.durationSec 必须是正数");
      }
      if (
        raw.cleanup.wrongOnTimeout !== undefined &&
        (typeof raw.cleanup.wrongOnTimeout !== "number" ||
          !Number.isFinite(raw.cleanup.wrongOnTimeout) ||
          raw.cleanup.wrongOnTimeout < 0)
      ) {
        errors.push("cleanup.wrongOnTimeout 必须是非负数字");
      }
      if (
        raw.cleanup.stopPercent !== undefined &&
        (typeof raw.cleanup.stopPercent !== "number" ||
          !Number.isFinite(raw.cleanup.stopPercent) ||
          raw.cleanup.stopPercent < 0 ||
          raw.cleanup.stopPercent > 100)
      ) {
        errors.push("cleanup.stopPercent 必须是 0~100 的数字");
      }
      if (
        raw.cleanup.runningLines !== undefined &&
        (!Array.isArray(raw.cleanup.runningLines) ||
          !raw.cleanup.runningLines.every((line: unknown) => typeof line === "string"))
      ) {
        errors.push("cleanup.runningLines 必须是字符串数组");
      }
      for (const key of [
        "title",
        "successText",
        "stoppedText",
        "timeoutText",
        "retryLabel",
        "failCleanLogLine",
      ] as const) {
        if (raw.cleanup[key] !== undefined && typeof raw.cleanup[key] !== "string") {
          errors.push(`cleanup.${key} 必须是字符串`);
        }
      }
    }
  }

  if (errors.length > 0) return { chapter: null, errors };
  return { chapter: raw as unknown as Chapter, errors: [] };
}

export interface ContentStore {
  contentDir: string;
  chapters: Chapter[];
  errors: string[];
  getChapter(id: string): Chapter | undefined;
  getChapterList(): ChapterSummary[];
  getPublicContent(id: string): PublicChapter | undefined;
  listChapterIds(): string[];
}

interface LoggerLike {
  warn(message: string): void;
  error(message: string): void;
}

/**
 * 读取 content/chapters/<id>/chapter.json，校验并缓存。
 * 非法章节记录错误日志并跳过，不影响其他合法章节。
 */
export function loadContentStore(contentDir: string, logger: LoggerLike = console): ContentStore {
  const chaptersRoot = path.join(contentDir, "chapters");
  const errors: string[] = [];
  const loaded: Chapter[] = [];

  let dirEntries: fs.Dirent[] = [];
  try {
    dirEntries = fs.readdirSync(chaptersRoot, { withFileTypes: true });
  } catch (error) {
    const message = `无法读取章节目录 ${chaptersRoot}：${error instanceof Error ? error.message : String(error)}`;
    errors.push(message);
    logger.error(`[content] ${message}`);
  }

  const chapterDirs = dirEntries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const dirName of chapterDirs) {
    const chapterFile = path.join(chaptersRoot, dirName, "chapter.json");
    if (!fs.existsSync(chapterFile)) {
      const message = `章节 ${dirName} 缺少 chapter.json，已跳过`;
      errors.push(message);
      logger.warn(`[content] ${message}`);
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(fs.readFileSync(chapterFile, "utf8")) as unknown;
    } catch (error) {
      const message = `章节 ${dirName} 的 chapter.json 不是合法 JSON：${
        error instanceof Error ? error.message : String(error)
      }`;
      errors.push(message);
      logger.error(`[content] ${message}`);
      continue;
    }
    const { chapter, errors: chapterErrors } = validateChapterContent(parsed, dirName);
    if (!chapter) {
      const message = `章节 ${dirName} 内容非法，已跳过：${chapterErrors.join("；")}`;
      errors.push(message);
      logger.error(`[content] ${message}`);
      continue;
    }
    loaded.push(chapter);
  }

  loaded.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const chapterMap = new Map<string, Chapter>(loaded.map((chapter) => [chapter.id, chapter]));

  return {
    contentDir,
    chapters: loaded,
    errors,
    getChapter(id: string): Chapter | undefined {
      return chapterMap.get(id);
    },
    getChapterList(): ChapterSummary[] {
      return loaded.map((chapter) => ({
        id: chapter.id,
        title: chapter.title,
        description: chapter.description,
        order: chapter.order,
      }));
    },
    getPublicContent(id: string): PublicChapter | undefined {
      const chapter = chapterMap.get(id);
      return chapter ? sanitizeChapter(chapter) : undefined;
    },
    listChapterIds(): string[] {
      return loaded.map((chapter) => chapter.id);
    },
  };
}
