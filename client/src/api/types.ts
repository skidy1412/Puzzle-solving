/**
 * 前后端契约类型（对应 docs/ARCHITECTURE.md 第 3、4、5 节，契约冻结）。
 */

// ---------- API 响应 ----------

export interface HealthResponse {
  status: string;
}

export interface PlayerCredentials {
  playerId: string;
  token: string;
}

export interface StateResponse {
  state: PlayerState | null;
  updatedAt: string;
}

export interface PutStateResponse {
  updatedAt: string;
}

export interface ChapterSummary {
  id: string;
  title: string;
  description: string;
  order: number;
}

export interface ChaptersResponse {
  chapters: ChapterSummary[];
}

export interface ValidateResponse {
  success: boolean;
}

export interface ClueEmailResponse {
  sent: boolean;
}

export interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
  };
}

// ---------- 章节内容 schema ----------

export interface BootLine {
  text: string;
  delayMs?: number;
}

export interface BootConfig {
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

export interface FileLock {
  puzzleId: string;
  prompt: string;
  hint?: string;
}

export interface FileMeta {
  modifiedAt?: string;
  size?: number;
  description?: string;
}

export type GameFileType = "folder" | "text" | "image";

export interface GameFile {
  id: string;
  accountId: string;
  parentId: string | null;
  type: GameFileType;
  name: string;
  content?: string;
  src?: string | null;
  meta?: FileMeta;
  hidden?: boolean;
  lock?: FileLock;
}

export interface PuzzleInfo {
  id: string;
  title?: string;
}

export interface DbColumn {
  name: string;
  type: string;
}

export type DbRow = Record<string, unknown>;

export interface DbTable {
  name: string;
  columns: DbColumn[];
  rows: DbRow[];
}

export interface DatabaseContent {
  name: string;
  databases: string[];
  tables: DbTable[];
}

export type EmailFolder = "inbox" | "sent" | "draft";

export interface Email {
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
}

export interface WebsiteAccount {
  username: string;
  role: string;
  puzzleId: string;
  displayName: string;
}

export interface RepoFile {
  path: string;
  language?: string;
  content: string;
}

export interface RepoCommit {
  hash: string;
  author: string;
  message: string;
  time: string;
}

export interface RepoIssue {
  id: number;
  title: string;
  author: string;
  status: string;
  body?: string;
}

/** 代码仓库视图可选字段（projects[] / zhouProjects[] 共用；缺失时前端优雅降级）。 */
export interface RepoData {
  description?: string;
  collaborators?: string[];
  language?: string;
  defaultBranch?: string;
  updatedAt?: string;
  stars?: number;
  forks?: number;
  watchers?: number;
  files?: RepoFile[];
  commits?: RepoCommit[];
  issues?: RepoIssue[];
}

export interface WebsiteProject extends RepoData {
  id: string;
  name: string;
  description: string;
  collaborators: string[];
}

export interface ZhouProject extends RepoData {
  id: string;
  name: string;
  underAttack?: boolean;
}

export interface CaptureConfig {
  fileName: string;
  content: string;
}

export interface DdosConfig {
  morse: string;
  timeLimitSec?: number;
  puzzleId: string;
}

export interface Website {
  domain: string;
  title: string;
  accounts: WebsiteAccount[];
  projects: WebsiteProject[];
  zhouProjects: ZhouProject[];
  ddos?: DdosConfig;
  capture: CaptureConfig;
  zhouEmailInfo?: {
    email: string;
  };
}

export interface Hint {
  id: string;
  title: string;
  steps: string[];
}

export interface ChapterContent {
  schemaVersion: number;
  id: string;
  title: string;
  description?: string;
  order?: number;
  boot: BootConfig;
  accounts: Account[];
  files: GameFile[];
  puzzles: PuzzleInfo[];
  database: DatabaseContent;
  emails: Email[];
  websites: Website[];
  hints: Hint[];
  triggers?: unknown[];
}

// ---------- 玩家进度 state schema ----------

export interface PlayerSettings {
  volume: number;
  muted: boolean;
}

export type Flags = Record<string, unknown>;

/** 章节统计：用于最终结局与成就值（见 第一章解谜设计 8C）。 */
export interface ChapterStats {
  wrongAttempts: number;
  hintsUsed: number;
}

export interface ChapterState {
  unlockedAccounts: string[];
  solvedPuzzles: string[];
  currentAccountId: string | null;
  readEmails: string[];
  flags: Flags;
  notes: string;
  stats: ChapterStats;
}

export interface PlayerState {
  schemaVersion: number;
  currentChapterId: string;
  settings: PlayerSettings;
  chapters: Record<string, ChapterState>;
}
