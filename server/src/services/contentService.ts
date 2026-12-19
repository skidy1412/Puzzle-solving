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

/**
 * 校验章节内容结构与引用完整性（纯函数，便于测试）。
 * 规则见 docs/ARCHITECTURE.md 4.2。
 */
export function validateChapterContent(
  raw: unknown,
  dirName: string,
): { chapter: Chapter | null; errors: string[] } {
  const errors: string[] = [];
  if (!isPlainObject(raw)) {
    return { chapter: null, errors: ["章节内容必须是 JSON 对象"] };
  }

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
        errors.push(`puzzles[${index}]（${String(puzzle.id)}）的 answer 校验规则非法`);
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
      if (typeof account.isGuest !== "boolean") {
        errors.push(`accounts[${index}].isGuest 必须是布尔值`);
      } else if (account.isGuest) {
        if (account.loginPuzzleId !== null) {
          errors.push(`accounts[${index}]（访客账户）的 loginPuzzleId 必须为 null`);
        }
      } else if (typeof account.loginPuzzleId !== "string" || !puzzleIds.has(account.loginPuzzleId)) {
        errors.push(`accounts[${index}].loginPuzzleId 必须指向已存在的谜题`);
      }
      if (!isPlainObject(account.desktop)) {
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
      if (file.type !== "folder" && file.type !== "text" && file.type !== "image") {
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
      fileMap.set(file.id, {
        id: file.id,
        accountId: typeof file.accountId === "string" ? file.accountId : "",
        parentId: typeof file.parentId === "string" ? file.parentId : null,
        type: typeof file.type === "string" ? file.type : "",
      });
    });

    // 第二遍：parentId 引用
    for (const file of fileMap.values()) {
      if (file.parentId === null) continue;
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

  // desktop.icons 引用
  if (Array.isArray(accounts)) {
    accounts.forEach((account, index) => {
      if (!isPlainObject(account) || !isPlainObject(account.desktop)) return;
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
                  }
                });
              }
            }
            if (project.commits !== undefined) {
              if (!Array.isArray(project.commits)) {
                errors.push(`${label}.commits 必须是数组`);
              } else {
                project.commits.forEach((commit, cIndex) => {
                  if (
                    !isPlainObject(commit) ||
                    !isNonEmptyString(commit.hash) ||
                    !isNonEmptyString(commit.author) ||
                    !isNonEmptyString(commit.message) ||
                    !isNonEmptyString(commit.time)
                  ) {
                    errors.push(`${label}.commits[${cIndex}] 必须包含非空 hash、author、message、time`);
                  }
                });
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

  // clueEmail（可选）：存在时须为对象且 subject/text 为非空字符串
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
    }
  }

  if (raw.triggers !== undefined && !Array.isArray(raw.triggers)) {
    errors.push("triggers 必须是数组");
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
