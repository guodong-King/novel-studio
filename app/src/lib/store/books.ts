import path from "node:path";
import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { isMap } from "yaml";
import { atomicWrite } from "./atomic.ts";
import { listDir, readText, revision, withMessage, writeText } from "./index.ts";
import { bookRoot, checkedYaml, fileTree, readBytes, temporaryName, type TreeEntry } from "./library.ts";
import { checkedPath, hasCode, StoreError, studioPath } from "./paths.mjs";

export interface NewBook { id: string; title: string; genre: string; premise: string }
export async function createBook(input: NewBook) {
  const root = bookRoot(input.id);
  if (typeof input.title !== "string" || !input.title.trim()) throw new StoreError("请填写书名。");
  if (typeof input.genre !== "string" || typeof input.premise !== "string") throw new StoreError("类型和一句话请填写文字，也可以留空。");
  const values: Record<string, string> = { id: input.id, 书名: input.title, 类型: input.genre, 一句话: input.premise };
  const template = "_shared/新书模板";
  const duplicate = "这个英文编号已经被使用（包括已归档的作品），请换一个。";
  return withMessage("新建失败，请检查新书模板和磁盘空间。", async () => {
    const target = await studioPath(root, true);
    if ((await listDir("books")).some(e => e.name.toLowerCase() === input.id)) throw new StoreError(duplicate);
    const tree = await fileTree(template, "", name => name !== ".gitkeep" && !temporaryName(name));
    if (!tree.some(e => e.file === "book.yaml" && !e.children)) throw new StoreError("新书模板缺少作品资料 book.yaml。");
    const staging = await mkdtemp(path.join(path.dirname(target), ".新书-"));
    async function copy(entries: TreeEntry[]) {
      for (const entry of entries) {
        const dest = await checkedPath(staging, entry.file);
        if (entry.children) {
          await mkdir(dest);
          await copy(entry.children);
        } else {
          const source = template + "/" + entry.file;
          if (/\.(?:md|ya?ml)$/i.test(entry.name)) {
            const yaml = /\.ya?ml$/i.test(entry.name);
            const filled = (await readText(source)).replace(/\{(id|书名|类型|一句话)\}/g,
              (_, key: string) => yaml ? JSON.stringify(values[key]) : values[key]);
            if (yaml) {
              try { checkedYaml(filled); } catch (err) {
                throw new StoreError(`新书模板「${entry.file}」有误。${(err as Error).message}`);
              }
            }
            await atomicWrite(dest, filled);
          } else await atomicWrite(dest, await readBytes(source));
        }
      }
    }
    try {
      await copy(tree);
      for (const folder of ["构思", "归档", "正文/第01卷"]) await mkdir(await checkedPath(staging, folder), { recursive: true });
      await rename(staging, target).catch(err => {
        if (hasCode(err, "ENOTEMPTY") || hasCode(err, "EEXIST") || hasCode(err, "EPERM")) throw new StoreError(duplicate);
        throw err;
      });
    } catch (err) {
      await rm(staging, { recursive: true });
      throw err;
    }
    return input.id;
  });
}

export async function setArchived(id: string, archived: boolean) {
  const file = bookRoot(id) + "/book.yaml";
  const source = await readText(file);
  const doc = checkedYaml(source);
  if (!isMap(doc.contents)) throw new StoreError("作品资料格式有误，请在文档库中修正后再试。");
  if ((doc.get("已归档") === true) === archived) return;
  doc.set("已归档", archived);
  await writeText(file, doc.toString(), revision(source));
}
