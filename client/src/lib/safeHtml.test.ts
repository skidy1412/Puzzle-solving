import { describe, expect, it } from "vitest";
import { parseSafeHtml, safeHtmlToText, type SafeHtmlNode } from "./safeHtml";

function findTags(nodes: SafeHtmlNode[]): string[] {
  const tags: string[] = [];
  for (const node of nodes) {
    if (node.type === "element") {
      tags.push(node.tag);
      tags.push(...findTags(node.children));
    }
  }
  return tags;
}

describe("最小白名单 HTML 解析（旧闻正文安全渲染）", () => {
  it("保留白名单排版标签与文本", () => {
    const nodes = parseSafeHtml("<article><h2>标题</h2><p>第一段</p><ul><li>项</li></ul><hr></article>");
    expect(nodes).toHaveLength(1);
    const article = nodes[0];
    expect(article.type).toBe("element");
    if (article.type === "element") {
      expect(article.tag).toBe("article");
      expect(article.children.map((child) => (child.type === "element" ? child.tag : "text"))).toEqual([
        "h2",
        "p",
        "ul",
        "hr",
      ]);
    }
    expect(safeHtmlToText(nodes)).toBe("标题第一段项");
  });

  it("HTML 注释整段丢弃（不在正文中出现）", () => {
    const nodes = parseSafeHtml("<p>正文</p><!-- 秘密注释 --><p>后文</p>");
    expect(safeHtmlToText(nodes)).toBe("正文后文");
    expect(safeHtmlToText(nodes)).not.toContain("秘密");
  });

  it("script / style / iframe 连内容一并丢弃", () => {
    const nodes = parseSafeHtml(
      "<p>a</p><script>alert('x')</script><style>p{color:red}</style><iframe src='http://evil.example'>bad</iframe><p>b</p>",
    );
    expect(safeHtmlToText(nodes)).toBe("ab");
    expect(findTags(nodes)).toEqual(["p", "p"]);
  });

  it("丢弃全部属性（onclick / style / href 等不进入节点树）", () => {
    const nodes = parseSafeHtml('<p onclick="alert(1)" style="color:red" class="x">文本</p>');
    expect(nodes).toEqual([
      {
        type: "element",
        tag: "p",
        children: [{ type: "text", text: "文本" }],
      },
    ]);
  });

  it("img 等非白名单标签被丢弃，未知标签仅保留子文本", () => {
    const nodes = parseSafeHtml('<div><img src="http://evil.example/x.png" onerror="alert(1)"><custom-tag>内容</custom-tag></div>');
    expect(findTags(nodes)).toEqual(["div"]);
    expect(safeHtmlToText(nodes)).toBe("内容");
  });

  it("a 标签保留为无 href 属性的元素节点（组件层拦截点击）", () => {
    const nodes = parseSafeHtml('<p>见 <a href="http://example.com/x" target="_blank">链接</a></p>');
    const paragraph = nodes[0];
    expect(paragraph.type).toBe("element");
    if (paragraph.type === "element") {
      const anchor = paragraph.children.find((child) => child.type === "element");
      expect(anchor).toEqual({
        type: "element",
        tag: "a",
        children: [{ type: "text", text: "链接" }],
      });
    }
  });

  it("解码常见 HTML 实体", () => {
    const nodes = parseSafeHtml("<p>A &amp; B &lt;C&gt; &#39;d&#39;</p>");
    expect(safeHtmlToText(nodes)).toBe("A & B <C> 'd'");
  });

  it("对缺失闭合标签 / 未闭合 '<' 容错处理", () => {
    const nodes = parseSafeHtml("<article><p>一<p>二</article><p>三");
    expect(safeHtmlToText(nodes)).toBe("一二三");
    expect(findTags(nodes)).toContain("p");
  });

  it("纯文本与空字符串安全处理", () => {
    expect(parseSafeHtml("")).toEqual([]);
    expect(safeHtmlToText(parseSafeHtml("没有标签"))).toBe("没有标签");
    expect(safeHtmlToText(parseSafeHtml("1 < 2"))).toBe("1 < 2");
  });
});
