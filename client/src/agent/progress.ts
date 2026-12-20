/**
 * 进度检测（只读）：从章节状态推导阶段/目标指引/LLM 上下文。
 * 不修改任何状态；不读取 notes、不拼接任何答案。
 */
import type { ChapterState, Flags } from "../api/types";
import {
  CHAPTER_02_ID,
  buildCh2StageGuidance,
  ch2ProgressSignature,
  deriveCh2Stage,
  isChapter02Progress,
} from "./chapter02";
import {
  CHAPTER_03_ID,
  buildCh3StageGuidance,
  ch3ProgressSignature,
  deriveCh3Stage,
  isChapter03Progress,
} from "./chapter03";
import type { AgentLlmContext, AgentProgress, AgentStage, CrossChapterSignals } from "./types";

function toCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

function readHintLevels(flags: Flags): Record<string, number> {
  const raw = flags.hintLevels;
  const result: Record<string, number> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return result;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
      result[key] = Math.floor(value);
    }
  }
  return result;
}

/**
 * 跨章只读信号（ARCHITECTURE §13.2）：只读 chapter-01.flags.commitForgedFound 与
 * chapter-02.flags.ghostEntryFound，严格 `=== true`；缺失/非布尔按 false。
 * 不修改传入的 chapters，也不携带任何其他章节数据。
 */
export function readCrossChapterSignals(
  chapters: Record<string, ChapterState | undefined> | null | undefined,
): CrossChapterSignals {
  const ch1 = chapters?.["chapter-01"];
  const ch2 = chapters?.[CHAPTER_02_ID];
  return {
    commitForgedFound: ch1?.flags?.commitForgedFound === true,
    ghostEntryFound: ch2?.flags?.ghostEntryFound === true,
  };
}

/**
 * 从章节状态生成只读进度快照（显式白名单拷贝，绝不包含 notes）。
 * 传入 allChapters 时，仅第三章快照额外附带跨章布尔信号（用于跨章回收台词）；第一/二章快照不变。
 */
export function toAgentProgress(
  chapterId: string,
  chapter: ChapterState | null | undefined,
  allChapters?: Record<string, ChapterState | undefined> | null,
): AgentProgress {
  const flags = chapter?.flags ?? {};
  const progress: AgentProgress = {
    chapterId,
    currentAccountId: chapter?.currentAccountId ?? null,
    unlockedAccounts: [...(chapter?.unlockedAccounts ?? [])],
    solvedPuzzles: [...(chapter?.solvedPuzzles ?? [])],
    readEmails: [...(chapter?.readEmails ?? [])],
    flags: { ...flags },
    hintLevels: readHintLevels(flags),
    wrongAttempts: toCount(chapter?.stats?.wrongAttempts),
    hintsUsed: toCount(chapter?.stats?.hintsUsed),
  };
  if (chapterId === CHAPTER_03_ID) {
    progress.crossChapter = readCrossChapterSignals(allChapters);
  }
  return progress;
}

export function flagTrue(progress: AgentProgress, key: string): boolean {
  return progress.flags[key] === true;
}

export function puzzleSolved(progress: AgentProgress, puzzleId: string): boolean {
  return progress.solvedPuzzles.includes(puzzleId);
}

export function isOwnerUnlocked(p: AgentProgress): boolean {
  return flagTrue(p, "ownerUnlocked") || puzzleSolved(p, "pz-owner-password");
}

export function isEncryptedMemoUnlocked(p: AgentProgress): boolean {
  return flagTrue(p, "encryptedMemoUnlocked") || puzzleSolved(p, "pz-encrypted-memo");
}

export function isMysqlLoggedIn(p: AgentProgress): boolean {
  return flagTrue(p, "mysqlLoggedIn") || puzzleSolved(p, "pz-mysql-login");
}

export function isMailBoxOpened(p: AgentProgress): boolean {
  return flagTrue(p, "mailBoxOpened") || puzzleSolved(p, "pz-mail-login");
}

export function isMailReplySent(p: AgentProgress): boolean {
  return flagTrue(p, "mailReplySent") || puzzleSolved(p, "pz-mail-send");
}

export function isSiteDomainUnlocked(p: AgentProgress): boolean {
  return flagTrue(p, "siteDomainUnlocked");
}

export function isSiteAdminLoggedIn(p: AgentProgress): boolean {
  return flagTrue(p, "siteAdminLoggedIn") || puzzleSolved(p, "pz-site-admin-login");
}

export function isSiteZhouLoggedIn(p: AgentProgress): boolean {
  return flagTrue(p, "siteZhouLoggedIn") || puzzleSolved(p, "pz-site-zhou-login");
}

export function isDdosTriggered(p: AgentProgress): boolean {
  return flagTrue(p, "ddosTriggered");
}

export function isDdosStopped(p: AgentProgress): boolean {
  return flagTrue(p, "ddosStopped") || puzzleSolved(p, "pz-ddos-stop");
}

export function isPacketCaptured(p: AgentProgress): boolean {
  return flagTrue(p, "packetCaptured");
}

export function isZhouMailOpened(p: AgentProgress): boolean {
  return flagTrue(p, "zhouMailOpened") || puzzleSolved(p, "pz-zhou-mail-login");
}

export function isKeyInfoFound(p: AgentProgress): boolean {
  return flagTrue(p, "keyInfoFound");
}

export function isMailFormFilled(p: AgentProgress): boolean {
  return flagTrue(p, "mailFormFilled");
}

/** 第一章 v1.1（ARCHITECTURE §12.1）：判断型谜题 pz-commit-forge 是否已解出。 */
export function isCommitForgedFound(p: AgentProgress): boolean {
  return flagTrue(p, "commitForgedFound") || puzzleSolved(p, "pz-commit-forge");
}

/** 第一章一次性台词的会话持久化前缀（与第二章 ch2: 前缀一致：刷新不重复、重置后清空）。 */
export const CH1_SEEN_PREFIX = "ch1:";
/** 首次 commitForgedFound === true 时的一次性主动台词（不点破答案、不提及伪造）。 */
export const CH1_COMMIT_FORGE_KEY = "ch1:commit-forge";
export const CH1_COMMIT_FORGE_LINE = "……这个人上班从来不在凌晨两点。";

export const STAGE_ORDER: AgentStage[] = [
  "guest-start",
  "owner-explore",
  "memo-reply",
  "site-login",
  "ddos",
  "capture",
  "second-mail",
  "key-info",
  "mail-form",
  "complete",
];

/**
 * 推导当前阶段：按主线推进顺序取第一个尚未完成的大阶段。
 * 并行支线（如 MySQL / 邮箱）在同一阶段内由指引文案细化。
 */
export function deriveStage(p: AgentProgress): AgentStage {
  if (isChapter03Progress(p)) return deriveCh3Stage(p);
  if (isChapter02Progress(p)) return deriveCh2Stage(p);
  if (!isOwnerUnlocked(p)) return "guest-start";
  if (!isMysqlLoggedIn(p) || !isMailBoxOpened(p)) return "owner-explore";
  if (!isEncryptedMemoUnlocked(p) || !isMailReplySent(p)) return "memo-reply";
  if (!isSiteAdminLoggedIn(p) || !isSiteZhouLoggedIn(p)) return "site-login";
  if (!isDdosStopped(p)) return "ddos";
  if (!isPacketCaptured(p)) return "capture";
  if (!isZhouMailOpened(p)) return "second-mail";
  if (!isKeyInfoFound(p)) return "key-info";
  if (!isMailFormFilled(p)) return "mail-form";
  return "complete";
}

/**
 * 当前阶段目标指引（不消耗 hintsUsed、不给出答案）。
 * 文案保持人设口吻，且不点破小黑猫来历。
 */
export function buildStageGuidance(p: AgentProgress): string {
  if (isChapter03Progress(p)) return buildCh3StageGuidance(p);
  if (isChapter02Progress(p)) return buildCh2StageGuidance(p);
  const stage = deriveStage(p);
  switch (stage) {
    case "guest-start":
      return "先逛逛访客桌面：备忘录和照片都看看，再回忆一下开机画面里的机器编号。觉得差不多了，就注销回登录界面，试试林工的主账户。";
    case "owner-explore": {
      const todo: string[] = [];
      if (!isMysqlLoggedIn(p)) {
        todo.push("打开「终端」，用命令行连一下本机的 MySQL（账号和密码的线索藏在桌面文件里）");
      }
      if (!isMailBoxOpened(p)) {
        todo.push("翻翻林工桌面的笔记和图片，再打开「虚拟邮件客户端」看看林工的邮箱（地址和密码规则都在文件里）");
      }
      return `林工桌面上的东西值得慢慢翻。接下来：${todo.join("；")}。`;
    }
    case "memo-reply": {
      const todo: string[] = [];
      if (!isEncryptedMemoUnlocked(p)) {
        todo.push("访客桌面上那份加密备忘录还锁着，密码线索藏在邮件里");
      }
      if (!isMailReplySent(p)) {
        todo.push("林工邮箱里那封神秘来信，试着按它说的回一封");
      }
      return `还有两件事没办完：${todo.join("；")}。`;
    }
    case "site-login":
      if (!isSiteAdminLoggedIn(p)) {
        return "拿到网站地址了就去「浏览器」看看。登录用的账号在 MySQL 的 site_users 表里——先用管理员账号进去。";
      }
      return "管理员账号已经进去了。退出登录，换另一个人的账号再进去，看看他的个人项目。";
    case "ddos":
      if (!isDdosTriggered(p)) {
        return "用那个账号点开个人项目里的足球小站。要是屏幕突然弹出红色警告，别慌，盯住上面闪动的信号。";
      }
      return "先解决眼前的攻击：屏幕上的点划不是装饰，把它读出来，输入正确的词就能停下来。";
    case "capture":
      return "攻击停了。回到那个项目页点【抓包】，然后去桌面找新多出来的 capture.txt。";
    case "second-mail":
      return "打开 capture.txt：满屏噪音里只有一条连接真正完成了握手，顺着它后面那个包找信息。看懂了，就去邮件客户端试试第二个邮箱。";
    case "key-info":
      return "第二个邮箱里，已发送和草稿箱都要翻一翻——有些话是写给不同人看的。";
    case "mail-form":
      return "关键的信息你已经看到了。回到邮件客户端，那里有一个可以留下邮箱继续冒险的地方。";
    case "complete":
      return "第一章的线索到这里就告一段落了。留意你的邮箱，也别忘了那个足球小站里还没翻完的东西。";
    default:
      return "我还在想……你先随便翻翻这台电脑吧。";
  }
}

/** 进度签名：用于判断玩家是否有新进展（决定“久未进展”计时是否重置）。 */
export function progressSignature(p: AgentProgress): string {
  if (isChapter03Progress(p)) return ch3ProgressSignature(p);
  if (isChapter02Progress(p)) return ch2ProgressSignature(p);
  const watchedFlags = [
    "ownerUnlocked",
    "encryptedMemoUnlocked",
    "mysqlLoggedIn",
    "mailBoxOpened",
    "mailReplySent",
    "siteDomainUnlocked",
    "siteAdminLoggedIn",
    "siteZhouLoggedIn",
    "ddosTriggered",
    "ddosStopped",
    "packetCaptured",
    "zhouMailOpened",
    "keyInfoFound",
    "mailFormFilled",
    "commitForgedFound",
  ];
  const hintEntries = Object.entries(p.hintLevels).sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify({
    account: p.currentAccountId,
    flags: watchedFlags.map((key) => p.flags[key] === true),
    solved: p.solvedPuzzles,
    hints: hintEntries,
    wrong: p.wrongAttempts,
    hintsUsed: p.hintsUsed,
  });
}

/**
 * 发给 LLM 的最小上下文：严格字段白名单（契约 3.10），
 * 不含现实邮箱、记事本原文、flags 原文或任何答案。
 */
export function buildLlmContext(p: AgentProgress): AgentLlmContext {
  return {
    chapterId: p.chapterId,
    stage: deriveStage(p),
    solvedPuzzles: [...p.solvedPuzzles],
    hintLevels: { ...p.hintLevels },
    wrongAttempts: p.wrongAttempts,
    hintsUsed: p.hintsUsed,
  };
}
