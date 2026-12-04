import { Document, isScalar, isSeq, visit } from "yaml";

export function requireMatch(text: string, pattern: RegExp, label: string) {
  const match = pattern.exec(text);
  if (!match) throw new Error(`未找到${label}，请核对原稿格式。`);
  return match;
}

// 返回原字符串切片，包括标题、原换行和节末分隔线。
export function section(text: string, number: number) {
  const start = requireMatch(text, new RegExp(`^## ${number}\\. `, "m"), `第 ${number} 节`).index;
  const remainder = text.slice(start);
  const next = remainder.indexOf("\n## ");
  return next < 0 ? remainder : remainder.slice(0, next + 1);
}

export function edgeLines(text: string) {
  // 只动边界的换行和单独的分隔线，不用 trim() 吃掉正文缩进或全角空格。
  return text.replace(/^(?:\n|---\n)+/, "").replace(/(?:\n---|\n)+$/, "");
}

export function cells(line: string) {
  return line.trim().slice(1, -1).split("|").map(cell => cell.trim());
}

export function table(text: string, headers: string[]) {
  const lines = text.split("\n");
  const start = lines.findIndex(line => line.startsWith("|") &&
    JSON.stringify(cells(line)) === JSON.stringify(headers));
  if (start < 0 || !/^\|(?:[-: ]+\|)+$/.test(lines[start + 1])) {
    throw new Error(`找不到表头：${headers.join(" / ")}`);
  }
  const rows = [];
  for (const line of lines.slice(start + 2)) {
    if (!line.startsWith("|")) break;
    const row = cells(line);
    if (row.length !== headers.length) throw new Error(`表格列数不符：${line}`);
    rows.push(row);
  }
  return rows;
}

export function yamlText(value: unknown) {
  const doc = new Document(value);
  visit(doc, {
    Scalar(_, node) {
      if (typeof node.value === "string" && /^\d+(?:-\d+)*$/.test(node.value)) node.type = "QUOTE_DOUBLE";
    },
    Pair(_, pair) {
      if (isScalar(pair.key) && pair.key.value === "场景" && isSeq(pair.value)) pair.value.flow = true;
    },
  });
  return doc.toString({ lineWidth: 0, nullStr: "~" });
}

export function title(text: string) {
  return requireMatch(text, /^# (.+)$/m, "原稿标题")[1];
}

export function beatBlocks(text: string) {
  const beats = new Map<string, string>();
  for (const match of text.matchAll(/^```yaml\n([\s\S]*?)^```[ \t]*$/gm)) {
    const id = requireMatch(match[1], /^scene: (\S+)$/m, "节拍编号")[1];
    if (beats.has(id)) throw new Error(`节拍编号重复：${id}`);
    beats.set(id, match[1]);
  }
  return beats;
}
