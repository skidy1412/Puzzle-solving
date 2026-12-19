/**
 * 章节内容、谜题校验器与接口数据类型。
 * 契约依据：docs/ARCHITECTURE.md 第 3、4、5 节（M1 冻结）。
 */

/** 谜题校验规则（仅存在于服务端 content/ 与校验模块，脱敏时移除） */
export type PuzzleAnswer =
  | { type: "exact"; value: string }
  | { type: "ci-exact"; value: string }
  | { type: "oneOf"; values: string[]; ignoreCase?: boolean }
  | { type: "regex"; pattern: string; flags?: string };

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
  desktop: DesktopConfig;
}

export type FileType = "folder" | "text" | "image";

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
}

export interface ProjectCommit {
  hash: string;
  author: string;
  message: string;
  time: string;
}

export type ProjectIssueStatus = "open" | "closed";

export interface ProjectIssue {
  id: number;
  title: string;
  author: string;
  status: ProjectIssueStatus;
  body: string;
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
  files?: ProjectFile[];
  commits?: ProjectCommit[];
  issues?: ProjectIssue[];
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

export interface Website {
  domain: string;
  title: string;
  accounts: WebsiteAccount[];
  projects: WebsiteProject[];
  zhouProjects: WebsiteProject[];
  ddos?: WebsiteDdos;
  capture?: WebsiteCapture;
  zhouEmailInfo?: WebsiteZhouEmailInfo;
}

export interface Hint {
  id: string;
  title: string;
  steps: string[];
}

/** 现实邮箱隐藏线索邮件内容（随脱敏内容原样下发，不含答案） */
export interface ClueEmail {
  subject: string;
  text: string;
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
  clueEmail?: ClueEmail;
  triggers?: unknown[];
}

/** GET /api/chapters/:chapterId/content 的响应类型（已脱敏） */
export type PublicChapter = Omit<Chapter, "puzzles"> & { puzzles: PublicPuzzle[] };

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
