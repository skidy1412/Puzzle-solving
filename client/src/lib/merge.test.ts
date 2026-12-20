import { describe, expect, it } from "vitest";
import type { MergeConfig } from "../api/types";
import { evaluateMergeDrop, isMergeDone, mergeSuccessFlag } from "./merge";

const merge: MergeConfig = {
  fileIds: ["part-a", "part-b"],
  flag: "fakeMerged",
  missingText: "缺一半",
  mergingText: "正在合并",
  doneText: "合并完成",
};

describe("拖拽合并判定（M2 8.3.8）", () => {
  it("双方正好是 fileIds 集合 → merge", () => {
    expect(evaluateMergeDrop("part-a", "part-b", merge)).toBe("merge");
    expect(evaluateMergeDrop("part-b", "part-a", merge)).toBe("merge");
    expect(evaluateMergeDrop("part-a", "part-b", merge, ["part-a", "part-b", "other"])).toBe("merge");
  });

  it("只有一方属于 fileIds（仅持有一份/拖到无关文件）→ missing", () => {
    expect(evaluateMergeDrop("part-a", "other", merge)).toBe("missing");
    expect(evaluateMergeDrop("other", "part-b", merge)).toBe("missing");
    expect(evaluateMergeDrop("part-a", "part-b", merge, ["part-a", "other"])).toBe("missing");
  });

  it("同一图标、无关文件、配置不足 → none", () => {
    expect(evaluateMergeDrop("part-a", "part-a", merge)).toBe("none");
    expect(evaluateMergeDrop("x", "y", merge)).toBe("none");
    expect(evaluateMergeDrop("part-a", "part-b", { ...merge, fileIds: ["part-a"] })).toBe("none");
    expect(evaluateMergeDrop("part-a", "part-b", null)).toBe("none");
    expect(evaluateMergeDrop("", "part-b", merge)).toBe("none");
    expect(evaluateMergeDrop("part-a", "part-b", { ...merge, fileIds: ["part-a", "part-b", "part-c"] })).toBe(
      "missing",
    );
  });

  it("合并 flag 读取与判定", () => {
    expect(mergeSuccessFlag(merge)).toBe("fakeMerged");
    expect(mergeSuccessFlag({ ...merge, flag: "" })).toBeNull();
    expect(isMergeDone(merge, {})).toBe(false);
    expect(isMergeDone(merge, { fakeMerged: true })).toBe(true);
    expect(isMergeDone(merge, { fakeMerged: "true" })).toBe(false);
  });
});
