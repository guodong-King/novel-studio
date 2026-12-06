import type { scopedReader } from "./index.ts";
import { checkedYaml, visibleName } from "../store/library.ts";
import { splitFrontMatter } from "../word-count.ts";

type Reader = ReturnType<typeof scopedReader>;

export async function materialFiles(io: Reader, folder: string, recursive = false, allFiles = false): Promise<string[]> {
  const files: string[] = [];
  const entries = (await io.list(folder)).sort((a,b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
  for (const e of entries) {
    if (!visibleName(e.name) || ["归档", "构思"].includes(e.name)) continue;
    const file = folder + "/" + e.name;
    if (e.isFile() && (allFiles || /\.md$/i.test(e.name))) files.push(file);
    if (recursive && e.isDirectory()) files.push(...await materialFiles(io, file, true, allFiles));
  }
  return files;
}

// 只按全书中已经明确的卷→部归属选部，不把别部误当作当前部。
export async function outlineFiles(io: Reader, folder: string, volume: string) {
  const files = await materialFiles(io, folder, true);
  const volumes = files.filter(f => /^第\d+卷/.test(f.split("/").at(-1)!));
  const whole = folder + "/全书.md";
  const upper: string[] = [];
  if (files.includes(whole)) {
    upper.push(whole);
    const { header } = splitFrontMatter(await io.read(whole));
    const part = header && checkedYaml(header.replace(/---\s*$/, "")).toJS()?.卷所属部?.[Number(volume.slice(1,-1))];
    if (Number.isSafeInteger(part) && part > 0) upper.push(folder + "/第" + String(part).padStart(2,"0") + "部.md");
  }
  return { volumes, upper };
}
