import { readFile } from "node:fs/promises";
import { parseDocument } from "yaml";
import { EditConflict,listDir, readText, revision, writeText } from "./index.ts";
import { partsOf, StoreError, studioPath } from "./paths.mjs";

export function bookRoot(id: string) {
  if (typeof id !== "string" || !id) throw new StoreError("请填写作品的英文编号。");
  if (!/^[a-z]/.test(id)) throw new StoreError("英文编号必须以小写字母开头。");
  if (/[^a-z0-9-]/.test(id)) throw new StoreError("英文编号只能使用小写字母、数字和连字符（-）。");
  if (id.length < 2 || id.length > 40) throw new StoreError("英文编号长度应为 2～40 个字符。");
  partsOf(id);
  return "books/" + id;
}

export function temporaryName(name: string) {
  return name.startsWith(".新书-") || name.startsWith("~$") || /(?:\.tmp|\.swp|~)$/i.test(name);
}

export function visibleName(name: string) {
  return !name.startsWith(".") && !temporaryName(name);
}

export function documentPath(book: string | null, file: string) {
  const root = book === null ? "_shared" : bookRoot(book);
  const parts = partsOf(file);
  if (!parts.length || parts.join("/") !== file || !parts.every(visibleName)) throw new StoreError("请选择文档库里可见的文件。");
  return root + "/" + file;
}

export type TreeEntry = { name: string; file: string; children?: TreeEntry[] };
export async function fileTree(root: string, folder = "", include = visibleName): Promise<TreeEntry[]> {
  const entries = await listDir(folder ? root + "/" + folder : root);
  const tree: TreeEntry[] = [];
  for (const item of entries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }))) {
    if (!include(item.name)) continue;
    const file = folder ? folder + "/" + item.name : item.name;
    if (item.isDirectory()) tree.push({ name: item.name, file, children: await fileTree(root, file, include) });
    else if (item.isFile()) tree.push({ name: item.name, file });
    else throw new StoreError("文件夹中有链接或特殊文件，请改用实际文件。");
  }
  return tree;
}

export function readBytes(file: string) {
  return studioPath(file).then(target => readFile(target));
}

export function checkedYaml(text: string, keepSourceTokens = false) {
  const doc = parseDocument(text, {keepSourceTokens});
  const error = doc.errors[0];
  if (error) throw new StoreError(`第 ${error.linePos?.[0]?.line ?? 1} 行附近的格式不正确，请检查缩进、冒号和引号。`);
  try { doc.toJS(); } catch { throw new StoreError("文档中的引用无法展开，请检查引用名称和层数。"); }
  return doc;
}

export async function openDocument(path: string) {
  const content = await readText(path);
  return { content, revision: revision(content) };
}

export async function saveDocument(path: string, content: string, expected?: string|{content:string}, reason="") {
  if (/\.ya?ml$/i.test(path)) checkedYaml(content);
  const setting=/^books\/([^/]+)\/设定\//.exec(path);
  if(setting){
    const {writeSettingBatch,readOptional}=await import("../impact/records.ts");
    const before=typeof expected==="object"?expected.content:await readOptional(path);
    if(typeof expected==="string" && (before===null || revision(before)!==expected))throw new EditConflict();
    try{
      const result=await writeSettingBatch(setting[1],[{file:path,before,after:content}],{reason});
      return {revision:revision(content),...result};
    }catch(e){if(e instanceof StoreError && e.message.startsWith("文件已变化"))throw new EditConflict(e.message);throw e;}
  }
  await writeText(path, content, expected);
  return { revision: revision(content) };
}
