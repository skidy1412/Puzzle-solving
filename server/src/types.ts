/**
 * 章节内容、谜题校验器与接口数据类型。
 * 契约依据：docs/ARCHITECTURE.md 第 3、4、5 节（M1 冻结）。
 */

/** 谜题校验规则（仅存在于服务端 content/ 与校验模块，脱敏时移除） */
export type PuzzleAnswer =
  | { type: "exact"; value: string }
  | { type: "ci-exact"; value: string }
  | { type: "oneOf"; values: string[]; ignoreCase?: boolean }
  | { type: "regex"; pattern: string; flags?: string }
  /** M4（§13.3）：卡号集合判定（pz3-audit） */
  | { type: "cardSet"; required: number[]; forbidden?: number[] }
  /** M4（§13.3）：两字母组合判定（pz3-bridge） */
  | { type: "choiceSet"; values: string[]; canonical?: string };

export interface Puzzle {
  id: string;
  title?: string;
  answer: PuzzleAnswer;
}

/** 脱敏后的谜题（仅保留 id / title 等公开字段，不含 answer） */
export type PublicPuzzle = Omit<Puzzle, "answer">;

export interface BootLine {
  text: string;
  delayMs?: number;
}

export interface BootSection {
  lines: BootLine[];
}

export interface DesktopConfig {
  wallpaper: string;
  icons: string[];
}

export interface Account {
  id: string;
  displayName: string;
  avatar: string;
  isGuest: boolean;
  loginPuzzleId: string | null;
  /** 有 scenes 的章节（第二章）可忽略 account.desktop */
  desktop?: DesktopConfig;
  /** M2（8.1.1）：免密自动登录该账户，直接进入其桌面 */
  autoLogin?: boolean;
}

export type FileType = "folder" | "text" | "image" | "archive" | "program" | "worksheet";

export interface FileMeta {
  modifiedAt?: string;
  size?: number;
  description?: string;
  [key: string]: unknown;
}

export interface FileLock {
  puzzleId: string;
  prompt: string;
  hint?: string;
  [key: string]: unknown;
}

/** M2（8.3.1）：文件/图标可见性条件；满足才显示、可交互（equals 缺省 true） */
export interface ShowIfCondition {
  flag: string;
  equals?: boolean;
  [key: string]: unknown;
}

/** M2（8.3.1）：压缩包解压配置 */
export interface ArchiveConfig {
  puzzleId: string;
  prompt?: string;
  hint?: string;
  wrongText?: string;
  successText?: string;
  flag: string;
  [key: string]: unknown;
}

/** M2（8.3.1）：可填写工作表（如排班表）配置 */
export interface WorksheetConfig {
  puzzleId: string;
  puzzleTitle?: string;
  promptLabel?: string;
  wrongText?: string;
  solvedFlag: string;
  unlockedContent?: string;
  glitchTrigger?: boolean;
  [key: string]: unknown;
}

/** M2（8.3.1）：回收站文件还原配置 */
export interface RestoreConfig {
  puzzleId: string;
  encodingTool?: {
    title?: string;
    description?: string;
    sourceEncoding?: string;
    targetEncodings?: string[];
    confirmLabel?: string;
    [key: string]: unknown;
  };
  renamePrompt?: string;
  wrongText?: string;
  flag: string;
  [key: string]: unknown;
}

/** M2 v0.3（10.2）：文件夹“按日期打开”输入框配置（pz2-log-gap） */
export interface DateLookupConfig {
  puzzleId: string;
  label: string;
  placeholder?: string;
  notFoundText?: string;
  successFlag: string;
  extension?: string;
  [key: string]: unknown;
}

/** M2 v1.2（§12.2）：工作文件夹“这页不是她写的”判断题配置（pz2-ghost-entry） */
export interface GhostEntryConfig {
  puzzleId: string;
  buttonLabel: string;
  confirmText: string;
  wrongText: string;
  solvedFlag: string;
  revealedText: string;
  minReadCount: number;
  [key: string]: unknown;
}

/** M2 v0.3（10.2）：A: 软盘内文件“取消删除”恢复配置（handover.part2） */
export interface FloppyRestoreConfig {
  menuLabel: string;
  resultName: string;
  flag: string;
  [key: string]: unknown;
}

/** 第三章入口（§13.1）：chen_ws.img 挂载进度配置 */
export interface MountImageConfig {
  enterChapterId: string;
  flag: string;
  durationMs: number;
  lines: string[];
  [key: string]: unknown;
}

export interface GameFile {
  id: string;
  accountId: string;
  parentId: string | null;
  type: FileType;
  name: string;
  content?: string | null;
  src?: string | null;
  meta?: FileMeta;
  hidden?: boolean;
  lock?: FileLock;
  /** M2（8.3.1）：所属场景 id（默认第一个场景）；parentId="recycle-bin" 表示回收站 */
  scene?: string;
  showIf?: ShowIfCondition;
  archive?: ArchiveConfig;
  worksheet?: WorksheetConfig;
  restore?: RestoreConfig;
  /** M2 v0.3（10.2）：folder 上的“按日期打开”配置 */
  dateLookup?: DateLookupConfig;
  /** M2 v1.2（§12.2）：folder 上的“这页不是她写的”判断题配置（工作文件夹） */
  ghostEntry?: GhostEntryConfig;
  /** M2 v0.3（10.2）：A: 软盘内文件右键“取消删除”恢复配置 */
  floppyRestore?: FloppyRestoreConfig;
  /** M2（8.3.1）：type=program 的程序标识（如 "white-cat" | "return-exe"） */
  programId?: string;
  /** 第三章（§13.2）：打开该文件时写入的 flag（immediate） */
  onOpenFlag?: string;
  /** 第三章入口（§13.1）：双击挂载镜像并进入下一章 */
  mountImage?: MountImageConfig;
}

export interface DatabaseColumn {
  name: string;
  type: string;
}

export interface DatabaseTable {
  name: string;
  columns: DatabaseColumn[];
  rows: Array<Record<string, unknown>>;
}

export interface DatabaseSection {
  name: string;
  databases: string[];
  tables: DatabaseTable[];
}

export type EmailFolder = "inbox" | "sent" | "draft";

export interface EmailMessage {
  id: string;
  mailbox: string;
  folder: EmailFolder;
  from: string;
  to: string;
  fromLabel?: string;
  toLabel?: string;
  subject: string;
  body: string;
  time: string;
  condition?: string | null;
  [key: string]: unknown;
}

export interface WebsiteAccount {
  username: string;
  role: string;
  puzzleId: string;
  displayName?: string;
}

export interface ProjectFile {
  path: string;
  language: string;
  content: string;
  /** M2（8.3.5）：可下载文件（如 handover.part1） */
  downloadable?: boolean;
  fileId?: string;
  downloadLabel?: string;
}

/** v1.1（§12.1）：提交改动（unified diff 文本，前端逐行高亮） */
export interface ProjectCommitChange {
  file: string;
  additions?: number;
  deletions?: number;
  diff: string;
}

/** 第三章入口（§13.1）：分支提交附件 */
export interface ProjectCommitAttachment {
  name: string;
  sizeLabel?: string;
  statusText?: string;
  grantsFile?: string;
  flag?: string;
  [key: string]: unknown;
}

export interface ProjectCommit {
  hash: string;
  author: string;
  /** v1.1（§12.1）：提交者邮箱显示用（可选） */
  email?: string;
  message: string;
  time: string;
  /** v1.1（§12.1）：改动文件与 diff（可选） */
  changes?: ProjectCommitChange[];
  /** 第三章入口（§13.1）：提交附件（如 chen_ws.img） */
  attachment?: ProjectCommitAttachment;
}

/** 第三章入口（§13.1）：项目分支（如 wk-01 的 for-chen） */
export interface ProjectBranch {
  name: string;
  showIfFlag?: string;
  commits: ProjectCommit[];
  [key: string]: unknown;
}

/** v1.1（§12.1）：项目提交记录判断题配置（pz-commit-forge） */
export interface ForgePuzzleConfig {
  puzzleId: string;
  buttonLabel: string;
  confirmText: string;
  wrongText: string;
  solvedFlag: string;
  solvedTag?: string;
  [key: string]: unknown;
}

export type ProjectIssueStatus = "open" | "closed";

/** M2（8.2 / 8.3.5）：Issue 附件 */
export interface IssueAttachment {
  name: string;
  sizeLabel?: string;
  grantsFile?: string;
  flag?: string;
  [key: string]: unknown;
}

export interface ProjectIssue {
  id: number;
  title: string;
  author: string;
  status: ProjectIssueStatus;
  body: string;
  /** M2：显示条件（flag:xxx） */
  condition?: string | null;
  /** M2：附件（如 wk_backup.img） */
  attachment?: IssueAttachment;
}

export interface WebsiteProject {
  id: string;
  name: string;
  description?: string;
  collaborators?: string[];
  underAttack?: boolean;
  language?: string;
  defaultBranch?: string;
  updatedAt?: string;
  stars?: number;
  forks?: number;
  watchers?: number;
  /** M2（8.3.5）：可见性，缺省视为 public */
  visibility?: "public" | "private";
  /** M2（8.3.5）：项目所属用户名 */
  owner?: string;
  files?: ProjectFile[];
  commits?: ProjectCommit[];
  /** 第三章入口（§13.1）：可选分支列表 */
  branches?: ProjectBranch[];
  issues?: ProjectIssue[];
  /** v1.1（§12.1）：提交列表判断题 UI 配置（可选，仅 sys-audit） */
  forgePuzzle?: ForgePuzzleConfig;
}

export interface WebsiteCapture {
  fileName: string;
  content: string;
}

export interface WebsiteDdos {
  /** 摩斯码字符串（由空格分隔的点划序列；默认 "... - --- .--." 解出 STOP） */
  morse: string;
  /** 全屏攻击倒计时秒数（正数） */
  timeLimitSec: number;
  /** 停止密码校验谜题 id（如 pz-ddos-stop） */
  puzzleId: string;
}

export interface WebsiteZhouEmailInfo {
  /** 仅元信息；密码不得出现在下发内容中，只能靠解码 capture.txt 的十六进制负载获得 */
  email: string;
}

/** M2（8.3.5）：章末动态（wk-01 仓库页/CodeHub 顶部） */
export interface ChapterEndConfig {
  flag: string;
  repoId: string;
  branch: string;
  commit: {
    author: string;
    message: string;
    timeLabel: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

export interface Website {
  domain: string;
  title: string;
  accounts: WebsiteAccount[];
  projects: WebsiteProject[];
  zhouProjects: WebsiteProject[];
  ddos?: WebsiteDdos;
  capture?: WebsiteCapture;
  zhouEmailInfo?: WebsiteZhouEmailInfo;
  chapterEnd?: ChapterEndConfig;
}

export interface Hint {
  id: string;
  title: string;
  steps: string[];
}

/** §21 攻略环节（仅服务端专用；随脱敏删除，不下发） */
export interface WalkthroughEntry {
  id: string;
  title: string;
  where: string;
  answer: string;
  explanation: string[];
}

/** 现实邮箱隐藏线索邮件内容（随脱敏内容原样下发，不含答案） */
export interface ClueEmail {
  subject: string;
  text: string;
  /** M2（8.3.9）：发送前置 flag（缺省 "keyInfoFound"） */
  requiredFlag?: string;
  /** 第三章（§13.2）：邮件页顶部系统说明文字（可选） */
  headerText?: string;
}

/** M2（8.3.1）：场景配置（第二章） */
export interface Scene {
  id: string;
  label?: string;
  taskbarLabel?: string;
  wallpaper?: string;
  icons: string[];
  clock?: { mode: "fixed" | "real"; text?: string; [key: string]: unknown };
  [key: string]: unknown;
}

/** M2（8.3.2）：白猫 */
export interface WhiteCatConfig {
  fileId: string;
  name?: string;
  openingLines?: string[];
  twistLines?: string[];
  twistTriggerFlag?: string;
  twistSeenFlag?: string;
  [key: string]: unknown;
}

/** M2（8.3.3）：故障转场 */
export interface GlitchConfig {
  triggerPuzzleId?: string;
  delayMs?: number;
  flag?: string;
  toScene?: string;
  lines?: string[];
  durationMs?: number;
  [key: string]: unknown;
}

/** M2（8.3.4）：第二章邮件客户端配置 */
export interface MailConfig {
  mode?: "open";
  title?: string;
  accountLabel?: string;
  [key: string]: unknown;
}

/** M2（8.3.8）：拖拽合并名单 */
export interface MergeConfig {
  fileIds: string[];
  flag: string;
  resultFileId?: string;
  missingText?: string;
  mergingText?: string;
  doneText?: string;
  [key: string]: unknown;
}

/** M2（8.3.7）：跳转电脑 + 回程程序 */
export interface JumpPcConfig {
  fileId?: string;
  title?: string;
  infoLines?: string[];
  closeLabel?: string;
  connectLabel?: string;
  returnProgram?: {
    fileId?: string;
    name?: string;
    description?: string;
    flag?: string;
    progressLines?: string[];
    toScene?: string;
    durationMs?: number;
    returnedFlag?: string;
    [key: string]: unknown;
  };
  reenter?: {
    iconId?: string;
    name?: string;
    text?: string;
    toScene?: string;
    showIfFlag?: string;
    [key: string]: unknown;
  };
  [key: string]: unknown;
}

/** M2（8.3.6）：2026 旧闻检索页面 */
export interface WebSearchPage {
  id: string;
  url?: string;
  title?: string;
  source?: string;
  date?: string;
  snippet?: string;
  keywords?: string[];
  collectible?: boolean;
  html?: string;
  sourceHtml?: string;
  [key: string]: unknown;
}

/** M2（8.3.6）：2026 旧闻检索 */
export interface WebSearchConfig {
  engineName?: string;
  placeholder?: string;
  searchLabel?: string;
  hotKeywords?: string[];
  noResultText?: string;
  gate?: {
    requiresCollected?: string[];
    lockedKeywords?: string[];
    lockMessage?: string;
    unlockPageId?: string;
    [key: string]: unknown;
  };
  pages: WebSearchPage[];
  clipping?: Record<string, unknown>;
  [key: string]: unknown;
}

/** M2（8.3.10）：黑猫口令配置 */
export interface PassphraseConfig {
  puzzleId: string;
  scene?: string;
  successFlag?: string;
  programFlag?: string;
  programFileId?: string;
  successText?: string;
  wrongText?: string;
  notNowText?: string;
  [key: string]: unknown;
}

/** M2（8.2）：第一章黑客控制台配置 */
export interface HackerConsoleConfig {
  fileId?: string;
  title?: string;
  targetLabel?: string;
  timeLimitSec?: number;
  successText?: string;
  mountText?: string;
  enterChapterId?: string;
  flag?: string;
  [key: string]: unknown;
}

/** M2 v0.3（10.2）：章末清理倒计时抢救配置 */
export interface CleanupConfig {
  triggerFlag: string;
  flag: string;
  requiredFileIds: string[];
  targetIconId: string;
  durationSec: number;
  wrongOnTimeout?: number;
  title?: string;
  runningLines?: string[];
  stopPercent?: number;
  successText?: string;
  stoppedText?: string;
  timeoutText?: string;
  retryLabel?: string;
  failCleanLogLine?: string;
  [key: string]: unknown;
}

export interface Chapter {
  schemaVersion: number;
  id: string;
  title: string;
  description: string;
  order: number;
  boot: BootSection;
  accounts: Account[];
  files: GameFile[];
  puzzles: Puzzle[];
  database?: DatabaseSection;
  emails?: EmailMessage[];
  websites?: Website[];
  hints?: Hint[];
  /** §21 暗号「今天是周一」攻略答案与解析（仅服务端；脱敏时整体删除） */
  walkthrough?: WalkthroughEntry[];
  clueEmail?: ClueEmail;
  triggers?: unknown[];
  /** M2（8.3.1）：场景（第二章必填） */
  scenes?: Scene[];
  whiteCat?: WhiteCatConfig;
  glitch?: GlitchConfig;
  mail?: MailConfig;
  merge?: MergeConfig;
  jumpPc?: JumpPcConfig;
  webSearch?: WebSearchConfig;
  passphrase?: PassphraseConfig;
  hackerConsole?: HackerConsoleConfig;
  /** M2 v0.3（10.2）：章末清理倒计时 */
  cleanup?: CleanupConfig;
}

/** GET /api/chapters/:chapterId/content 的响应类型（已脱敏，不含 walkthrough） */
export type PublicChapter = Omit<Chapter, "puzzles" | "walkthrough"> & { puzzles: PublicPuzzle[] };

export interface ChapterSummary {
  id: string;
  title: string;
  description: string;
  order: number;
}

export interface PlayerRecord {
  id: string;
  token: string;
  createdAt: string;
}

export interface ErrorBody {
  error: {
    code: string;
    message: string;
  };
}
