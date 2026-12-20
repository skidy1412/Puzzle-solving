import { describe, expect, it } from "vitest";
import {
  HACKER_MATH_ALL_TYPES,
  HACKER_MATH_TYPES,
  checkMathAnswer,
  generateHackerMathBatch,
  generateHackerMathQuestion,
  gcd,
  modInverse,
  type HackerMathQuestion,
  type HackerMathType,
} from "./hackerMath";

/** 可复现的伪随机数生成器（仅供测试注入）。 */
function makeRng(seed = 42): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function isPrime(value: number): boolean {
  if (value < 2) return false;
  for (let i = 2; i * i <= value; i += 1) {
    if (value % i === 0) return false;
  }
  return true;
}

function fromHex(value: string): number {
  return Number.parseInt(value, 16);
}

function toHex2(value: number): string {
  return value.toString(16).toUpperCase().padStart(2, "0");
}

describe("数论辅助", () => {
  it("gcd 计算正确", () => {
    expect(gcd(3, 120)).toBe(3);
    expect(gcd(7, 120)).toBe(1);
    expect(gcd(0, 5)).toBe(5);
    expect(gcd(48, 18)).toBe(6);
  });

  it("modInverse 返回 0<x<m 的唯一模逆；不互素返回 0", () => {
    for (let m = 5; m <= 60; m += 1) {
      for (let a = 1; a < m; a += 1) {
        const inv = modInverse(a, m);
        if (gcd(a, m) === 1) {
          expect(inv).toBeGreaterThan(0);
          expect(inv).toBeLessThan(m);
          expect((a * inv) % m).toBe(1);
        } else {
          expect(inv).toBe(0);
        }
      }
    }
  });
});

describe("题型生成属性（注入 RNG，跨多个种子验证）", () => {
  it("rsa：p/q 为 11..31 内不同素数、φ 在 120..300、gcd(e,φ)=1、e·d ≡ 1 mod φ(n) 且 0<d<φ、d≤100", () => {
    const rng = makeRng(101);
    const seenD = new Set<number>();
    for (let i = 0; i < 200; i += 1) {
      const q = generateHackerMathQuestion("rsa", rng);
      expect(q.type).toBe("rsa");
      expect(q.answerFormat).toBe("decimal");
      const m = /p = (\d+)，q = (\d+)，e = (\d+)/.exec(q.prompt);
      expect(m).not.toBeNull();
      const p = Number(m![1]);
      const qq = Number(m![2]);
      const e = Number(m![3]);
      expect(p).not.toBe(qq);
      expect(isPrime(p)).toBe(true);
      expect(isPrime(qq)).toBe(true);
      expect(p).toBeGreaterThanOrEqual(11);
      expect(p).toBeLessThanOrEqual(31);
      expect(qq).toBeGreaterThanOrEqual(11);
      expect(qq).toBeLessThanOrEqual(31);
      expect(p * qq).toBeLessThanOrEqual(900);
      const phi = (p - 1) * (qq - 1);
      expect(phi).toBeGreaterThanOrEqual(120);
      expect(phi).toBeLessThanOrEqual(300);
      expect(gcd(e, phi)).toBe(1);
      expect(e).toBeGreaterThan(1);
      expect(e).toBeLessThan(phi);
      expect(q.answer).toMatch(/^\d+$/);
      const d = Number(q.answer);
      expect(d).toBeGreaterThan(0);
      expect(d).toBeLessThan(phi);
      expect(d).toBeLessThanOrEqual(100);
      expect((e * d) % phi).toBe(1);
      seenD.add(d);
    }
    // 题目有变化（不是固定常量题）
    expect(seenD.size).toBeGreaterThan(1);
  });

  it("xor：两个 0x10..0x7F 操作数，答案为两位大写十六进制异或结果", () => {
    const rng = makeRng(202);
    const seen = new Set<string>();
    for (let i = 0; i < 100; i += 1) {
      const q = generateHackerMathQuestion("xor", rng);
      expect(q.type).toBe("xor");
      expect(q.answerFormat).toBe("hex");
      const m = /0x([0-9A-F]{2}) ⊕ 0x([0-9A-F]{2})/.exec(q.prompt);
      expect(m).not.toBeNull();
      const a = fromHex(m![1]!);
      const b = fromHex(m![2]!);
      expect(a).toBeGreaterThanOrEqual(0x10);
      expect(a).toBeLessThanOrEqual(0x7f);
      expect(b).toBeGreaterThanOrEqual(0x10);
      expect(b).toBeLessThanOrEqual(0x7f);
      expect(q.answer).toMatch(/^[0-9A-F]{2}$/);
      expect(q.answer).toBe(toHex2(a ^ b));
      seen.add(q.prompt);
    }
    expect(seen.size).toBeGreaterThan(10);
  });

  it("congruence：m 在 {17,19,23,26,29}、gcd(a,m)=1、0≤x<m 且 a·x ≡ b (mod m)", () => {
    const rng = makeRng(303);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i += 1) {
      const q = generateHackerMathQuestion("congruence", rng);
      expect(q.type).toBe("congruence");
      expect(q.answerFormat).toBe("decimal");
      const m = /(\d+)x ≡ (\d+) \(mod (\d+)\)/.exec(q.prompt);
      expect(m).not.toBeNull();
      const a = Number(m![1]);
      const b = Number(m![2]);
      const mod = Number(m![3]);
      expect([17, 19, 23, 26, 29]).toContain(mod);
      expect(mod).toBeLessThanOrEqual(29);
      expect(gcd(a, mod)).toBe(1);
      expect(a).toBeGreaterThanOrEqual(2);
      expect(a).toBeLessThan(mod);
      expect(b).toBeGreaterThanOrEqual(1);
      expect(b).toBeLessThan(mod);
      expect(q.answer).toMatch(/^\d+$/);
      const x = Number(q.answer);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(mod);
      expect((a * x) % mod).toBe(b % mod);
      seen.add(x);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it("checksum：4 个 0x00..0xFF 字节，答案为两位大写十六进制异或校验和", () => {
    const rng = makeRng(404);
    for (let i = 0; i < 120; i += 1) {
      const q = generateHackerMathQuestion("checksum", rng);
      expect(q.type).toBe("checksum");
      expect(q.answerFormat).toBe("hex");
      const bytes = [...q.prompt.matchAll(/0x([0-9A-F]{2})/g)].map((m) => fromHex(m[1]!));
      expect(bytes).toHaveLength(4);
      const expected = bytes.reduce((acc, value) => acc ^ value, 0);
      expect(q.answer).toBe(toHex2(expected));
    }
  });

  it("radix：十六进制→十进制或十进制→十六进制，题面明确进制且答案对应正确", () => {
    const rng = makeRng(505);
    const formats = new Set<string>();
    for (let i = 0; i < 120; i += 1) {
      const q = generateHackerMathQuestion("radix", rng);
      expect(q.type).toBe("radix");
      const toDec = /十六进制 0x([0-9A-F]{2}) 等于十进制多少/.exec(q.prompt);
      const toHex = /十进制 (\d+) 的十六进制是/.exec(q.prompt);
      expect(toDec !== null || toHex !== null).toBe(true);
      if (toDec) {
        expect(q.answerFormat).toBe("decimal");
        expect(Number(q.answer)).toBe(fromHex(toDec[1]!));
      } else {
        expect(q.answerFormat).toBe("hex");
        expect(toHex).not.toBeNull();
        expect(q.answer).toBe(toHex2(Number(toHex![1])));
      }
      formats.add(q.answerFormat);
    }
    expect(formats.size).toBe(2);
  });

  it("modinv（T-434）：m 在 {17,19,23,26,29}、gcd(a,m)=1、0<x<m、唯一且 a·x ≡ 1 (mod m)", () => {
    const rng = makeRng(606);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i += 1) {
      const q = generateHackerMathQuestion("modinv", rng);
      expect(q.type).toBe("modinv");
      expect(q.answerFormat).toBe("decimal");
      expect(q.prompt).toContain("乘法逆元");
      const m = /求 (\d+) 在模 (\d+) 下的乘法逆元 x（0 < x < (\d+)）/.exec(q.prompt);
      expect(m).not.toBeNull();
      const a = Number(m![1]);
      const mod = Number(m![2]);
      expect(Number(m![3])).toBe(mod);
      expect([17, 19, 23, 26, 29]).toContain(mod);
      expect(a).toBeGreaterThanOrEqual(2);
      expect(a).toBeLessThan(mod);
      expect(gcd(a, mod)).toBe(1);
      expect(q.answer).toMatch(/^\d+$/);
      const x = Number(q.answer);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(mod);
      expect((a * x) % mod).toBe(1);
      // 唯一性：0 < y < m 中只有 x 满足 a·y ≡ 1 (mod m)
      const solutions: number[] = [];
      for (let y = 1; y < mod; y += 1) {
        if ((a * y) % mod === 1) solutions.push(y);
      }
      expect(solutions).toEqual([x]);
      seen.add(x);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it("modinv：非法/极端 RNG 返回值不产生 NaN 题目或非法答案", () => {
    for (const raw of [0, 1, Number.NaN, -5, 12]) {
      const q = generateHackerMathQuestion("modinv", () => raw);
      expect(q.prompt.length).toBeGreaterThan(0);
      expect(q.answer).toMatch(/^\d+$/);
      expect(checkMathAnswer(q, q.answer)).toBe(true);
    }
  });

  it("modinv：等价写法判对、明显错误值判错", () => {
    const rng = makeRng(616);
    for (let i = 0; i < 40; i += 1) {
      const q = generateHackerMathQuestion("modinv", rng);
      expect(checkMathAnswer(q, q.answer)).toBe(true);
      expect(checkMathAnswer(q, ` ${q.answer} `)).toBe(true);
      expect(checkMathAnswer(q, `0${q.answer}`)).toBe(true);
      expect(checkMathAnswer(q, String(Number(q.answer) + 1))).toBe(false);
      expect(checkMathAnswer(q, "")).toBe(false);
    }
  });

  it("同一随机序列生成结果可复现，不同种子结果不同", () => {
    for (const type of HACKER_MATH_TYPES) {
      const a = generateHackerMathQuestion(type, makeRng(777));
      const b = generateHackerMathQuestion(type, makeRng(777));
      expect(a).toEqual(b);
    }
    const prompts = new Set<string>();
    for (let seed = 1; seed <= 20; seed += 1) {
      prompts.add(generateHackerMathQuestion("rsa", makeRng(seed)).prompt);
    }
    expect(prompts.size).toBeGreaterThan(1);
  });

  it("非法/极端 RNG 返回值不产生 NaN 题目或非法答案", () => {
    for (const raw of [0, 1, Number.NaN, -5, 12]) {
      const rng = (): number => raw;
      for (const type of HACKER_MATH_TYPES) {
        const q = generateHackerMathQuestion(type, rng);
        expect(q.prompt.length).toBeGreaterThan(0);
        expect(checkMathAnswer(q, q.answer)).toBe(true);
      }
    }
  });
});

describe("批量出题 generateHackerMathBatch", () => {
  it("默认 5 类中抽 2 题 → 题型互不相同", () => {
    for (let seed = 1; seed <= 30; seed += 1) {
      const batch = generateHackerMathBatch([...HACKER_MATH_TYPES], 2, makeRng(seed));
      expect(batch).toHaveLength(2);
      expect(new Set(batch.map((q) => q.type)).size).toBe(2);
      expect(batch.every((q) => HACKER_MATH_TYPES.includes(q.type))).toBe(true);
    }
  });

  it("types 只有 1 类时允许同类重复（题量 2）", () => {
    const batch = generateHackerMathBatch(["xor"], 2, makeRng(11));
    expect(batch).toHaveLength(2);
    expect(batch.every((q) => q.type === "xor")).toBe(true);
  });

  it("题量大于题型数时循环取题型，且尽量不重复完全相同题面", () => {
    const batch = generateHackerMathBatch(["rsa", "xor"], 4, makeRng(17));
    expect(batch).toHaveLength(4);
    expect(batch.filter((q) => q.type === "rsa")).toHaveLength(2);
    expect(batch.filter((q) => q.type === "xor")).toHaveLength(2);
    const prompts = batch.map((q) => q.prompt);
    expect(new Set(prompts).size).toBe(prompts.length);

    const single = generateHackerMathBatch(["rsa"], 3, makeRng(19));
    expect(single).toHaveLength(3);
    expect(single.every((q) => q.type === "rsa")).toBe(true);
  });

  it("T-434：types 含 modinv 时可生成 modinv 题；types 为空时从全部 6 类中抽取", () => {
    const batch = generateHackerMathBatch(["modinv", "xor"], 2, makeRng(23));
    expect(batch).toHaveLength(2);
    expect(new Set(batch.map((q) => q.type))).toEqual(new Set(["modinv", "xor"]));
    const modinvQuestion = batch.find((q) => q.type === "modinv");
    expect(modinvQuestion).toBeDefined();
    expect(checkMathAnswer(modinvQuestion!, modinvQuestion!.answer)).toBe(true);

    for (let seed = 1; seed <= 20; seed += 1) {
      const fallback = generateHackerMathBatch([], 2, makeRng(seed));
      expect(fallback).toHaveLength(2);
      expect(fallback.every((q) => HACKER_MATH_ALL_TYPES.includes(q.type))).toBe(true);
      expect(new Set(fallback.map((q) => q.type)).size).toBe(2);
    }
  });

  it("依据注入 RNG 确定性可复现", () => {
    const a = generateHackerMathBatch([...HACKER_MATH_TYPES], 2, makeRng(99));
    const b = generateHackerMathBatch([...HACKER_MATH_TYPES], 2, makeRng(99));
    expect(a).toEqual(b);
  });
});

describe("checkMathAnswer 规范化判定", () => {
  function decimalQuestion(answer: string): HackerMathQuestion {
    return { type: "congruence", prompt: "test", answer, answerFormat: "decimal" };
  }
  function hexQuestion(answer: string): HackerMathQuestion {
    return { type: "xor", prompt: "test", answer, answerFormat: "hex" };
  }

  it("十进制：trim、去所有空白、不区分前导零；拒绝空串与非法字符", () => {
    const q = decimalQuestion("23");
    expect(checkMathAnswer(q, "23")).toBe(true);
    expect(checkMathAnswer(q, " 23 ")).toBe(true);
    expect(checkMathAnswer(q, "2 3")).toBe(true);
    expect(checkMathAnswer(q, "023")).toBe(true);
    expect(checkMathAnswer(q, "24")).toBe(false);
    expect(checkMathAnswer(q, "")).toBe(false);
    expect(checkMathAnswer(q, "   ")).toBe(false);
    expect(checkMathAnswer(q, "0x17")).toBe(false);
    expect(checkMathAnswer(q, "abc")).toBe(false);
    expect(checkMathAnswer(q, "-23")).toBe(false);
    expect(checkMathAnswer(q, "23.0")).toBe(false);
    expect(checkMathAnswer(decimalQuestion("0"), "0")).toBe(true);
    expect(checkMathAnswer(decimalQuestion("0"), "00")).toBe(true);
    expect(checkMathAnswer(decimalQuestion("0"), "1")).toBe(false);
  });

  it("十六进制：容忍大小写、可选 0x 前缀、一位补零、内部空白；拒绝空串与非法字符", () => {
    const q = hexQuestion("0A");
    expect(checkMathAnswer(q, "0A")).toBe(true);
    expect(checkMathAnswer(q, "0a")).toBe(true);
    expect(checkMathAnswer(q, "a")).toBe(true);
    expect(checkMathAnswer(q, "A")).toBe(true);
    expect(checkMathAnswer(q, "0xa")).toBe(true);
    expect(checkMathAnswer(q, " 0X0a ")).toBe(true);
    expect(checkMathAnswer(q, "0 a")).toBe(true);
    expect(checkMathAnswer(q, "00a")).toBe(true);
    expect(checkMathAnswer(q, "0b")).toBe(false);
    expect(checkMathAnswer(q, "")).toBe(false);
    expect(checkMathAnswer(q, "   ")).toBe(false);
    expect(checkMathAnswer(q, "0x")).toBe(false);
    expect(checkMathAnswer(q, "zz")).toBe(false);
    expect(checkMathAnswer(q, "a0")).toBe(false);
    expect(checkMathAnswer(hexQuestion("FF"), "ff")).toBe(true);
    expect(checkMathAnswer(hexQuestion("FF"), "0xff")).toBe(true);
    expect(checkMathAnswer(hexQuestion("FF"), "f f")).toBe(true);
    expect(checkMathAnswer(hexQuestion("FF"), "0xfe")).toBe(false);
    expect(checkMathAnswer(hexQuestion("00"), "0")).toBe(true);
    expect(checkMathAnswer(hexQuestion("00"), "0x00")).toBe(true);
  });

  it("生成的题目：规范答案与各种等价写法均判对，明显错误值判错", () => {
    for (const type of HACKER_MATH_TYPES) {
      for (let seed = 1; seed <= 15; seed += 1) {
        const q = generateHackerMathQuestion(type, makeRng(seed));
        expect(checkMathAnswer(q, q.answer)).toBe(true);
        if (q.answerFormat === "hex") {
          expect(checkMathAnswer(q, `0x${q.answer.toLowerCase()}`)).toBe(true);
          expect(checkMathAnswer(q, q.answer.toLowerCase())).toBe(true);
        } else {
          expect(checkMathAnswer(q, ` ${q.answer} `)).toBe(true);
        }
        expect(checkMathAnswer(q, "")).toBe(false);
        expect(checkMathAnswer(q, "???")).toBe(false);
        const bogus = q.answerFormat === "hex" ? (q.answer === "FF" ? "00" : "FF") : String(Number(q.answer) + 1);
        expect(checkMathAnswer(q, bogus)).toBe(false);
      }
    }
  });

  it("非字符串输入判错（运行时防御）", () => {
    const q = decimalQuestion("5");
    expect(checkMathAnswer(q, null as unknown as string)).toBe(false);
    expect(checkMathAnswer(q, undefined as unknown as string)).toBe(false);
  });
});

describe("题型集合", () => {
  it("默认 5 类题型（第一章保持不变）", () => {
    expect([...HACKER_MATH_TYPES]).toEqual(["rsa", "xor", "congruence", "checksum", "radix"]);
    const types = new Set<HackerMathType>(HACKER_MATH_TYPES);
    expect(types.size).toBe(5);
  });

  it("T-434：全部题型 6 类（含 modinv）", () => {
    expect([...HACKER_MATH_ALL_TYPES]).toEqual([
      "rsa",
      "xor",
      "congruence",
      "checksum",
      "radix",
      "modinv",
    ]);
    expect(new Set<HackerMathType>(HACKER_MATH_ALL_TYPES).size).toBe(6);
  });
});
