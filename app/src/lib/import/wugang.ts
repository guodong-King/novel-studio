import { beatBlocks, edgeLines, requireMatch, section, table, title, yamlText } from "./markdown.ts";

export const names = {
  frame: ["AI 写小说框架设计（讨论稿 v0.3）.md", "框架设计.md"],
  spec: ["AI 写小说系统 · v1 需求说明书.md", "v1需求说明书.md"],
  setting: ["雾港 · 设定工坊稿 v0.1.md"], examples: ["雾港 · 范文库.md"],
  outline: ["雾港 · 第一卷大纲.md"], trial: ["雾港 · 阶段 0 试写稿.md"],
  draft: ["雾港 · 第一卷正文稿.md"], ledger: ["雾港 · 记忆台账.md"],
};
export type Key = keyof typeof names;
export type Sources = Record<Key, { path: string; text: string }>;
export const book = "studio/books/wugang";
export const vol = book + "/正文/第01卷";
export const chaptersPath = vol + "/_章节.yaml";
export const rules = "studio/_shared/通用写作规则.md";
export const style = book + "/风格/风格画像.md";
export const ideas = book + "/构思/世界观方向候选.md";
export const outlinePath = book + "/大纲/第01卷-勘误.md";
export const settingPath = book + "/设定/设定工坊稿.md";
export const examplesPath = book + "/风格/范文库.md";
export const pain = "docs/痛点记录.md";
export const reportPath = "docs/首次导入核对报告.md";
export const memoryNames = ["场景摘要", "事实", "伏笔", "信息差"];
export const memoryPath = (i: number) => book + "/记忆/" + memoryNames[i] + ".yaml";
export const columns = [
  ["场景", "摘要"], ["主体", "属性", "值", "出处"],
  ["ID", "内容", "埋设", "计划回收", "状态"], ["信息", "读者", "许砚"],
];

export interface Scene {
  id: string; title: string; original?: string; path: string;
}
function readLedger(ledger: string, out: Map<string, string>) {
  const scenes: Scene[] = [];
  columns.forEach((headers, i) => {
    const part = section(ledger, i + 1);
    const rows = table(part, headers);
    const items = rows.map(row => {
      if (i === 0) {
        const [, id, name, original] = requireMatch(row[0], /^(\d+-\d+) (.+?)(?:（(T\d+)）)?$/, "台账场景和标题");
        const [chapter, scene] = id.split("-");
        scenes.push({ id, title: name, original, path: `${vol}/${chapter.padStart(3, "0")}-${scene}_${name}.md` });
        return { 场景: id, 标题: name, ...(original && { 原编号: original }), 摘要: row[1] };
      }
      const keys = i === 3 ? ["信息", "读者得知于", "主角得知于"] : headers;
      const fields = Object.fromEntries(keys.map((key, j) => [key, row[j]]));
      return i === 2 ? { ...fields, 变动历史: [{ 场景: fields.埋设, 变动: "埋设" }] } : fields;
    });
    const heading = part.split("\n", 1)[0].slice(3);
    let source = `# 来源：${title(ledger)} / ${heading}\n`;
    if (i === 0) {
      const intro = ledger.slice(0, ledger.indexOf("## 1.")).split("\n").filter(line => line.startsWith(">"));
      source += intro.map(line => "# " + line.replace(/^> ?/, "") + "\n").join("");
    }
    out.set(memoryPath(i), source + yamlText(items));
  });
  out.set(pain, "# 痛点记录\n\n> 来源：《雾港 · 记忆台账》v0.9 第 5 节，首次导入时迁入。\n\n" + section(ledger, 5));
  return scenes;
}

function styles(frame: string, out: Map<string, string>) {
  const part = section(frame, 4);
  const first = requireMatch(part, /^### (4\.1 .+)$/m, "4.1 标题");
  const second = requireMatch(part, /^### (4\.2 .+)$/m, "4.2 标题");
  const bans = requireMatch(part, /^\*\*风格禁区\*\*：(.+?)、(\*\*空泛的“不可名状”\*\*)，以及.+$/m, "风格禁区清单");
  const sub = (heading: string, original: string, body: string) =>
    `## ${heading}\n> 原标题：${original}\n\n${edgeLines(body)}\n\n`;
  out.set(style, "# 雾港 · 风格画像\n\n" +
    "> 继承《通用写作规则》（studio/_shared/通用写作规则.md）。本文件只写本书特有的风格要求，两者冲突时以本文件为准。\n" +
    "> 来源：《框架设计》第 4 节，首次导入时迁入。\n\n" +
    sub("江南风格", first[1], part.slice(first.index + first[0].length, second.index)) +
    sub("诡异渐进", second[1], part.slice(second.index + second[0].length, bans.index)) +
    `## 本书风格禁区\n\n- ${bans[2]}：见上文‘不可名状要写细节，不写形容词’。\n`);
  out.set(rules, "# 通用写作规则\n\n> 所有作品共用。各书的风格画像在此基础上补充本书特有的要求。\n" +
    "> 来源：《框架设计》第 4 节“风格禁区”，首次导入时迁入。\n\n## 风格禁区\n\n" +
    bans[1].split("、").map(name => "- " + name + "\n").join("") +
    edgeLines(part.slice(bans.index + bans[0].length)) + "\n");
  out.set(ideas, "> 来源：《框架设计》第 5 节，首次导入时迁入。\n\n" + section(frame, 5));
}

// 仅把场景之间的边界和章结论作为断点，场内的引文、分隔线不参与拆场。
export const sceneHeading = /^## (T\d+|\d+-\d+)　(.+)$/;
function sceneText(manuscript: string, scene: Scene, beat: string) {
  const label = scene.original ?? scene.id;
  const heading = `## ${label}　${scene.title}\n`;
  const start = manuscript.indexOf(heading);
  if (start < 0) throw new Error(`找不到场景：${label} ${scene.title}`);
  const rest = manuscript.slice(start + heading.length);
  const end = rest.search(/^## (?:(?:T\d+|\d+-\d+)　|阶段 0 结论$|第 \d+ 章完成$)/m);
  const part = end < 0 ? rest : rest.slice(0, end);
  const opening = requireMatch(part, /^\n*> 节拍：([^\n]*)\n>\n> \*\*状态：([^*\n]+)\*\*([^\n]*)\n/, "节拍摘要及状态");
  const check = requireMatch(part, /^## ((?:(?:T\d+|\d+-\d+) )?自检(?:（.+）)?)$/m, "自检");
  const feedback = requireMatch(part, /^## (?:T\d+|\d+-\d+) 反馈结果$/m, "反馈结果");
  const body = edgeLines(part.slice(opening[0].length, check.index));
  const review = edgeLines(part.slice(check.index + check[0].length, feedback.index));
  const deviation = /^\*\*与节拍的偏差\*\*：/m.exec(review);
  const notes = deviation ? edgeLines(review.slice(0, deviation.index)) : review;
  const difference = deviation ? edgeLines(review.slice(deviation.index + deviation[0].length)) : "";
  const fields = { 场景: scene.id, 标题: scene.title, 状态: opening[2],
    ...(scene.original && { 原编号: scene.original }), 节拍摘要: opening[1],
    ...(opening[3] && { 状态备注: opening[3] }), 节拍: beat };
  const originalHeading = check[1].includes("（") ? `> 原标题：${check[1]}\n\n` : "";
  return `---\n# 来源：${title(manuscript)}\n${yamlText(fields)}---\n\n${body}\n\n` +
    `## 自检\n${originalHeading || "\n"}${notes}\n\n## 与节拍的偏差\n\n` +
    (difference ? difference + "\n\n" : "") + "## 反馈问题\n\n## 反馈结果\n\n" +
    edgeLines(part.slice(feedback.index + feedback[0].length)) + "\n";
}

function note(text: string, heading: string) {
  const start = text.indexOf(heading + "\n");
  if (start < 0) throw new Error(`找不到${heading}`);
  const next = text.indexOf("\n## ", start);
  return edgeLines(text.slice(start, next < 0 ? undefined : next + 1)) + "\n";
}

export function makeFiles(src: Sources) {
  const out = new Map<string, string>();
  const outline = src.outline.text;
  const scenes = readLedger(src.ledger.text, out);
  out.set(book + "/book.yaml", requireMatch(src.spec.text, /^\*\*book\.yaml\*\*[^\n]*\n```yaml\n([\s\S]*?)^```$/m, "book.yaml 示例")[1]);
  out.set(settingPath, src.setting.text);
  out.set(examplesPath, src.examples.text);
  styles(src.frame.text, out);
  const obsolete = section(outline, 4) + section(outline, 5);
  out.set(outlinePath, outline.replace(obsolete, ""));
  const plan = section(outline, 3);
  const workshopBeats = beatBlocks(section(src.setting.text, 10));
  const outlineBeats = beatBlocks(plan);
  for (const scene of scenes) {
    const beat = scene.original ? workshopBeats.get(scene.original) : outlineBeats.get(scene.id);
    if (!beat) throw new Error(`缺少场景 ${scene.id} 的节拍。`);
    out.set(scene.path, sceneText(scene.original ? src.trial.text : src.draft.text, scene, beat));
  }
  const chapters = table(plan, ["章", "章名（暂）", "场景", "字数", "章末钩子"]).map(row => {
    const ids = [...row[2].matchAll(/T\d+|\d+-\d+/g)].map(([label]) => {
      const scene = scenes.find(s => (s.original ?? s.id) === label);
      if (!scene) throw new Error(`章表中的场景未找到：${label}`);
      return scene.id;
    });
    const n = Number(row[0]);
    let remark = null;
    if (n === 1) remark = "阶段 0 结论（来自《阶段 0 试写稿》，覆盖 T1～T3，即 1-1、1-2、2-1）：\n" +
      note(src.trial.text, "## 阶段 0 结论");
    if (n === 3 || n === 4) remark = note(src.draft.text, `## 第 ${n} 章完成`);
    return { 章: n, 章名: row[1], 场景: ids, 计划字数: row[3], 章末钩子: row[4], 按章审校: null, 备注: remark };
  });
  const volume = table(section(outline, 1), ["项", "内容"]).find(row => row[0] === "卷名");
  if (!volume) throw new Error("卷信息缺少卷名。");
  out.set(chaptersPath, yamlText({ 卷: 1, 卷名: volume[1], 章节: chapters }));
  return { out, scenes };
}
