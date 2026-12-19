import { describe, expect, it } from "vitest";
import { displayWidth, formatAsciiTable, padToWidth, utf8ByteLength } from "./format";

describe("displayWidth 与 padToWidth", () => {
  it("ASCII 按 1 列，中文/全角按 2 列", () => {
    expect(displayWidth("abc")).toBe(3);
    expect(displayWidth("中文")).toBe(4);
    expect(displayWidth("a中b")).toBe(4);
    expect(displayWidth("")).toBe(0);
  });

  it("padToWidth 补齐到目标显示宽度", () => {
    const padded = padToWidth("中", 5);
    expect(padded).toBe("中   ");
    expect(displayWidth(padded)).toBe(5);
    expect(padToWidth("abcdef", 3)).toBe("abcdef");
  });
});

describe("formatAsciiTable", () => {
  it("生成带边框且列宽对齐的 ASCII 表格", () => {
    const lines = formatAsciiTable(["id", "name"], [["1", "alice"], ["2", "bob"]]);
    expect(lines).toEqual([
      "+----+-------+",
      "| id | name  |",
      "+----+-------+",
      "| 1  | alice |",
      "| 2  | bob   |",
      "+----+-------+",
    ]);
  });

  it("中文列按显示宽度对齐", () => {
    const lines = formatAsciiTable(["名"], [["中文"], ["a"]]);
    expect(lines[0]).toBe("+------+");
    expect(lines[1]).toBe("| 名   |");
    expect(lines[3]).toBe("| 中文 |");
    expect(lines[4]).toBe("| a    |");
  });
});

describe("utf8ByteLength", () => {
  it("计算 UTF-8 字节数", () => {
    expect(utf8ByteLength("abc")).toBe(3);
    expect(utf8ByteLength("中")).toBe(3);
  });
});
