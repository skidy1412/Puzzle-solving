/**
 * 小黑猫规则对话与提示引擎（完全离线可用）。
 *  - 快捷按钮只走规则；
 *  - 自由输入先本地分类：提示/目标/索要答案等确定性意图只走规则（保证计数与不泄露答案），
 *    人设闲聊与其他自由对话标记 llmEligible（组件可尝试 LLM，失败静默回退到本地文案）；
 *  - 揭示提示必须通过注入的 revealHint（即 gameStore.revealHint）写 flags.hintLevels 并使 hintsUsed +1。
 */
import type { Hint } from "../api/types";
import { buildCh2GreetingText, isChapter02Progress } from "./chapter02";
import {
  CH3_ANSWER_REFUSALS,
  CH3_FALLBACK_LINES,
  CH3_GREETING_LINES,
  CH3_LORE,
  CH3_NO_HINT_TEXT,
  buildCh3GreetingText,
  isChapter03Progress,
} from "./chapter03";
import { chooseNextHint, formatHintStep } from "./hints";
import {
  ANSWER_REFUSALS,
  COMPUTER_LORE,
  FALLBACK_LINES,
  GREETING_LINES,
  GREETING_TAIL,
  LORE_RULES,
  THANKS_LINES,
  appendWalkthroughHint,
  pickLine,
} from "./persona";
import { buildStageGuidance, deriveStage } from "./progress";
import type { AgentIntent, AgentProgress, AgentReply, QuickAction, RevealHintFn } from "./types";

export const MAX_AGENT_INPUT_LENGTH = 200;

/** 提示/引导选择的可选参数（第二章旧闻总数可由 content.webSearch 推导，缺省 4）。 */
export interface HintOptions {
  newsTotal?: number;
}

/** 校验并规范化玩家自由输入：空白或超过 200 字返回 null。 */
export function normalizeAgentInput(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > MAX_AGENT_INPUT_LENGTH) return null;
  return trimmed;
}

const GOAL_PATTERN =
  /该做什么|该干什么|该做啥|该干嘛|做什么|干什么|干啥|干嘛|接下来|下一步|目标|从哪.{0,4}(开始|下手)|先做|然后呢|接下来呢|去哪里|去哪儿|现在.{0,4}(做什么|干什么|去哪|该干|该做)/;

const HINT_PATTERN =
  /提示|卡住|卡关|卡了|不会|怎么办|咋办|帮我|帮忙|线索|想不出|没思路|没头绪|不知道|不懂|不明白|怎么弄|怎么过|规则|\bhints?\b|\btips?\b/i;

const ANSWER_PATTERNS: RegExp[] = [
  /答案/,
  /(密码|口令|验证码|密钥).*(是什么|是多少|是啥|多少|告诉我|给我|发我|写什么|填什么|怎么填|说|呢|嘛)/,
  /(告诉我|给我|透露|剧透|直接说|直接给|快说).*(密码|口令|验证码|密钥)/,
  /^(直接|快)(告诉我|说吧|说|给出来?|给)(吧|呗|啊|呀)?[!！。.?？]*$/,
];

const LORE_PATTERN =
  /你是谁|你是什么|你叫什么|你叫啥|你的名字|小黑猫|黑猫|煤球|周工|周一|老周|林工|老林|上一任|前任|主人|谁留下|谁把你|从哪来|哪里来|这台电脑|这电脑|这台机器|电脑里|剧情|故事|任务|秘密|使命|来头|来历|你.*猫|聊聊|跟我说说|讲讲/;

const GREETING_PATTERN =
  /^(你好|您好|嗨|hi|hello|hey|在吗|在不在|早上好|晚上好|下午好|早安|晚安|哈喽|喵)/i;

const THANKS_PATTERN = /谢谢|感谢|谢啦|多谢|thank/i;

/**
 * 自由输入意图分类（纯函数）。
 * 顺序：目标 → 提示 → 索要答案 → 人设/剧情 → 感谢 → 问候 → 兜底。
 */
export function classifyIntent(input: string): AgentIntent {
  const text = input.trim();
  if (text.length === 0) return "fallback";
  if (GOAL_PATTERN.test(text)) return "goal";
  if (HINT_PATTERN.test(text)) return "hint";
  if (ANSWER_PATTERNS.some((pattern) => pattern.test(text))) return "answer";
  if (LORE_PATTERN.test(text)) return "lore";
  if (THANKS_PATTERN.test(text)) return "thanks";
  if (GREETING_PATTERN.test(text)) return "greeting";
  return "fallback";
}

/**
 * 揭示提示的回复：选择当前最相关且还有下一级的提示，
 * 调用 revealHint（gameStore 既有动作）揭示新一级并计数。
 */
export function buildHintReply(
  p: AgentProgress,
  hints: Hint[],
  revealHint: RevealHintFn,
  options: HintOptions = {},
): AgentReply {
  // 第三章不提供提示：即使内容里误配了 hints，也绝不显示/绝不调用 revealHint
  if (isChapter03Progress(p)) {
    return { messages: [CH3_NO_HINT_TEXT] };
  }
  const selection = chooseNextHint(p, hints, options.newsTotal);
  if (selection.hint) {
    const { hint, level, total } = selection;
    const revealed = revealHint(hint.id, total);
    if (!revealed) {
      return { messages: ["刚才那条我好像已经说过了……再点一次「给点提示」，我们看下一层喵。"] };
    }
    return {
      messages: [formatHintStep(hint, level, level, total)],
      revealedHint: { hintId: hint.id, level: level + 1, total },
    };
  }

  if (selection.exhaustedActive.length > 0) {
    const first = selection.exhaustedActive[0];
    const title = first ? first.title : "这一条";
    return {
      messages: [`「${title}」的提示都给你看完啦。换个方向——\n${buildStageGuidance(p)}`],
    };
  }

  return {
    messages: [`这一步暂时不需要提示，直接看眼前的路：\n${buildStageGuidance(p)}`],
  };
}

/** 主动打招呼：人设 + 当前阶段的一句轻提示（第二/三章按场景使用对应台词）。 */
export function buildGreetingText(p: AgentProgress): string {
  if (isChapter03Progress(p)) return buildCh3GreetingText(p);
  if (isChapter02Progress(p)) return buildCh2GreetingText(p);
  const stage = deriveStage(p);
  const tail = GREETING_TAIL[stage] ?? "";
  return tail
    ? `喵，我是小黑猫——林工管我叫“煤球”。${tail}`
    : "喵，我是小黑猫——林工管我叫“煤球”。有需要就叫我。";
}

/** 快捷按钮动作（给点提示 / 我该做什么 / 聊聊这台电脑）——只走规则。 */
export function handleQuickAction(
  action: QuickAction,
  p: AgentProgress,
  hints: Hint[],
  deps: { revealHint: RevealHintFn },
  loreIndex = 0,
  options: HintOptions = {},
): AgentReply {
  switch (action) {
    case "hint":
      return buildHintReply(p, hints, deps.revealHint, options);
    case "goal":
      return { messages: [buildStageGuidance(p)] };
    case "chat": {
      const base = isChapter03Progress(p)
        ? pickLine(CH3_LORE, loreIndex)
        : pickLine(COMPUTER_LORE, loreIndex);
      // 闲聊类回复每 4 次（loreIndex % 4 === 3，递增前判断）追加一条暗号暗示
      return { messages: [appendWalkthroughHint(base, loreIndex)], nextLoreIndex: loreIndex + 1 };
    }
    default:
      return { messages: [buildStageGuidance(p)] };
  }
}

export interface FreeInputResult extends AgentReply {
  intent: AgentIntent;
  /** 是否允许组件在本地规则之外尝试 LLM（提示/目标/答案/问候/感谢为 false）。 */
  llmEligible: boolean;
}

function matchLoreRule(input: string): string | null {
  for (const rule of LORE_RULES) {
    if (rule.pattern.test(input)) return rule.reply;
  }
  return null;
}

/**
 * 第三章自由输入（纯规则、不调用 LLM、不调用 revealHint）：
 * 不再给提示（提示类只回一句说明）；其余保持短句、少说，不提及已隐藏的提示按钮。
 */
function handleCh3FreeInput(intent: AgentIntent, p: AgentProgress, loreIndex: number): FreeInputResult {
  switch (intent) {
    case "hint":
      return { intent, llmEligible: false, messages: [CH3_NO_HINT_TEXT] };
    case "goal":
      return { intent, llmEligible: false, messages: [buildStageGuidance(p)] };
    case "answer":
      return {
        intent,
        llmEligible: false,
        messages: [pickLine(CH3_ANSWER_REFUSALS, loreIndex)],
        nextLoreIndex: loreIndex + 1,
      };
    case "lore":
      return {
        intent,
        llmEligible: false,
        messages: [appendWalkthroughHint(pickLine(CH3_LORE, loreIndex), loreIndex)],
        nextLoreIndex: loreIndex + 1,
      };
    case "thanks":
      return {
        intent,
        llmEligible: false,
        messages: [pickLine(THANKS_LINES, loreIndex)],
        nextLoreIndex: loreIndex + 1,
      };
    case "greeting":
      return {
        intent,
        llmEligible: false,
        messages: [pickLine(CH3_GREETING_LINES, loreIndex)],
        nextLoreIndex: loreIndex + 1,
      };
    default:
      return {
        intent: "fallback",
        llmEligible: false,
        messages: [appendWalkthroughHint(pickLine(CH3_FALLBACK_LINES, loreIndex), loreIndex)],
        nextLoreIndex: loreIndex + 1,
      };
  }
}

/**
 * 处理自由输入：本地分类 + 规则回复。
 * 提示类会通过 deps.revealHint 揭示下一级；索要答案类只拒绝并引导用提示，不泄露任何答案。
 * 第三章不走提示揭示与 LLM（规则兜底，不提及提示按钮）。
 */
export function handleFreeInput(
  rawInput: string,
  p: AgentProgress,
  hints: Hint[],
  deps: { revealHint: RevealHintFn },
  loreIndex = 0,
  options: HintOptions = {},
): FreeInputResult {
  const input = normalizeAgentInput(rawInput);
  if (input === null) {
    return {
      intent: "fallback",
      llmEligible: false,
      messages: ["嗯？我好像没听清。再说一次吧，最多 200 个字喵。"],
    };
  }

  const intent = classifyIntent(input);
  if (isChapter03Progress(p)) {
    return handleCh3FreeInput(intent, p, loreIndex);
  }
  switch (intent) {
    case "hint":
      return { ...buildHintReply(p, hints, deps.revealHint, options), intent, llmEligible: false };
    case "goal":
      return { intent, llmEligible: false, messages: [buildStageGuidance(p)] };
    case "answer":
      return {
        intent,
        llmEligible: false,
        messages: [pickLine(ANSWER_REFUSALS, loreIndex)],
        nextLoreIndex: loreIndex + 1,
      };
    case "lore": {
      const specific = matchLoreRule(input);
      const reply = specific ?? pickLine(COMPUTER_LORE, loreIndex);
      return {
        intent,
        llmEligible: true,
        messages: [appendWalkthroughHint(reply, loreIndex)],
        nextLoreIndex: loreIndex + 1,
      };
    }
    case "thanks":
      return {
        intent,
        llmEligible: false,
        messages: [pickLine(THANKS_LINES, loreIndex)],
        nextLoreIndex: loreIndex + 1,
      };
    case "greeting":
      return {
        intent,
        llmEligible: false,
        messages: [pickLine(GREETING_LINES, loreIndex)],
        nextLoreIndex: loreIndex + 1,
      };
    default:
      return {
        intent: "fallback",
        llmEligible: true,
        messages: [appendWalkthroughHint(pickLine(FALLBACK_LINES, loreIndex), loreIndex)],
        nextLoreIndex: loreIndex + 1,
      };
  }
}
