import path from "node:path";
import { randomUUID } from "node:crypto";
import { open, rename, unlink } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { hasCode } from "./paths.mjs";

/** 仅供存储层使用，调用方须先检查目标路径。 */
export async function atomicWrite(target: string, content: string | Uint8Array, replace = rename) {
  const temp = path.join(path.dirname(target), `.novel-studio-${randomUUID()}.tmp`);
  const handle = await open(temp, "wx");
  try {
    try {
      await handle.writeFile(content, "utf8");
    } finally {
      await handle.close();
    }
    for (let attempt = 0; ; attempt++) {
      try {
        await replace(temp, target);
        return;
      } catch (error) {
        if (attempt === 3 || !(hasCode(error, "EPERM") || hasCode(error, "EBUSY"))) throw error;
        await delay(40 * (attempt + 1));
      }
    }
  } catch (error) {
    await unlink(temp);
    throw error;
  }
}
