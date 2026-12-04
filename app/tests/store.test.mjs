import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import path from "node:path";
import { tmpdir } from "node:os";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, symlink, writeFile } from "node:fs/promises";
import { atomicWrite } from "../src/lib/store/atomic.ts";
import { listDir, listHistory, readHistory, readText, restoreHistory, writeText } from "../src/lib/store/index.ts";
import { getPaths } from "../src/lib/store/paths.mjs";
import { backupStudio, initializeStore } from "../src/lib/store/snapshots.mjs";

let root;
const priorRoot = process.env.NOVEL_STUDIO_ROOT;
beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "小说工作室-"));
  process.env.NOVEL_STUDIO_ROOT = root;
  await initializeStore();
});
afterEach(async () => {
  if (priorRoot === undefined) delete process.env.NOVEL_STUDIO_ROOT;
  else process.env.NOVEL_STUDIO_ROOT = priorRoot;
  await rm(root, { recursive: true });
});

test("初始化只建立指定的空目录，可重复执行", async () => {
  await initializeStore();
  for (const leaf of ["studio/_shared/提示词模板", "studio/_shared/新书模板", "studio/books", "data/history", "data/logs", "data/backups"]) {
    assert.deepEqual(await readdir(path.join(root, leaf)), []);
  }
});

test("读写和历史接口均拒绝越界、绝对路径、Windows 盘符和替代数据流", async () => {
  for (const invalid of ["../外面", "books\\..\\..\\外面", "/绝对路径", "\\\\server\\share", "C:\\绝对路径", "C:相对路径", "books/稿.md:另存"]) {
    for (const action of [readText, listDir, listHistory, name => writeText(name, "越界")]) {
      await assert.rejects(() => action(invalid), /相对路径|路径不能越出/);
    }
  }
  await assert.rejects(readHistory("稿.md", "../其他作品.md"), /版本名称无效/);
});

test("作品归档可读不可写，不能用大小写、分隔符或尾部点空格绕过", async () => {
  const archive = path.join(getPaths().studio, "books", "秋", "归档");
  await mkdir(archive, { recursive: true });
  await writeFile(path.join(archive, "原稿.md"), "原件");
  assert.equal(await readText("books/秋/归档/原稿.md"), "原件");
  for (const name of ["books/秋/归档", "BOOKS\\秋\\归档\\新稿.md", "books/秋/./归档/子/稿", "books/秋/归档. /稿"]) {
    await assert.rejects(writeText(name, "改写"), /只读|路径不能/);
  }
  await assert.rejects(restoreHistory("books/秋/归档/原稿.md", "任何版本"), /只读/);
  await writeText("_shared/归档/说明.md", "不属于作品的归档目录");
});

test("不沿文件夹链接读写、备份或访问外部历史目录", async () => {
  const outside = path.join(root, "外部");
  await mkdir(outside);
  await symlink(outside, path.join(getPaths().studio, "转向"), "junction");
  await assert.rejects(writeText("转向/稿.md", "不可写"), /链接/);
  await assert.rejects(listDir("转向"), /链接/);
  await assert.rejects(backupStudio(), /链接/);
  assert.deepEqual(await readdir(getPaths().backups), []);
  await writeText("稿.md", "原稿");
  await symlink(outside, path.join(getPaths().history, "稿.md"), "junction");
  await assert.rejects(writeText("稿.md", "改稿"), /链接/);
  assert.equal(await readText("稿.md"), "原稿");
  assert.deepEqual(await readdir(outside), []);
});

test("中文路径和内容按 UTF-8 原样保存，替换成功不残留临时文件", async () => {
  const name = "books/雾港/正文/第一卷/灯.md";
  const content = "雾起了。\r\n“灯呢？”\n";
  await writeText(name, "");
  await writeText(name, content);
  assert.equal(await readText(name), content);
  assert.deepEqual(await readFile(path.join(getPaths().studio, name)), Buffer.from(content, "utf8"));
  assert.deepEqual((await listDir("books/雾港/正文/第一卷")).map(entry => entry.name), ["灯.md"]);
  assert.equal(await readHistory(name, (await listHistory(name))[0]), "");
});

test("替换时短暂占用会重试；始终失败时保住旧稿并清理临时文件", async () => {
  const target = path.join(getPaths().studio, "测试.txt");
  await writeFile(target, "甲");
  let attempts = 0;
  await atomicWrite(target, "乙", async (temp, dest) => {
    attempts++;
    assert.equal(path.dirname(temp), path.dirname(target));
    assert.equal(await readFile(dest, "utf8"), "甲");
    if (attempts < 3) throw Object.assign(new Error(), { code: "EPERM" });
    await rename(temp, dest);
  });
  assert.equal(attempts, 3);
  attempts = 0;
  await assert.rejects(atomicWrite(target, "丙", async () => {
    attempts++;
    throw Object.assign(new Error(), { code: "EBUSY" });
  }), { code: "EBUSY" });
  assert.equal(attempts, 4);
  assert.equal(await readFile(target, "utf8"), "乙");
  assert.deepEqual((await readdir(getPaths().studio)).sort(), ["_shared", "books", "测试.txt"]);
});

test("历史按毫秒由新到旧；回退先保留现稿；同内容保存或回退不增加历史", async () => {
  const name = "_shared/写作规则.md";
  await writeText(name, "初稿");
  const file = path.join(getPaths().studio, name);
  const originalTime = (await stat(file)).mtimeMs;
  await writeText(name, "初稿");
  assert.equal((await stat(file)).mtimeMs, originalTime);
  assert.deepEqual(await listHistory(name), []);
  await Promise.all([writeText(name, "第二稿"), writeText(name, "第三稿")]);
  const versions = await listHistory(name);
  assert.equal(versions.length, 2);
  assert.ok(versions[0] > versions[1]);
  assert.match(versions[0], /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z\.md$/);
  assert.equal(await readHistory(name, versions[0]), "第二稿");
  assert.equal(await readFile(path.join(getPaths().history, name, versions[1]), "utf8"), "初稿");
  await restoreHistory(name, versions[1]);
  assert.equal(await readText(name), "初稿");
  const restored = await listHistory(name);
  assert.equal(restored.length, 3);
  assert.equal(await readHistory(name, restored[0]), "第三稿");
  await restoreHistory(name, versions[1]);
  assert.deepEqual(await listHistory(name), restored);
});

test("启动备份整棵目录，包括空目录、归档和共享文件；仅保留最近十份", async () => {
  const { studio, backups } = getPaths();
  await mkdir(path.join(studio, "books/秋/归档"), { recursive: true });
  await writeFile(path.join(studio, "books/秋/归档/原文.md"), "归档原文");
  await mkdir(path.join(backups, "手工保留"));
  const snapshots = [];
  for (let i = 0; i < 12; i++) {
    await writeFile(path.join(studio, "_shared/约定.md"), `第${i}次`);
    snapshots.push(await backupStudio());
  }
  assert.deepEqual((await readdir(backups)).sort(), [...snapshots.slice(2), "手工保留"]);
  assert.equal(await readFile(path.join(backups, snapshots[2], "_shared/约定.md"), "utf8"), "第2次");
  assert.equal(await readFile(path.join(backups, snapshots[11], "books/秋/归档/原文.md"), "utf8"), "归档原文");
  assert.deepEqual(await readdir(path.join(backups, snapshots[11], "_shared/新书模板")), []);
});

test("完全空的作品区也可备份", async () => {
  const { studio, backups } = getPaths();
  await rm(path.join(studio, "_shared"), { recursive: true });
  await rm(path.join(studio, "books"), { recursive: true });
  const stamp = await backupStudio();
  assert.deepEqual(await readdir(path.join(backups, stamp)), []);
});
