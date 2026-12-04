import { isMap, isSeq } from "yaml";
import { manuscript, bookMetadata } from "../manuscript.ts";
import { bookRoot, checkedYaml } from "../store/library.ts";
import { archiveVersion, createScenesWithIndex, listDir, readText, writeText } from "../store/index.ts";
import { dataNames, readData, removeData, writeData } from "../store/managed.ts";
import { StoreError } from "../store/paths.mjs";
import { nextStamp, stampPattern } from "../store/snapshots.mjs";
import type { ChannelId } from "../model/types.ts";
import { hasCode } from "../store/paths.mjs";

type DraftOrigin = {channel:ChannelId;model:string};
async function draftOrigin(file:string):Promise<DraftOrigin|null> {
  try { return JSON.parse(await readData(file+".json")); }
  catch (e) { if (hasCode(e,"ENOENT")) return null; throw e; }
}
import { beatInfo, emptyScene, positive, sceneContent, sceneNumber, sceneParts, splitCandidate, type BeatDraft } from "./format.ts";

export async function deskIndex(book: string) {
  return (await manuscript(book)).flatMap(v => v.chapters.map(c => ({ chapter: c.number, title: c.title,
    scenes: c.scenes.map(s => ({ id: s.number, title: s.title, status: s.status, file: s.file })) })));
}
async function findScene(book: string, id: string) {
  const [ch, no] = sceneNumber(id);
  const base = bookRoot(book) + "/正文";
  const prefix = String(ch).padStart(3,"0") + "-" + no + "_";
  for (const dir of await listDir(base)) {
    if (!dir.isDirectory() || !/^第\d+卷$/.test(dir.name)) continue;
    const folder = base + "/" + dir.name;
    const found = (await listDir(folder)).find(f => f.isFile() && f.name.startsWith(prefix) && f.name.endsWith(".md"));
    if (found) {
      const file = folder + "/" + found.name;
      return { file, ...sceneParts(await readText(file)) };
    }
  }
  throw new StoreError("找不到这个场景，请先采用本章的节拍。");
}
function draftsDir(book: string, id: string) {
  bookRoot(book); sceneNumber(id);
  return "drafts/" + book + "/" + id;
}
async function draftNames(folder: string) {
  return (await dataNames(folder)).filter(n => n.endsWith(".md") && stampPattern.test(n.slice(0,-3))).sort().reverse();
}
export async function getScene(book: string, id: string) {
  const scene = await findScene(book,id);
  const folder = draftsDir(book,id);
  const drafts = await Promise.all((await draftNames(folder)).map(async name => {
    const file=folder+"/"+name;
    return {name,text:await readData(file),origin:await draftOrigin(file)};
  }));
  return { id, status: String(scene.doc.get("状态")), title: String(scene.doc.get("标题")), beat: String(scene.doc.get("节拍") ?? ""),
    body: scene.body, notes: scene.notes, drafts };
}
export async function requireConfirmed(book: string, id: string) {
  const scene = await findScene(book,id);
  if (!["节拍已确认","待审"].includes(String(scene.doc.get("状态")))) throw new StoreError("请先确认本场景节拍，再生成正文。");
  return scene;
}
let pending: Promise<unknown> = Promise.resolve();
function edit<T>(action: () => Promise<T>) {
  const next = pending.then(action);
  pending = next.catch(() => {});
  return next;
}
export function adoptBeats(book: string, draft: BeatDraft) {
  return edit(async () => {
    const ch = positive(draft.chapter);
    if (typeof draft.title !== "string" || !draft.title.trim() || !Array.isArray(draft.beats) || !draft.beats.length)
      throw new StoreError("请填写章名并至少保留一个场景。");
    const meta = await bookMetadata(book);
    const vol = positive(meta.当前卷 ?? 1);
    const folder = bookRoot(book) + "/正文/第" + String(vol).padStart(2,"0") + "卷";
    const index = folder + "/_章节.yaml";
    const existing = await deskIndex(book);
    const nextChapter = Math.max(0, ...existing.map(c => c.chapter)) + 1;
    if (ch > nextChapter) throw new StoreError("章号应全书连续。下一章是第 " + nextChapter + " 章。");
    const seen = new Set(existing.flatMap(c => c.scenes.map(s => s.id)));
    const files = draft.beats.map(raw => {
      const { id, title } = beatInfo(raw, ch);
      if (seen.has(id)) throw new StoreError("场景 " + id + " 已存在或重复，未覆盖任何场景。");
      seen.add(id);
      const file = folder + "/" + String(ch).padStart(3,"0") + "-" + sceneNumber(id)[1] + "_" + title + ".md";
      return { file, id, content: emptyScene(raw, ch) };
    });
    const volumes = await listDir(bookRoot(book) + "/正文");
    const hasVolume = volumes.some(v => folder.endsWith("/" + v.name));
    const hasIndex = hasVolume && (await listDir(folder)).some(f => f.name === "_章节.yaml");
    const doc = checkedYaml(hasIndex ? await readText(index) : `卷: ${vol}\n卷名:\n章节: []\n`);
    const rows = doc.get("章节", true);
    if (!isSeq(rows)) throw new StoreError("章表格式有误，未写入场景。");
    const row = rows.items.find(r => isMap(r) && Number(r.get("章")) === ch);
    if (!row && existing.some(c => c.chapter === ch)) throw new StoreError("该章已经属于另一卷，请检查当前卷。");
    const ids = files.map(f => f.id);
    if (isMap(row)) {
      row.set("章名", draft.title); row.set("章末钩子", draft.hook);
      const old = row.get("场景", true);
      row.set("场景", [...new Set([...(isSeq(old) ? old.toJSON() : []), ...ids])]);
      if (!row.has("按章审校")) row.set("按章审校", null);
      if (!row.has("备注")) row.set("备注", null);
    } else rows.add({ 章: ch, 章名: draft.title, 场景: ids, 章末钩子: draft.hook, 按章审校: null, 备注: null });
    const chapterText = doc.toString({ nullStr: "~" });
    await createScenesWithIndex(files, index, chapterText);
    return ids;
  });
}
export function saveBeat(book: string, id: string, beat: string, confirm: boolean) {
  return edit(async () => {
    const scene = await findScene(book,id);
    if (!beat.trim()) throw new StoreError("节拍不能为空。");
    scene.doc.set("节拍", beat.trimEnd() + "\n");
    scene.doc.set("状态", confirm ? "节拍已确认" : "节拍草案");
    await writeText(scene.file, "---\n" + scene.doc.toString() + "---\n" + scene.rest);
  });
}
export function addDraft(book: string, id: string, text: string, origin?:DraftOrigin) {
  return edit(async () => {
    const folder = draftsDir(book,id);
    const name = nextStamp((await draftNames(folder)).map(n => n.slice(0,-3))) + ".md";
    const file=folder+"/"+name;
    if(origin) await writeData(file+".json",JSON.stringify(origin));
    try { await writeData(file,text); }
    catch(e) { if(origin) await removeData(file+".json"); throw e; }
    return name;
  });
}
export function chooseDraft(book: string, id: string, name: string) {
  return edit(async () => {
    const scene = await requireConfirmed(book,id);
    const folder = draftsDir(book,id);
    const names = await draftNames(folder);
    if (!names.includes(name)) throw new StoreError("这个候选版本已不存在，请刷新。");
    scene.doc.set("状态","待审");
    const header = scene.doc.toString();
    const versions = await Promise.all(names.map(async n => {
      const p = splitCandidate(await readData(folder + "/" + n));
      return { name: n, warning: p.warning, content: sceneContent(header, p.body, p.notes) };
    }));
    const selected = versions.find(v => v.name === name)!;
    for (const v of versions) if (v !== selected) await archiveVersion(scene.file, v.content);
    await writeText(scene.file, selected.content);
    for (const n of names) {
      const file=folder+"/"+n;
      await removeData(file);
      try { await removeData(file+".json"); } catch(e) { if(!hasCode(e,"ENOENT")) throw e; }
    }
    return selected.warning;
  });
}

