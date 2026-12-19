/**
 * 终端/表格显示用的纯函数工具。
 */

/** 估算字符在等宽终端中的显示宽度：CJK/全角字符按 2 列，其余按 1 列。 */
export function displayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    width += charWidth(ch);
  }
  return width;
}

function charWidth(ch: string): number {
  const code = ch.codePointAt(0);
  if (code === undefined) return 0;
  // 组合字符按 0 宽度处理（简化）
  if (code >= 0x0300 && code <= 0x036f) return 0;
  if (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe30 && code <= 0xfe4f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x20000 && code <= 0x3fffd)
  ) {
    return 2;
  }
  return 1;
}

export function padToWidth(text: string, width: number): string {
  const w = displayWidth(text);
  return w >= width ? text : text + " ".repeat(width - w);
}

/** 生成 MySQL 风格的 ASCII 表格。 */
export function formatAsciiTable(headers: string[], rows: string[][]): string[] {
  const colCount = headers.length;
  const widths = headers.map((header, i) => {
    let max = displayWidth(header);
    for (const row of rows) {
      const cell = row[i] ?? "";
      max = Math.max(max, displayWidth(cell));
    }
    return max;
  });
  const border = "+" + widths.map((w) => "-".repeat(w + 2)).join("+") + "+";
  const renderRow = (cells: string[]): string => {
    const parts: string[] = [];
    for (let i = 0; i < colCount; i += 1) {
      parts.push(" " + padToWidth(cells[i] ?? "", widths[i] ?? 0) + " ");
    }
    return "|" + parts.join("|") + "|";
  };
  const lines: string[] = [border, renderRow(headers), border];
  for (const row of rows) lines.push(renderRow(row));
  lines.push(border);
  return lines;
}

/** 文本的 UTF-8 字节数（用于文件大小展示）。 */
export function utf8ByteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(text).length;
  }
  return unescape(encodeURIComponent(text)).length;
}
