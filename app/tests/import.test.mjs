import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { mkdtemp, cp, mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { parse } from "yaml";
import { makeReport } from "../src/lib/import/audit.ts";
import { makeFiles, names } from "../src/lib/import/wugang.ts";
import { writeImportDoc } from "../src/lib/import/write-doc.ts";

const project = fileURLToPath(new URL("../../", import.meta.url));
const importer = path.join(project, "app/scripts/import-wugang.mjs");
const run = promisify(execFile);
const launch = root => run(process.execPath, ["--experimental-strip-types", importer], {
  env: { ...process.env, NOVEL_STUDIO_ROOT: root }, windowsHide: true,
});
const book = "studio/books/wugang";
const volume = book + "/正文/第01卷";
const titles = ["补白", "缺格", "天光", "晨报", "盘问", "问灯", "收缴", "义庄"];
const filenames = titles.map((name, i) => `00${Math.floor(i / 2) + 1}-${i % 2 + 1}_${name}.md`);
const docGroups = [names.frame, names.spec];

async function fixture(parent, newNames) {
  const root = await mkdtemp(path.join(parent, "雾港导入-"));
  for (const name of ["docs", "import"]) await cp(path.join(project, name), path.join(root, name), { recursive: true });
  const present = await readdir(path.join(root, "docs"));
  for (const group of docGroups) {
    const target = group[newNames ? 1 : 0];
    const current = group.find(n => present.includes(n));
    if (current !== target) await rename(path.join(root, "docs", current), path.join(root, "docs", target));
  }
  return root;
}

describe("《雾港》首次导入", () => {
  let parent, root, src;
  const text = p => readFile(path.join(root, p), "utf8");
  before(async () => {
    parent = await mkdtemp(path.join(tmpdir(), "m1b-"));
    root = await fixture(parent, false);
    src = {};
    for (const [key, [name]] of Object.entries(names)) {
      const p = (["frame", "spec"].includes(key) ? "docs/" : "import/") + name;
      src[key] = { path: p, text: await text(p) };
    }
    // 模拟项目中已有的 Claude 工作流程，导入不能碰它。
    await mkdir(path.join(root, "studio/_shared"), { recursive: true });
    await cp(path.join(project, "studio/_shared/写作流程.md"), path.join(root, "studio/_shared/写作流程.md"));
    await launch(root);
  });
  after(async () => { if (parent) await rm(parent, { recursive: true }); });

  it("八个场景的正文、节拍（含最后一个换行）、摘要和状态逐字对应原稿", async () => {
    assert.deepEqual((await readdir(path.join(root, volume))).sort(), [...filenames, "_章节.yaml"].sort());
    for (const [i, filename] of filenames.entries()) {
      const id = `${Math.floor(i / 2) + 1}-${i % 2 + 1}`;
      const label = i < 3 ? "T" + (i + 1) : id;
      const beats = i < 3 ? src.setting.text : src.outline.text;
      const beatStart = beats.indexOf(`\nscene: ${label}\n`) + 1;
      assert.ok(beatStart > 0);
      const expected = beats.slice(beatStart, beats.indexOf("```", beatStart));
      const manuscript = i < 3 ? src.trial.text : src.draft.text;
      const part = manuscript.split(`## ${label}　${titles[i]}\n`)[1];
      const summary = part.match(/^> 节拍：(.*)$/m)[1];
      const status = part.match(/^> \*\*状态：(.*?)\*\*(.*)$/m);
      const story = part.slice(part.indexOf("\n---\n") + 5, part.indexOf("\n---\n\n## ")).replace(/^\n+|\n+$/g, "");
      const file = await text(volume + "/" + filename);
      const [, header, body] = file.match(/^---\n([\s\S]*?)\n---\n\n([\s\S]*?)\n\n## 自检\n/);
      const meta = parse(header);
      assert.deepEqual(meta, { 场景: id, 标题: titles[i], 状态: status[1], ...(i < 3 && { 原编号: label }),
        节拍摘要: summary, ...(status[2] && { 状态备注: status[2] }), 节拍: expected });
      assert.equal(body, story);
      const sections = [...file.matchAll(/^## (.+)$/gm)].map(m => m[1]);
      assert.deepEqual(sections, ["自检", "与节拍的偏差", "反馈问题", "反馈结果"]);
      assert.match(file, /## 反馈问题\n\n## 反馈结果/);
      if (i < 2) {
        assert.match(file, /## 自检\n> 原标题：.*自检（/);
        assert.match(file, /\| 节拍偏差 \|/);
      }
      if (i >= 3) {
        assert.doesNotMatch(file.split("## 与节拍的偏差")[0], /\*\*与节拍的偏差\*\*/);
        const deviation = part.split("**与节拍的偏差**：\n")[1].split("\n\n## ")[0];
        assert.ok(file.includes("## 与节拍的偏差\n\n" + deviation + "\n\n"));
      }
    }
  });

  it("四份 YAML 能还原台账每个单元格，F01～F23 的初始变动保留埋设原文", async () => {
    const files = ["场景摘要", "事实", "伏笔", "信息差"];
    for (const [i, name] of files.entries()) {
      const raw = await text(book + "/记忆/" + name + ".yaml");
      assert.match(raw, /^# 来源：/);
      const items = parse(raw);
      const part = src.ledger.text.split("## " + (i + 1) + ". ")[1].split("\n## ")[0];
      const cells = part.split("\n").filter(l => l.startsWith("|")).slice(2)
        .map(line => line.slice(1, -1).split("|").map(c => c.trim()));
      assert.equal(items.length, [8, 47, 23, 10][i]);
      const projected = items.map((row, ix) => {
        if (i === 0) return [row.场景 + " " + row.标题 + (ix < 3 ? "（" + row.原编号 + "）" : ""), row.摘要];
        if (i === 1) return [row.主体, row.属性, row.值, row.出处];
        if (i === 3) return [row.信息, row.读者得知于, row.主角得知于];
        assert.equal(row.ID, "F" + String(ix + 1).padStart(2, "0"));
        assert.deepEqual(row.变动历史, [{ 场景: row.埋设, 变动: "埋设" }]);
        return [row.ID, row.内容, row.埋设, row.计划回收, row.状态];
      });
      assert.deepEqual(projected, cells);
    }
    const ledgerIntro = src.ledger.text.match(/^> (.*)$/m)[1];
    assert.ok((await text(book + "/记忆/场景摘要.yaml")).includes("# " + ledgerIntro));
    assert.ok((await text("docs/痛点记录.md")).endsWith(src.ledger.text.slice(src.ledger.text.indexOf("## 5."))));
  });

  it("卷大纲只去掉旧流程，四章的钩子、场景和备注来自指定原稿", async () => {
    const outline = await text(book + "/大纲/第01卷-勘误.md");
    assert.equal(outline, src.outline.text.replace(/^## 4\. [\s\S]*?(?=^## 6\. )/m, ""));
    assert.doesNotMatch(outline, /Claude Projects 设置/);
    const { 卷, 卷名, 章节 } = parse(await text(volume + "/_章节.yaml"));
    assert.equal(卷, 1);
    assert.equal(卷名, "勘误");
    assert.equal(章节.length, 4);
    const table = outline.split("| 章 | 章名（暂）")[1].split("\n").slice(2, 6);
    for (const [i, ch] of 章节.entries()) {
      const row = table[i].split("|").map(s => s.trim());
      assert.deepEqual([ch.章, ch.章名, ch.计划字数, ch.章末钩子], [Number(row[1]), row[2], row[4], row[5]]);
      assert.deepEqual(ch.场景, [`${i + 1}-1`, `${i + 1}-2`]);
      assert.equal(ch.按章审校, null);
    }
    assert.ok(章节[0].备注.endsWith(src.trial.text.slice(src.trial.text.indexOf("## 阶段 0 结论"))));
    assert.equal(章节[1].备注, null);
    for (const n of [3, 4]) {
      const part = src.draft.text.slice(src.draft.text.indexOf(`## 第 ${n} 章完成`));
      assert.equal(章节[n - 1].备注, part.split("\n---\n")[0].trimEnd() + "\n");
    }
  });

  it("原件归档逐字节一致，docs 只改名，设定、范文、风格及世界观均保留原文", async () => {
    const originalNames = await readdir(path.join(project, "import"));
    assert.equal(originalNames.length, 6);
    for (const name of originalNames) {
      const original = await readFile(path.join(project, "import", name));
      assert.deepEqual(await readFile(path.join(root, "import", name)), original);
      assert.deepEqual(await readFile(path.join(root, book, "归档", name)), original);
    }
    for (const [i, [oldName, newName]] of docGroups.entries()) {
      assert.equal(await text("docs/" + newName), src[i ? "spec" : "frame"].text);
      await assert.rejects(text("docs/" + oldName), { code: "ENOENT" });
    }
    assert.equal(await text(book + "/设定/设定工坊稿.md"), src.setting.text);
    assert.equal(await text(book + "/风格/范文库.md"), src.examples.text);
    assert.equal(await text(book + "/book.yaml"), src.spec.text.match(/\*\*book\.yaml\*\*[^\n]*\n```yaml\n([\s\S]*?)```/)[1]);
    assert.deepEqual(await readFile(path.join(root, "studio/_shared/写作流程.md")), await readFile(path.join(project, "studio/_shared/写作流程.md")));
    const style = await text(book + "/风格/风格画像.md");
    assert.match(style, /继承《通用写作规则》/);
    assert.doesNotMatch(style, /已迁出（v1.1）/);
    const sides = src.frame.text.match(/^### (4\.1 .+)\n\n([\s\S]*?)\n\n### (4\.2 .+)\n\n([\s\S]*?)\n\n\*\*风格禁区\*\*/m);
    for (const i of [1, 3]) assert.ok(style.includes("> 原标题：" + sides[i] + "\n\n" + sides[i + 1]));
    const shared = await text("studio/_shared/通用写作规则.md");
    const rules = src.frame.text.match(/^- \*\*(?:媒介错位的暗示|过早点破|克制写成无感)\*\*.*$/gm);
    assert.equal(rules.length, 3);
    for (const rule of rules) assert.ok(shared.includes(rule + "\n"));
    assert.ok((await text(book + "/构思/世界观方向候选.md")).endsWith(src.frame.text.match(/^## 5\. [\s\S]*?(?=^## 6\. )/m)[0]));
  });

  it("报告无缺行；删掉某场的一行或改动单个台账格，即使有归档也会逐行报出", async () => {
    const report = await text("docs/首次导入核对报告.md");
    assert.match(report, /### 找不到去处：0 行/);
    assert.match(report, /仅存于归档原件（26 行）/);
    const { out, scenes } = makeFiles(src);
    const files = new Map();
    for (const p of [...out.keys(), "docs/框架设计.md", "docs/v1需求说明书.md"]) files.set(p, await text(p));
    const line = "他低下头，接着校第四版。";
    files.set(scenes[0].path, files.get(scenes[0].path).replace("\n" + line + "\n", "\n"));
    const p = book + "/记忆/事实.yaml";
    files.set(p, files.get(p).replace("22 岁，夜班校对五年", "22 岁，夜班校对四年"));
    files.set(book + "/归档/" + names.trial[0], src.trial.text);
    const damaged = makeReport(src, files, scenes);
    assert.equal(damaged.counts[2], 2);
    const missing = damaged.report.split("### 找不到去处：2 行")[1].split("## docs")[0];
    assert.ok(missing.includes(line));
    assert.ok(missing.includes("| 许砚 | 年龄 / 工龄 | 22 岁，夜班校对五年 | 1-1 |"));
  });

  it("从已改名的 docs 也能演练，已有作品拒绝覆盖，docs 入口不接受其他路径", async () => {
    const newRoot = await fixture(parent, true);
    await launch(newRoot);
    const reportName = path.join(newRoot, "docs/首次导入核对报告.md");
    const report = await readFile(reportName, "utf8");
    assert.match(report, /已是新名，本次未再改名/);
    assert.match(report, /### 找不到去处：0 行/);
    await assert.rejects(launch(newRoot), err => err.code === 1 && /已存在，拒绝导入/.test(err.stderr));
    assert.equal(await readFile(reportName, "utf8"), report);
    for (const p of ["框架设计.md", "../studio/_shared/写作流程.md"]) {
      await assert.rejects(writeImportDoc(p, ""), /只能保存指定/);
    }
  });
});
