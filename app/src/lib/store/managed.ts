import path from "node:path";
import { tmpdir } from "node:os";
import { mkdir, mkdtemp, readFile, readdir, rm, unlink } from "node:fs/promises";
import { atomicWrite } from "./atomic.ts";
import { checkedPath, getPaths, hasCode, StoreError } from "./paths.mjs";

function managed(file: string) {
  if (!/^(logs|drafts)(?:\/|$)/.test(file)) throw new StoreError("不是工作室管理的文件。");
  return checkedPath(getPaths().data, file);
}

export async function dataNames(folder: string) {
  try { return await readdir(await managed(folder)); }
  catch (e) { if (hasCode(e, "ENOENT")) return []; throw e; }
}
export async function readData(file: string) { return readFile(await managed(file), "utf8"); }
export async function writeData(file: string, content: string) {
  const target = await managed(file);
  await mkdir(path.dirname(target), { recursive: true });
  await atomicWrite(target, content);
}
export async function removeData(file: string) { await unlink(await managed(file)); }

// 系统提示留在父目录。传给模型进程的 cwd 自始就是新建的空目录。
export async function withModelDirectory<T>(system: string, run: (cwd: string, prompt: string) => Promise<T>, modelCatalog?: string) {
  const root = await mkdtemp(path.join(tmpdir(), "novel-call-"));
  try {
    const cwd = path.join(root, "work");
    const prompt = path.join(root, "system.txt");
    await mkdir(cwd);
    await atomicWrite(prompt, system);
    if (modelCatalog !== undefined) await atomicWrite(path.join(root, "models.json"), modelCatalog);
    return await run(cwd, prompt);
  } finally { await rm(root, { recursive: true }); }
}

