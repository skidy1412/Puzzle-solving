import { describe, expect, it } from "vitest";
import {
  DEFAULT_DDOS_TIME_LIMIT_SEC,
  MORSE_CYCLE_PAUSE_MS,
  MORSE_DASH_MS,
  MORSE_DOT_MS,
  MORSE_LETTER_GAP_MS,
  MORSE_SYMBOL_GAP_MS,
  buildMorseSignalSteps,
  isDdosAttackActive,
  isDdosTimeoutReached,
  parseMorseLetters,
  resolveDdosMorse,
  resolveDdosPuzzleId,
  resolveDdosTimeLimitSec,
} from "./ddos";

describe("DDoS 攻击状态判定", () => {
  it("仅 ddosTriggered 为 true 且 ddosStopped 非 true 时生效", () => {
    expect(isDdosAttackActive(undefined)).toBe(false);
    expect(isDdosAttackActive({})).toBe(false);
    expect(isDdosAttackActive({ ddosStopped: true })).toBe(false);
    expect(isDdosAttackActive({ ddosTriggered: true })).toBe(true);
    expect(isDdosAttackActive({ ddosTriggered: true, ddosStopped: false })).toBe(true);
    expect(isDdosAttackActive({ ddosTriggered: true, ddosStopped: true })).toBe(false);
    expect(isDdosAttackActive({ ddosTriggered: "yes" })).toBe(false);
  });

  it("倒计时归零判定（超时计数入口）", () => {
    expect(isDdosTimeoutReached(0)).toBe(true);
    expect(isDdosTimeoutReached(-1)).toBe(true);
    expect(isDdosTimeoutReached(1)).toBe(false);
    expect(isDdosTimeoutReached(60)).toBe(false);
    expect(isDdosTimeoutReached(Number.NaN)).toBe(false);
  });
});

describe("DDoS 配置解析", () => {
  it("倒计时取正整数，否则回退默认 60 秒", () => {
    expect(resolveDdosTimeLimitSec(undefined)).toBe(DEFAULT_DDOS_TIME_LIMIT_SEC);
    expect(resolveDdosTimeLimitSec({ morse: "", puzzleId: "p" })).toBe(DEFAULT_DDOS_TIME_LIMIT_SEC);
    expect(resolveDdosTimeLimitSec({ morse: "", puzzleId: "p", timeLimitSec: 0 })).toBe(DEFAULT_DDOS_TIME_LIMIT_SEC);
    expect(resolveDdosTimeLimitSec({ morse: "", puzzleId: "p", timeLimitSec: -5 })).toBe(DEFAULT_DDOS_TIME_LIMIT_SEC);
    expect(resolveDdosTimeLimitSec({ morse: "", puzzleId: "p", timeLimitSec: Number.NaN })).toBe(DEFAULT_DDOS_TIME_LIMIT_SEC);
    expect(resolveDdosTimeLimitSec({ morse: "", puzzleId: "p", timeLimitSec: 25 })).toBe(25);
    expect(resolveDdosTimeLimitSec({ morse: "", puzzleId: "p", timeLimitSec: 12.2 })).toBe(13);
  });

  it("摩斯码与谜题 ID 从配置读取并去除空白", () => {
    expect(resolveDdosMorse(undefined)).toBe("");
    expect(resolveDdosMorse({ morse: "  .- -...  ", puzzleId: "p" })).toBe(".- -...");
    expect(resolveDdosPuzzleId({ morse: "", puzzleId: " custom-puzzle " })).toBe("custom-puzzle");
    expect(resolveDdosPuzzleId({ morse: "", puzzleId: "   " })).toBe("pz-ddos-stop");
    expect(resolveDdosPuzzleId(undefined)).toBe("pz-ddos-stop");
  });
});

describe("摩斯码解析与信号灯节奏", () => {
  it("按空白拆成字母组，只保留点划", () => {
    expect(parseMorseLetters("")).toEqual([]);
    expect(parseMorseLetters("   ")).toEqual([]);
    expect(parseMorseLetters(".- -...")).toEqual([
      { tokenIndex: 0, chars: [".", "-"] },
      { tokenIndex: 1, chars: ["-", ".", ".", "."] },
    ]);
    expect(parseMorseLetters(".- x -..")).toEqual([
      { tokenIndex: 0, chars: [".", "-"] },
      { tokenIndex: 2, chars: ["-", ".", "."] },
    ]);
  });

  it("点划时长、组内间隔与字母间隔符合规则", () => {
    const steps = buildMorseSignalSteps(".- -");
    expect(steps).toEqual([
      { kind: "on", durationMs: MORSE_DOT_MS, tokenIndex: 0, charIndex: 0 },
      { kind: "off", durationMs: MORSE_SYMBOL_GAP_MS, tokenIndex: null, charIndex: null },
      { kind: "on", durationMs: MORSE_DASH_MS, tokenIndex: 0, charIndex: 1 },
      { kind: "off", durationMs: MORSE_LETTER_GAP_MS, tokenIndex: null, charIndex: null },
      { kind: "on", durationMs: MORSE_DASH_MS, tokenIndex: 1, charIndex: 0 },
    ]);
    expect(buildMorseSignalSteps("")).toEqual([]);
    expect(MORSE_CYCLE_PAUSE_MS).toBeGreaterThan(MORSE_LETTER_GAP_MS);
  });
});
