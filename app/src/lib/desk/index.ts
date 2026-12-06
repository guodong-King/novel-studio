import { manuscript, bookMetadata } from "../manuscript.ts";
import { sceneStatus } from "../entities/status.ts";
import { bookRoot, checkedYaml } from "../store/library.ts";
import { archiveVersion, listDir, readText, writeText, writeBatch } from "../store/index.ts";
import { insertEntry,setField } from "../postwrite/yaml.ts";
import { dataNames, readData, removeData, writeData } from "../store/managed.ts";
import { StoreError } from "../store/paths.mjs";
import { nextStamp, stampPattern } from "../store/snapshots.mjs";
import { findSceneFile } from "./scene-file.ts";
import type { Effort, ChannelId } from "../model/types.ts";
import { channelNames } from "../model/channel-info.ts";
import { hasCode } from "../store/paths.mjs";

type DraftOrigin = {channel:ChannelId;model:string;effort?:Effort};
async function draftOrigin(file:string):Promise<DraftOrigin|null> {
  try { return JSON.parse(await readData(file+".json")); }
  catch (e) { if (hasCode(e,"ENOENT")) return null; throw e; }
}
import { beatInfo, editBeatSource, emptyScene, positive, sceneContent, sceneNumber, sceneParts, splitCandidate, type BeatDraft } from "./format.ts";

export async function deskIndex(book: string) {
  return (await manuscript(book)).flatMap(v => v.chapters.map(c => ({ volume:v.number,chapter: c.number, title: c.title, reviewed:!!c.reviewed,
    missing:(c.declared??[]).filter(id=>!c.scenes.some(s=>s.number===id)),
    scenes: c.scenes.map(s => ({ id: s.number, title: s.title, status: s.status, file: s.file })) })));
}
export async function findScene(book:string,id:string) {
  const file=await findSceneFile(book,id);
  const source=await readText(file);
  return {file,source,...sceneParts(source)};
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
  const meta=await bookMetadata(book),beat=String(scene.doc.get("节拍")??"");
  const cast=Number(meta.记忆版本)===3?(await sceneStatus({book,scene:id,sceneFile:scene.file,beat,meta})).states:null;
  return { id, cast, source:scene.source, status: String(scene.doc.get("状态")), title: String(scene.doc.get("标题")), beat,
    extracted:String(scene.doc.get("记忆抽取")??""), body: scene.body, notes: scene.notes, drafts };
}
export async function collectExcerpt(book:string,id:string,excerpt:string,focus:string){
  const scene=await findScene(book,id),text=excerpt.trim().replace(/\r\n/g,"\n");
  if(scene.doc.get("状态")!=="已通过"||!text||!scene.body.replace(/\r\n/g,"\n").includes(text))
    throw new StoreError("请从本书已通过的正文中重新选取段落。");
  const file=bookRoot(book)+"/风格/范文库.md",before=await readText(file);
  const entry="### "+(focus.trim().replace(/[\r\n]+/g," ")||"选段")+" · 场景 "+id+"\n\n"+text;
  if(before.includes(entry))throw new StoreError("这段文字已经收入本书范文库。");
  await writeBatch([{file:scene.file,before:scene.source,after:scene.source},{file,before,after:before.trimEnd()+"\n\n"+entry+"\n"}]);
}
export async function requireConfirmed(book: string, id: string) {
  const scene = await findScene(book,id);
  if (!["节拍已确认","待审"].includes(String(scene.doc.get("状态")))) throw new StoreError("请先确认本场景节拍，再生成正文。");
  return scene;
}
let pending: Promise<unknown> = Promise.resolve();
export function edit<T>(action: () => Promise<T>) {
  const next = pending.then(action);
  pending = next.catch(() => {});
  return next;
}
export async function stageBeats(book: string, draft: BeatDraft, volume?:number) {
    const ch = positive(draft.chapter);
    if (typeof draft.title !== "string" || !draft.title.trim() || !Array.isArray(draft.beats) || !draft.beats.length)
      throw new StoreError("请填写章名并至少保留一个场景。");
    const meta = await bookMetadata(book);
    const existing = await deskIndex(book);
    const vol = existing.find(c=>c.chapter===ch)?.volume??volume??positive(meta.当前卷 ?? 1);
    const folder = bookRoot(book) + "/正文/第" + String(vol).padStart(2,"0") + "卷";
    const index = folder + "/_章节.yaml";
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
    const before=hasIndex?await readText(index):null;
    let chapterText=before??`卷: ${vol}\n卷名:\n章节: []\n`;
    const rows=checkedYaml(chapterText).toJS()?.章节;
    if(!Array.isArray(rows))throw new StoreError("章表格式有误，未写入场景。");
    const i=rows.findIndex(r=>Number(r.章)===ch),row=rows[i];
    const ids = files.map(f => f.id);
    if(row){
      if(row.状态==="已锁定" && (row.章名!==draft.title || (row.章末钩子??"")!==draft.hook))
        throw new StoreError("本章章纲已锁定，请保留原章名和章末钩子，或先在大纲页手动解锁。");
      const fields={章名:draft.title,章末钩子:draft.hook,场景:[...new Set([...(row.场景??[]),...ids])],
        ...!("按章审校" in row)&&{按章审校:null},...!("备注" in row)&&{备注:null}};
      for(const [key,value] of Object.entries(fields))if(JSON.stringify(row[key])!==JSON.stringify(value))chapterText=setField(chapterText,["章节",i],key,value);
    }else{
      const entry={章:ch,章名:draft.title,场景:ids,章末钩子:draft.hook,按章审校:null,备注:null};
      chapterText=rows.length?insertEntry(chapterText,["章节"],entry):setField(chapterText,[],"章节",[entry]);
    }
    return {ids,changes:[...files.map(f=>({file:f.file,before:null,after:f.content})),{file:index,before,after:chapterText}]};
}
export function adoptBeats(book: string, draft: BeatDraft) {
  return edit(async () => {
    const {changes,ids}=await stageBeats(book,draft);
    await writeBatch(changes);
    return ids;
  });
}
export function saveBeat(book: string, id: string, beat: string, confirm: boolean, expectedSource:string, reopen=false) {
  return edit(async () => {
    const file=await findSceneFile(book,id);
    const updated=editBeatSource(expectedSource,beat,confirm,reopen);
    await writeText(file,updated,{content:expectedSource});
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
export function chooseDraft(book: string, id: string, name: string, expectedSource?:string) {
  return edit(async () => {
    const scene = await requireConfirmed(book,id);
    if(expectedSource!==undefined && scene.source!==expectedSource)throw new StoreError("节拍或正文已变化，未覆盖原稿。");
    const folder = draftsDir(book,id);
    const names = await draftNames(folder);
    if (!names.includes(name)) throw new StoreError("这个候选版本已不存在，请刷新。");
    scene.doc.set("状态","待审");
    const versions = await Promise.all(names.map(async n => {
      const p = splitCandidate(await readData(folder + "/" + n));
      const origin=await draftOrigin(folder+"/"+n),header=scene.doc.clone();
      header.set("写作通道",origin?channelNames[origin.channel]+" · "+origin.model:"来源待核对");
      return { name: n, warning: p.warning, content: sceneContent(header.toString(), p.body, p.notes) };
    }));
    const selected = versions.find(v => v.name === name)!;
    for (const v of versions) if (v !== selected) await archiveVersion(scene.file, v.content);
    await writeText(scene.file, selected.content,{content:scene.source});
    for (const n of names) {
      const file=folder+"/"+n;
      await removeData(file);
      try { await removeData(file+".json"); } catch(e) { if(!hasCode(e,"ENOENT")) throw e; }
    }
    return selected.warning;
  });
}

