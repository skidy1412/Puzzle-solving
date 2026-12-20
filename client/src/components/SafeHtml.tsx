import { createElement, Fragment, useMemo, type ReactElement, type ReactNode } from "react";
import { parseSafeHtml, type SafeHtmlNode } from "../lib/safeHtml";

function renderNode(node: SafeHtmlNode, key: number): ReactNode {
  if (node.type === "text") {
    return <Fragment key={key}>{node.text}</Fragment>;
  }
  const children = node.children.map((child, index) => renderNode(child, index));
  if (node.tag === "a") {
    // 链接不跳转真实网络：仅保持链接样式，点击拦截
    return (
      <a
        key={key}
        className="xp-websearch-anchor"
        href="#"
        onClick={(event) => {
          event.preventDefault();
        }}
      >
        {children}
      </a>
    );
  }
  if (node.tag === "br" || node.tag === "hr") {
    return createElement(node.tag, { key });
  }
  return createElement(node.tag, { key }, ...children);
}

interface SafeHtmlProps {
  html: string;
}

/** 以白名单方式安全渲染静态 HTML（无脚本、无属性、注释丢弃、链接不跳转）。 */
export function SafeHtml({ html }: SafeHtmlProps): ReactElement {
  const nodes = useMemo(() => parseSafeHtml(html), [html]);
  return <div className="xp-websearch-article-body">{nodes.map((node, index) => renderNode(node, index))}</div>;
}
