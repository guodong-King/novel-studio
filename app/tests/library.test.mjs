import assert from "node:assert/strict";
import { beforeEach, afterEach, test } from "node:test";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { unzipSync } from "fflate";
import { scanBookshelf } from "../src/lib/bookshelf.ts";
import { manuscript, fullText } from "../src/lib/manuscript.ts";
import { previewDocument } from "../src/lib/preview.ts";
import { createBook, setArchived } from "../src/lib/store/books.ts";
import { attachment, downloadName, exportZip } from "../src/lib/store/export.ts";
import { EditConflict, listHistory, readHistory, readText, restoreHistory, writeText } from "../src/lib/store/index.ts";
import { bookRoot, documentPath, fileTree, openDocument, saveDocument } from "../src/lib/store/library.ts";

const source = fileURLToPath(new URL("../../studio/", import.meta.url));
const prior = process.env.NOVEL_STUDIO_ROOT;
const input = { id: "test-book", title: ' "灯": #港 {类型} ', genre: "古典 / 近代",
  premise: '第一行：# "问"\n第二行: {书名} \\ & $&' };
let root;
const disk = rel => path.join(root, "studio", rel);
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "文档库-"));
  for (const dir of ["_shared", "books/wugang"]) await cp(path.join(source, dir), disk(dir), { recursive: true });
  process.env.NOVEL_STUDIO_ROOT = root;
});
afterEach(async () => {
  if (prior === undefined) delete process.env.NOVEL_STUDIO_ROOT; else process.env.NOVEL_STUDIO_ROOT = prior;
  await rm(root, { recursive: true });
});

test("新书复制整个模板，保留空目录和注释，中文、引号、换行和占位符样文字均原样往返", async () => {
  await mkdir(disk("_shared/新书模板/附录/空目录"), { recursive: true });
  await createBook(input);
  const prefix = bookRoot(input.id) + "/";
  const source = await readText(prefix + "book.yaml");
  const m = parse(source);
  assert.deepEqual([m.id, m.书名, m.类型, m.一句话], [input.id, input.title, input.genre, input.premise]);
  assert.match(source, /# 写作助手据此禁止泄底/);
  assert.ok((await readText(prefix + "风格/风格画像.md")).includes("# " + input.title + " · 风格画像"));
  for (const d of ["构思", "归档", "附录/空目录"]) assert.deepEqual(await readdir(disk(prefix + d)), []);
  assert.deepEqual(await readdir(disk(prefix + "正文/第01卷")), ["_章节.yaml"]);
  assert.deepEqual(await listHistory(prefix + "book.yaml"), []);
});

test("书名、编号、Windows 保留名、已有和已归档的编号均有中文提示", async () => {
  await assert.rejects(createBook({ ...input, title: " " }), /书名/);
  for (const [id, expected] of [["", /填写/], ["Ab", /开头/], ["ab_", /只能使用/], ["a", /长度/], ["a".repeat(41), /长度/], ["con", /保留/]]) {
    await assert.rejects(createBook({ ...input, id }), expected);
  }
  await assert.rejects(createBook({ ...input, id: "wugang" }), /已.*使用/);
  await setArchived("wugang", true);
  await assert.rejects(createBook({ ...input, id: "wugang" }), /已.*使用/);
});

test("新书中途遇到坏模板会清理；同时创建同名作品只成一部", async () => {
  const bad = "_shared/新书模板/风格/损坏.yaml";
  await writeText(bad, "字段: ]");
  await assert.rejects(createBook(input), /损坏.yaml.*第 1 行/);
  assert.deepEqual(await readdir(disk("books")), ["wugang"]);
  await writeText(bad, "字段: 正常");
  const results = await Promise.allSettled([createBook(input), createBook(input)]);
  assert.equal(results.filter(r => r.status === "fulfilled").length, 1);
  assert.deepEqual((await readdir(disk("books"))).sort(), ["test-book", "wugang"]);
});

test("归档和恢复都保留历史、文件和书架状态", async () => {
  const file = "books/wugang/book.yaml";
  const original = await readText(file);
  await setArchived("wugang", true);
  assert.equal(parse(await readText(file)).已归档, true);
  assert.equal(await readHistory(file, (await listHistory(file))[0]), original);
  assert.deepEqual(await scanBookshelf(), []);
  assert.equal((await scanBookshelf(true))[0].archived, true);
  await setArchived("wugang", false);
  assert.equal(parse(await readText(file)).已归档, false);
  assert.equal((await scanBookshelf())[0].title, "雾港");
  assert.equal((await listHistory(file)).length, 2);
});

test("作品编号与文档必须留在选定的库中，不展示或接受临时文件", async () => {
  for (const id of ["../_shared", "books/wugang", "aa\\..\\bb", "C:书", "_shared", ""]) {
    assert.throws(() => documentPath(id, "book.yaml"));
    await assert.rejects(setArchived(id, true));
    await assert.rejects(exportZip(id));
    await assert.rejects(manuscript(id));
  }
  for (const file of ["../wugang/book.yaml", "正文/../../另一本书", "C:/x", "风格\\稿.md", ".env.local", "正文/.novel-studio-1.tmp"]) {
    assert.throws(() => documentPath("test-book", file));
    assert.throws(() => documentPath(null, file));
  }
  await writeText("_shared/.隐藏.md", "");
  await writeText("_shared/备用.tmp", "");
  assert.ok((await fileTree("_shared")).every(e => !e.name.startsWith(".") && !e.name.endsWith(".tmp")));
  await assert.rejects(saveDocument(documentPath("wugang", "归档/原文.md"), "改写"), /只读/);
});

test("YAML 报出错误行而不保存，正确的 YAML 可保存、回退", async () => {
  const file = "books/wugang/book.yaml";
  const old = await openDocument(file);
  await assert.rejects(saveDocument(file, "书名: 灯\n类型: ]\n", old.revision), /第 2 行/);
  assert.equal(await readText(file), old.content);
  assert.deepEqual(await listHistory(file), []);
  const saved = await saveDocument(file, "书名: 新书\n", old.revision);
  await restoreHistory(file, (await listHistory(file))[0], saved.revision);
  assert.equal(await readText(file), old.content);
});

test("外部修改和两个同时保存均触发冲突；强制保存留住外部那版", async () => {
  const file = "_shared/通用写作规则.md";
  const old = await openDocument(file);
  await writeFile(disk(file), "记事本的版本");
  await assert.rejects(saveDocument(file, "我的版本", old.revision), EditConflict);
  assert.equal(await readText(file), "记事本的版本");
  assert.deepEqual(await listHistory(file), []);
  const saved = await saveDocument(file, "我的版本");
  const [previous] = await listHistory(file);
  assert.equal(await readHistory(file, previous), "记事本的版本");
  const results = await Promise.allSettled(["第一次", "第二次"].map(t => saveDocument(file, t, saved.revision)));
  assert.equal(results.filter(r => r.status === "rejected" && r.reason instanceof EditConflict).length, 1);
  await assert.rejects(restoreHistory(file, previous, saved.revision), EditConflict);
});

test("《雾港》全文确含原八场正文，卷章名和顺序正确，没有节拍、自检或反馈", async () => {
  const titles = ["补白", "缺格", "天光", "晨报", "盘问", "问灯", "收缴", "义庄"];
  const chapters = ["补白", "天光", "来客", "留底"];
  const blocks = ["# 雾港", "## 第一卷　勘误"];
  for (let i = 0; i < 4; i++) {
    blocks.push("### 第" + (i + 1) + "章　" + chapters[i]);
    const scenes = [];
    for (let j = 0; j < 2; j++) {
      const file = `books/wugang/正文/第01卷/00${i + 1}-${j + 1}_${titles[i * 2 + j]}.md`;
      const text = (await readFile(disk(file), "utf8")).replaceAll("\r\n", "\n");
      scenes.push(text.split("\n---\n")[1].split("\n## 自检")[0].trim());
    }
    blocks.push(scenes.join("\n\n* * *\n\n"));
  }
  const result = (await fullText("wugang", "雾港")).replaceAll("\r\n", "\n");
  assert.equal(result, blocks.join("\n\n") + "\n");
  assert.doesNotMatch(result, /## 自检|节拍|## 反馈/);
  assert.deepEqual((await manuscript("wugang"))[0].chapters.flatMap(ch => ch.scenes.map(s => s.title)), titles);
});

test("按卷、章、场的数字顺序合并，没有登记的章节和场景也不丢", async () => {
  await createBook(input);
  const prefix = "books/test-book/正文/";
  for (const [file, body] of [["第10卷/012-1_末.md", "尾声"], ["第02卷/010-10_晚.md", "晚场"],
    ["第02卷/010-2_早.md", "早场"], ["第02卷/009-1_九.md", "九章"]]) await writeText(prefix + file, body + "\n## 反馈结果\n排除");
  await writeText(prefix + "第02卷/_章节.yaml", "卷名: 转折\n章节: [{章: 10, 章名: 十章}]");
  assert.match(await fullText("test-book", "灯"), /## 第一卷\n\n## 第二卷　转折\n\n### 第9章\n\n九章\n\n### 第10章　十章\n\n早场\n\n\* \* \*\n\n晚场\n\n## 第十卷\n\n### 第12章\n\n尾声\n$/);
});

test("ZIP 完整解压，保留中文文件名、UTF-8 文件头标志与空目录，不夹带临时文件或工作数据", async () => {
  await createBook(input);
  await writeText("books/test-book/正文/.novel-studio-1.tmp", "临时");
  await writeText(".env.local", "不导出");
  await writeText("data/日志.txt", "不导出");
  for (const [id, prefix] of [["test-book", "test-book/"], [null, "studio/"]]) {
    const bytes = Buffer.from(await exportZip(id));
    const files = unzipSync(bytes);
    const names = Object.keys(files);
    assert.ok(names.every(n => n.startsWith(prefix) && !n.includes("data/") && !n.includes(".env") && !n.endsWith(".tmp")));
    const base = disk(id ? "books/" + id : "");
    const entries = await readdir(base, { recursive: true, withFileTypes: true });
    const expected = entries.filter(e => e.isFile()).map(e => path.relative(base, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
      .filter(p => !p.startsWith("data/") && p !== ".env.local" && !p.endsWith(".tmp")).map(p => prefix + p);
    assert.deepEqual(names.filter(n => !n.endsWith("/")).sort(), expected.sort());
    const book = id ? prefix : "studio/books/test-book/";
    assert.ok(files[book + "归档/"]);
    const doc = "设定/设定工坊稿.md";
    assert.equal(new TextDecoder().decode(files[book + doc]), await readText("books/test-book/" + doc));
    // 从中央目录读取实际文件名和标志，再检查对应的本地文件头，不推断编码。
    let pos = bytes.readUInt32LE(bytes.length - 6);
    let chinese = 0;
    while (bytes.readUInt32LE(pos) === 0x02014b50) {
      const size = bytes.readUInt16LE(pos + 28);
      const name = bytes.toString("utf8", pos + 46, pos + 46 + size);
      if (/\p{Script=Han}/u.test(name)) {
        assert.ok(bytes.readUInt16LE(pos + 8) & 0x800);
        assert.ok(bytes.readUInt16LE(bytes.readUInt32LE(pos + 42) + 6) & 0x800);
        chinese++;
      }
      pos += 46 + size + bytes.readUInt16LE(pos + 30) + bytes.readUInt16LE(pos + 32);
    }
    assert.ok(chinese > 0);
  }
  const name = downloadName("雾港-全文", "md", new Date(2026, 11, 4));
  assert.equal(name, "雾港-全文-2026-12-04.md");
  assert.ok(attachment(name).endsWith("UTF-8''" + encodeURIComponent(name)));
});

test("预览支持中文表格和代码块，不执行原文 HTML，头信息与正文分开", () => {
  const preview = previewDocument("---\n标题: 港\n---\n|甲|乙|\n|---|---|\n|一|二|\n\n~~~js\n示例\n~~~\n<script>坏</script>");
  assert.match(preview.header, /标题: 港/);
  assert.match(preview.html, /<table>/);
  assert.match(preview.html, /<pre><code/);
  assert.match(preview.html, /&lt;script&gt;/);
  assert.doesNotMatch(preview.html, /<script>|标题: 港/);
});
