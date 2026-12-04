import { zipSync, type Zippable } from "fflate";
import { listDir } from "./index.ts";
import { bookRoot, readBytes, temporaryName } from "./library.ts";

export async function exportZip(id: string | null) {
  const root = id === null ? "" : bookRoot(id);
  const prefix = (id ?? "studio") + "/";
  const contents: Zippable = Object.create(null);
  const empty = new Uint8Array();
  contents[prefix] = empty;
  async function visit(folder: string, zipFolder: string) {
    for (const entry of await listDir(folder)) {
      if (temporaryName(entry.name) || entry.name.toLowerCase() === ".env.local" ||
        (entry.isDirectory() && entry.name.toLowerCase() === "data")) continue;
      const file = folder ? folder + "/" + entry.name : entry.name;
      const key = zipFolder + entry.name;
      if (entry.isDirectory()) {
        contents[key + "/"] = empty;
        await visit(file, key + "/");
      } else if (entry.isFile()) contents[key] = await readBytes(file);
    }
  }
  await visit(root, prefix);
  return zipSync(contents);
}

export function downloadName(title: string, ext: string, now = new Date()) {
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, "0")).join("-");
  return title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") + "-" + date + "." + ext;
}

export function attachment(name: string) {
  const encoded = encodeURIComponent(name).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16));
  return `attachment; filename="novel-studio.${name.split(".").pop()}"; filename*=UTF-8''${encoded}`;
}
