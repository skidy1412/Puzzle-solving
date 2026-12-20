/**
 * 2026 段口令交互（ARCHITECTURE 8.3.10 / 8.3.11 + 文案草案 §7.4）。
 * - 口令答案只存在于服务端 puzzles[].answer；前端/本模块不包含任何答案明文；
 * - 2026 场景（on2026 === true）且未接受过口令：非空自由输入先走后端 validate；
 *   成功 → 再次确认当前仍在第二章 / 2026 / 未接受过口令后，用 setFlag(..., { immediate: true })
 *          写 successFlag + programFlag，回 successText；若在途期间切章/重置/离开 2026 则不写任何 flag；
 *   失败 → 回 wrongText，并保证 wrongAttempts 只 +1（store.validate 已自增时不再补调 recordWrongAttempt）；
 *   网络错误 → 不计数、不写 flag，回普通网络提示；
 * - 非 2026（第二章周工场景）只做“无副作用探测”（原始 validatePuzzle，不写 solvedPuzzles、不计数、不写 flag），
 *   命中只回 notNowText；第一章完全不探测；
 * - 空输入不处理、不计数。
 */
import type { AgentProgress } from "./types";
import { isChapter02Progress, isOn2026 } from "./chapter02";

export interface AgentValidateResult {
  ok: boolean;
  error?: "request";
}

export interface PassphraseConfig {
  puzzleId: string;
  scene: string;
  successFlag: string;
  programFlag: string;
  programFileId: string;
  successText: string;
  wrongText: string;
  notNowText: string;
}

export const DEFAULT_PASSPHRASE_PUZZLE_ID = "pz2-passphrase";
export const DEFAULT_PASSPHRASE_SCENE = "2026";
export const DEFAULT_PASSPHRASE_SUCCESS_FLAG = "passphraseAccepted";
export const DEFAULT_PASSPHRASE_PROGRAM_FLAG = "returnProgramGiven";
export const DEFAULT_PASSPHRASE_PROGRAM_FILE = "return-exe";
export const DEFAULT_PASSPHRASE_SUCCESS_TEXT = [
  "……你找到她了。",
  "这是回程程序。收好。它只认你。",
  "双击它，就能回到那台笔记本。",
].join("\n");
export const DEFAULT_PASSPHRASE_WRONG_TEXT = "不对。她留给你的，不是这句话。";
export const DEFAULT_PASSPHRASE_NOT_NOW_TEXT = "……你在说什么？";
export const PASSPHRASE_NETWORK_LINE = "唔……刚才信号断了一下，话没送到。再说一次吧，喵。";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** 防御式读取 chapter.json 顶层 passphrase（当前 api/types 尚未声明该字段，内容缺失返回 null）。 */
export function readPassphraseConfig(content: unknown): PassphraseConfig | null {
  if (!isRecord(content)) return null;
  const raw = content.passphrase;
  if (!isRecord(raw)) return null;
  return {
    puzzleId: nonEmptyString(raw.puzzleId) ?? DEFAULT_PASSPHRASE_PUZZLE_ID,
    scene: nonEmptyString(raw.scene) ?? DEFAULT_PASSPHRASE_SCENE,
    successFlag: nonEmptyString(raw.successFlag) ?? DEFAULT_PASSPHRASE_SUCCESS_FLAG,
    programFlag: nonEmptyString(raw.programFlag) ?? DEFAULT_PASSPHRASE_PROGRAM_FLAG,
    programFileId: nonEmptyString(raw.programFileId) ?? DEFAULT_PASSPHRASE_PROGRAM_FILE,
    successText: nonEmptyString(raw.successText) ?? DEFAULT_PASSPHRASE_SUCCESS_TEXT,
    wrongText: nonEmptyString(raw.wrongText) ?? DEFAULT_PASSPHRASE_WRONG_TEXT,
    notNowText: nonEmptyString(raw.notNowText) ?? DEFAULT_PASSPHRASE_NOT_NOW_TEXT,
  };
}

/** 把多行/多段台词拆成独立的对话消息（去空行、去首尾空白）。 */
export function splitDialogLines(text: unknown): string[] {
  if (typeof text !== "string") return [];
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function linesOrFallback(text: string, fallback: string): string[] {
  const lines = splitDialogLines(text);
  return lines.length > 0 ? lines : splitDialogLines(fallback);
}

function isPassphraseAlreadyDone(p: AgentProgress, config: PassphraseConfig): boolean {
  return (
    p.flags[config.successFlag] === true ||
    p.flags[DEFAULT_PASSPHRASE_SUCCESS_FLAG] === true ||
    p.solvedPuzzles.includes(config.puzzleId)
  );
}

export interface PassphraseStoreDeps {
  /** 优先 gameStore.getState().validate（统一 solvedPuzzles / wrongAttempts / 网络错误处理）。 */
  validate: (puzzleId: string, input: string) => Promise<AgentValidateResult>;
  /** 复用 gameStore.setFlag（立即保存，桌面随即出现回程程序）。 */
  setFlag: (key: string, value: unknown, opts?: { immediate?: boolean }) => void;
  recordWrongAttempt: () => void;
  getWrongAttempts: () => number;
  /** 非 2026 场景的无副作用探测（直接调用 api.validatePuzzle，不改存档、不计数）。 */
  probe?: (puzzleId: string, input: string) => Promise<boolean>;
  /**
   * 读取当前最新进度（防御性二次确认：await validate 期间可能切章/重置/离开 2026）。
   * 未提供时跳过二次确认（兼容既有调用方/测试）。
   */
  getProgress?: () => AgentProgress;
}

export type PassphraseDecisionKind = "success" | "wrong" | "not-now" | "network";

export interface PassphraseDecision {
  /** true 表示已接管本次自由输入（不再走 LLM/普通对话）。 */
  handled: boolean;
  kind?: PassphraseDecisionKind;
  messages: string[];
}

const PASS_THROUGH: PassphraseDecision = { handled: false, messages: [] };

function safeWrongCount(deps: PassphraseStoreDeps): number {
  try {
    const value = deps.getWrongAttempts();
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  } catch {
    return 0;
  }
}

function networkDecision(): PassphraseDecision {
  return { handled: true, kind: "network", messages: [PASSPHRASE_NETWORK_LINE] };
}

/**
 * 口令校验成功后的防御性二次确认：当前必须仍在第二章、仍在 2026 场景、且尚未接受过口令。
 * 若在请求在途期间切章/重置（store.validate 丢弃写入并返回 error: "request"），或状态已不满足，
 * 则不得写任何 flag（也不补计错误）。
 */
function canCommitPassphraseSuccess(deps: PassphraseStoreDeps, config: PassphraseConfig): boolean {
  if (!deps.getProgress) return true;
  let latest: AgentProgress;
  try {
    latest = deps.getProgress();
  } catch {
    return false;
  }
  if (!latest || typeof latest !== "object") return false;
  if (!isChapter02Progress(latest) || !isOn2026(latest)) return false;
  // 只按 flag 判断“是否尚未接受”：store.validate 成功时会先写入 solvedPuzzles，不能用 solvedPuzzles 判定
  return latest.flags[config.successFlag] !== true && latest.flags[DEFAULT_PASSPHRASE_SUCCESS_FLAG] !== true;
}

/**
 * 处理自由输入中的口令交互。
 * 返回 handled=false 时调用方继续原有规则/LLM 流程（第一章、已接受口令、缺失配置、非 2026 未命中）。
 */
export async function resolvePassphraseFreeInput(
  rawInput: string,
  progress: AgentProgress,
  content: unknown,
  deps: PassphraseStoreDeps,
): Promise<PassphraseDecision> {
  const input = typeof rawInput === "string" ? rawInput.trim() : "";
  if (input.length === 0) return PASS_THROUGH; // 空输入不处理不计数
  if (!isChapter02Progress(progress)) return PASS_THROUGH; // 第一章完全不探测
  const config = readPassphraseConfig(content);
  if (!config) return PASS_THROUGH;
  if (isPassphraseAlreadyDone(progress, config)) return PASS_THROUGH;

  if (isOn2026(progress)) {
    const before = safeWrongCount(deps);
    let result: AgentValidateResult;
    try {
      result = await deps.validate(config.puzzleId, input);
    } catch {
      return networkDecision();
    }
    if (!result) return networkDecision();

    if (result.ok === true) {
      // 在途期间切章/重置/离开 2026：不写任何 flag，回中性提示（不回 successText、不补计错误）
      if (!canCommitPassphraseSuccess(deps, config)) return networkDecision();
      deps.setFlag(config.successFlag, true, { immediate: true });
      if (config.programFlag && config.programFlag !== config.successFlag) {
        deps.setFlag(config.programFlag, true, { immediate: true });
      }
      return {
        handled: true,
        kind: "success",
        messages: linesOrFallback(config.successText, DEFAULT_PASSPHRASE_SUCCESS_TEXT),
      };
    }

    if (result.error === "request") return networkDecision();

    // 校验失败（非空输入）：确保 wrongAttempts 恰好 +1。
    // gameStore.validate 失败时已自动 +1；仅当注入的 validate 未计数时补调 recordWrongAttempt()。
    const after = safeWrongCount(deps);
    if (after <= before) {
      try {
        deps.recordWrongAttempt();
      } catch {
        // 忽略 store 不可用
      }
    }
    return {
      handled: true,
      kind: "wrong",
      messages: linesOrFallback(config.wrongText, DEFAULT_PASSPHRASE_WRONG_TEXT),
    };
  }

  // 非 2026（周工笔记本场景）：只做无副作用探测，命中只回 notNowText；不写 flag、不计数、不提示成功。
  if (!deps.probe) return PASS_THROUGH;
  let matched = false;
  try {
    matched = (await deps.probe(config.puzzleId, input)) === true;
  } catch {
    matched = false;
  }
  if (!matched) return PASS_THROUGH;
  return {
    handled: true,
    kind: "not-now",
    messages: linesOrFallback(config.notNowText, DEFAULT_PASSPHRASE_NOT_NOW_TEXT),
  };
}
