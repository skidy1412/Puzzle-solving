/**
 * 黑客控制台第 4 阶段“密钥破解”数学题（T-423）纯逻辑：
 * 黑客/密码学向题型（rsa / xor / congruence / checksum / radix；T-434 增加 modinv 模逆），
 * 题目与答案由算法在运行时确定性生成（可注入 rng，便于测试）；不依赖真实网络/命令，
 * 不在源码中硬编码任何题目的答案常量。
 * 难度：中等（纸笔约 30 秒可算）——RSA 素数对 11..31 且 φ 在 120~300、d ≤ 100；同余 m ≤ 29；hex 均为两位。
 */

export type HackerMathType = "rsa" | "xor" | "congruence" | "checksum" | "radix" | "modinv";

/** 第一章黑客控制台原有 5 类题型（T-423；第一章默认题型保持不变）。 */
export const HACKER_MATH_TYPES: readonly HackerMathType[] = [
  "rsa",
  "xor",
  "congruence",
  "checksum",
  "radix",
];

/** T-434：全部 6 类题型（含 modinv 模逆），供第二章入侵程序“密钥破解”缺省题型使用。 */
export const HACKER_MATH_ALL_TYPES: readonly HackerMathType[] = [...HACKER_MATH_TYPES, "modinv"];

export type HackerMathAnswerFormat = "decimal" | "hex";

export interface HackerMathQuestion {
  type: HackerMathType;
  /** 题面文本（可含换行）。 */
  prompt: string;
  /** 规范答案：十进制纯数字或两位大写十六进制（运行时由算法计算）。 */
  answer: string;
  answerFormat: HackerMathAnswerFormat;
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

function pick<T>(items: readonly T[], rng: () => number): T {
  return items[randomInt(rng, items.length)] as T;
}

// ---------- 数论辅助 ----------

export function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x;
}

/** 模逆：返回满足 a·x ≡ 1 (mod m) 的唯一 x（0 < x < m）；不互素时返回 0。 */
export function modInverse(a: number, m: number): number {
  if (m <= 1) return 0;
  const base = ((a % m) + m) % m;
  let t = 0;
  let newT = 1;
  let r = m;
  let newR = base;
  while (newR !== 0) {
    const q = Math.floor(r / newR);
    const nextT = t - q * newT;
    t = newT;
    newT = nextT;
    const nextR = r - q * newR;
    r = newR;
    newR = nextR;
  }
  if (r !== 1) return 0;
  return ((t % m) + m) % m;
}

// ---------- 各题型生成 ----------

/** RSA 素数对：互不相同、均在 11..31，且 φ=(p-1)(q-1) 在 120..300（n=p*q ≤ 341）。 */
const RSA_PRIME_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [11, 13],
  [11, 17],
  [11, 19],
  [11, 23],
  [11, 29],
  [11, 31],
  [13, 17],
  [13, 19],
  [13, 23],
  [17, 19],
];
/** 公钥指数候选：小整数，满足 gcd(e, φ)=1 且对应 d 尽量小（手算友好）。 */
const RSA_E_CANDIDATES: readonly number[] = [3, 5, 7, 11, 13, 17];
/** 私钥 d 的手算上限（优先选择 d ≤ 100 的 e）。 */
const RSA_MAX_D = 100;

const CONGRUENCE_MODULI: readonly number[] = [17, 19, 23, 26, 29];

function toHex2(value: number): string {
  return value.toString(16).toUpperCase().padStart(2, "0");
}

function generateRsa(rng: () => number): HackerMathQuestion {
  const pair = pick(RSA_PRIME_PAIRS, rng);
  const [p, q] = pair;
  const phi = (p - 1) * (q - 1);
  const coprime = RSA_E_CANDIDATES.filter((e) => gcd(e, phi) === 1);
  const smallD = coprime.filter((e) => {
    const d = modInverse(e, phi);
    return d > 0 && d <= RSA_MAX_D;
  });
  const e = pick(smallD.length > 0 ? smallD : coprime, rng);
  const d = modInverse(e, phi);
  return {
    type: "rsa",
    prompt: `RSA 小练习：已知 p = ${p}，q = ${q}，e = ${e}，φ(n) = (p − 1)(q − 1)。\n求私钥 d（满足 e·d ≡ 1 (mod φ(n))，0 < d < φ(n)）。`,
    answer: String(d),
    answerFormat: "decimal",
  };
}

function generateXor(rng: () => number): HackerMathQuestion {
  let a = 0x10 + randomInt(rng, 0x70); // 0x10..0x7F
  let b = 0x10 + randomInt(rng, 0x70);
  for (let tries = 0; tries < 8 && a === b; tries += 1) {
    b = 0x10 + randomInt(rng, 0x70);
  }
  const answer = toHex2(a ^ b);
  return {
    type: "xor",
    prompt: `求 0x${toHex2(a)} ⊕ 0x${toHex2(b)}（按位异或，用两位十六进制作答）。`,
    answer,
    answerFormat: "hex",
  };
}

function generateCongruence(rng: () => number): HackerMathQuestion {
  const m = pick(CONGRUENCE_MODULI, rng);
  const aCandidates: number[] = [];
  for (let a = 2; a < m; a += 1) {
    if (gcd(a, m) === 1) aCandidates.push(a);
  }
  const a = pick(aCandidates, rng);
  const b = 1 + randomInt(rng, m - 1); // 1..m-1
  const x = (b * modInverse(a, m)) % m;
  return {
    type: "congruence",
    prompt: `解同余方程 ${a}x ≡ ${b} (mod ${m})，求满足 0 ≤ x < ${m} 的唯一解 x。`,
    answer: String(x),
    answerFormat: "decimal",
  };
}

function generateChecksum(rng: () => number): HackerMathQuestion {
  const bytes: number[] = [];
  let checksum = 0;
  for (let i = 0; i < 4; i += 1) {
    const value = randomInt(rng, 0x100); // 0x00..0xFF
    bytes.push(value);
    checksum ^= value;
  }
  return {
    type: "checksum",
    prompt: `计算 4 个字节的异或校验和：${bytes
      .map((value) => `0x${toHex2(value)}`)
      .join(" ")}（用两位十六进制作答）。`,
    answer: toHex2(checksum),
    answerFormat: "hex",
  };
}

function generateRadix(rng: () => number): HackerMathQuestion {
  const value = 0x10 + randomInt(rng, 0xf0); // 16..255
  const direction = randomInt(rng, 2);
  if (direction === 0) {
    return {
      type: "radix",
      prompt: `进制转换：十六进制 0x${toHex2(value)} 等于十进制多少？`,
      answer: String(value),
      answerFormat: "decimal",
    };
  }
  return {
    type: "radix",
    prompt: `进制转换：十进制 ${value} 的十六进制是？（用两位十六进制作答）`,
    answer: toHex2(value),
    answerFormat: "hex",
  };
}

/** T-434：模逆题——求 a 在模 m 下的乘法逆元 x（0 < x < m），a 与 m 互素；答案运行时计算。 */
function generateModInv(rng: () => number): HackerMathQuestion {
  const m = pick(CONGRUENCE_MODULI, rng);
  const aCandidates: number[] = [];
  for (let a = 2; a < m; a += 1) {
    if (gcd(a, m) === 1) aCandidates.push(a);
  }
  const a = pick(aCandidates, rng);
  const x = modInverse(a, m);
  return {
    type: "modinv",
    prompt: `求 ${a} 在模 ${m} 下的乘法逆元 x（0 < x < ${m}）：\n满足 ${a} · x ≡ 1 (mod ${m})。`,
    answer: String(x),
    answerFormat: "decimal",
  };
}

/** 生成单道指定题型的题目（答案由算法计算）。 */
export function generateHackerMathQuestion(
  type: HackerMathType,
  rng: () => number = Math.random,
): HackerMathQuestion {
  switch (type) {
    case "rsa":
      return generateRsa(rng);
    case "xor":
      return generateXor(rng);
    case "congruence":
      return generateCongruence(rng);
    case "checksum":
      return generateChecksum(rng);
    case "radix":
      return generateRadix(rng);
    case "modinv":
      return generateModInv(rng);
    default:
      return generateXor(rng);
  }
}

/**
 * 生成一批题目：从 types 中随机抽取；types 数量足够时尽量各题题型不同（按洗牌后的轮次取），
 * types 只有 1 类时允许同类重复，但尽可能避免与已有题面完全相同。
 */
export function generateHackerMathBatch(
  types: readonly HackerMathType[],
  count: number,
  rng: () => number = Math.random,
): HackerMathQuestion[] {
  const pool: HackerMathType[] = types.length > 0 ? [...types] : [...HACKER_MATH_ALL_TYPES];
  const total = Math.max(1, Math.floor(Number.isFinite(count) ? count : 2));
  const order: HackerMathType[] = [];
  while (order.length < total) {
    order.push(...shuffle(pool, rng));
  }
  const questions: HackerMathQuestion[] = [];
  for (let i = 0; i < total; i += 1) {
    const type = order[i] as HackerMathType;
    let question = generateHackerMathQuestion(type, rng);
    for (let tries = 0; tries < 8 && questions.some((item) => item.prompt === question.prompt); tries += 1) {
      question = generateHackerMathQuestion(type, rng);
    }
    questions.push(question);
  }
  return questions;
}

// ---------- 答案判定 ----------

function stripLeadingZeros(value: string): string {
  const stripped = value.replace(/^0+/, "");
  return stripped.length > 0 ? stripped : "0";
}

/**
 * 判定玩家输入是否与题目答案等价：
 * - 忽略前后与内部空白、不区分大小写；空串一律判错。
 * - 十进制：仅接受数字，忽略前导零。
 * - 十六进制：可选 `0x` 前缀、允许一位时补零（如 `a` 与 `0a` 等价）、忽略前导零。
 */
export function checkMathAnswer(question: HackerMathQuestion, input: string): boolean {
  if (typeof input !== "string") return false;
  const compact = input.replace(/\s+/g, "").toLowerCase();
  if (compact.length === 0) return false;
  const expectedRaw = question.answer.trim().toLowerCase();
  if (question.answerFormat === "hex") {
    const typed = compact.replace(/^0x/, "");
    const expected = expectedRaw.replace(/^0x/, "");
    if (!/^[0-9a-f]+$/.test(typed) || !/^[0-9a-f]+$/.test(expected)) return false;
    return stripLeadingZeros(typed) === stripLeadingZeros(expected);
  }
  if (!/^\d+$/.test(compact) || !/^\d+$/.test(expectedRaw)) return false;
  return stripLeadingZeros(compact) === stripLeadingZeros(expectedRaw);
}
