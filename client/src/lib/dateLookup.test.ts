import { describe, expect, it, vi } from "vitest";
import type { DateLookupConfig, GameFile } from "../api/types";
import {
  DATE_LOOKUP_NETWORK_TEXT,
  findDateLookupFile,
  normalizeDateLookupInput,
  resolveDateLookupTarget,
  submitDateLookup,
} from "./dateLookup";

const config: DateLookupConfig = {
  puzzleId: "pz-fake-date",
  label: "按日期打开",
  placeholder: "如 04-01",
  notFoundText: "没有找到这一天的日志。",
  successFlag: "fakeGapSolved",
  extension: ".txt",
};

const visibleFiles: GameFile[] = [
  { id: "d-01", accountId: "u1", parentId: "work", type: "text", name: "04-01.txt", content: "a" },
  { id: "d-02", accountId: "u1", parentId: "work", type: "text", name: "04-02.txt", content: "b" },
  { id: "d-04", accountId: "u1", parentId: "work", type: "text", name: "04-04.txt", content: "c" },
];

const missingFile: GameFile = { id: "d-gap", accountId: "u1", parentId: "work", type: "text", name: "04-03.txt", content: "gap" };

describe("按日期打开：输入规范化与文件匹配", () => {
  it("trim 输入；空输入返回空串", () => {
    expect(normalizeDateLookupInput("  04-02  ")).toBe("04-02");
    expect(normalizeDateLookupInput("   ")).toBe("");
  });

  it("输入匹配现有文件名（输入 + extension），大小写不敏感；也可直接带扩展名", () => {
    expect(findDateLookupFile(visibleFiles, "04-02", ".txt")?.id).toBe("d-02");
    expect(findDateLookupFile(visibleFiles, " 04-02 ", ".txt")?.id).toBe("d-02");
    expect(findDateLookupFile(visibleFiles, "04-02.txt", ".txt")?.id).toBe("d-02");
    expect(findDateLookupFile(visibleFiles, "04-02.TXT", ".txt")?.id).toBe("d-02");
    expect(findDateLookupFile(visibleFiles, "04-03", ".txt")).toBeNull();
    expect(findDateLookupFile(visibleFiles, "", ".txt")).toBeNull();
    // 扩展名配置未带点也能匹配
    expect(findDateLookupFile(visibleFiles, "04-01", "txt")?.id).toBe("d-01");
  });

  it("resolveDateLookupTarget：空输入 / 命中原文件 / 未命中走校验", () => {
    expect(resolveDateLookupTarget(visibleFiles, "  ", ".txt")).toEqual({ kind: "empty" });
    const hit = resolveDateLookupTarget(visibleFiles, "04-04", ".txt");
    expect(hit.kind).toBe("open");
    if (hit.kind === "open") expect(hit.file.id).toBe("d-04");
    const miss = resolveDateLookupTarget(visibleFiles, " 04-03 ", ".txt");
    expect(miss).toEqual({ kind: "validate", input: "04-03" });
  });
});

describe("按日期打开：提交逻辑（直接校验，不经 store）", () => {
  it("输入已有日期时直接打开，不调用 validate", async () => {
    const validate = vi.fn(async () => ({ success: false }));
    const onSolved = vi.fn(() => null);
    const result = await submitDateLookup({ visibleFiles, input: "04-02", config, validate, onSolved });
    expect(result.kind).toBe("opened");
    if (result.kind === "opened") expect(result.file.id).toBe("d-02");
    expect(validate).not.toHaveBeenCalled();
    expect(onSolved).not.toHaveBeenCalled();
  });

  it("空输入直接忽略，不调用 validate", async () => {
    const validate = vi.fn(async () => ({ success: true }));
    const result = await submitDateLookup({ visibleFiles, input: "   ", config, validate, onSolved: () => null });
    expect(result).toEqual({ kind: "empty" });
    expect(validate).not.toHaveBeenCalled();
  });

  it("未命中时调用 validate：成功 → onSolved 并返回新出现的文件", async () => {
    const validate = vi.fn(async (puzzleId: string, input: string) => {
      expect(puzzleId).toBe("pz-fake-date");
      expect(input).toBe("04-03");
      return { success: true };
    });
    const onSolved = vi.fn(() => missingFile);
    const result = await submitDateLookup({ visibleFiles, input: " 04-03 ", config, validate, onSolved });
    expect(validate).toHaveBeenCalledTimes(1);
    expect(onSolved).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ kind: "solved", file: missingFile });
  });

  it("校验失败 → not_found（文案来自配置），不调用 onSolved", async () => {
    const validate = vi.fn(async () => ({ success: false }));
    const onSolved = vi.fn(() => missingFile);
    const result = await submitDateLookup({ visibleFiles, input: "04-99", config, validate, onSolved });
    expect(result).toEqual({ kind: "not_found", message: config.notFoundText });
    expect(onSolved).not.toHaveBeenCalled();
  });

  it("校验请求异常 → network（可重试），不写 flag、不调用 onSolved", async () => {
    const validate = vi.fn(async () => {
      throw new Error("offline");
    });
    const onSolved = vi.fn(() => missingFile);
    const result = await submitDateLookup({ visibleFiles, input: "04-03", config, validate, onSolved });
    expect(result).toEqual({ kind: "network" });
    expect(DATE_LOOKUP_NETWORK_TEXT.length).toBeGreaterThan(0);
    expect(onSolved).not.toHaveBeenCalled();
  });

  it("BUG-306-04：响应标记 stale（切章/重置）→ stale，静默丢弃不调用 onSolved", async () => {
    const validate = vi.fn(async () => ({ success: true, stale: true }));
    const onSolved = vi.fn(() => missingFile);
    const result = await submitDateLookup({ visibleFiles, input: "04-03", config, validate, onSolved });
    expect(result).toEqual({ kind: "stale" });
    expect(onSolved).not.toHaveBeenCalled();
  });

  it("BUG-306-04：请求完成前组件已卸载/切章（isStale=true）→ stale，即使 success 也不调用 onSolved", async () => {
    const validate = vi.fn(async () => {
      // 模拟在途期间切章/卸载
      stale = true;
      return { success: true };
    });
    let stale = false;
    const onSolved = vi.fn(() => missingFile);
    const result = await submitDateLookup({
      visibleFiles,
      input: "04-03",
      config,
      validate,
      onSolved,
      isStale: () => stale,
    });
    expect(result).toEqual({ kind: "stale" });
    expect(onSolved).not.toHaveBeenCalled();
  });

  it("BUG-306-04：isStale=true 时请求异常也按 stale 静默丢弃（不显示网络提示）", async () => {
    let stale = false;
    const validate = vi.fn(async () => {
      stale = true;
      throw new Error("offline");
    });
    const onSolved = vi.fn(() => missingFile);
    const result = await submitDateLookup({
      visibleFiles,
      input: "04-03",
      config,
      validate,
      onSolved,
      isStale: () => stale,
    });
    expect(result).toEqual({ kind: "stale" });
    expect(onSolved).not.toHaveBeenCalled();
  });

  it("BUG-306-04：未过期的 requestError → network（网络提示），不调用 onSolved", async () => {
    const validate = vi.fn(async () => ({ success: false, requestError: true }));
    const onSolved = vi.fn(() => missingFile);
    const result = await submitDateLookup({ visibleFiles, input: "04-03", config, validate, onSolved, isStale: () => false });
    expect(result).toEqual({ kind: "network" });
    expect(onSolved).not.toHaveBeenCalled();
  });
});
