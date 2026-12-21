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

/** §23.2：找回密码-发送验证码响应（通用文案，不泄露账号是否存在）。 */
export interface PasswordResetRequestResponse {
  ok: true;
  message: string;
}

/** §23.2：本人 Bearer 鉴权查询当前绑定邮箱（email 为 null 表示未绑定）。 */
export interface AccountEmailResponse {
  username: string;
  email: string | null;
}

/** §23.2：绑定/修改邮箱成功响应。 */
export interface UpdateAccountEmailResponse {
  ok: true;
  email: string;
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

// ---------- §21.1 煤球暗号攻略（POST /api/agent/walkthrough） ----------

/** 攻略环节（服务端按章节 walkthrough 顺序返回下一条未完成环节）。 */
export interface WalkthroughSegment {
  id: string;
  title: string;
  where: string;
  answer: string;
  explanation: string[];
}

/** 玩家当前进度摘要（服务端据此判定各环节是否完成）。 */
export interface WalkthroughProgress {
  solvedPuzzles: string[];
  flags: Record<string, unknown>;
}

export interface WalkthroughRequest {
  chapterId: string;
  code: string;
  progress: WalkthroughProgress;
}

/** 成功响应：complete=true 时 segment 为 null；complete=false 时返回当前待解环节。 */
export interface WalkthroughResponse {
  matched: true;
  chapterId: string;
  complete: boolean;
  segment: WalkthroughSegment | null;
  total: number;
  remaining: number;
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
  /** 第三章（§13.2）：创建时间（如导出记录.csv 的属性矛盾，仅属性弹窗展示）。 */
  createdAt?: string;
  size?: number;
  /** 第三章（§13.2）：文件大小展示文本（如 "1,284 KB"）；缺省回退到 size / 自动计算。 */
  sizeLabel?: string;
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
  /** 第二章 v1.2（§12.2）：工作文件夹阅读记录/判断型谜题配置。 */
  ghostEntry?: GhostEntryConfig;
  programId?: string;
  /** 第三章（§13.2）：打开该文件时写 flag=true（immediate），如林工字条 linNoteFound。 */
  onOpenFlag?: string;
  /** 第二章 → 第三章（§13.1）：挂载镜像程序配置（programId "mount-image"）。 */
  mountImage?: MountImageConfig;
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

/** 第一章 v1.1（§12.1）：提交改动文件（diff 为纯文本 unified diff 风格，前端逐行高亮）。 */
export interface RepoCommitChange {
  file: string;
  additions?: number;
  deletions?: number;
  diff: string;
}

/** 第三章（§13.1）：分支提交附件（如 chen_ws.img；下载写附件 flag → 桌面出现对应文件）。 */
export interface RepoAttachment {
  name: string;
  sizeLabel?: string;
  statusText?: string;
  grantsFile?: string;
  flag?: string;
  /** 下载按钮文案（如“下载 chen_ws.img（1.4 GB）”）；缺省按名称/大小拼出。 */
  downloadLabel?: string;
}

export interface RepoCommit {
  hash: string;
  author: string;
  /** 第一章 v1.1（§12.1）：提交者邮箱显示用（可选）。 */
  email?: string;
  message: string;
  time: string;
  /** 第一章 v1.1（§12.1）：提交涉及的改动（可选）。 */
  changes?: RepoCommitChange[];
  /** 第三章（§13.1）：分支提交附件（可选）。 */
  attachment?: RepoAttachment;
}

/** 第三章（§13.1）：CodeHub 项目分支（按 showIfFlag 可见）。 */
export interface RepoBranch {
  name: string;
  showIfFlag?: string;
  commits: RepoCommit[];
}

/** 第一章 v1.1（§12.1）：CodeHub 提交判断题（判断哪条提交不是他写的）配置。 */
export interface ForgePuzzleConfig {
  puzzleId: string;
  buttonLabel: string;
  confirmText: string;
  wrongText: string;
  solvedFlag: string;
  solvedTag?: string;
}

/** 第二章 v1.2（§12.2）：工作文件夹阅读记录/判断型谜题（哪一页不是她写的）配置。 */
export interface GhostEntryConfig {
  puzzleId: string;
  buttonLabel: string;
  confirmText: string;
  wrongText: string;
  solvedFlag: string;
  revealedText: string;
  minReadCount: number;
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
  /** 第一章 v1.1（§12.1）：提交判断题配置（仅带该配置的项目显示点选 UI）。 */
  forgePuzzle?: ForgePuzzleConfig;
  issues?: RepoIssue[];
  /** M2（8.3.5）：项目可见性；private 仅 owner 可见。 */
  visibility?: "public" | "private" | string;
  owner?: string;
  /** 第三章（§13.1）：项目分支（如 master 之外的 for-chen 分支）。 */
  branches?: RepoBranch[];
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
  /** 场景内部名称（第三章 chen 场景可按契约只给 taskbarLabel，label 可缺省）。 */
  label?: string;
  taskbarLabel?: string;
  wallpaper: string;
  icons: string[];
  clock?: SceneClock;
}

/** M2（8.2）：第一章黑客控制台小游戏配置。 */
/** T-423：黑客控制台第 4 阶段“密钥破解”的题型（T-434 增加 modinv：模逆）。 */
export type HackerConsoleMathType = "rsa" | "xor" | "congruence" | "checksum" | "radix" | "modinv";

/** T-423：黑客控制台第 4 阶段“密钥破解”配置（全部字段可缺省，缺省使用内置默认值）。 */
export interface HackerConsoleMathConfig {
  enabled?: boolean;
  questionCount?: number;
  timeLimitSec?: number;
  wrongPenaltySec?: number;
  types?: HackerConsoleMathType[];
  title?: string;
  guideText?: string;
  wrongText?: string;
  timeoutText?: string;
  skipLabel?: string;
}

export interface HackerConsoleConfig {
  fileId: string;
  title?: string;
  targetLabel?: string;
  timeLimitSec?: number;
  successText?: string;
  mountText?: string;
  enterChapterId?: string;
  flag?: string;
  math?: HackerConsoleMathConfig;
}

/** T-434：第二章 → 第三章「入侵程序」小游戏配置（§16.1，全部字段可缺省，内建默认值容错）。 */
export interface HackConsoleProcessStageConfig {
  id: "process";
  title?: string;
  guideText?: string;
  timeLimitSec?: number;
  failText?: string;
  retryLabel?: string;
  processCount?: number;
  anomalyCount?: number;
  wrongPenaltySec?: number;
  processNames?: string[];
}

export interface HackConsoleSequenceStageConfig {
  id: "sequence";
  title?: string;
  guideText?: string;
  timeLimitSec?: number;
  failText?: string;
  retryLabel?: string;
  rounds?: number;
  startLength?: number;
  lengthIncrement?: number;
  flashMs?: number;
  gapMs?: number;
  wrongPenaltySec?: number;
  alphabet?: string;
}

export interface HackConsoleMathStageConfig {
  id: "math";
  title?: string;
  guideText?: string;
  timeLimitSec?: number;
  failText?: string;
  retryLabel?: string;
  questionCount?: number;
  wrongPenaltySec?: number;
  wrongText?: string;
  skipLabel?: string;
  types?: HackerConsoleMathType[];
}

export type HackConsoleStageConfig =
  | HackConsoleProcessStageConfig
  | HackConsoleSequenceStageConfig
  | HackConsoleMathStageConfig;

export interface HackConsoleConfig {
  enabled?: boolean;
  fileId?: string;
  title?: string;
  targetLabel?: string;
  successText?: string;
  flag?: string;
  stages?: HackConsoleStageConfig[];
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
  /** 第三章（§13.2）：邮件页顶部时间说明（可选）。 */
  headerText?: string;
}

// ---------- 第三章《上面的人》（契约 §13） ----------

/** 第二章 → 第三章（§13.1）：chen_ws.img 挂载完成后的转场配置。 */
export interface MountImageConfig {
  enterChapterId: string;
  flag?: string;
  durationMs?: number;
  lines?: string[];
}

/** 第三章（§13.2）：自定义登录界面配置（固定用户名 + 密码提示）。 */
export interface ChapterLoginConfig {
  fixedUsername: string;
  hintText: string;
  flag?: string;
  maxFailuresHint?: number;
  failHintText?: string;
}

export interface IomegaWrittenFile {
  name: string;
  size?: string;
  status?: string;
}

/** 第三章（§13.2）：Iomega 工具（pz3-zip-session）。 */
export interface IomegaConfig {
  fileId?: string;
  windowTitle?: string;
  /** 内容可选字段（真实 chapter-03 提供）：驱动器标题 / 状态文案 / 列表标题 / 禁用按钮 / 成功文案。 */
  driveLabel?: string;
  statusText?: string;
  listTitle?: string;
  disabledButtons?: string[];
  progressPercent?: number;
  remainingLabel?: string;
  writtenFiles?: IomegaWrittenFile[];
  puzzleId?: string;
  prompt?: string;
  wrongText?: string;
  successText?: string;
  flag?: string;
  trayText?: string;
  trayTooltip?: string;
}

/** 第三章（§13.2）：sys-audit_ws / VSS 工作副本（pz3-vss）。 */
export interface VssFileEntry {
  name: string;
  status?: string;
}

/** 第三章（§13.2）：VSS 提交记录（只读展示，不参与校验）。 */
export interface VssCommit {
  hash?: string;
  author?: string;
  message?: string;
  time?: string;
}

export interface VssConfig {
  fileId?: string;
  windowTitle?: string;
  fileName?: string;
  checkedOutBy?: string;
  checkedOutAt?: string;
  statusText?: string;
  files?: VssFileEntry[];
  undoCheckoutLabel?: string;
  dialogTitle?: string;
  prompt?: string;
  puzzleId?: string;
  wrongText?: string;
  successText?: string;
  failHintThreshold?: number;
  failHintText?: string;
  flag?: string;
  failCountFlag?: string;
  restoredFileId?: string;
  diffFileId?: string;
  /** BUG-416-09：VSS 历史提交列表（只读）。 */
  commits?: VssCommit[];
}

/** 第三章（§13.2）：源码对比（pz3-diff）。 */
export interface DiffConfig {
  fileId?: string;
  leftLabel?: string;
  rightLabel?: string;
  left?: string;
  right?: string;
  prompt?: string;
  puzzleId?: string;
  wrongText?: string;
  successText?: string;
  flag?: string;
}

/** 第三章（§13.2）：上锁抽屉（客户端比对 content.drawer.code）。 */
export interface DrawerConfig {
  fileId?: string;
  title?: string;
  prompt?: string;
  code?: string;
  wrongText?: string;
  successText?: string;
  flag?: string;
  noteFileId?: string;
}

/** 第三章（§13.2）：与第一章合影对照。 */
export interface PhotoCompareConfig {
  fileId?: string;
  otherChapterId?: string;
  otherFileId?: string;
  /** 对照图片的完整素材地址（真实内容提供时优先使用）。 */
  otherSrc?: string;
  label?: string;
  line?: string;
  flag?: string;
  requireChapterFlag?: { chapterId: string; flag: string };
}

/** 第三章（§13.2）：导出记录.csv（pz3-pivot / pz3-forgery）透视配置。 */
export interface CsvTablePivotConfig {
  hotDate?: string;
  operator?: string;
  destination?: string;
  prompt?: string;
  puzzleId?: string;
  wrongText?: string;
  flag?: string;
  successText?: string;
  forgedRowMarker?: string;
}

/** 第三章（§13.2）：导出记录.csv 属性矛盾（pz3-forgery）配置。 */
export interface CsvTableForgeryConfig {
  prompt?: string;
  puzzleId?: string;
  wrongText?: string;
  flag?: string;
  successText?: string;
  unlockAuditLog?: boolean;
}

/** 第三章（§13.2）：导出记录.csv 表格窗口配置。rows 可为二维数组或 CSV 文本。 */
export interface CsvTableConfig {
  fileId?: string;
  columns?: string[];
  rows?: Array<Array<string | number>> | string;
  whitelist?: string[];
  stats?: {
    totalRows?: number;
    displayRows?: number;
    dateRange?: [string, string];
  };
  pivot?: CsvTablePivotConfig;
  forgery?: CsvTableForgeryConfig;
  /** §17.1：系统事件日志文件名（默认 "sys_events.log"）；打开该文件时顶部固定显示最后写入行。 */
  sysEventsFileId?: string;
  /** §17.1：sys_events.log 顶部固定显示的最后写入信息（如 "最后写入：2003-10-17 18:03"）。 */
  sysEventsLastWriteLabel?: string;
}

/** 第三章（§13.2）：audit_2003.log（pz3-receipt）排序点选配置。 */
export interface AuditLogConfig {
  fileId?: string;
  columns?: string[];
  rows?: Array<Array<string | number>> | string;
  defaultSort?: string;
  sortable?: string[];
  puzzleId?: string;
  flag?: string;
  wrongText?: string;
  successText?: string;
  headerFlashAfterMs?: number;
}

/** 第三章（§13.2）：审批单_扫描.pdf 热点区域（归一化坐标 0–1）。 */
export interface SignatureHotspot {
  x: number;
  y: number;
  radius: number;
}

/** 第三章（§13.2）：审批单扫描页。 */
export interface SignaturePage {
  page?: number;
  src?: string;
  label?: string;
}

/** 第三章（§13.2）：审批单_扫描.pdf（pz3-signature，放大镜找手写日期）配置。 */
export interface SignatureConfig {
  fileId?: string;
  title?: string;
  pageCount?: number;
  pages?: SignaturePage[];
  printedDate?: string;
  pencilDate?: string;
  handwritingDate?: string;
  hotspot?: SignatureHotspot;
  holdMs?: number;
  /** §17.2：判定触发方式，缺省 "click"；"hold" 保留旧逻辑兼容。 */
  trigger?: string;
  /** §17.2：click 模式热点高亮时显示的小提示（缺省 "点击确认"）。 */
  confirmHint?: string;
  puzzleId?: string;
  flag?: string;
  noteLine?: string;
}

/** 第三章（§13.2）：Outlook Express 收件箱邮件。 */
export interface OutlookMail {
  from: string;
  to?: string;
  subject: string;
  time: string;
  body: string;
  unread?: boolean;
}

/** 第三章（§13.2）：Outlook 被删邮件（需修复 outlook.pst 后可见）。 */
export interface OutlookDeletedMail {
  from: string;
  to?: string;
  time: string;
  subject: string;
  body: string;
  flag?: string;
}

/** 第三章（§13.2）：Outlook 邮箱修复工具配置。 */
export interface OutlookRepairConfig {
  toolFileId?: string;
  label?: string;
  durationMs?: number;
  flag?: string;
  runningText?: string;
  resultText?: string;
}

/** 第三章（§13.2）：Outlook 通话记录。 */
export interface OutlookCallLog {
  title?: string;
  time: string;
  type: string;
  duration: string;
  number: string;
}

/** 第三章（§13.2）：Outlook Express / scanpst 配置。 */
export interface OutlookConfig {
  fileId?: string;
  /** 可选窗口标题；缺省用文件名（Outlook Express）。 */
  title?: string;
  inbox?: OutlookMail[];
  deletedMail?: OutlookDeletedMail;
  repair?: OutlookRepairConfig;
  callLog?: OutlookCallLog;
}

// ---------- 第三章收尾（§13.2）：audit.exe / 外发通道 / 结局层（T-414） ----------

/** 第三章（§13.2）：audit.exe 证据卡。 */
export interface AuditExeCard {
  id: number;
  title: string;
  content?: string;
  checkLine: string;
  /** 该卡被标记为不可信所依赖的 flag（如 forgeryFound）；缺省表示普通卡。 */
  forgedFlag?: string;
}

/** 第三章（§13.2）：卡 4 背面跨章回收批注（bothCatLine 由黑猫 agent 说，不写入卡片正文）。 */
export interface AuditExeCard4Back {
  pencilLine?: string;
  ch1Flag?: string;
  ch1Line?: string;
  ch2Flag?: string;
  ch2Line?: string;
  bothCatLine?: string;
}

export interface AuditExeDebug {
  trigger?: string;
  lines?: string[];
  flag?: string;
}

export interface AuditExeRejections {
  [key: string]: string;
}

/** 第三章（§13.2）：audit.exe（pz3-audit CRT 命令行举证 + debug 隐藏房间）。 */
export interface AuditExeConfig {
  fileId?: string;
  title?: string;
  versionText?: string;
  prompt?: string;
  commands?: string[];
  helpText?: string;
  loadedText?: string;
  notLoadedText?: string;
  unknownText?: string;
  invalidCardText?: string;
  cards?: AuditExeCard[];
  /** 可选兼容字段；真实内容无此字段，必需/禁入卡号由 rejections/rejectionOrder 键名推导。 */
  required?: number[];
  forbidden?: number[];
  redundant?: number[];
  rejections?: AuditExeRejections;
  rejectionOrder?: string[];
  successText?: string;
  redundantText?: string;
  puzzleId?: string;
  flag?: string;
  card4Back?: AuditExeCard4Back;
  debug?: AuditExeDebug;
}

/** 第三章（§13.2）：外发通道结论选项。 */
export interface BridgeOption {
  id: string;
  bytes?: number;
  text: string;
}

export interface BridgeTerminalConfig {
  title?: string;
  notice?: string;
  prompt?: string;
  formatErrorText?: string;
}

export interface BridgeMail {
  from?: string;
  to?: string;
  cc?: string;
  subject?: string;
  body?: string;
}

export interface BridgeChannel {
  id: string;
  label: string;
  description?: string;
  address?: string;
  forumLabel?: string;
  postTitle?: string;
  postBodyNote?: string;
  publishLabel?: string;
  receiptLines?: string[];
}

export interface BridgeLogoutConfig {
  line?: string;
}

/** 第三章（§13.2）：通道屏（pz3-bridge + 2026 只读终端手抄 + 赵明邮件 + 渠道三选）。 */
export interface BridgeConfig {
  title?: string;
  headerLines?: string[];
  question?: string;
  options?: BridgeOption[];
  maxSelect?: number;
  terminal?: BridgeTerminalConfig;
  puzzleId?: string;
  flag?: string;
  choiceFlag?: string;
  receiptLines?: string[];
  zhaomingMail?: BridgeMail;
  channels?: BridgeChannel[];
  choiceFlagName?: string;
  logout?: BridgeLogoutConfig;
}

export interface EndingArchiveOption {
  id: string;
  label: string;
}

/** 第三章（§13.2）：档案屏（2004 年归档页）。 */
export interface EndingArchiveConfig {
  caseNo?: string;
  lines?: string[];
  nameHover?: string;
  remarkHover?: string;
  placeholder?: string;
  options?: EndingArchiveOption[];
  invalidText?: string;
  flag?: string;
}

export interface EndingNewsConfig {
  titles?: Record<string, string>;
  bodies?: Record<string, Record<string, string>>;
  sourcePrefix?: Record<string, string>;
  nameText?: Record<string, string>;
}

/** 第三章 §18.1：2026 真搜索语料页面（新闻/公告/论坛帖/噪声等）。 */
export interface EndingSearchPage {
  id: string;
  kind?: string;
  title?: string;
  source?: string;
  date?: string;
  url?: string;
  tags?: string[];
  snippet?: string;
  /** 正文段落数组（静态页面）；dynamic 页面仍可作索引与回退。 */
  body?: string[] | string;
  /** 主报道：标题与正文由 ending.search.news 按 bridgeChoice / tier / endingChosen / archiveNamed 动态生成。 */
  dynamic?: boolean;
  dynamicTitleBody?: boolean;
}

/** 主线“发现四类内容”里程碑配置（§18.1）。 */
export interface EndingSearchMilestones {
  hongyuan?: string;
  wk01?: string;
  chenhao?: string;
  zhougong?: string;
}

export interface EndingSearchConfig {
  placeholder?: string;
  noResultText?: string;
  resultCountTemplate?: string;
  hotKeywords?: string[];
  pages?: EndingSearchPage[];
  news?: EndingNewsConfig;
  milestones?: EndingSearchMilestones;
}

/** §19.1：年度提交条目（2004..2026 每年一条，各年内容不同）。 */
export interface EndingCommitEntry {
  year: number;
  message?: string;
  author?: string;
  detail?: string;
  date?: string;
  time?: string;
}

export interface EndingCommitsConfig {
  repoId?: string;
  date?: string;
  time?: string;
  entries?: EndingCommitEntry[];
}

/** §19.1：2026 现代桌面配置（可选，缺省前端内置）。 */
export interface EndingDesktopConfig {
  wallpaper?: string;
  taskbarLabel?: string;
  icons?: string[];
}

/** §19.1：黑猫第二季引子配置。 */
export interface EndingSeasonTwoHookConfig {
  triggerFlag?: string;
  flag?: string;
  windowTitle?: string;
  documentTitle?: string;
  company?: string;
  documentLines?: string[];
  documentFooter?: string;
  stampText?: string;
  catLines?: string[];
  replayHint?: string;
}

export interface EndingTierConfig {
  label?: string;
  catLine?: string;
  catSilent?: boolean;
  catNote?: string;
}

export interface EndingScoreThresholds {
  insight?: number;
  restore?: number;
}

/** 第三章（§13.2）：回到 2026 结局层配置。 */
export interface EndingConfig {
  archive?: EndingArchiveConfig;
  claudeLines?: string[];
  search?: EndingSearchConfig;
  commits?: EndingCommitsConfig;
  closingLines?: string[];
  emptyChairLines?: string[];
  endings?: Record<string, EndingTierConfig>;
  scoreThresholds?: EndingScoreThresholds;
  desktop?: EndingDesktopConfig;
  seasonTwoHook?: EndingSeasonTwoHookConfig;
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
  /** T-434：第二章 → 第三章「入侵程序」小游戏配置（§16.1，仅第二章）。 */
  hackConsole?: HackConsoleConfig;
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
  // ---- 第三章可选扩展（契约 §13.2） ----
  login?: ChapterLoginConfig;
  iomega?: IomegaConfig;
  vss?: VssConfig;
  diff?: DiffConfig;
  drawer?: DrawerConfig;
  photoCompare?: PhotoCompareConfig;
  csvTable?: CsvTableConfig;
  auditLog?: AuditLogConfig;
  signature?: SignatureConfig;
  outlook?: OutlookConfig;
  /** T-414：audit.exe 举证 / 外发通道 / 结局层配置。 */
  auditExe?: AuditExeConfig;
  bridge?: BridgeConfig;
  ending?: EndingConfig;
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
