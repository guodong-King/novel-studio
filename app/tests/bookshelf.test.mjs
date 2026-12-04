import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { scanBookshelf } from "../src/lib/bookshelf.ts";
import { countStoryWords } from "../src/lib/word-count.ts";
import { initializeStore } from "../src/lib/store/snapshots.mjs";
import { writeText } from "../src/lib/store/index.ts";

test("字数仅含正文：汉字和中文标点各一，连续英文数字合一，不计空白", () => {
  const body = "雾起，A12 到港。";
  assert.equal(countStoryWords(body), 7);
  assert.equal(countStoryWords("\uFEFF---\r\n标题: 不计\r\n---\r\n" + body + "\r\n## 自检\r\n不计"), 7);
  assert.equal(countStoryWords("𠮷“灯”……"), 6);
  assert.equal(countStoryWords(" A1\t23\nb4 "), 3);
  assert.equal(countStoryWords("Ａ１２ 2026年"), 3);
  assert.equal(countStoryWords("---\n---\n雾\n---\n港"), 2);
  assert.equal(countStoryWords("  \n"), 0);
});

test("任一固定小节开始即停止计数，近似标题和行内提及不会截断", () => {
  for (const heading of ["自检", "与节拍的偏差", "反馈问题", "反馈结果"]) {
    assert.equal(countStoryWords(`风。早\n## ${heading}  \n后记不计\n`), 3);
  }
  assert.equal(countStoryWords("## 自检报告\n灯灭"), 6);
  assert.equal(countStoryWords("写下 ## 自检"), 4);
});

test("扫描书架：正确统计各卷、取全书最新时间、隐藏归档，坏书和缺字段各自提示", async t => {
  const root = await mkdtemp(path.join(tmpdir(), "临时书架-"));
  const prior = process.env.NOVEL_STUDIO_ROOT;
  process.env.NOVEL_STUDIO_ROOT = root;
  t.after(async () => {
    if (prior === undefined) delete process.env.NOVEL_STUDIO_ROOT;
    else process.env.NOVEL_STUDIO_ROOT = prior;
    await rm(root, { recursive: true });
  });
  await initializeStore();
  assert.deepEqual(await scanBookshelf(), []);
  await writeText("books/雾/book.yaml", "id: fog\n书名: 雾港\n一句话: 雾中找灯。\n状态: 写作中");
  await writeText("books/雾/正文/卷一/场.md", "---\n场景: 1\n---\n雾起，A12 到港。\n## 反馈结果\n不计。");
  await writeText("books/雾/正文/卷二/场.md", "灯亮。");
  await writeText("books/雾/正文/卷一/_章节.yaml", "不计入正文");
  await writeText("books/雾/设定/地点.md", "不计入正文");
  const archive = path.join(root, "studio/books/雾/归档");
  await mkdir(archive);
  const original = path.join(archive, "原件.md");
  await writeFile(original, "不计入正文");
  const newest = new Date(Date.now() + 60_000);
  newest.setMilliseconds(0);
  await utimes(original, newest, newest);
  await writeText("books/坏书/book.yaml", "书名: [");
  await writeText("books/缺资料/book.yaml", "id: incomplete\n书名: 有书名");
  await writeText("books/已收起/book.yaml", "已归档: true");
  await writeText("books/只有笔记/说明.md", "不是作品");
  const books = await scanBookshelf();
  assert.equal(books.length, 3);
  assert.deepEqual(books[0], {
    folder: "雾", title: "雾港", premise: "雾中找灯。", status: "写作中", words: 10, modified: newest.getTime(),
  });
  assert.match(books.find(book => book.folder === "坏书").notice, /格式有误/);
  assert.match(books.find(book => book.folder === "缺资料").notice, /一句话、状态/);
  await writeText("books/雾/正文/卷二/场.md", "灯。");
  assert.equal((await scanBookshelf())[0].words, 9);
});
