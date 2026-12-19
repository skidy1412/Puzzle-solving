import { describe, expect, it } from "vitest";
import { flagIsTrue, getHintLevel, withHintLevel } from "./flags";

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
