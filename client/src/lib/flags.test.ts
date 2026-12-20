import { describe, expect, it } from "vitest";
import { flagIsTrue, getHintLevel, matchesCondition, withHintLevel } from "./flags";

describe("flags 辅助", () => {
  it("flagIsTrue 仅严格等于 true 才为真", () => {
    expect(flagIsTrue({ a: true }, "a")).toBe(true);
    expect(flagIsTrue({ a: 1 }, "a")).toBe(false);
    expect(flagIsTrue({ a: "true" }, "a")).toBe(false);
    expect(flagIsTrue({}, "a")).toBe(false);
    expect(flagIsTrue(undefined, "a")).toBe(false);
  });

  it("getHintLevel 读取并清理非法值", () => {
    expect(getHintLevel({ hintLevels: { h1: 2 } }, "h1")).toBe(2);
    expect(getHintLevel({ hintLevels: { h1: -3 } }, "h1")).toBe(0);
    expect(getHintLevel({ hintLevels: { h1: "x" } }, "h1")).toBe(0);
    expect(getHintLevel({}, "h1")).toBe(0);
    expect(getHintLevel(null, "h1")).toBe(0);
  });

  it("withHintLevel 返回新对象不修改原数据", () => {
    const flags = { hintLevels: { h1: 1, bad: "x" } };
    const next = withHintLevel(flags, "h2", 2);
    expect(next).toEqual({ h1: 1, h2: 2 });
    expect(flags).toEqual({ hintLevels: { h1: 1, bad: "x" } });
    expect(withHintLevel(undefined, "h1", 1)).toEqual({ h1: 1 });
    expect(withHintLevel(flags, "h1", 3)).toEqual({ h1: 3 });
  });
});

describe("matchesCondition（flag:<name> 条件解析）", () => {
  it("无 condition 或非 flag 语法时始终可见", () => {
    expect(matchesCondition(undefined, {})).toBe(true);
    expect(matchesCondition(null, {})).toBe(true);
    expect(matchesCondition("", {})).toBe(true);
    expect(matchesCondition("other:xxx", {})).toBe(true);
  });

  it("flag:<name> 仅当对应 flag 严格为 true 时满足", () => {
    expect(matchesCondition("flag:demoFlag", { demoFlag: true })).toBe(true);
    expect(matchesCondition("flag:demoFlag", { demoFlag: false })).toBe(false);
    expect(matchesCondition("flag:demoFlag", { demoFlag: 1 })).toBe(false);
    expect(matchesCondition("flag:demoFlag", {})).toBe(false);
    expect(matchesCondition("flag:demoFlag", undefined)).toBe(false);
    expect(matchesCondition("flag: demoFlag ", { demoFlag: true })).toBe(true);
  });
});
