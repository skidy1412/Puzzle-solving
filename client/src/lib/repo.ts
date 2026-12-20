import type {
  ChapterEndConfig,
  Flags,
  ForgePuzzleConfig,
  IssueAttachment,
  RepoAttachment,
  RepoBranch,
  RepoCommit,
  RepoFile,
  RepoIssue,
} from "../api/types";
import { matchesCondition } from "./flags";

/**
 * CodeHub 仓库视图纯逻辑：文件路径规范化、目录树构建、默认选中文件、
 * 代码行拆分、提交短 hash 与语言回退。
 * 全部为纯函数，不发起任何网络请求，也不执行/注入文件内容。
 */

export interface RepoTreeNode {
  name: string;
  path: string;
  type: "folder" | "file";
  children: RepoTreeNode[];
  file?: RepoFile;
}

/** 规范化仓库内路径：统一 `/`、去掉首尾斜杠与空段/`.`/`..`。 */
export function normalizeRepoPath(raw: string): string {
  return raw
    .trim()
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment.length > 0 && segment !== "." && segment !== "..")
    .join("/");
}

/** 过滤无效路径并按规范化路径去重（保留首次出现），内容缺失时按空字符串处理。 */
export function normalizeRepoFiles(files: RepoFile[] | undefined | null): RepoFile[] {
  const out: RepoFile[] = [];
  const seen = new Set<string>();
  for (const file of files ?? []) {
    if (!file || typeof file.path !== "string") continue;
    const path = normalizeRepoPath(file.path);
    if (!path || seen.has(path)) continue;
    seen.add(path);
    out.push({
      ...file,
      path,
      content: typeof file.content === "string" ? file.content : "",
    });
  }
  return out;
}

/** 扁平化路径列表（规范化、去重、保持输入顺序）。 */
export function flattenRepoPaths(files: RepoFile[] | undefined | null): string[] {
  return normalizeRepoFiles(files).map((file) => file.path);
}

function compareTreeNodes(a: RepoTreeNode, b: RepoTreeNode): number {
  if (a.type !== b.type) return a.type === "folder" ? -1 : 1;
  const an = a.name.toLowerCase();
  const bn = b.name.toLowerCase();
  if (an !== bn) return an < bn ? -1 : 1;
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return 0;
}

function sortTree(nodes: RepoTreeNode[]): void {
  nodes.sort(compareTreeNodes);
  for (const node of nodes) {
    if (node.children.length > 0) sortTree(node.children);
  }
}

/** 由 files[].path 按 `/` 生成文件夹层级树（文件夹在前、同类按名称排序）。 */
export function buildRepoTree(files: RepoFile[] | undefined | null): RepoTreeNode[] {
  const root: RepoTreeNode[] = [];
  const folders = new Map<string, RepoTreeNode>();
  for (const file of normalizeRepoFiles(files)) {
    const parts = file.path.split("/");
    let level: RepoTreeNode[] = root;
    let currentPath = "";
    for (let index = 0; index < parts.length; index += 1) {
      const part = parts[index] as string;
      currentPath = currentPath ? `${currentPath}/${part}` : part;
      const isFile = index === parts.length - 1;
      if (isFile) {
        level.push({ name: part, path: currentPath, type: "file", children: [], file });
      } else {
        let folder = folders.get(currentPath);
        if (!folder) {
          folder = { name: part, path: currentPath, type: "folder", children: [] };
          folders.set(currentPath, folder);
          level.push(folder);
        }
        level = folder.children;
      }
    }
  }
  sortTree(root);
  return root;
}

/** 默认选中文件：根目录 README.md（忽略大小写）优先，否则第一个文件；无文件返回 null。 */
export function pickDefaultRepoFile(files: RepoFile[] | undefined | null): string | null {
  const normalized = normalizeRepoFiles(files);
  if (normalized.length === 0) return null;
  const exact = normalized.find((file) => file.path === "README.md");
  if (exact) return exact.path;
  const caseInsensitive = normalized.find((file) => file.path.toLowerCase() === "readme.md");
  if (caseInsensitive) return caseInsensitive.path;
  return (normalized[0] as RepoFile).path;
}

/** 按规范化路径查找文件。 */
export function findRepoFile(
  files: RepoFile[] | undefined | null,
  path: string | null | undefined,
): RepoFile | null {
  if (!path) return null;
  const target = normalizeRepoPath(path);
  if (!target) return null;
  return normalizeRepoFiles(files).find((file) => file.path === target) ?? null;
}

/** 代码文本按行拆分（兼容 CRLF/CR；去掉末尾换行产生的空行）。 */
export function toCodeLines(content: string | undefined | null): string[] {
  if (typeof content !== "string" || content.length === 0) return [];
  const lines = content.replace(/\r\n?/g, "\n").split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** 提交短 hash（取前 7 位）。 */
export function shortCommitHash(hash: string | undefined | null): string {
  return (hash ?? "").trim().slice(0, 7);
}

const EXTENSION_LANGUAGE: Record<string, string> = {
  js: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  ts: "TypeScript",
  jsx: "JavaScript",
  tsx: "TypeScript",
  css: "CSS",
  html: "HTML",
  htm: "HTML",
  json: "JSON",
  md: "Markdown",
  txt: "Text",
  xml: "XML",
  yml: "YAML",
  yaml: "YAML",
  sh: "Shell",
  sql: "SQL",
  bat: "Batchfile",
};

/** 按扩展名推断语言（文件未提供 language 时的回退）。 */
export function guessRepoLanguage(path: string): string {
  const name = normalizeRepoPath(path);
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return "Text";
  const ext = name.slice(dot + 1).toLowerCase();
  return EXTENSION_LANGUAGE[ext] ?? "Text";
}

export function repoFileLanguage(file: RepoFile): string {
  const explicit = typeof file.language === "string" ? file.language.trim() : "";
  return explicit || guessRepoLanguage(file.path);
}

/** Issue 状态归一化：closed（忽略大小写）视为 closed，其余显示 open。 */
export function normalizeIssueStatus(status: string | undefined | null): "open" | "closed" {
  return (status ?? "").trim().toLowerCase() === "closed" ? "closed" : "open";
}

/** M2（8.2）：按 condition（"flag:<name>"）过滤 Issue；无 condition 的 Issue 始终可见。 */
export function getVisibleIssues(
  issues: RepoIssue[] | undefined | null,
  flags: Flags | undefined | null,
): RepoIssue[] {
  return (issues ?? []).filter((issue) => matchesCondition(issue.condition, flags));
}

/** M2（8.2）：Issue 附件下载成功后写入的 flag 键：attachment.flag 优先，否则 downloaded:<name>。 */
export function issueAttachmentFlag(attachment: IssueAttachment): string {
  const explicit = typeof attachment.flag === "string" ? attachment.flag.trim() : "";
  return explicit || `downloaded:${attachment.name}`;
}

/** M2（8.2）：下载 Issue 附件后写入的 flag 键；无附件返回 null。 */
export function issueDownloadFlag(issue: RepoIssue): string | null {
  if (!issue.attachment || typeof issue.attachment.name !== "string" || !issue.attachment.name) return null;
  return issueAttachmentFlag(issue.attachment);
}

/** M2（8.2）：附件对应的桌面文件名（grantsFile 优先，否则附件名）。 */
export function issueGrantedFile(attachment: IssueAttachment): string {
  const granted = typeof attachment.grantsFile === "string" ? attachment.grantsFile.trim() : "";
  return granted || attachment.name;
}

/** M2（8.3.5）：仓库文件下载后写入的 flag 键：downloaded:<fileId || path>。 */
export function repoFileDownloadFlag(file: Pick<RepoFile, "fileId" | "path">): string {
  const explicit = typeof file.fileId === "string" ? file.fileId.trim() : "";
  const target = explicit || normalizeRepoPath(file.path) || file.path;
  return `downloaded:${target}`;
}

/** 章节末动态在仓库页的展示数据（新提交 / 新分支）。 */
export interface RepoChapterEndView {
  branch?: string;
  commit?: RepoCommit;
}

/**
 * M2（8.3.5）：按章末配置与 flags 计算某仓库页要追加显示的提交/分支。
 * 仅在 flags[chapterEnd.flag] 为 true 且 repoId 匹配（若配置）时返回；不硬编码提交信息/分支名。
 */
export function getRepoChapterEnd(
  config: ChapterEndConfig | null | undefined,
  repoId: string | null | undefined,
  flags: Flags | undefined | null,
): RepoChapterEndView | null {
  if (!config) return null;
  const flag = typeof config.flag === "string" ? config.flag.trim() : "";
  if (flag && flags?.[flag] !== true) return null;
  if (typeof config.repoId === "string" && config.repoId.trim().length > 0 && config.repoId !== repoId) return null;
  const view: RepoChapterEndView = {};
  if (typeof config.branch === "string" && config.branch.trim().length > 0) {
    view.branch = config.branch.trim();
  }
  if (config.commit) {
    const commit = config.commit;
    view.commit = {
      hash: typeof commit.hash === "string" ? commit.hash : "",
      author: typeof commit.author === "string" ? commit.author : "",
      message: typeof commit.message === "string" ? commit.message : "",
      time: typeof commit.timeLabel === "string" ? commit.timeLabel : "",
    };
  }
  return view.branch || view.commit ? view : null;
}

/**
 * 第一章 v1.1（§12.1）：提交判断题的已解出提交记录 flag 键（值为玩家点选的 commit.hash）。
 * 与 solvedFlag 一起写入，用于刷新后恢复“该提交行置灰 + 标签”。
 */
export const FORGE_SOLVED_HASH_FLAG = "forgeCommitHash";

/** 提交作者展示文本：有 email 时为 `author <email>`，否则仅 author。 */
export function formatCommitAuthor(commit: Pick<RepoCommit, "author" | "email">): string {
  const author = typeof commit.author === "string" ? commit.author.trim() : "";
  const email = typeof commit.email === "string" ? commit.email.trim() : "";
  if (!email) return author;
  return author ? `${author} <${email}>` : `<${email}>`;
}

export type DiffLineKind = "add" | "del" | "hunk" | "context";

export interface DiffLine {
  text: string;
  kind: DiffLineKind;
}

/** 将 unified diff 纯文本拆分为行并标注类型：+ 新增 / - 删除 / @@ 段头 / 其余普通。 */
export function toDiffLines(diff: string | undefined | null): DiffLine[] {
  const lines = toCodeLines(diff);
  return lines.map((text) => {
    let kind: DiffLineKind = "context";
    if (text.startsWith("+")) kind = "add";
    else if (text.startsWith("-")) kind = "del";
    else if (text.startsWith("@@")) kind = "hunk";
    return { text, kind };
  });
}

/** 配置是否有效（驱动 UI，不硬编码任何文案/答案）。 */
export function isValidForgePuzzle(config: ForgePuzzleConfig | null | undefined): config is ForgePuzzleConfig {
  return Boolean(
    config &&
      typeof config.puzzleId === "string" &&
      config.puzzleId.trim().length > 0 &&
      typeof config.solvedFlag === "string" &&
      config.solvedFlag.trim().length > 0 &&
      typeof config.buttonLabel === "string" &&
      config.buttonLabel.trim().length > 0,
  );
}

/** 提交判断题按钮是否显示：带配置且 solvedFlag 未为 true。 */
export function isForgePuzzleVisible(
  config: ForgePuzzleConfig | null | undefined,
  flags: Flags | undefined | null,
): boolean {
  if (!isValidForgePuzzle(config)) return false;
  return flags?.[config.solvedFlag] !== true;
}

/** 某条提交是否已被判定为伪造（仅 solvedFlag === true 且记录了同一提交 hash 时为是）。 */
export function isForgeCommitMarked(
  config: ForgePuzzleConfig | null | undefined,
  flags: Flags | undefined | null,
  commitHash: string,
): boolean {
  if (!isValidForgePuzzle(config) || flags?.[config.solvedFlag] !== true) return false;
  const recorded = flags?.[FORGE_SOLVED_HASH_FLAG];
  if (typeof recorded !== "string" || recorded.trim().length === 0) return false;
  const selected = shortCommitHash(commitHash);
  const target = shortCommitHash(recorded);
  return selected.length > 0 && selected === target;
}

/** 解出提交判断题后要写入的 flags 片段（solvedFlag + 玩家所选的提交 hash）。 */
export function forgeSolvedFlags(config: ForgePuzzleConfig, commitHash: string): Record<string, unknown> {
  return {
    [config.solvedFlag]: true,
    [FORGE_SOLVED_HASH_FLAG]: shortCommitHash(commitHash) || commitHash,
  };
}

/**
 * 第三章（§13.1）：CodeHub 项目分支辅助函数。
 * 分支按 showIfFlag 可见（缺省/空视为始终可见）；附件 flag 缺省为 downloaded:<附件名>。
 */

/** 规范化分支名（去首尾空白）。 */
export function normalizeBranchName(name: string | undefined | null): string {
  return typeof name === "string" ? name.trim() : "";
}

/** 当前 flags 下可见的分支（保持输入顺序；过滤非法/重名项）。 */
export function getVisibleRepoBranches(
  branches: RepoBranch[] | undefined | null,
  flags: Flags | undefined | null,
): RepoBranch[] {
  const out: RepoBranch[] = [];
  const seen = new Set<string>();
  for (const branch of branches ?? []) {
    if (!branch || typeof branch.name !== "string") continue;
    const name = normalizeBranchName(branch.name);
    if (!name || seen.has(name)) continue;
    const showIfFlag = typeof branch.showIfFlag === "string" ? branch.showIfFlag.trim() : "";
    if (showIfFlag && flags?.[showIfFlag] !== true) continue;
    seen.add(name);
    out.push({ ...branch, name, commits: Array.isArray(branch.commits) ? branch.commits : [] });
  }
  return out;
}

/** 在可见分支列表中按名称查找（找不到返回 null）。 */
export function findRepoBranch(branches: RepoBranch[] | undefined | null, name: string | undefined | null): RepoBranch | null {
  const target = normalizeBranchName(name);
  if (!target) return null;
  return (branches ?? []).find((branch) => normalizeBranchName(branch.name) === target) ?? null;
}

/** 分支提交附件下载后写入的 flag 键：attachment.flag 优先，否则 downloaded:<附件名>。 */
export function repoAttachmentFlag(attachment: Pick<RepoAttachment, "name" | "flag">): string {
  const explicit = typeof attachment.flag === "string" ? attachment.flag.trim() : "";
  return explicit || `downloaded:${attachment.name}`;
}

/** 分支提交附件是否已下载（按 flag 判定）。 */
export function isRepoAttachmentDownloaded(
  attachment: Pick<RepoAttachment, "name" | "flag"> | undefined | null,
  flags: Flags | undefined | null,
): boolean {
  if (!attachment) return false;
  return flags?.[repoAttachmentFlag(attachment)] === true;
}
