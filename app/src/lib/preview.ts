import MarkdownIt from "markdown-it";
import { splitFrontMatter } from "./word-count.ts";

// 原始 HTML 按普通文字显示。表格、围栏代码及链接由解析器处理。
const markdown = new MarkdownIt({ html: false });

export function previewDocument(source: string) {
  const { header, rest } = splitFrontMatter(source);
  return { header, html: markdown.render(rest) };
}
