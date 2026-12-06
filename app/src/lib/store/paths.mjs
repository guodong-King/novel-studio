import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { lstat, realpath } from "node:fs/promises";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

export function getPaths() {
  const root = path.resolve(process.env.NOVEL_STUDIO_ROOT || projectRoot);
  return {
    root,
    studio: path.join(root, "studio"),
    data: path.join(root, "data"),
    history: path.join(root, "data", "history"),
    backups: path.join(root, "data", "backups"),
  };
}

export class StoreError extends Error {}

/** @param {unknown} error @param {string} code */
export function hasCode(error, code) {
  return error instanceof Error && "code" in error && error.code === code;
}

/** @param {string} relative */
export function partsOf(relative) {
  if (typeof relative !== "string" || path.win32.isAbsolute(relative) || path.posix.isAbsolute(relative)) {
    throw new StoreError("只能使用作品区内的相对路径。");
  }
  const parts = relative.split(/[\\/]/).filter(part => part && part !== ".");
  // Windows 会忽略末尾的空格和点，并将某些名称当作设备而非文件。
  if (parts.some(part => /[<>:"|?*\x00-\x1f]|[. ]$/.test(part) ||
    /^(con|conin\$|conout\$|prn|aux|nul|(?:com|lpt)[1-9¹²³])(?:\.|$)/i.test(part))) {
    throw new StoreError("路径不能越出作品区，也不能使用系统保留的名称或符号。");
  }
  return parts;
}

/** @param {string} absolute */
export async function rejectLink(absolute) {
  try {
    if ((await lstat(absolute)).isSymbolicLink()) {
      throw new StoreError("不能通过链接访问其他位置，请使用作品区里的实际文件夹。");
    }
  } catch (error) {
    if (!hasCode(error, "ENOENT")) throw error;
  }
}

/** @param {string} base @param {string} relative */
export async function checkedPath(base, relative) {
  const parts = partsOf(relative);
  let current = base;
  await rejectLink(current);
  for (const part of parts) {
    current = path.join(current, part);
    await rejectLink(current);
  }
  return current;
}

// 将本次组装的作品范围传到所有底层文件读取，包括搜索、大纲快照和嵌套并行读取。
/** @type {AsyncLocalStorage<string>} */
const contextRoot = new AsyncLocalStorage();
/** @template T @param {string} root @param {()=>T} work */
export function withStudioReadScope(root,work) {
  const outer=contextRoot.getStore();
  if(outer && outer!==root)throw new StoreError("组装上下文时不能切换到其他作品。");
  return contextRoot.run(root,work);
}

/** @param {string} relative @param {boolean} [writing] */
export async function studioPath(relative, writing = false) {
  const parts = partsOf(relative);
  if (writing && !parts.length) throw new StoreError("请指定要保存的文件名。");
  const scope=contextRoot.getStore(),canonical=parts.join("/");
  if(scope && canonical!==scope && !canonical.startsWith(scope+"/") && !canonical.startsWith("_shared/"))
    throw new StoreError("上下文不能读取其他作品或工作区资料。");
  const studio = getPaths().studio;
  const target = await checkedPath(studio, relative);
  if (writing && parts[0]?.toLowerCase() === "books" && parts[2]) {
    let folder = parts[2];
    // 在启用了 DOS 短文件名的卷上，短名也可能指向同一个归档目录。
    if (process.platform === "win32" && folder.includes("~")) {
      try {
        folder = path.basename(await realpath(path.join(studio, ...parts.slice(0, 3))));
      } catch (error) {
        if (!hasCode(error, "ENOENT")) throw error;
      }
    }
    if (folder === "归档") throw new StoreError("作品的归档目录是只读的，不能修改。");
  }
  return target;
}
