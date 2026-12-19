import { describe, expect, it } from "vitest";
import { MAX_STATE_BYTES, validateStatePayload } from "../src/services/stateValidator.js";

describe("validateStatePayload", () => {
  it("接受合法的 state JSON 对象", () => {
    const result = validateStatePayload({
      state: { schemaVersion: 1, currentChapterId: "chapter-01", chapters: {} },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state).toEqual({ schemaVersion: 1, currentChapterId: "chapter-01", chapters: {} });
      expect(result.bytes).toBeLessThanOrEqual(MAX_STATE_BYTES);
    }
  });

  it("接受空对象 state", () => {
    const result = validateStatePayload({ state: {} });
    expect(result.ok).toBe(true);
  });

  it("拒绝非对象请求体", () => {
    expect(validateStatePayload(undefined).ok).toBe(false);
    expect(validateStatePayload(null).ok).toBe(false);
    expect(validateStatePayload([]).ok).toBe(false);
    expect(validateStatePayload("string").ok).toBe(false);
    expect(validateStatePayload(123).ok).toBe(false);
  });

  it("拒绝缺失或非对象的 state（数组 / null / 原始值）", () => {
    expect(validateStatePayload({}).ok).toBe(false);
    expect(validateStatePayload({ state: null }).ok).toBe(false);
    expect(validateStatePayload({ state: [] }).ok).toBe(false);
    expect(validateStatePayload({ state: "text" }).ok).toBe(false);
    expect(validateStatePayload({ state: 42 }).ok).toBe(false);
    expect(validateStatePayload({ state: true }).ok).toBe(false);
    expect(validateStatePayload({ state: { nested: [1, 2] }, extra: "ignored" }).ok).toBe(true);
  });

  it("恰好 256KB 接受，超过 1 字节拒绝", () => {
    // {"a":""} 序列化后为 8 个 ASCII 字节
    const overhead = Buffer.byteLength(JSON.stringify({ a: "" }), "utf8");
    const exactValue = "x".repeat(MAX_STATE_BYTES - overhead);
    const exact = validateStatePayload({ state: { a: exactValue } });
    expect(exact.ok).toBe(true);
    if (exact.ok) expect(exact.bytes).toBe(MAX_STATE_BYTES);

    const overValue = "x".repeat(MAX_STATE_BYTES - overhead + 1);
    const over = validateStatePayload({ state: { a: overValue } });
    expect(over.ok).toBe(false);
  });

  it("按 UTF-8 字节数计算大小（中文 3 字节）", () => {
    // 字符数 < 256KB，但 UTF-8 字节数超过上限
    const chinese = "中".repeat(90_000);
    expect(chinese.length).toBeLessThan(MAX_STATE_BYTES);
    const result = validateStatePayload({ state: { notes: chinese } });
    expect(result.ok).toBe(false);
  });

  it("拒绝明显超过 256KB 的 state", () => {
    const big = "y".repeat(300 * 1024);
    const result = validateStatePayload({ state: { notes: big } });
    expect(result.ok).toBe(false);
  });
});
