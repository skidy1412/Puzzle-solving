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

/** M3（9.1.2）：注册/登录成功返回的账号凭证。 */
export interface AuthCredentials {
  playerId: string;
  token: string;
  username: string;
}

/** M3（9.4.2）：结算明细中的章节行（称号字段为 achievementTitle；title/chapterTitle 为章节标题）。 */
export interface SettlementChapterRow {
  chapterId: string;
  /** 章节标题（与 chapterTitle 同值）。 */
  title?: string;
  /** 章节标题（与 title 同值）。 */
  chapterTitle?: string;
  /** 本章称号（如“独立思考”）。 */
  achievementTitle?: string;
  /** 兼容旧字段名（若出现则作为称号兜底）。 */
  settlementTitle?: string;
  activeTimeMs: number;
  wrongAttempts: number;
  hintsUsed: number;
  achievementScore: number;
}

/** M3（9.3.1）：成就徽章。 */
export interface SettlementAchievement {
  id: string;
  name: string;
  description: string;
}

/** M3（9.4.2）：结算汇总。 */
export interface SettlementSummary {
  username: string;
  totalTimeMs: number;
  wrongAttempts: number;
  hintsUsed: number;
  achievementScore: number;
  title: string;
  achievements: SettlementAchievement[];
  chapters: SettlementChapterRow[];
  finalizedAt: string;
}

/** M3（9.4.2）：排行榜行（公开榜无 isMe；提交结算响应中带 isMe）。 */
export interface LeaderboardRow {
  rank: number;
  username: string;
  totalTimeMs: number;
  wrongAttempts: number;
  hintsUsed: number;
  achievementScore: number;
  title: string;
  isMe?: boolean;
}

export interface Leaderboards {
  time: LeaderboardRow[];
  achievement: LeaderboardRow[];
  mistakes: LeaderboardRow[];
}

export interface SettlementResponse {
  settlement: SettlementSummary;
  leaderboards: Leaderboards;
}

export interface LeaderboardsResponse {
  leaderboards: Leaderboards;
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

export interface ClueEmailRequest {
  email: string;
  /** M2：缺省为 chapter-01；每章一次线索邮件（契约 8.4）。 */
  chapterId?: string;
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
  desktop?: DesktopConfig;
  /** M2（8.1.1）：boot 结束后直接跳过登录界面进入该账户桌面（第二章免密账户）。 */
  autoLogin?: boolean;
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

export type GameFileType = "folder" | "text" | "image" | "archive" | "program" | "worksheet";

/** M2：按 flag 动态控制文件/图标可见性；equals 缺省为 true。 */
export interface ShowIfCondition {
  flag: string;
  equals?: unknown;
}

/** M2（8.3.1）：压缩包解压配置。 */
export interface ArchiveConfig {
  puzzleId: string;
  prompt?: string;
  hint?: string;
  wrongText?: string;
  successText?: string;
  flag?: string;
}

/** M2（8.3.1）：表格/表单类谜题配置。 */
export interface WorksheetConfig {
  puzzleId: string;
  puzzleTitle?: string;
  promptLabel?: string;
  wrongText?: string;
  solvedFlag?: string;
  unlockedContent?: string;
  glitchTrigger?: boolean;
}

/** M2（8.3.1）：回收站文件还原时的编码转换工具配置。 */
export interface RestoreEncodingTool {
  title?: string;
  description?: string;
  sourceEncoding?: string;
  targetEncodings?: string[];
  confirmLabel?: string;
}

export interface RestoreConfig {
  puzzleId: string;
  encodingTool?: RestoreEncodingTool;
  renamePrompt?: string;
  wrongText?: string;
  flag?: string;
}

/** M2 v0.3（10.2）：工作文件夹「按日期打开」配置（folder 文件）。 */
export interface DateLookupConfig {
  puzzleId: string;
  label: string;
  placeholder?: string;
  notFoundText?: string;
  successFlag: string;
  extension?: string;
}

/** M2 v0.3（10.2）：A: 软盘内文件右键“取消删除”恢复配置。 */
export interface FloppyRestoreConfig {
  menuLabel: string;
  resultName: string;
  flag: string;
}

/** M2 v0.3（10.2/10.3）：章末清理倒计时配置。 */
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
}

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
  /** M2（8.3.1）：所属场景 id（缺省为章节默认场景）。 */
  scene?: string;
  /** M2（8.3.1）：条件不满足时文件/图标不显示、不可交互。 */
  showIf?: ShowIfCondition;
  archive?: ArchiveConfig;
  worksheet?: WorksheetConfig;
  restore?: RestoreConfig;
  /** M2 v0.3（10.2）：工作文件夹「按日期打开」。 */
  dateLookup?: DateLookupConfig;
  /** M2 v0.3（10.2）：A: 软盘内文件“取消删除”。 */
  floppyRestore?: FloppyRestoreConfig;
  programId?: string;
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
  /** M2（8.3.5）：可下载文件（写 flags["downloaded:<fileId||path>"]=true）。 */
  downloadable?: boolean;
  fileId?: string;
  downloadLabel?: string;
}

export interface RepoCommit {
  hash: string;
  author: string;
  message: string;
  time: string;
}

/** M2（8.2）：Issue 附件（下载写 flag，桌面按 showIf 出现对应文件）。 */
export interface IssueAttachment {
  name: string;
  sizeLabel?: string;
  grantsFile?: string;
  flag?: string;
  downloadLabel?: string;
}

export interface RepoIssue {
  id: number;
  title: string;
  author: string;
  status: string;
  body?: string;
  time?: string;
  /** M2（8.2）：复用 "flag:<name>" 条件语法；不满足时不显示该 Issue。 */
  condition?: string | null;
  attachment?: IssueAttachment;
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
  /** M2（8.3.5）：项目可见性；private 仅 owner 可见。 */
  visibility?: "public" | "private" | string;
  owner?: string;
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
  capture?: CaptureConfig;
  zhouEmailInfo?: {
    email: string;
  };
  /** M2（8.3.5）：若网站内配置章末动态，同样读取（优先取顶层 content.chapterEnd）。 */
  chapterEnd?: ChapterEndConfig;
}

export interface Hint {
  id: string;
  title: string;
  steps: string[];
}

// ---------- M2 章节内容扩展（契约 8.3；全部可选，第一章保持兼容） ----------

export interface SceneClock {
  mode: "fixed" | "real";
  text?: string;
}

/** M2（8.3.1）：章节内“电脑场景”（第二章：周工的笔记本 / 2026 你的电脑）。 */
export interface SceneConfig {
  id: string;
  label: string;
  taskbarLabel?: string;
  wallpaper: string;
  icons: string[];
  clock?: SceneClock;
}

/** M2（8.2）：第一章黑客控制台小游戏配置。 */
export interface HackerConsoleConfig {
  fileId: string;
  title?: string;
  targetLabel?: string;
  timeLimitSec?: number;
  successText?: string;
  mountText?: string;
  enterChapterId?: string;
  flag?: string;
}

/** M2（8.3.4）：第二章免登录内网邮箱配置。 */
export interface MailConfig {
  mode?: "open" | string;
  title?: string;
  accountLabel?: string;
}

/** M2（8.3.2）：白猫程序配置。 */
export interface WhiteCatConfig {
  fileId?: string;
  name?: string;
  openingLines?: string[];
  twistLines?: string[];
  twistTriggerFlag?: string;
  twistSeenFlag?: string;
}

/** M2（8.3.3）：故障转场配置。 */
export interface GlitchConfig {
  triggerPuzzleId?: string;
  delayMs?: number;
  flag?: string;
  toScene?: string;
  lines?: string[];
  durationMs?: number;
}

export interface WebSearchPage {
  id: string;
  url: string;
  title: string;
  source: string;
  date: string;
  snippet: string;
  keywords: string[];
  collectible?: boolean;
  html: string;
  sourceHtml?: string;
  viewSourceLabel?: string;
  sourceHint?: string;
}

export interface WebSearchGate {
  requiresCollected?: string[];
  lockedKeywords?: string[];
  lockMessage?: string;
  unlockPageId?: string;
}

export interface WebSearchClipping {
  title?: string;
  countLabel?: string;
  completeText?: string;
  incompleteText?: string;
  emptyText?: string;
}

/** M2（8.3.6）：2026 旧闻检索配置（纯前端离线检索）。 */
export interface WebSearchConfig {
  engineName?: string;
  placeholder?: string;
  searchLabel?: string;
  hotKeywords?: string[];
  noResultText?: string;
  gate?: WebSearchGate;
  pages?: WebSearchPage[];
  clipping?: WebSearchClipping;
}

export interface ReturnProgramConfig {
  fileId?: string;
  name?: string;
  description?: string;
  flag?: string;
  progressLines?: string[];
  toScene?: string;
  durationMs?: number;
  returnedFlag?: string;
}

export interface JumpPcReenterConfig {
  iconId?: string;
  name?: string;
  text?: string;
  toScene?: string;
  showIfFlag?: string;
}

/** M2（8.3.7）：跳转电脑 + 回程程序配置。 */
export interface JumpPcConfig {
  fileId?: string;
  title?: string;
  infoLines?: string[];
  closeLabel?: string;
  connectLabel?: string;
  returnProgram?: ReturnProgramConfig;
  reenter?: JumpPcReenterConfig;
}

/** M2（8.3.8）：拖拽合并名单配置。 */
export interface MergeConfig {
  fileIds?: string[];
  flag?: string;
  resultFileId?: string;
  missingText?: string;
  mergingText?: string;
  doneText?: string;
}

/** M2（8.3.10）：2026 段黑猫口令配置。 */
export interface PassphraseConfig {
  puzzleId?: string;
  scene?: string;
  successFlag?: string;
  programFlag?: string;
  programFileId?: string;
  successText?: string;
  wrongText?: string;
  notNowText?: string;
}

/** M2（8.3.5）：章末动态（新分支 / 新提交）。 */
export interface ChapterEndConfig {
  flag?: string;
  repoId?: string;
  branch?: string;
  commit?: {
    author?: string;
    message?: string;
    timeLabel?: string;
    hash?: string;
  };
}

/** M2（8.3.9）：现实邮箱线索邮件内容；requiredFlag 缺省时按第一章 keyInfoFound 规则。 */
export interface ClueEmailConfig {
  subject: string;
  text: string;
  requiredFlag?: string;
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
  clueEmail?: ClueEmailConfig;
  // ---- M2 可选扩展（契约 8.3） ----
  scenes?: SceneConfig[];
  hackerConsole?: HackerConsoleConfig;
  mail?: MailConfig;
  whiteCat?: WhiteCatConfig;
  glitch?: GlitchConfig;
  webSearch?: WebSearchConfig;
  jumpPc?: JumpPcConfig;
  merge?: MergeConfig;
  passphrase?: PassphraseConfig;
  chapterEnd?: ChapterEndConfig;
  /** M2 v0.3（10.2/10.3）：章末清理倒计时配置（仅第二章）。 */
  cleanup?: CleanupConfig;
}

// ---------- 玩家进度 state schema ----------

export interface PlayerSettings {
  volume: number;
  muted: boolean;
}

export type Flags = Record<string, unknown>;

/** 章节统计：用于最终结局与成就值（见 第一章解谜设计 8C）；M3 增加活跃用时（毫秒）。 */
export interface ChapterStats {
  wrongAttempts: number;
  hintsUsed: number;
  /** M3（9.2）：仅计前台激活的活跃游戏时长（毫秒，整数 ≥ 0，缺省 0）。 */
  activeTimeMs?: number;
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
