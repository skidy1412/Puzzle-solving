/**
 * 最小白名单 HTML 解析（M2 8.3.6 旧闻页正文渲染）：
 * 仅保留静态排版标签；丢弃脚本/样式/iframe 等危险标签及其内容、丢弃 HTML 注释、
 * 丢弃全部属性（不保留 href/src/style/on*），未知标签仅保留其子文本。
 * 纯函数、不依赖 DOM，可在单元测试中直接验证。
 */

export const SAFE_HTML_TAGS = [
  "article",
  "section",
  "header",
  "footer",
  "main",
  "div",
  "h1",
  "h2",
  "h3",
  "h4",
  "p",
  "hr",
  "ul",
  "ol",
  "li",
  "blockquote",
  "strong",
  "em",
  "b",
  "i",
  "u",
  "br",
  "span",
  "a",
  "code",
  "pre",
] as const;

export type SafeHtmlTag = (typeof SAFE_HTML_TAGS)[number];

const SAFE_TAG_SET: ReadonlySet<string> = new Set(SAFE_HTML_TAGS);
const VOID_TAGS: ReadonlySet<string> = new Set(["br", "hr"]);
/** 这些标签连同其内部文本一并丢弃（绝不渲染）。 */
const DROP_CONTENT_TAGS: ReadonlySet<string> = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "noscript",
  "template",
  "svg",
  "math",
]);

export type SafeHtmlNode =
  | { type: "text"; text: string }
  | { type: "element"; tag: SafeHtmlTag; children: SafeHtmlNode[] };

const ENTITY_MAP: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (match, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    if (body.startsWith("#")) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    const mapped = ENTITY_MAP[body.toLowerCase()];
    return mapped !== undefined ? mapped : match;
  });
}

/** 将 HTML 字符串解析为安全节点树（白名单标签、无属性、注释/脚本丢弃）。 */
export function parseSafeHtml(html: string): SafeHtmlNode[] {
  const root: SafeHtmlNode[] = [];
  const stack: Array<{ tag: SafeHtmlTag; children: SafeHtmlNode[] }> = [];
  const current = (): SafeHtmlNode[] => (stack.length > 0 ? stack[stack.length - 1].children : root);
  const pushText = (raw: string): void => {
    if (!raw) return;
    const text = decodeEntities(raw);
    if (!text) return;
    current().push({ type: "text", text });
  };
  const closeTag = (name: string): void => {
    for (let index = stack.length - 1; index >= 0; index -= 1) {
      if (stack[index].tag === name) {
        stack.length = index;
        return;
      }
    }
  };

  const src = typeof html === "string" ? html : "";
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt === -1) {
      pushText(src.slice(i));
      break;
    }
    if (lt > i) pushText(src.slice(i, lt));

    // HTML 注释：整段丢弃
    if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt + 4);
      i = end === -1 ? src.length : end + 3;
      continue;
    }
    // doctype / 处理指令：整段丢弃
    if (src.startsWith("<!", lt) || src.startsWith("<?", lt)) {
      const end = src.indexOf(">", lt + 2);
      i = end === -1 ? src.length : end + 1;
      continue;
    }

    // 读取到标签结束的 '>'（忽略引号内的 '>'）
    let j = lt + 1;
    let quote = "";
    while (j < src.length) {
      const ch = src[j];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
      j += 1;
    }
    // 未闭合的 '<'：按普通文本处理
    if (j >= src.length) {
      pushText(src.slice(lt));
      break;
    }

    const rawInside = src.slice(lt + 1, j).trim();
    i = j + 1;

    if (rawInside.startsWith("/")) {
      const name = rawInside.slice(1).trim().split(/\s+/)[0]?.toLowerCase() ?? "";
      if (name) closeTag(name);
      continue;
    }

    const selfClosing = rawInside.endsWith("/");
    const inner = selfClosing ? rawInside.slice(0, -1).trim() : rawInside;
    const nameMatch = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(inner);
    if (!nameMatch) {
      pushText(src.slice(lt, j + 1));
      continue;
    }
    const name = nameMatch[1].toLowerCase();

    if (DROP_CONTENT_TAGS.has(name)) {
      const closeRe = new RegExp(`</${name}\\s*>`, "i");
      const rest = src.slice(i);
      const match = closeRe.exec(rest);
      i = match ? i + match.index + match[0].length : src.length;
      continue;
    }

    if (!SAFE_TAG_SET.has(name)) {
      // 未知标签：不保留标签本身，子内容继续按规则解析（等同展开）
      continue;
    }

    const tag = name as SafeHtmlTag;
    if (VOID_TAGS.has(tag) || selfClosing) {
      current().push({ type: "element", tag, children: [] });
      continue;
    }
    const node: SafeHtmlNode = { type: "element", tag, children: [] };
    current().push(node);
    stack.push({ tag, children: node.children });
  }
  return root;
}

/** 将安全节点树序列化为纯文本（测试/调试用）。 */
export function safeHtmlToText(nodes: readonly SafeHtmlNode[]): string {
  return nodes
    .map((node) => (node.type === "text" ? node.text : safeHtmlToText(node.children)))
    .join("");
}
