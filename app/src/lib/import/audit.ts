import { parse } from "yaml";
import { cells, requireMatch, section, table } from "./markdown.ts";
import { book, chaptersPath, columns, examplesPath, ideas, memoryNames, memoryPath, names, outlinePath,
  pain, reportPath, rules, sceneHeading, settingPath, style, vol } from "./wugang.ts";
import type { Key, Scene, Sources } from "./wugang.ts";

export function characters(text: string) {
  return Array.from(text.replace(/\s/gu, "")).length;
}

// 保留格内的空格、加粗、标点。整行的所有单元格（包括顺序）必须在同一行匹配。
function lineKey(raw: string) {
  const line = raw.trim();
  if (!line || /^(?:---|```[^`]*|>|\|(?:[-: ]+\|)+)$/.test(line)) return null;
  if (line.startsWith("|") && line.endsWith("|")) return JSON.stringify(cells(line));
  return line.replace(/^#{1,6} +(?:\d+(?:\.\d+)*\.? +)?/, "");
}
function index(text: string) {
  return new Set(text.split("\n").map(lineKey));
}
function readScene(text: string) {
  const match = requireMatch(text, /^---\n([\s\S]*?)\n---\n/, "场景头信息");
  return { meta: parse(match[1]), content: text.slice(match[0].length),
    source: requireMatch(match[1], /^# 来源：(.+)$/m, "场景稿来源")[1] };
}
function sceneIndex(file: ReturnType<typeof readScene>) {
  const { meta, content } = file;
  const id = meta.原编号 ?? meta.场景;
  // 把拆开的字段还原为原稿的排版。不能拿生成前缓存的文本充作已归位证据。
  const lines = [content, file.source, `${id}　${meta.标题}`, `> 节拍：${meta.节拍摘要}`,
    `> **状态：${meta.状态}**${meta.状态备注 ?? ""}`];
  for (const label of ["自检", "反馈结果", "与节拍的偏差"]) {
    if (!content.split("\n").includes("## " + label)) continue;
    lines.push(label === "与节拍的偏差" ? "**与节拍的偏差**：" : `${id} ${label}`);
  }
  for (const match of content.matchAll(/^> 原标题：(.+)$/gm)) lines.push(match[1]);
  return index(lines.join("\n"));
}

type Item = Record<string, string>;
function ledgerIndex(text: string, rows: Item[], i: number) {
  const [, document, heading] = requireMatch(text, /^# 来源：(.+) \/ (.+)$/m, "台账来源");
  const lines = [document, "## " + heading];
  for (const line of text.split("\n").filter(l => l.startsWith("# ") && !l.startsWith("# 来源"))) {
    lines.push("> " + line.slice(2));
  }
  const keys = i === 3 ? ["信息", "读者得知于", "主角得知于"] : columns[i];
  if (rows.length && keys.every(key => Object.hasOwn(rows[0], key))) {
    lines.push("|" + columns[i].join("|") + "|");
  }
  for (const row of rows) {
    const values = keys.map(key => row[key]);
    if (i === 0) values[0] = `${row.场景} ${row.标题}` + (row.原编号 ? `（${row.原编号}）` : "");
    lines.push("|" + values.join("|") + "|");
  }
  return index(lines.join("\n"));
}

type Row = { n: number; raw: string };
interface Coverage { placed: number; archived: Row[]; missing: Row[] }
function groups(rows: Row[]) {
  const groups: Row[][] = [];
  for (const row of rows) {
    const last = groups.at(-1);
    if (last && last.at(-1)!.n + 1 === row.n) last.push(row);
    else groups.push([row]);
  }
  return groups.map(group => `第 ${group[0].n}${group.length > 1 ? "～" + group.at(-1)!.n : ""} 行\n\n~~~text\n` +
    group.map(row => row.raw).join("\n") + "\n~~~\n");
}

export function makeReport(src: Sources, files: Map<string, string>, scenes: Scene[]) {
  const get = (path: string) => {
    const text = files.get(path);
    if (text === undefined) throw new Error(`核对时缺少文件：${path}`);
    return text;
  };
  const sceneFiles = scenes.map(s => ({ ...s, file: readScene(get(s.path)) }));
  const memories: Item[][] = memoryNames.map((_, i) => parse(get(memoryPath(i))));
  const chapters: { 章: number; 备注: string | null }[] = parse(get(chaptersPath)).章节;
  const indexes = new Map<string, ReturnType<typeof index>>();
  for (const [path, text] of files) {
    if (!path.includes("/归档/")) indexes.set(path, index(text));
  }
  for (const entry of sceneFiles) indexes.set(entry.path, sceneIndex(entry.file));
  memories.forEach((rows, i) => indexes.set(memoryPath(i), ledgerIndex(get(memoryPath(i)), rows, i)));
  const notes = new Map(chapters.map(ch => [ch.章, index(ch.备注 ?? "")]));
  const direct = { frame: "docs/" + names.frame[1], spec: "docs/" + names.spec[1],
    setting: settingPath, examples: examplesPath, outline: outlinePath };
  const sourceKeys = Object.keys(names) as Key[];
  const coverage = new Map<Key, Coverage>();
  for (const key of sourceKeys) {
    const result: Coverage = { placed: 0, archived: [], missing: [] };
    let destination = key in direct ? indexes.get(direct[key as keyof typeof direct]) : undefined;
    const manuscript = key === "trial" || key === "draft";
    const ownScenes = sceneFiles.filter(s => Boolean(s.original) === (key === "trial"));
    if (manuscript) destination = index(ownScenes.map(s => s.file.source).join("\n"));
    if (key === "ledger") destination = indexes.get(memoryPath(0));
    let outlineSection = 0;
    src[key].text.split("\n").forEach((raw, i) => {
      const value = lineKey(raw);
      if (value === null) return;
      const numbered = /^## (\d+)\. /.exec(raw);
      if (key === "outline" && numbered) outlineSection = Number(numbered[1]);
      if (key === "ledger" && numbered) {
        const n = Number(numbered[1]);
        destination = indexes.get(n === 5 ? pain : memoryPath(n - 1));
      }
      if (manuscript) {
        const heading = sceneHeading.exec(raw);
        if (heading) {
          const entry = ownScenes.find(s => (s.original ?? s.id) === heading[1]);
          destination = entry && indexes.get(entry.path);
        }
        if (raw === "## 阶段 0 结论") destination = notes.get(1);
        const chapter = /^## 第 (\d+) 章完成$/.exec(raw);
        if (chapter) destination = notes.get(Number(chapter[1]));
      }
      const archiveOnly = (key === "outline" && [4, 5].includes(outlineSection)) ||
        (key === "draft" && raw === "> 1-1 补白、1-2 缺格、2-1 天光三场的正文见《雾港 · 阶段 0 试写稿》（T1～T3）。本文档从 2-2 开始收录。");
      if (archiveOnly) result.archived.push({ n: i + 1, raw });
      else if (destination?.has(value)) result.placed++;
      else result.missing.push({ n: i + 1, raw });
    });
    coverage.set(key, result);
  }
  const nRows = columns.map((cols, i) => table(section(src.ledger.text, i + 1), cols).length);
  const ids = memories[2].map(row => row.ID);
  const continuous = ids.length === 23 && ids.every((id, i) => id === "F" + String(i + 1).padStart(2, "0"));
  const sceneCount = [...files.keys()].filter(p => p.startsWith(vol + "/") && p.endsWith(".md")).length;
  const afterCounts = [sceneCount, ...memories.map(rows => rows.length)];
  const rows = ["场景文件", ...memoryNames].map((label, i) => {
    const before = [nRows[0], ...nRows][i];
    const ok = before === afterCounts[i] && (i !== 3 || continuous);
    return `| ${label}${i === 3 && continuous ? "（F01～F23 连续）" : ""} | ${before} | ${afterCounts[i]} | ${ok ? "是" : "否"} |`;
  });
  const inline = (p: string) => "`" + p + "`";
  const short = (p: string) => p.startsWith(book + "/") ? p.slice(book.length + 1) : p;
  const line = (p: string, label = "", content = get(p)) => inline(short(p)) + `${label}（${characters(content)}）`;
  const beats = (trial: boolean) => sceneFiles.filter(s => Boolean(s.original) === trial)
    .map(s => line(s.path, " · 节拍", s.file.meta.节拍));
  const manuscripts = (trial: boolean) => sceneFiles.filter(s => Boolean(s.original) === trial).map(s => line(s.path));
  const chapterNote = (n: number) => line(chaptersPath, ` · 第 ${n} 章备注`, chapters.find(ch => ch.章 === n)!.备注!);
  const targets: Record<Key, string[]> = {
    frame: [direct.frame, style, rules, ideas].map(p => line(p)),
    spec: [line(direct.spec), line(book + "/book.yaml")],
    setting: [line(settingPath), ...beats(true)], examples: [line(examplesPath)],
    outline: [line(outlinePath), line(chaptersPath, " · 整份章表（含两份正文稿的备注）"), ...beats(false)],
    trial: [...manuscripts(true), chapterNote(1)],
    draft: [...manuscripts(false), chapterNote(3), chapterNote(4)],
    ledger: [...memoryNames.map((_, i) => line(memoryPath(i))), line(pain)],
  };
  const counts = [...coverage.values()].reduce((sum, r) =>
    [sum[0] + r.placed, sum[1] + r.archived.length, sum[2] + r.missing.length], [0, 0, 0]);
  const listing = (kind: "archived" | "missing") => sourceKeys.flatMap(key => {
    const entries = coverage.get(key)![kind];
    return entries.length ? ["#### " + src[key].path + "\n", ...groups(entries)] : [];
  }).join("\n");
  const body = [
    "# 《雾港》首次导入核对报告", "",
    `8 份原件逐行核对。已归位 **${counts[0]} 行**，仅存归档 **${counts[1]} 行**，找不到去处 **${counts[2]} 行**。`, "",
    "## 条数核对", "", "| 项目 | 原台账 | 导入后 | 是否一致 |", "|---|---:|---:|:---:|", ...rows, "",
    "## 字数对照", "", "按去掉空白后的字符数计，汉字、标点、Markdown 和 YAML 标记均计入。这不是书架的正文字数。作品内路径省略 `studio/books/wugang/`。", "",
    "| 原件 | 字数 | 非归档去处及字数 |", "|---|---:|---|",
    ...sourceKeys.map(key => `| ${src[key].path} | ${characters(src[key].text)} | ${targets[key].join("<br>")} |`), "",
    "未注明片段的数字均为整份文件。系统文档保留全文，部分内容另有副本；场景文件另含从设定或大纲复制的节拍。表格转成字段、加来源和标题、拆出章备注也会改变字数。因此各去处不相加作差。六份原件的完整归档见清单。", "",
    "## 逐行覆盖", "", "按原件、场景和台账小节核对落盘文件，不在归档、导入目录或本报告里找匹配。不计空行、空引用、分隔线、代码围栏和表格对齐行。标题去掉井号和章节序号，表格逐行按单元格及顺序比较；拆成字段的标题、摘要和状态从目标文件还原再比。格内文字、标点及加粗不折叠。", "",
    "台账开头的说明引用已放在《场景摘要.yaml》顶部注释。原稿总标题保留在场景或台账的来源注释中。第 1、3、4 章的结论保留原标题；第 2 章没有另写备注。", "",
    "| 原件 | 已归位 | 仅存归档 | 找不到去处 |", "|---|---:|---:|---:|",
    ...sourceKeys.map(key => { const r = coverage.get(key)!; return `| ${src[key].path} | ${r.placed} | ${r.archived.length} | ${r.missing.length} |`; }),
    `| **合计** | **${counts[0]}** | **${counts[1]}** | **${counts[2]}** |`, "",
    `### 已有去处：仅存于归档原件（${counts[1]} 行）`, "",
    "卷大纲第 4、5 节是已被系统取代的旧流程。正文稿开头一行是原合订稿的收录说明。以下按原行号列出。", "", listing("archived"),
    `### 找不到去处：${counts[2]} 行`, "", listing("missing") || "无。", "",
    "## docs 改名记录", "",
    ...(["frame", "spec"] as const).map(key => src[key].path === direct[key]
      ? `- ${direct[key]} 已是新名，本次未再改名（原名：${names[key][0]}）。`
      : `- ${src[key].path} → ${direct[key]}，只改名，不改内容。`), "",
    "## 文件清单", "", "以下是本次导入的作品文件、共享规则、系统文档和归档（含本报告）。", "",
    "| 路径（从项目根目录起） | 字数 |", "|---|---:|",
    ...[...files.keys()].sort().map(p => `| ${inline(p)} | ${characters(get(p))} |`),
  ].join("\n");
  // 自身也列入清单。数字的位数稳定后，即为整份报告的实际字符数。
  let size = 0;
  let report;
  do {
    report = body + `\n| ${inline(reportPath)} | ${size} |\n`;
    if (characters(report) === size) break;
    size = characters(report);
  } while (true);
  return { report, counts };
}
