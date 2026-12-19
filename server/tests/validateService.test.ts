import { describe, expect, it } from "vitest";
import {
  isValidAnswer,
  parseValidateRequest,
  validateAnswer,
} from "../src/services/validateService.js";
import type { PuzzleAnswer } from "../src/types.js";

describe("validateAnswer - exact", () => {
  const answer: PuzzleAnswer = { type: "exact", value: "0215" };

  it("精确命中返回 true", () => {
    expect(validateAnswer(answer, "0215")).toBe(true);
  });

  it("区分大小写", () => {
    const alpha: PuzzleAnswer = { type: "exact", value: "AbC" };
    expect(validateAnswer(alpha, "AbC")).toBe(true);
    expect(validateAnswer(alpha, "abc")).toBe(false);
  });

  it("对 input 与答案值先 trim", () => {
    const spaced: PuzzleAnswer = { type: "exact", value: "  token  " };
    expect(validateAnswer(spaced, "  token\t")).toBe(true);
    expect(validateAnswer(answer, "  0215\n")).toBe(true);
    expect(validateAnswer(answer, "0 215")).toBe(false);
  });

  it("空字符串与错误值返回 false", () => {
    expect(validateAnswer(answer, "")).toBe(false);
    expect(validateAnswer(answer, "   ")).toBe(false);
    expect(validateAnswer(answer, "02150")).toBe(false);
  });
});

describe("validateAnswer - ci-exact", () => {
  const answer: PuzzleAnswer = { type: "ci-exact", value: "Sys_2003LIN" };

  it("忽略大小写", () => {
    expect(validateAnswer(answer, "sys_2003lin")).toBe(true);
    expect(validateAnswer(answer, "SYS_2003LIN")).toBe(true);
    expect(validateAnswer(answer, "Sys_2003Lin")).toBe(true);
  });

  it("先 trim 再比较", () => {
    expect(validateAnswer(answer, "  sys_2003lin  ")).toBe(true);
  });

  it("错误值返回 false", () => {
    expect(validateAnswer(answer, "sys_2003lin ")).toBe(true);
    expect(validateAnswer(answer, "sys_2003lin_")).toBe(false);
    expect(validateAnswer(answer, "")).toBe(false);
  });

  it("中文与英文混合（贝克街221B）大小写不敏感", () => {
    const answer2: PuzzleAnswer = { type: "ci-exact", value: "贝克街221B" };
    expect(validateAnswer(answer2, "贝克街221b")).toBe(true);
    expect(validateAnswer(answer2, " 贝克街221B ")).toBe(true);
    expect(validateAnswer(answer2, "贝克街221")).toBe(false);
  });

  it("用户名:密码 组合（zhouyi:oldtrafford）", () => {
    const answer3: PuzzleAnswer = { type: "ci-exact", value: "zhouyi:oldtrafford" };
    expect(validateAnswer(answer3, "ZhouYi:OldTrafford")).toBe(true);
    expect(validateAnswer(answer3, "zhouyi:oldtrafford")).toBe(true);
    expect(validateAnswer(answer3, "zhouyi")).toBe(false);
    expect(validateAnswer(answer3, ":oldtrafford")).toBe(false);
  });

  it("pz-ddos-stop（STOP，大小写不敏感）", () => {
    const stop: PuzzleAnswer = { type: "ci-exact", value: "STOP" };
    expect(validateAnswer(stop, "STOP")).toBe(true);
    expect(validateAnswer(stop, "stop")).toBe(true);
    expect(validateAnswer(stop, "Stop")).toBe(true);
    expect(validateAnswer(stop, "  stop  ")).toBe(true);
    expect(validateAnswer(stop, "STPO")).toBe(false);
    expect(validateAnswer(stop, "STAR")).toBe(false);
    expect(validateAnswer(stop, "... - --- .--.")).toBe(false);
    expect(validateAnswer(stop, "")).toBe(false);
  });
});

describe("validateAnswer - oneOf", () => {
  const owner: PuzzleAnswer = {
    type: "oneOf",
    values: ["0713hello-world", "0713hello world"],
    ignoreCase: true,
  };

  it("命中任一值即成功（含两个变体与大小写）", () => {
    expect(validateAnswer(owner, "0713hello-world")).toBe(true);
    expect(validateAnswer(owner, "0713hello world")).toBe(true);
    expect(validateAnswer(owner, "0713HELLO-WORLD")).toBe(true);
    expect(validateAnswer(owner, "  0713Hello World  ")).toBe(true);
  });

  it("未命中返回 false", () => {
    expect(validateAnswer(owner, "0713hello_world")).toBe(false);
    expect(validateAnswer(owner, "hello-world0713")).toBe(false);
    expect(validateAnswer(owner, "")).toBe(false);
  });

  it("ignoreCase 默认 true", () => {
    const defaultAnswer: PuzzleAnswer = { type: "oneOf", values: ["Alpha", "Beta"] };
    expect(validateAnswer(defaultAnswer, "ALPHA")).toBe(true);
    expect(validateAnswer(defaultAnswer, "beta")).toBe(true);
    expect(validateAnswer(defaultAnswer, "gamma")).toBe(false);
  });

  it("ignoreCase 显式 false 时区分大小写", () => {
    const sensitive: PuzzleAnswer = { type: "oneOf", values: ["Alpha", "Beta"], ignoreCase: false };
    expect(validateAnswer(sensitive, "Alpha")).toBe(true);
    expect(validateAnswer(sensitive, "alpha")).toBe(false);
    expect(validateAnswer(sensitive, "BETA")).toBe(false);
  });
});

describe("validateAnswer - regex", () => {
  it("基础正则匹配（先 trim）", () => {
    const answer: PuzzleAnswer = { type: "regex", pattern: "^code-\\d{3}$" };
    expect(validateAnswer(answer, "code-123")).toBe(true);
    expect(validateAnswer(answer, "  code-456  ")).toBe(true);
    expect(validateAnswer(answer, "code-12")).toBe(false);
  });

  it("支持 flags（i）", () => {
    const answer: PuzzleAnswer = { type: "regex", pattern: "^hello$", flags: "i" };
    expect(validateAnswer(answer, "HeLLo")).toBe(true);
    expect(validateAnswer(answer, "hello world")).toBe(false);
  });

  it("每次调用新建 RegExp，重复校验不受 lastIndex 影响", () => {
    const answer: PuzzleAnswer = { type: "regex", pattern: "a", flags: "g" };
    expect(validateAnswer(answer, "a")).toBe(true);
    expect(validateAnswer(answer, "a")).toBe(true);
    expect(validateAnswer(answer, "a")).toBe(true);
  });

  it("非法正则返回 false 而不抛异常", () => {
    const broken: PuzzleAnswer = { type: "regex", pattern: "([a-z" };
    expect(validateAnswer(broken, "abc")).toBe(false);
  });
});

describe("isValidAnswer", () => {
  it("接受 4 种合法校验器", () => {
    expect(isValidAnswer({ type: "exact", value: "x" })).toBe(true);
    expect(isValidAnswer({ type: "ci-exact", value: "x" })).toBe(true);
    expect(isValidAnswer({ type: "oneOf", values: ["a", "b"] })).toBe(true);
    expect(isValidAnswer({ type: "oneOf", values: ["a"], ignoreCase: false })).toBe(true);
    expect(isValidAnswer({ type: "regex", pattern: "^a+$", flags: "i" })).toBe(true);
  });

  it("拒绝非法结构", () => {
    expect(isValidAnswer(null)).toBe(false);
    expect(isValidAnswer([])).toBe(false);
    expect(isValidAnswer({ type: "unknown", value: "x" })).toBe(false);
    expect(isValidAnswer({ type: "exact" })).toBe(false);
    expect(isValidAnswer({ type: "exact", value: "  " })).toBe(false);
    expect(isValidAnswer({ type: "ci-exact", value: 123 })).toBe(false);
    expect(isValidAnswer({ type: "oneOf", values: [] })).toBe(false);
    expect(isValidAnswer({ type: "oneOf", values: ["a", 1] })).toBe(false);
    expect(isValidAnswer({ type: "oneOf", values: ["a"], ignoreCase: "yes" })).toBe(false);
    expect(isValidAnswer({ type: "regex", pattern: "[" })).toBe(false);
    expect(isValidAnswer({ type: "regex", pattern: 1 })).toBe(false);
  });
});

describe("parseValidateRequest", () => {
  it("解析合法请求体（字段为 input）", () => {
    expect(parseValidateRequest({ puzzleId: "pz-owner-password", input: "0713hello-world" })).toEqual({
      puzzleId: "pz-owner-password",
      input: "0713hello-world",
    });
  });

  it("input 允许空字符串（交由校验返回 false）", () => {
    expect(parseValidateRequest({ puzzleId: "pz-encrypted-memo", input: "" })).toEqual({
      puzzleId: "pz-encrypted-memo",
      input: "",
    });
  });

  it("缺少或非字符串字段返回 null", () => {
    expect(parseValidateRequest(undefined)).toBeNull();
    expect(parseValidateRequest(null)).toBeNull();
    expect(parseValidateRequest([])).toBeNull();
    expect(parseValidateRequest("string")).toBeNull();
    expect(parseValidateRequest({ input: "x" })).toBeNull();
    expect(parseValidateRequest({ puzzleId: "p" })).toBeNull();
    expect(parseValidateRequest({ puzzleId: "p", answer: "x" })).toBeNull();
    expect(parseValidateRequest({ puzzleId: 1, input: "x" })).toBeNull();
    expect(parseValidateRequest({ puzzleId: "p", input: 1 })).toBeNull();
    expect(parseValidateRequest({ puzzleId: "p", input: null })).toBeNull();
    expect(parseValidateRequest({ puzzleId: "p", input: ["x"] })).toBeNull();
  });

  it("puzzleId 为空白时返回 null", () => {
    expect(parseValidateRequest({ puzzleId: "", input: "x" })).toBeNull();
    expect(parseValidateRequest({ puzzleId: "   ", input: "x" })).toBeNull();
  });
});
