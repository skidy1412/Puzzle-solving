/**
 * 小黑猫（煤球）人设文案：原创、只埋线不明说。
 * 约束：不得直接说出揭底词（如“周工”“周一”“卧底”“国安”），
 * 不得包含任何谜题答案明文，不编造游戏内不存在的线索。
 * 例外：WALKTHROUGH_HINT_LINES 按 ARCHITECTURE §21.4 的要求提到暗号“今天是周一”
 * （暗号本身不是谜题答案，也不泄露任何答案明文）。
 */

/** “聊聊这台电脑”按钮与自由输入闲聊的轮换台词（埋身份伏笔）。 */
export const COMPUTER_LORE: string[] = [
  "这台电脑比你想的旧。硬盘里藏的东西，可比桌面上多得多。喵。",
  "我？我一直住在这儿……至少比林工来的时间早一点。",
  "上一任主人把我留给了林工，只交代了一句：“看着点，别让东西丢了。”",
  "林工是个爱把线索藏进彩蛋里的人。他说，懂的人自然会懂。",
  "林工喜欢看球，一进球就拍桌子。我只好假装没看见。",
  "有人提醒过他“别什么都往外说”。所以有些事，我也只说一半，喵。",
  "我的任务？看着林工留下的东西别丢，也别让不该看的人拿走。",
  "至于上一任主人是谁……你以后会知道的。",
  "这台机器里有个模块被删得干干净净，像被橡皮擦过。想知道痕迹在哪，得换个地方翻翻。",
  "我喜欢趴在这台老机器的右下角。这里的风道比较暖和，喵。",
];

/** 针对性人设应答（正则匹配玩家自由输入）。 */
export const LORE_RULES: Array<{ pattern: RegExp; reply: string }> = [
  {
    pattern: /你是谁|你是什么|你叫什么|你叫啥|你的名字|你是什么猫|你是猫|你是只猫/,
    reply: "我是一只住在这台旧电脑里的黑猫。林工管我叫“煤球”……至于我到底从哪儿来，你得自己猜猜看，喵。",
  },
  {
    pattern: /煤球/,
    reply: "“煤球”是林工给我起的名字。他说我黑乎乎一团，像块煤球。哼，我明明很帅。",
  },
  {
    pattern: /上一任|前任|主人|谁留下|谁把你|从哪来|哪里来|来历|来头/,
    reply: "上一任主人把我留给了林工，说“看着点，别让东西丢了”。他没留下名字，只留下了一些习惯。",
  },
  {
    pattern: /林工|老林/,
    reply: "林工啊……他爱写代码，也爱藏彩蛋。有些话他没来得及说完，我替他看着。",
  },
  {
    pattern: /周工|周一|老周|球友/,
    reply: "你是说林工那位球友？……我只记得一些看球的夜晚。别急，有些事你以后会知道的，喵。",
  },
  {
    pattern: /这台电脑|这电脑|这台机器|电脑里/,
    reply: "这台电脑年纪不小了，里面塞满了旧日志和没发出去的话。慢慢翻，别弄丢。",
  },
  {
    pattern: /剧情|故事|任务|使命|秘密|为什么在这|为什么在|干什么的/,
    reply: "我的任务？看着林工留下的东西别丢，也别被不该看的人拿走。别的嘛……你慢慢会发现。",
  },
];

export const GREETING_LINES: string[] = [
  "喵，我在。有什么想问的，点下面的按钮或者直接说都行。",
  "喵～你回来啦。需要方向就问我，别客气。",
  "我在呢。卡住了就点「给点提示」，想听故事就点「聊聊这台电脑」。",
];

export const THANKS_LINES: string[] = [
  "不用谢喵。你肯动脑子，我挺高兴的。",
  "喵，能帮上忙就好。继续加油。",
  "别客气。我只是把灯拨亮了一点，路还是你自己走的。",
];

export const FALLBACK_LINES: string[] = [
  "喵？这句话我没太听懂。你可以点下面的快捷按钮，或者换个说法问我。",
  "唔……这个我答不上来。要不要试试「给点提示」或「我该做什么」？",
  "我只是一只黑猫，不是百科全书喵。换个问法试试？",
];

/** 索要答案时的拒绝文案：绝不给出答案，只引导用提示。 */
export const ANSWER_REFUSALS: string[] = [
  "直接要答案可不行喵，那样就没意思了。点一下「给点提示」，我可以一步一步给你方向。",
  "答案得你自己找出来才算数呀。先试试「给点提示」或者「我该做什么」吧，喵。",
  "这个我不能直接说。不过我可以陪你顺线索——点「给点提示」，我们从第一步开始。",
];

/** 主动打招呼时按阶段补一句轻提示（buildGreetingText 使用）。 */
export const GREETING_TAIL: Record<string, string> = {
  "guest-start": "先翻翻访客桌面的备忘录和照片，再回忆一下开机画面。",
  "owner-explore": "林工的桌面有不少东西，慢慢翻；终端和邮件客户端也值得打开看看。",
  "memo-reply": "加密备忘录和那封神秘来信，还在等你处理。",
  "site-login": "接下来去浏览器看看那个代码网站，账号线索在数据库里。",
  ddos: "小心那个足球小站，屏幕要是红了就盯着信号看。",
  capture: "攻击停了之后，记得回项目页抓包。",
  "second-mail": "桌面的 capture.txt 里有值得读的东西。",
  "key-info": "第二个邮箱里的已发送和草稿，别漏看。",
  "mail-form": "关键信息找到了，剩下的按邮件客户端的提示走。",
  complete: "第一章的线索到这里差不多了，留意你的邮箱。",
};

/** 主动点评文案（进度事件触发的固定台词；只点评已完成的进度，不泄露后续答案）。 */
export const PROACTIVE_EVENT_MESSAGES = {
  ownerUnlocked: "门开了。林工的桌面……东西不少，慢慢翻，别漏了图片和笔记。",
  encryptedMemoUnlocked: "那份加密备忘录解开了？里面的字有点凉。别怕，记下来。",
  mysqlLoggedIn: "连上本机数据库了？那里面的旧账，可比表面上多。",
  mailBoxOpened: "林工的邮箱打开了。旧邮件慢慢看，尤其是很久以前的那封。",
  mailReplySent: "回信送出去了。接下来，得换个地方看看。",
  siteAdminLoggedIn: "CodeHub 的管理员视角。那几个项目，都值得点进去翻翻代码和记录。",
  siteZhouLoggedIn: "这个账号看到的项目不多……那个足球小站，小心点。",
  ddosStopped: "攻击停了，做得好。趁现在，把数据抓下来。",
  packetCaptured: "抓包存到桌面了。噪音里只有一条连接是真的，盯住它。",
  zhouMailOpened: "第二个邮箱也进去了。已发送和草稿，常常说的是两种话。",
  keyInfoFound: "关键的东西你看到了。要不要在邮件客户端里留下一个能收到信的地方？",
  mailFormFilled: "信已经寄出去了。接下来，等回音吧。",
} as const;

export type ProactiveEventKey = keyof typeof PROACTIVE_EVENT_MESSAGES;

/** 主动询问是否要提示（不消耗 hintsUsed）。 */
export const PROACTIVE_WRONG_OFFERS: string[] = [
  "试了好几次都没对哦……要不要给点提示？点一下「给点提示」就行，我不会催你。喵。",
  "别跟密码较劲啦。要不要我给点方向？点「给点提示」，我们一步一步来。",
];

export const PROACTIVE_IDLE_OFFERS: string[] = [
  "你盯着屏幕好一会儿了……是不是卡住了？要不要给点提示？喵。",
  "我在这儿趴了半天，你都没动。要不要我陪你理一理思路？点「给点提示」就行。",
];

/** 轮换取一条（越界自动取模）。 */
export function pickLine(lines: string[], index: number): string {
  if (lines.length === 0) return "";
  const safe = Number.isFinite(index) ? Math.floor(index) : 0;
  const normalized = ((safe % lines.length) + lines.length) % lines.length;
  return lines[normalized] ?? lines[0] ?? "";
}

/**
 * 闲聊时偶尔暗示暗号「今天是周一」（ARCHITECTURE §21.4）。
 * 只提到暗号和“会给出当前环节的答案与解析、记一次提示”，不含任何具体答案明文。
 */
export const WALKTHROUGH_HINT_LINES: string[] = [
  "对了，喵。要是真卡住了，可以跟我说暗号“今天是周一”，我会把当前这一环的答案和解析摆出来。不过会记一次提示哦。",
  "小声说一句，喵：哪天实在想不出，就说“今天是周一”。我会把当前环节的答案和解析给你，代价是记一次提示。",
  "还有个小暗号，喵——说“今天是周一”，我就把这一环的答案和解析摊开给你看。每次都记一次提示哦。",
];

/** 每 N 次闲聊类回复中的第 N 次追加一条暗号暗示（loreIndex % 4 === 3）。 */
export const WALKTHROUGH_HINT_EVERY = 4;

/** 本次闲聊轮次（递增前的当前 loreIndex）是否应追加暗号暗示。 */
export function shouldAppendWalkthroughHint(loreIndex: number): boolean {
  if (!Number.isFinite(loreIndex)) return false;
  const index = Math.floor(loreIndex);
  return index >= 0 && index % WALKTHROUGH_HINT_EVERY === WALKTHROUGH_HINT_EVERY - 1;
}

/** 按轮次轮换选一条暗号暗示（每 4 轮换一条）。 */
export function pickWalkthroughHint(loreIndex: number): string {
  const index = Number.isFinite(loreIndex) ? Math.floor(loreIndex) : 0;
  const cycle = Math.floor(Math.max(index, 0) / WALKTHROUGH_HINT_EVERY);
  return pickLine(WALKTHROUGH_HINT_LINES, cycle);
}

/**
 * 在闲聊回复末尾追加暗号暗示（换行拼接）。
 * 不满足 %4===3 或空文本时原样返回；本地规则回复与 LLM 回复共用同一判定，调用方只加一次。
 */
export function appendWalkthroughHint(text: string, loreIndex: number): string {
  if (!shouldAppendWalkthroughHint(loreIndex)) return text;
  const hint = pickWalkthroughHint(loreIndex);
  if (!hint) return text;
  return text.length > 0 ? `${text}\n${hint}` : hint;
}
