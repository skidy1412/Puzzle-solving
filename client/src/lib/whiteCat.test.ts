import { describe, expect, it } from "vitest";
import type { WhiteCatConfig } from "../api/types";
import {
  getWhiteCatOpeningLines,
  getWhiteCatScriptLines,
  getWhiteCatTwistLines,
  resolveWhiteCatOpenMode,
  shouldAutoPlayTwist,
  toWhiteCatParagraphs,
  twistSeenFlagKey,
} from "./whiteCat";

const config: WhiteCatConfig = {
  openingLines: ["开场一", "  ", "开场二"],
  twistLines: ["第一段一", "第一段二", "", "第二段一", " ", "——假"],
  twistTriggerFlag: "fakeMerged",
  twistSeenFlag: "fakeSeen",
};

describe("白猫脚本纯逻辑（M2 8.3.2）", () => {
  it("空字符串视为段落停顿，不作为句子", () => {
    expect(getWhiteCatScriptLines(["a", "", "  ", "b", null, 3])).toEqual(["a", "b"]);
    expect(getWhiteCatOpeningLines(config)).toEqual(["开场一", "开场二"]);
    expect(getWhiteCatTwistLines(config)).toEqual(["第一段一", "第一段二", "第二段一", "——假"]);
    expect(getWhiteCatTwistLines(null)).toEqual([]);
  });

  it("按空行分段（保留段落停顿）", () => {
    expect(toWhiteCatParagraphs(config.twistLines)).toEqual([
      ["第一段一", "第一段二"],
      ["第二段一"],
      ["——假"],
    ]);
    expect(toWhiteCatParagraphs(["单段一", "单段二"])).toEqual([["单段一", "单段二"]]);
    expect(toWhiteCatParagraphs(undefined)).toEqual([]);
  });

  it("自动播放判定：触发 flag 为 true 且 seen flag 未 true 且有可播放台词", () => {
    expect(shouldAutoPlayTwist(config, {})).toBe(false);
    expect(shouldAutoPlayTwist(config, { fakeMerged: true })).toBe(true);
    expect(shouldAutoPlayTwist(config, { fakeMerged: true, fakeSeen: true })).toBe(false);
    expect(shouldAutoPlayTwist(config, { fakeMerged: true, fakeSeen: false })).toBe(true);
    expect(shouldAutoPlayTwist({ ...config, twistLines: ["", "  "] }, { fakeMerged: true })).toBe(false);
    expect(shouldAutoPlayTwist({ ...config, twistTriggerFlag: "" }, { fakeMerged: true })).toBe(false);
    expect(shouldAutoPlayTwist(null, { fakeMerged: true })).toBe(false);
    expect(twistSeenFlagKey(config)).toBe("fakeSeen");
    expect(twistSeenFlagKey({})).toBeNull();
  });

  it("BUG-306-02：反转未看完时打开模式为 twist；看完/未合并为 idle", () => {
    expect(resolveWhiteCatOpenMode(config, { fakeMerged: true })).toBe("twist");
    expect(resolveWhiteCatOpenMode(config, { fakeMerged: true, fakeSeen: false })).toBe("twist");
    expect(resolveWhiteCatOpenMode(config, { fakeMerged: true, fakeSeen: true })).toBe("idle");
    expect(resolveWhiteCatOpenMode(config, {})).toBe("idle");
    expect(resolveWhiteCatOpenMode({ ...config, twistLines: ["", "  "] }, { fakeMerged: true })).toBe("idle");
    expect(resolveWhiteCatOpenMode(null, { fakeMerged: true })).toBe("idle");
  });
});
