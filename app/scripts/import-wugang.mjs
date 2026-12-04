import path from "node:path";
import { constants } from "node:fs";
import { copyFile, lstat, mkdir, readdir, readFile, rename } from "node:fs/promises";
import { writeText } from "../src/lib/store/index.ts";
import { writeImportDoc } from "../src/lib/import/write-doc.ts";
import { checkedPath, getPaths, hasCode, studioPath } from "../src/lib/store/paths.mjs";
import { makeReport } from "../src/lib/import/audit.ts";
import { book, makeFiles, names, reportPath } from "../src/lib/import/wugang.ts";

async function importWugang() {
  const { root } = getPaths();
  const refuse = "《雾港》作品目录已存在，拒绝导入，不会覆盖任何文件。请在空的临时根目录中演练。";
  const folder = await studioPath("books/wugang", true);
  if (await lstat(folder).catch(error => {
    if (!hasCode(error, "ENOENT")) throw error;
    return null;
  })) throw new Error(refuse);

  const src = {};
  const present = {};
  for (const dir of ["docs", "import"]) present[dir] = await readdir(path.join(root, dir));
  for (const [key, candidates] of Object.entries(names)) {
    const dir = candidates.length === 2 ? "docs" : "import";
    const found = candidates.filter(name => present[dir].includes(name));
    if (found.length !== 1) throw new Error(`${dir}/ 中需要且只能有一份：${candidates.join(" 或 ")}`);
    const rel = dir + "/" + found[0];
    src[key] = { path: rel, text: await readFile(await checkedPath(root, rel), "utf8") };
  }
  const { out, scenes } = makeFiles(src);
  // 解析完成才创建作品目录。独占创建也挡住同时启动的第二个导入器。
  await mkdir(path.dirname(folder), { recursive: true });
  await mkdir(folder).catch(error => {
    if (hasCode(error, "EEXIST")) throw new Error(refuse);
    throw error;
  });
  const files = new Map();
  async function record(rel) {
    files.set(rel, await readFile(await checkedPath(root, rel), "utf8"));
  }
  for (const [rel, content] of out) {
    if (rel.startsWith("docs/")) await writeImportDoc(rel.slice(5), content);
    else await writeText(rel.slice("studio/".length), content);
    await record(rel);
  }
  await mkdir(await studioPath("books/wugang/归档"));
  for (const [key, source] of Object.entries(src)) {
    if (source.path.startsWith("import/")) {
      const rel = book + "/归档/" + path.basename(source.path);
      await copyFile(await checkedPath(root, source.path), await checkedPath(root, rel), constants.COPYFILE_EXCL);
      await record(rel);
    } else {
      const rel = "docs/" + names[key][1];
      if (source.path !== rel) await rename(await checkedPath(root, source.path), await checkedPath(root, rel));
      await record(rel);
    }
  }
  const { report, counts } = makeReport(src, files, scenes);
  await writeImportDoc(path.basename(reportPath), report);
  console.log(`《雾港》导入完成，${scenes.length} 个场景。已归位 ${counts[0]} 行，仅存归档 ${counts[1]} 行，找不到去处 ${counts[2]} 行。\n核对报告：${path.join(root, reportPath)}`);
}

importWugang().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
