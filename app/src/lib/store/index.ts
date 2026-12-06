import path from "node:path";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import { link, mkdir, readFile, readdir, rmdir, stat, unlink, utimes } from "node:fs/promises";
import { atomicWrite } from "./atomic.ts";
import { checkedPath, getPaths, hasCode, StoreError, studioPath } from "./paths.mjs";
import { nextStamp, stampPattern } from "./snapshots.mjs";

export async function withMessage<T>(message: string, action: () => Promise<T>): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof StoreError) throw error;
    throw new StoreError(message, { cause: error });
  }
}

export function readText(relPath: string) {
  return withMessage("未能读取文件，请确认文件仍在原处且可以打开。", async () =>
    readFile(await studioPath(relPath), "utf8"));
}

export function listDir(relPath: string) {
  return withMessage("未能打开文件夹，请确认它仍在原处且可以打开。", async () =>
    readdir(await studioPath(relPath), { withFileTypes: true }));
}

// 构思工具只需要场景开头的节拍。遇到资料结束行即关闭文件，不扫描后面的正文。
export function readSceneHeader(file:string) {
  return withMessage("未能读取场景节拍。",async()=>{
    const stream=createReadStream(await studioPath(file),{encoding:"utf8",highWaterMark:1024});
    const lines=createInterface({input:stream,crlfDelay:Infinity});
    const header:string[]=[];
    try {
      for await(const line of lines){
        if(!header.length && !/^\uFEFF?---\s*$/.test(line))break;
        header.push(line);
        if(header.length>1 && /^(?:---|\.\.\.)\s*$/.test(line))return header.join("\n")+"\n";
      }
      throw new StoreError("场景开头的资料不完整，请检查："+file);
    }finally{lines.close();stream.destroy();}
  });
}

export function fileModifiedAt(relPath: string) {
  return withMessage("未能读取文件的修改时间。", async () =>
    (await stat(await studioPath(relPath))).mtimeMs);
}

function historyDir(relPath: string) {
  return checkedPath(getPaths().data, path.join("history", relPath));
}

function versionStamp(name: string, extension: string) {
  if (!name.endsWith(extension)) return null;
  const stamp = name.slice(0, name.length - extension.length);
  return stampPattern.test(stamp) ? stamp : null;
}

async function versions(dir: string, extension: string) {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries.filter(item => item.isFile() && versionStamp(item.name, extension))
      .map(item => item.name).sort().reverse();
  } catch (error) {
    if (hasCode(error, "ENOENT")) return [];
    throw error;
  }
}

export function listHistory(relPath: string) {
  return withMessage("未能读取历史版本列表。", async () => {
    const target = await studioPath(relPath);
    return versions(await historyDir(relPath), path.extname(target));
  });
}

export function readHistory(relPath: string, versionId: string) {
  return withMessage("未能打开这个历史版本，请确认它仍在原处。", async () => {
    const target = await studioPath(relPath);
    if (!versionStamp(versionId, path.extname(target))) throw new StoreError("历史版本名称无效。");
    return readFile(await checkedPath(await historyDir(relPath), versionId), "utf8");
  });
}

// 单用户也可能连续点两次保存。按调用顺序完成读旧稿、存历史、换新稿。
let pending: Promise<void> = Promise.resolve();

export function revision(content: string) {
  return createHash("sha256").update(content, "utf8").digest("base64url");
}

export class EditConflict extends StoreError {
  constructor(message="这个文件在别处被改过。") { super(message); }
}

// 只供已验证目标和历史目录的存储操作使用。
export async function saveVersionedFile(target: string, dir: string, content: string, expected?: string | {content:string}) {
  let original: string | undefined;
  try {
    original = await readFile(target, "utf8");
  } catch (error) {
    if (!hasCode(error, "ENOENT")) throw error;
  }
  if (typeof expected === "string" && (original === undefined || revision(original) !== expected)) throw new EditConflict();
  if (typeof expected === "object" && original !== expected.content) throw new EditConflict();
  if (original === content) return;
  await mkdir(path.dirname(target), { recursive: true });
  let savedVersion: string | undefined;
  if (original !== undefined) {
    const ext = path.extname(target);
    await mkdir(dir, { recursive: true });
    const [latest] = await versions(dir, ext);
    const stamp = nextStamp(latest ? [latest.slice(0, latest.length - ext.length)] : []);
    savedVersion = path.join(dir, stamp + ext);
    await atomicWrite(savedVersion, original);
  }
  try {
    await atomicWrite(target, content);
    return savedVersion;
  } catch (error) {
    if (savedVersion) await unlink(savedVersion);
    throw error;
  }
}

export function writeText(relPath: string, content: string, expected?: string | {content:string}) {
  const save = pending.then(() => withMessage("保存失败，请检查剩余空间和文件是否被其他程序占用。", async () => {
    await saveVersionedFile(await studioPath(relPath, true), await historyDir(relPath), content, expected);
  }));
  pending = save.catch(() => {});
  return save;
}

export async function restoreHistory(relPath: string, versionId: string, expected?: string) {
  await studioPath(relPath, true);
  await writeText(relPath, await readHistory(relPath, versionId), expected);
}

export type FileChange = {file:string; before:string; after:string};
// 预览持有文件原文。共用单文件保存队列，先核对整批（含只读条件），再逐文件原子发布。
export type BatchEntry = {file:string; before:string|null; after:string|null; preserveTimes?:{atime:number;mtime:number}};
export function writeBatch(changes:BatchEntry[], checkDirectories?:()=>Promise<void>,removeEmptyFolders:string[]=[]) {
  const save=pending.then(()=>withMessage("未能保存这批更改，请刷新后核对。",async()=>{
    await checkDirectories?.();
    if(new Set(changes.map(f=>f.file.toLowerCase())).size!==changes.length)throw new StoreError("同一位置出现两份修改，请重新预览。");
    const files=[];
    for(const change of changes){
      const target=await studioPath(change.file,change.before!==change.after);
      const current=await readFile(target,"utf8").catch(e=>{if(!hasCode(e,"ENOENT"))throw e;return null;});
      if(current!==change.before)throw new StoreError("文件已变化，请刷新并重新预览；本批未写入："+change.file);
      if(change.before!==change.after)files.push({...change,target,dir:await historyDir(change.file)});
    }
    const written:(BatchEntry & {target:string;version?:string})[]=[];
    const newFolders=new Set<string>();
    const removedFolders:string[]=[];
    try {
      for(const f of files){
        let version:string|undefined;
        if(f.after===null && f.before!==null){
          const ext=path.extname(f.target);
          await mkdir(f.dir,{recursive:true});
          const stamps=(await versions(f.dir,ext)).map(v=>v.slice(0,-ext.length));
          version=path.join(f.dir,nextStamp(stamps)+ext);
          await atomicWrite(version,f.before);
          try{
            if(await readFile(f.target,"utf8")!==f.before)throw new EditConflict();
            await unlink(f.target);
          }catch(e){await unlink(version);throw e;}
        }else if(f.before===null && f.after!==null){
          const folder=path.dirname(f.target),first=await mkdir(folder,{recursive:true});
          if(first){
            newFolders.add(first);
            let dir=first;
            for(const child of path.relative(first,folder).split(path.sep).filter(Boolean)){
              dir=path.join(dir,child);newFolders.add(dir);
            }
          }
          await atomicWrite(f.target,f.after,async(temp,dest)=>{await link(temp,dest);await unlink(temp);});
        }else if(f.after!==null && f.before!==null){
          version=await saveVersionedFile(f.target,f.dir,f.after,{content:f.before});
        }
        written.push({...f,version});
        // 纯结构迁移保留原稿时间，使按场景修改日期记录的摘要不会立即过期。
        if(f.preserveTimes)await utimes(f.target,f.preserveTimes.atime,f.preserveTimes.mtime);
      }
      for(const rel of removeEmptyFolders){
        const folder=await studioPath(rel,true);
        try{await rmdir(folder);removedFolders.push(folder);}
        catch(e){
          if(hasCode(e,"ENOTEMPTY"))throw new StoreError("卷目录里还有其他文件，不能安全删除，未改动原稿。");
          if(!hasCode(e,"ENOENT"))throw e;
        }
      }
    }catch(e){
      for(const folder of removedFolders.reverse())await mkdir(folder,{recursive:true});
      for(const f of written.reverse()){
        const current=await readFile(f.target,"utf8").catch(err=>{if(!hasCode(err,"ENOENT"))throw err;return null;});
        if(current!==f.after)continue;
        if(f.before===null) await unlink(f.target);
        else await atomicWrite(f.target,f.before);
        if(f.before!==null && f.preserveTimes)await utimes(f.target,f.preserveTimes.atime,f.preserveTimes.mtime);
        if(f.version)await unlink(f.version);
      }
      for(const dir of [...newFolders].sort((a,b)=>b.length-a.length)){
        await rmdir(dir).catch(err=>{if(!hasCode(err,"ENOTEMPTY")&&!hasCode(err,"ENOENT"))throw err;});
      }
      throw e;
    }
  }));
  pending=save.catch(()=>{});
  return save;
}

export function archiveVersion(relPath: string, content: string) {
  const save = pending.then(async () => {
    const ext = path.extname(await studioPath(relPath, true));
    const dir = await historyDir(relPath);
    await mkdir(dir, { recursive: true });
    const stamps = (await versions(dir, ext)).map(v => v.slice(0, -ext.length));
    await atomicWrite(path.join(dir, nextStamp(stamps) + ext), content);
  });
  pending = save.catch(() => {});
  return save;
}

// 章表和新场景一起采用。文件名被占用或章表保存失败时不留下半章。
export function createScenesWithIndex(files: {file:string; content:string}[], index: string, content: string) {
  const save = pending.then(() => withMessage("未能采用这章节拍，未改动原章表。", async () => {
    const created: string[] = [];
    try {
      for (const file of files) {
        const target = await studioPath(file.file, true);
        await mkdir(path.dirname(target), {recursive:true});
        await atomicWrite(target, file.content, async (temp, dest) => {
          // link 是不覆盖目标的原子发布；并发创建同名文件也不会丢稿。
          await link(temp, dest);
          created.push(String(dest));
          await unlink(temp);
        });
      }
      await saveVersionedFile(await studioPath(index, true), await historyDir(index), content);
    } catch (e) {
      for (const file of created) await unlink(file);
      if (hasCode(e,"EEXIST")) throw new StoreError("同名场景文件已存在，未覆盖任何文件。");
      throw e;
    }
  }));
  pending = save.catch(() => {});
  return save;
}
