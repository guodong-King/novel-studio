import path from "node:path";
import { constants } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import { bookRoot } from "./library.ts";
import { checkedPath, hasCode, partsOf, StoreError, studioPath } from "./paths.mjs";

// 日常编辑仍不能写归档。迁移只可独占新建一份原件目录，不覆盖旧档。
export async function archiveMigrationInputs(book:string, name:string, inputs:string[]) {
  const root=bookRoot(book);
  if (partsOf(name).length!==1 || partsOf(name)[0]!==name) throw new StoreError("迁移归档名称无效。");
  const parent=await studioPath(root+"/归档");
  await mkdir(parent,{recursive:true});
  const dir=await checkedPath(parent,name);
  try { await mkdir(dir); }
  catch (e) {
    if (hasCode(e,"EEXIST")) throw new StoreError("迁移归档已存在，拒绝重复运行，未覆盖任何文件。");
    throw e;
  }
  for (const file of inputs) {
    if (!file.startsWith(root+"/") && !file.startsWith("_shared/提示词模板/") && file!=="_shared/新书模板/book.yaml") throw new StoreError("只能归档本书和本次改动的共享模板。");
    const relative=file.startsWith(root+"/")?file.slice(root.length+1):file;
    const target=await checkedPath(dir,relative);
    await mkdir(path.dirname(target),{recursive:true});
    await copyFile(await studioPath(file),target,constants.COPYFILE_EXCL);
  }
}
