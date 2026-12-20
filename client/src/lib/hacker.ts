import type { HackerConsoleConfig } from "../api/types";

/**
 * 黑客控制台小游戏纯逻辑（M2 契约 8.2）：
 * 三阶段状态机：① 端口扫描 → ② 防火墙（匹配同源代码端口对，避开蜜罐，错点扣时）→ ③ 会话注入（本局随机短码）。
 * 全程纯前端模拟：不发起任何真实网络请求、不执行任何真实命令；失败/超时仅提示并可无限重试，不写 flag、不计 wrongAttempts。
 */

export const DEFAULT_HACKER_FILE_ID = "wk_backup.img";
export const DEFAULT_HACKER_TITLE = "黑客控制台 v0.3";
export const DEFAULT_HACKER_TARGET_LABEL = "周工的旧笔记本镜像";
export const DEFAULT_HACKER_TIME_LIMIT_SEC = 45;
export const DEFAULT_HACKER_SUCCESS_TEXT = "已接管 zhouyi-laptop";
export const DEFAULT_HACKER_MOUNT_TEXT = "正在挂载 wk_backup.img … 100%";
export const DEFAULT_HACKER_ENTER_CHAPTER_ID = "chapter-02";
export const DEFAULT_HACKER_FLAG = "hackCompleted";

/** 防火墙错点（蜜罐/不匹配）扣除的时间。 */
export const FIREWALL_PENALTY_MS = 3000;
/** 挂载进度动画时长（约 1.5 秒）。 */
export const MOUNT_DURATION_MS = 1500;

export const SCAN_NODE_COUNT = 8;
export const SCAN_OPEN_COUNT = 4;
export const FIREWALL_PAIR_COUNT = 3;
export const FIREWALL_HONEYPOT_COUNT = 2;

const SCAN_PORT_POOL = [21, 22, 23, 25, 80, 110, 139, 443, 445, 1433, 3389, 8080] as const;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export interface ResolvedHackerConfig {
  fileId: string;
  title: string;
  targetLabel: string;
  timeLimitSec: number;
  successText: string;
  mountText: string;
  enterChapterId: string;
  flag: string;
}

function nonEmptyString(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim().length > 0 ? value : fallback;
}

/** 解析黑客控制台配置（全部字段可缺省，缺省使用内置默认值）。 */
export function resolveHackerConfig(raw: HackerConsoleConfig | null | undefined): ResolvedHackerConfig {
  const rawLimit = raw?.timeLimitSec;
  const timeLimitSec =
    typeof rawLimit === "number" && Number.isFinite(rawLimit) && rawLimit > 0
      ? rawLimit
      : DEFAULT_HACKER_TIME_LIMIT_SEC;
  const fileId = nonEmptyString(raw?.fileId, DEFAULT_HACKER_FILE_ID);
  return {
    fileId,
    title: nonEmptyString(raw?.title, DEFAULT_HACKER_TITLE),
    targetLabel: nonEmptyString(raw?.targetLabel, DEFAULT_HACKER_TARGET_LABEL),
    timeLimitSec,
    successText: nonEmptyString(raw?.successText, DEFAULT_HACKER_SUCCESS_TEXT),
    mountText: nonEmptyString(raw?.mountText, `正在挂载 ${fileId} … 100%`) || DEFAULT_HACKER_MOUNT_TEXT,
    enterChapterId: nonEmptyString(raw?.enterChapterId, DEFAULT_HACKER_ENTER_CHAPTER_ID),
    flag: nonEmptyString(raw?.flag, DEFAULT_HACKER_FLAG),
  };
}

/** 每阶段倒计时毫秒数。 */
export function hackerTimeLimitMs(config: ResolvedHackerConfig): number {
  return Math.max(1000, Math.round(config.timeLimitSec * 1000));
}

// ---------- 随机辅助（可注入 rng，便于测试） ----------

function randomInt(rng: () => number, maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  const raw = typeof rng === "function" ? rng() : Math.random();
  const clamped = Number.isFinite(raw) ? Math.min(0.999999, Math.max(0, raw)) : 0;
  return Math.floor(clamped * maxExclusive);
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = randomInt(rng, i + 1);
    const tmp = out[i] as T;
    out[i] = out[j] as T;
    out[j] = tmp;
  }
  return out;
}

function pickChars(count: number, rng: () => number): string {
  let out = "";
  for (let i = 0; i < count; i += 1) {
    out += CODE_ALPHABET[randomInt(rng, CODE_ALPHABET.length)] ?? "A";
  }
  return out;
}

// ---------- 会话短码 ----------

/** 生成短码（形如 "A7-3F"），使用排除易混淆字符的字母表。 */
export function generateShortCode(rng: () => number = Math.random): string {
  const a = pickChars(2, rng);
  const b = pickChars(2, rng);
  return `${a}-${b}`;
}

/** 短码规范化：忽略大小写、空白与连字符（"a7 - 3f" 与 "A7-3F" 等价）。 */
export function normalizeShortCode(input: string): string {
  return (typeof input === "string" ? input : "").toUpperCase().replace(/[\s-]+/g, "");
}

/** 输入是否与短码匹配（规范化后比较；空输入视为不匹配）。 */
export function isShortCodeMatch(shortCode: string, input: string): boolean {
  const target = normalizeShortCode(shortCode);
  const typed = normalizeShortCode(input);
  return target.length > 0 && typed.length > 0 && target === typed;
}

// ---------- 挂载进度文案 ----------

/** 将 mountText 中的百分比替换为当前进度（无百分比时追加）。 */
export function formatMountProgress(mountText: string, progress: number): string {
  const clamped = Math.max(0, Math.min(100, Math.round(Number.isFinite(progress) ? progress : 0)));
  if (/\d+\s*%/.test(mountText)) return mountText.replace(/\d+\s*%/, `${clamped}%`);
  return `${mountText} ${clamped}%`;
}

// ---------- 状态机 ----------

export type HackerPhase = "intro" | "scan" | "firewall" | "inject" | "success";

export type HackerFailure =
  | "scan-timeout"
  | "firewall-timeout"
  | "inject-timeout"
  | "code-mismatch";

export interface HackerScanNode {
  id: string;
  port: number;
  open: boolean;
  lit: boolean;
}

export interface HackerFirewallNode {
  id: string;
  /** 来源标识（同一对端口共享同一来源）。 */
  source: string;
  kind: "service" | "honeypot";
  /** 同对匹配键；蜜罐为 null。 */
  pairId: string | null;
  matched: boolean;
}

export interface HackerGameState {
  phase: HackerPhase;
  timeLeftMs: number;
  /** 重试次数（仅用于本地展示/重置布局，不写入存档）。 */
  attempt: number;
  scanNodes: HackerScanNode[];
  firewallNodes: HackerFirewallNode[];
  selectedFirewallId: string | null;
  firewallFeedback: "none" | "matched" | "mismatch" | "honeypot";
  shortCode: string;
  injectInput: string;
  failure: HackerFailure | null;
}

export function isHackerStageActive(phase: HackerPhase): boolean {
  return phase === "scan" || phase === "firewall" || phase === "inject";
}

function generateScanNodes(rng: () => number): HackerScanNode[] {
  const count = Math.min(SCAN_NODE_COUNT, SCAN_PORT_POOL.length);
  const ports = shuffle(SCAN_PORT_POOL, rng).slice(0, count).sort((a, b) => a - b);
  const openSlots = new Set(
    shuffle(
      ports.map((_, index) => index),
      rng,
    ).slice(0, Math.min(SCAN_OPEN_COUNT, ports.length)),
  );
  return ports.map((port, index) => ({
    id: `port-${port}`,
    port,
    open: openSlots.has(index),
    lit: false,
  }));
}

function generateFirewallNodes(rng: () => number): HackerFirewallNode[] {
  const usedSources = new Set<string>();
  const nextSource = (): string => {
    for (let tries = 0; tries < 100; tries += 1) {
      const code = pickChars(2, rng);
      if (!usedSources.has(code)) {
        usedSources.add(code);
        return code;
      }
    }
    const fallback = `X${usedSources.size}`;
    usedSources.add(fallback);
    return fallback;
  };

  const raw: Omit<HackerFirewallNode, "id">[] = [];
  for (let i = 0; i < FIREWALL_PAIR_COUNT; i += 1) {
    const source = nextSource();
    raw.push({ source, kind: "service", pairId: source, matched: false });
    raw.push({ source, kind: "service", pairId: source, matched: false });
  }
  for (let i = 0; i < FIREWALL_HONEYPOT_COUNT; i += 1) {
    const source = nextSource();
    raw.push({ source, kind: "honeypot", pairId: null, matched: false });
  }
  return shuffle(raw, rng).map((node, index) => ({ ...node, id: `fw-${index}` }));
}

function timeoutFailureFor(phase: HackerPhase): HackerFailure {
  if (phase === "scan") return "scan-timeout";
  if (phase === "firewall") return "firewall-timeout";
  return "inject-timeout";
}

function failStage(state: HackerGameState, failure: HackerFailure): HackerGameState {
  return {
    ...state,
    failure,
    selectedFirewallId: null,
    firewallFeedback: "none",
  };
}

function beginStage(
  state: HackerGameState,
  stage: "scan" | "firewall" | "inject",
  config: ResolvedHackerConfig,
  rng: () => number,
  attempt: number,
): HackerGameState {
  const base: HackerGameState = {
    ...state,
    phase: stage,
    timeLeftMs: hackerTimeLimitMs(config),
    attempt,
    failure: null,
    selectedFirewallId: null,
    firewallFeedback: "none",
    injectInput: "",
  };
  if (stage === "scan") {
    return { ...base, scanNodes: generateScanNodes(rng) };
  }
  if (stage === "firewall") {
    return { ...base, firewallNodes: generateFirewallNodes(rng) };
  }
  return { ...base, shortCode: state.shortCode || generateShortCode(rng) };
}

/** 创建初始状态（intro 阶段，等待玩家点击【开始】）。 */
export function createHackerGame(
  config: ResolvedHackerConfig,
  rng: () => number = Math.random,
): HackerGameState {
  return {
    phase: "intro",
    timeLeftMs: hackerTimeLimitMs(config),
    attempt: 0,
    scanNodes: [],
    firewallNodes: [],
    selectedFirewallId: null,
    firewallFeedback: "none",
    shortCode: generateShortCode(rng),
    injectInput: "",
    failure: null,
  };
}

/** 点击【开始】：进入阶段①端口扫描，生成扫描节点并重置倒计时。 */
export function startHackerGame(
  state: HackerGameState,
  config: ResolvedHackerConfig,
  rng: () => number = Math.random,
): HackerGameState {
  return beginStage({ ...state, failure: null, injectInput: "" }, "scan", config, rng, 0);
}

/** 倒计时推进：仅阶段内且未失败时扣减时间；归零即失败（可重试，不写任何存档）。 */
export function tickHacker(state: HackerGameState, deltaMs: number): HackerGameState {
  if (!isHackerStageActive(state.phase) || state.failure) return state;
  const delta = Number.isFinite(deltaMs) && deltaMs > 0 ? deltaMs : 0;
  if (delta === 0) return state;
  const timeLeftMs = Math.max(0, state.timeLeftMs - delta);
  if (timeLeftMs > 0) return { ...state, timeLeftMs };
  return failStage({ ...state, timeLeftMs: 0 }, timeoutFailureFor(state.phase));
}

/** 阶段①：点击开放端口节点；全部点亮后进入阶段②防火墙。 */
export function clickScanNode(
  state: HackerGameState,
  nodeId: string,
  config: ResolvedHackerConfig,
  rng: () => number = Math.random,
): HackerGameState {
  if (state.phase !== "scan" || state.failure) return state;
  const index = state.scanNodes.findIndex((node) => node.id === nodeId);
  if (index < 0) return state;
  const node = state.scanNodes[index] as HackerScanNode;
  if (!node.open || node.lit) return state;
  const scanNodes = state.scanNodes.map((item, i) => (i === index ? { ...item, lit: true } : item));
  const openNodes = scanNodes.filter((item) => item.open);
  if (openNodes.length > 0 && openNodes.every((item) => item.lit)) {
    return beginStage({ ...state, scanNodes }, "firewall", config, rng, state.attempt);
  }
  return { ...state, scanNodes };
}

/** 阶段②：点击防火墙节点。蜜罐/不匹配扣时（可能超时）；全部配对成功进入阶段③会话注入。 */
export function clickFirewallNode(
  state: HackerGameState,
  nodeId: string,
  config: ResolvedHackerConfig,
  rng: () => number = Math.random,
): HackerGameState {
  if (state.phase !== "firewall" || state.failure) return state;
  const node = state.firewallNodes.find((item) => item.id === nodeId);
  if (!node || node.matched) return state;

  const penalize = (feedback: "mismatch" | "honeypot"): HackerGameState => {
    const timeLeftMs = Math.max(0, state.timeLeftMs - FIREWALL_PENALTY_MS);
    const next: HackerGameState = {
      ...state,
      timeLeftMs,
      selectedFirewallId: null,
      firewallFeedback: feedback,
    };
    if (timeLeftMs <= 0) return failStage(next, "firewall-timeout");
    return next;
  };

  if (node.kind === "honeypot") return penalize("honeypot");

  const selectedId = state.selectedFirewallId;
  if (!selectedId) {
    return { ...state, selectedFirewallId: node.id, firewallFeedback: "none" };
  }
  if (selectedId === node.id) {
    return { ...state, selectedFirewallId: null, firewallFeedback: "none" };
  }
  const selected = state.firewallNodes.find((item) => item.id === selectedId);
  if (!selected || selected.kind !== "service" || node.pairId === null || selected.pairId !== node.pairId) {
    return penalize("mismatch");
  }

  const firewallNodes = state.firewallNodes.map((item) =>
    item.id === selectedId || item.id === node.id ? { ...item, matched: true } : item,
  );
  const serviceNodes = firewallNodes.filter((item) => item.kind === "service");
  if (serviceNodes.length > 0 && serviceNodes.every((item) => item.matched)) {
    return beginStage(
      { ...state, firewallNodes, selectedFirewallId: null, firewallFeedback: "none" },
      "inject",
      config,
      rng,
      state.attempt,
    );
  }
  return { ...state, firewallNodes, selectedFirewallId: null, firewallFeedback: "matched" };
}

/** 阶段③：更新短码输入（不判错，提交时才校验）。 */
export function setInjectInput(state: HackerGameState, value: string): HackerGameState {
  if (state.phase !== "inject" || state.failure) return state;
  if (state.injectInput === value) return state;
  return { ...state, injectInput: value };
}

/** 阶段③：提交短码。空输入不处理；不匹配 → 失败提示（可重试）；匹配 → 成功。 */
export function submitInjectCode(state: HackerGameState): HackerGameState {
  if (state.phase !== "inject" || state.failure) return state;
  const normalized = normalizeShortCode(state.injectInput);
  if (!normalized) return state;
  if (isShortCodeMatch(state.shortCode, state.injectInput)) {
    return { ...state, phase: "success", failure: null, timeLeftMs: 0, injectInput: "" };
  }
  return failStage(state, "code-mismatch");
}

/** 失败/超时后重试：从失败的阶段重新开始（新布局/新短码，倒计时重置）。 */
export function retryHacker(
  state: HackerGameState,
  config: ResolvedHackerConfig,
  rng: () => number = Math.random,
): HackerGameState {
  if (!state.failure) return state;
  const attempt = state.attempt + 1;
  const failure = state.failure;
  if (failure === "code-mismatch" || failure === "inject-timeout") {
    // 会话被丢弃：重新生成一局有效的新短码
    return beginStage({ ...state, shortCode: "" }, "inject", config, rng, attempt);
  }
  if (failure === "firewall-timeout") {
    return beginStage(state, "firewall", config, rng, attempt);
  }
  return beginStage(state, "scan", config, rng, attempt);
}

// ---------- 展示文案 ----------

export interface HackerStageGuide {
  stepLabel: string;
  title: string;
  guidance: string;
}

export function hackerStageGuide(phase: HackerPhase): HackerStageGuide | null {
  if (phase === "scan") {
    return { stepLabel: "[1/3]", title: "端口扫描", guidance: "在倒计时内点击所有闪烁的开放端口。" };
  }
  if (phase === "firewall") {
    return {
      stepLabel: "[2/3]",
      title: "防火墙",
      guidance: "匹配同一来源的端口对，避开蜜罐节点（红色）。错点扣 3 秒。",
    };
  }
  if (phase === "inject") {
    return { stepLabel: "[3/3]", title: "会话注入", guidance: "输入屏幕上显示的会话短码。" };
  }
  return null;
}

export function hackerFailureText(failure: HackerFailure | null): string {
  switch (failure) {
    case "scan-timeout":
      return "扫描超时。重新来一次？";
    case "firewall-timeout":
      return "规则拒绝。防火墙重置，再试一次。";
    case "inject-timeout":
      return "注入超时，会话被丢弃。重新来一次？";
    case "code-mismatch":
      return "短码不匹配，会话被丢弃。";
    default:
      return "连接中断。重新来一次？";
  }
}

export function hackerSecondsLeft(timeLeftMs: number): number {
  if (!Number.isFinite(timeLeftMs) || timeLeftMs <= 0) return 0;
  return Math.ceil(timeLeftMs / 1000);
}
