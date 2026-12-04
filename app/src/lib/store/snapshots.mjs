import path from "node:path";
import { cp, mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { checkedPath, getPaths, rejectLink } from "./paths.mjs";

export const stampPattern = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z$/;

/** @param {string[]} stamps */
export function nextStamp(stamps) {
  const latest = stamps.sort().at(-1);
  let millis = Date.now();
  if (latest) {
    const iso = latest.slice(0, 11) + latest.slice(11, 19).replaceAll("-", ":") + latest.slice(19);
    millis = Math.max(millis, Date.parse(iso) + 1);
  }
  return new Date(millis).toISOString().replaceAll(":", "-");
}

export async function initializeStore() {
  const { studio, data } = getPaths();
  for (const relative of ["_shared/提示词模板", "_shared/新书模板", "books"]) {
    await mkdir(await checkedPath(studio, relative), { recursive: true });
  }
  for (const relative of ["history", "logs", "backups"]) {
    await mkdir(await checkedPath(data, relative), { recursive: true });
  }
}

export async function backupStudio() {
  const { studio, data } = getPaths();
  const backups = await checkedPath(data, "backups");
  const entries = await readdir(backups, { withFileTypes: true });
  const previous = entries.filter(entry => entry.isDirectory() && stampPattern.test(entry.name))
    .map(entry => entry.name).sort();
  const stamp = nextStamp(previous);
  const staging = await mkdtemp(path.join(backups, ".备份中-"));
  try {
    await cp(studio, staging, {
      recursive: true, preserveTimestamps: true,
      filter: async source => { await rejectLink(source); return true; },
    });
    await rename(staging, path.join(backups, stamp));
  } catch (error) {
    await rm(staging, { recursive: true });
    throw error;
  }
  // 只清理本程序命名的完整快照，新备份成功前不动旧备份。
  for (const name of previous.slice(0, -9)) {
    await rm(path.join(backups, name), { recursive: true });
  }
  return stamp;
}
