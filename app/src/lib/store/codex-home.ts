import path from "node:path";
import { homedir } from "node:os";
import { lstat, mkdir, realpath } from "node:fs/promises";
import { getPaths, hasCode, StoreError } from "./paths.mjs";

const profile = () => process.env.USERPROFILE || homedir();
export const defaultWritingHome = () => path.join(profile(), ".codex-novel-studio");
export const instructionNames = ["AGENTS.override.md", "AGENTS.md"] as const;
export const accountFiles = [...instructionNames, "config.toml", "dispatch.config.toml", ".env"] as const;
export type AccountFile = typeof accountFiles[number];

function inside(folder: string, candidate: string) {
  const rel = path.relative(folder, candidate);
  return !rel || (!path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path.sep));
}

export async function writingHomePath(setting: string) {
  if (typeof setting !== "string") throw new StoreError("请填写写作专用目录的完整路径。");
  const input = setting.trim().replace(/^(%USERPROFILE%|~)(?=[\\/]|$)/i, () => profile());
  if (!path.isAbsolute(input) || (process.platform === "win32" &&
      (/^\\\\[?.]\\/.test(input) || path.parse(input).root === "\\"))) {
    throw new StoreError("写作专用目录需要完整的绝对路径。");
  }
  const target = path.resolve(input);
  const project = await realpath(getPaths().root);
  const userFolder = await realpath(profile());
  const personal = path.join(userFolder, ".codex");
  function check(candidate: string) {
    if (inside(project,candidate) || inside(getPaths().root,candidate)) throw new StoreError("写作专用目录必须位于工作室项目文件夹之外。");
    if (inside(personal,candidate)) throw new StoreError("不能使用个人 .codex 目录或其子目录，请选择独立的写作专用目录。");
  }
  check(target);
  // 逐级核对实际位置，父目录的联接或 Windows 短文件名也不能把新目录建到项目或个人配置中。
  let current = path.parse(target).root;
  const parts = target.slice(current.length).split(path.sep).filter(Boolean);
  if (!parts.length) throw new StoreError("请选择专用文件夹，不要使用磁盘根目录。");
  if (process.platform === "win32" && parts.some(part => /[. ]$|[<>:"|?*\x00-\x1f]/.test(part))) {
    throw new StoreError("写作专用目录的路径含有无效符号或结尾的点、空格。");
  }
  for (const part of parts) {
    current = path.join(current,part);
    check(current);
    try { current = await realpath(current); }
    catch (err) { if (!hasCode(err,"ENOENT")) throw new StoreError("无法确认写作专用目录的位置，请检查路径。"); }
    check(current);
  }
  if (!path.relative(userFolder,current)) throw new StoreError("请使用单独的文件夹，不要把整个用户主目录作为写作专用目录。");
  return current;
}

export async function ensureWritingHome(setting: string) {
  const home = await writingHomePath(setting);
  try { await mkdir(home,{recursive:true,mode:0o700}); }
  catch { throw new StoreError("无法创建写作专用目录，请检查路径和文件夹权限。"); }
  return home;
}

export async function inspectAccountFiles(home: string, inspect = lstat): Promise<AccountFile[]> {
  const found: AccountFile[] = [];
  // 只探测这些公开文件名，不扫描目录，也不打开任何凭据。
  for (const name of accountFiles) {
    try {
      const info = await inspect(path.join(home,name));
      if (info.isSymbolicLink()) throw new StoreError("写作专用目录中的 " + name + " 是链接，无法确认隔离。");
      found.push(name); // 空说明文件也算存在。
    } catch (err) {
      if (err instanceof StoreError) throw err;
      if (!hasCode(err,"ENOENT")) throw new StoreError("无法检查专用目录中的 " + name + "，未发送资料。");
    }
  }
  return found;
}

