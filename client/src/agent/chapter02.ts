/**
 * 第二章 + 2026 插曲的进度判定、提示门控与文案（agent 专属模块）。
 * - 纯函数，只读 AgentProgress，不修改状态、不读取 notes；
 * - 所有进度来自契约 8.5 的 flags 与 solvedPuzzles（对缺失字段防御式读取）；
 * - 任何文案都不包含谜题答案明文（提示正文仍来自 content.hints）。
 */
import type { AgentProgress } from "./types";

export const CHAPTER_02_ID = "chapter-02";
/** 第二章一次性主动台词在 sessionStorage 中的持久化键前缀（刷新不重复、重置后清空）。 */
export const CH2_SEEN_PREFIX = "ch2:";
/** 2026 旧闻默认收集目标数（契约 8.3.6：4 篇；有 content.webSearch 时以内容为准）。 */
export const CH2_DEFAULT_NEWS_TOTAL = 4;

export type Ch2Stage =
  | "ch2-recycle"
  | "ch2-zip"
  | "ch2-duty"
  | "ch2-2026-search"
  | "ch2-2026-source"
  | "ch2-2026-return"
  | "ch2-shadow"
  | "ch2-merge"
  | "ch2-complete";

export const CH2_STAGE_ORDER: Ch2Stage[] = [
  "ch2-recycle",
  "ch2-zip",
  "ch2-duty",
  "ch2-2026-search",
  "ch2-2026-source",
  "ch2-2026-return",
  "ch2-shadow",
  "ch2-merge",
  "ch2-complete",
];

export const CH2_HINT_ORDER = [
  "hint-recycle",
  "hint-zip",
  "hint-duty",
  "hint-2026-search",
  "hint-2026-source",
  "hint-passphrase",
  "hint-shadow",
  "hint-merge",
] as const;

export type Ch2HintId = (typeof CH2_HINT_ORDER)[number];

/** 第二章主动台词（文案草案 §4.2 / §7.1 / §7.2 / §7.3）。 */
export const CH2_ENTER_LINE = "这台机器……我住过。但不是这里。";
export const CH2_CAT_EXE_LINE = "它不认识我。可它走路的样子，跟我一样。";
export const CH2_WELCOME_2026_LINES: string[] = [
  "……欢迎回来。",
  "刚才那条连接被旧系统切断了。不是我干的——它还在护着什么。",
  "这里是 2026，我这边。",
  "桌面上有个“跳转电脑”，你想回去的话，得先弄到回程程序。",
  "钥匙不在我这儿。去浏览器里找找当年的事吧。",
];
export const CH2_SOURCE_HINT_LINE = "这页看着平平无奇……有些人写东西，从来不写在明面上。看看源代码？";
export const CH2_RETURNED_LINE = "你回来了。那就接着把剩下的看完吧。";
export const CH2_MERGED_LINE = "……你走到这里了。剩下的，听它说吧。";
export const CH2_AFTER_TWIST_LINE = "她把最后一步留给下一个人了。我们去找他吧。";

/** 一次性主动台词的 seen key（全部以 ch2: 开头，会被会话层持久化到 sessionStorage）。 */
export const CH2_ENTER_KEY = "ch2:enter";
export const CH2_CAT_EXE_KEY = "ch2:cat-exe";
export const CH2_WELCOME_KEY_PREFIX = "ch2:welcome-2026:";
export const CH2_SOURCE_HINT_KEY = "ch2:source-hint";
export const CH2_RETURNED_KEY = "ch2:returned";
export const CH2_MERGED_KEY = "ch2:merged";
export const CH2_AFTER_TWIST_KEY = "ch2:after-twist";

export function ch2WelcomeLineKey(index: number): string {
  return `${CH2_WELCOME_KEY_PREFIX}${index}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function flagIs(p: AgentProgress, key: string): boolean {
  return p.flags[key] === true;
}

function puzzleDone(p: AgentProgress, puzzleId: string): boolean {
  return p.solvedPuzzles.includes(puzzleId);
}

export function isChapter02Progress(p: AgentProgress): boolean {
  return p.chapterId === CHAPTER_02_ID;
}

/** 当前是否在 2026 场景：以 flags.on2026 为准，activeScene === "2026" 兜底（契约 8.3.1/8.3.3）。 */
export function isOn2026(p: AgentProgress): boolean {
  return flagIs(p, "on2026") || p.flags.activeScene === "2026";
}

export function isMemoRestored(p: AgentProgress): boolean {
  return flagIs(p, "memoRestored") || puzzleDone(p, "pz2-recycle-name");
}

export function isZipOpened(p: AgentProgress): boolean {
  return flagIs(p, "zipOpened") || puzzleDone(p, "pz2-zip-password");
}

export function isDutySolved(p: AgentProgress): boolean {
  return flagIs(p, "dutySolved") || puzzleDone(p, "pz2-duty-table");
}

export function isGlitchedTo2026(p: AgentProgress): boolean {
  return flagIs(p, "glitchedTo2026");
}

export function isNewsClueCollected(p: AgentProgress, pageId: string): boolean {
  const raw = p.flags.newsClues;
  if (isRecord(raw)) return raw[pageId] === true;
  if (Array.isArray(raw)) return raw.includes(pageId);
  return false;
}

/** 已收藏的旧闻数（flags.newsClues 为对象 { "news-1": true, ... }；防御式兼容数组）。 */
export function countNewsClues(p: AgentProgress): number {
  const raw = p.flags.newsClues;
  if (Array.isArray(raw)) return raw.filter((item) => typeof item === "string" && item.length > 0).length;
  if (!isRecord(raw)) return 0;
  return Object.values(raw).filter((value) => value === true).length;
}

export function allNewsCollected(p: AgentProgress, newsTotal: number = CH2_DEFAULT_NEWS_TOTAL): boolean {
  const need =
    Number.isFinite(newsTotal) && newsTotal > 0 ? Math.floor(newsTotal) : CH2_DEFAULT_NEWS_TOTAL;
  return countNewsClues(p) >= need;
}

/** 从 content.webSearch.gate.requiresCollected / collectible 页面数推导旧闻总数（缺省 4）。 */
export function readNewsTotal(content: unknown): number {
  if (!isRecord(content)) return CH2_DEFAULT_NEWS_TOTAL;
  const webSearch = content.webSearch;
  if (!isRecord(webSearch)) return CH2_DEFAULT_NEWS_TOTAL;
  const gate = webSearch.gate;
  if (isRecord(gate) && Array.isArray(gate.requiresCollected) && gate.requiresCollected.length > 0) {
    return gate.requiresCollected.length;
  }
  if (Array.isArray(webSearch.pages)) {
    const collectibles = webSearch.pages.filter((page) => isRecord(page) && page.collectible === true).length;
    if (collectibles > 0) return collectibles;
  }
  return CH2_DEFAULT_NEWS_TOTAL;
}

export function isPassphraseAccepted(p: AgentProgress): boolean {
  return flagIs(p, "passphraseAccepted") || puzzleDone(p, "pz2-passphrase");
}

export function isReturnProgramGiven(p: AgentProgress): boolean {
  return flagIs(p, "returnProgramGiven");
}

export function isReturnedToZhou(p: AgentProgress): boolean {
  return flagIs(p, "returnedToZhou");
}

export function isHandoverPart1Downloaded(p: AgentProgress): boolean {
  return flagIs(p, "downloaded:handover.part1");
}

export function isShadowAccountDone(p: AgentProgress): boolean {
  return (
    flagIs(p, "shadowLoggedIn") ||
    puzzleDone(p, "pz2-shadow-account") ||
    isHandoverPart1Downloaded(p)
  );
}

export function isHandoverMerged(p: AgentProgress): boolean {
  return flagIs(p, "handoverMerged");
}

export function isTwistSeen(p: AgentProgress): boolean {
  return flagIs(p, "twistSeen");
}

/** 前端若提供小猫.exe 打开信号（非契约必需），可直接触发对应台词；缺省按早期进度兜底。 */
export function hasWhiteCatOpenSignal(p: AgentProgress): boolean {
  return (
    flagIs(p, "catExeOpened") ||
    flagIs(p, "whiteCatOpened") ||
    flagIs(p, "catExeSeen") ||
    flagIs(p, "whiteCatSeen") ||
    flagIs(p, "whiteCatWindowOpened")
  );
}

const CH2_ACTIVITY_FLAGS = [
  "memoRestored",
  "zipOpened",
  "dutySolved",
  "glitchedTo2026",
  "on2026",
  "passphraseAccepted",
  "returnProgramGiven",
  "returnedToZhou",
  "downloaded:handover.part1",
  "handoverMerged",
  "twistSeen",
  "shadowLoggedIn",
];

/**
 * 第二章“有过进度痕迹”（用于识别重置：上一次有、现在全部归零）。
 * 刻意排除 activeScene（前端可能在初始进入时就写入默认场景 id）。
 */
export function hasCh2ProgressActivity(p: AgentProgress): boolean {
  return (
    p.wrongAttempts > 0 ||
    p.hintsUsed > 0 ||
    p.solvedPuzzles.length > 0 ||
    p.readEmails.length > 0 ||
    Object.values(p.hintLevels).some((level) => level > 0) ||
    CH2_ACTIVITY_FLAGS.some((key) => flagIs(p, key)) ||
    countNewsClues(p) > 0
  );
}

/** 第二章阶段推导（2026 段以当前场景优先；其余按主线顺序）。 */
export function deriveCh2Stage(p: AgentProgress, newsTotal: number = CH2_DEFAULT_NEWS_TOTAL): Ch2Stage {
  if (!isMemoRestored(p)) return "ch2-recycle";
  if (!isZipOpened(p)) return "ch2-zip";
  if (!isDutySolved(p)) return "ch2-duty";
  // 排班表刚解开、故障转场尚未结束：停留在 ch2-duty（指引提示等待故障）
  if (!isGlitchedTo2026(p) && !isOn2026(p) && !isReturnedToZhou(p)) return "ch2-duty";
  if (isOn2026(p)) {
    if (isPassphraseAccepted(p) || isReturnProgramGiven(p)) return "ch2-2026-return";
    if (allNewsCollected(p, newsTotal)) return "ch2-2026-source";
    return "ch2-2026-search";
  }
  if (!isReturnedToZhou(p)) return "ch2-2026-return";
  if (!isShadowAccountDone(p)) return "ch2-shadow";
  if (!isHandoverMerged(p)) return "ch2-merge";
  return "ch2-complete";
}

/** 第二章当前阶段目标指引（不消耗 hintsUsed、不泄露答案）。 */
export function buildCh2StageGuidance(p: AgentProgress, newsTotal: number = CH2_DEFAULT_NEWS_TOTAL): string {
  switch (deriveCh2Stage(p, newsTotal)) {
    case "ch2-recycle":
      return "先翻翻「我的文档/工作」和「公司资料」，再去回收站看看那个名字乱码的文件——把它还原回桌面，弄清楚它本来的名字。";
    case "ch2-zip":
      return "备份里的压缩包还锁着。密码和足球有关，第一章的代码里也许留过线索；解开后看看新出现的东西。";
    case "ch2-duty":
      if (isDutySolved(p)) {
        return "批注已经揭开了。这台机器好像有点不对劲……先别动，看看接下来会发生什么。";
      }
      return "值班表解出来了。按表头的规则一天一天推到 10-21，填上当天的值班人。";
    case "ch2-2026-search":
      return "这里是 2026。打开「浏览器」，查查当年宏远科技的旧闻，把和当年那件事有关的报道收藏起来。";
    case "ch2-2026-source":
      return "四篇报道都收齐了吗？回浏览器搜搜和那位工程师有关的旧网页。留意页面角落——有些话不写在明面上。";
    case "ch2-2026-return":
      return "回程程序已经在桌面上了。双击「回程.exe」（或跳转电脑），就能回到周工的笔记本。";
    case "ch2-shadow":
      return "回到周工的笔记本了。看看桌面上的 keys.txt 和代码网站——那个影子账号的密码，她留过线索。";
    case "ch2-merge":
      return "两份 handover 都在手里了吧？在桌面上把其中一个拖到另一个上面，把它们合起来。";
    case "ch2-complete":
      return "名单已经拼好了。剩下的，听那只白猫说吧。";
    default:
      return "我还在想……你先随便翻翻这台电脑吧。";
  }
}

/** 第二章某条 hint 当前是否与待办相关（严格按前后顺序门控；2026 场景只看 2026 段提示）。 */
export function isCh2HintPending(
  hintId: string,
  p: AgentProgress,
  newsTotal: number = CH2_DEFAULT_NEWS_TOTAL,
): boolean {
  const on2026 = isOn2026(p);
  const accepted = isPassphraseAccepted(p);
  const allNews = allNewsCollected(p, newsTotal);

  if (on2026) {
    switch (hintId) {
      case "hint-2026-search":
        return !allNews && !accepted;
      case "hint-2026-source":
      case "hint-passphrase":
        // 两条都在“集齐旧闻且未接受口令”时相关；按 HINT_ORDER 先看完 hint-2026-source 再看 hint-passphrase
        return allNews && !accepted;
      default:
        return false;
    }
  }

  if (hintId.startsWith("hint-2026") || hintId === "hint-passphrase") return false;

  const memo = isMemoRestored(p);
  const zip = isZipOpened(p);
  const duty = isDutySolved(p);
  const returned = isReturnedToZhou(p);

  switch (hintId) {
    case "hint-recycle":
      return !memo;
    case "hint-zip":
      return memo && !zip;
    case "hint-duty":
      return memo && zip && !duty;
    case "hint-shadow":
      return returned && !isShadowAccountDone(p);
    case "hint-merge":
      return returned && isShadowAccountDone(p) && !isHandoverMerged(p);
    default:
      return false;
  }
}

/** 第二章进度签名（用于判断是否有新进展，决定“久未进展”计时是否重置）。 */
export function ch2ProgressSignature(p: AgentProgress): string {
  const hintEntries = Object.entries(p.hintLevels).sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify({
    chapterId: CHAPTER_02_ID,
    memo: isMemoRestored(p),
    zip: isZipOpened(p),
    duty: isDutySolved(p),
    glitched: isGlitchedTo2026(p),
    on2026: isOn2026(p),
    news: countNewsClues(p),
    accepted: isPassphraseAccepted(p),
    program: isReturnProgramGiven(p),
    returned: isReturnedToZhou(p),
    part1: isHandoverPart1Downloaded(p),
    shadow: isShadowAccountDone(p),
    merged: isHandoverMerged(p),
    twist: isTwistSeen(p),
    solved: p.solvedPuzzles,
    hints: hintEntries,
    wrong: p.wrongAttempts,
    hintsUsed: p.hintsUsed,
    emails: p.readEmails.length,
  });
}

/** 第二章问候语：进入周工笔记本 / 回到周工笔记本 / 合并后 / 在 2026。 */
export function buildCh2GreetingText(p: AgentProgress): string {
  if (isOn2026(p)) return CH2_WELCOME_2026_LINES[0] ?? "";
  if (isHandoverMerged(p)) return CH2_MERGED_LINE;
  if (isReturnedToZhou(p)) return CH2_RETURNED_LINE;
  return CH2_ENTER_LINE;
}
