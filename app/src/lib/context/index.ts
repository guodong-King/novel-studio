import { readText, listDir } from "../store/index.ts";
import { stringify } from "yaml";
import { sceneStatus,statusText } from "../entities/status.ts";
import { chapterPlan, chapterThreads, type ChapterPlan } from "../outline/fields.ts";
import { bookRoot, checkedYaml } from "../store/library.ts";
import { truthPolicy, mysteryRows, hiddenLayers, truthPhrases, findLeaks, isolateOutline, isolateTable, type Isolation } from "./isolation.ts";
import { materialFiles, outlineFiles } from "./materials.ts";
import { partsOf, StoreError } from "../store/paths.mjs";
import { positive, sceneNumber, sceneParts } from "../desk/format.ts";
import { scopedBlock, contextPath, inBookContext } from "../context/scope.ts";
import { type Block, type Purpose } from "./payload.ts";
import { writingSummaries } from "../summaries/context.ts";

import { findSceneFile } from "../desk/scene-file.ts";
import { requireReview, reviewBase, type ReviewBase } from "../desk/review.ts";
import { currentFeedback } from "../desk/feedback.ts";

import { allocate, resolveBudget, type Mode } from "./budget.ts";
import { contextMode,readSettings,resolveModel,type Settings } from "../model/settings.ts";
import { payload } from "./payload.ts";
import { retrieve,type Recall } from "./retrieval.ts";

export interface ContextRequest {
  mode?:Mode;
  purpose: Purpose; chapter: number; sceneId?: string; options?: { recent?: number; extra?: string; reopen?:boolean; restored?:string[]; whole?:boolean };
}
type Reader = { readText: typeof readText; listDir: typeof listDir };
export function scopedReader(id: string, io: Reader = { readText, listDir }) {
  function allowed(file: string) {
    const parts = partsOf(file);
    contextPath(id,file);
    if (parts.some(p => p === "归档" || p === "构思")) throw new StoreError("只能读取共享资料和当前作品的写作资料。");
    return file;
  }
  return { read: (f: string) => io.readText(allowed(f)), list: (f: string) => io.listDir(allowed(f)) };
}
export function fillTemplate(template: string, meta: Record<string, unknown>) {
  const missing = new Set<string>();
  const text = template.replace(/<!--[\s\S]*?-->/g, "").trim().replace(/\{(书名|硬规则范围|当前揭示层级)\}/g, (all, key) => {
    if (meta[key] == null || String(meta[key]).trim() === "") { missing.add(key); return all; }
    return String(meta[key]);
  });
  return { text, missing: [...missing] };
}
function firstSections(text: string) {
  return [...text.matchAll(/^##[ \t]+([^\n]*)\n([\s\S]*?)(?=^##[ \t]+|(?![\s\S]))/gm)]
    .filter(m => /^(?:[12](?:[.、．\s]|$)|第[一二12]节)/.test(m[1])).map(m => m[0].trimEnd()).join("\n\n");
}
export async function assembleContext(id: string, req: ContextRequest, io?: Reader): Promise<Block[]> {
  return (await assemblePackage(id,req,io)).blocks;
}
const fullPackage=inBookContext(async function (id:string, req:ContextRequest, io?:Reader):Promise<{blocks:Block[];base?:ReviewBase;required?:string[];isolation?:Isolation;truthGuard?:{current:unknown;table:string|null};targetSource?:string}> {
  const block=scopedBlock(id);
  const reader = scopedReader(id, io);
  const { read, list } = reader;
  const root = bookRoot(id) + "/";
  const chapter = positive(req.chapter);
  const target = req.sceneId ? sceneNumber(req.sceneId) : null;
  if (target && target[0] !== chapter) throw new StoreError("章号与场景号不一致。");
  const info = root + "book.yaml";
  const meta = checkedYaml(await read(info)).toJS();
  const beats = req.purpose === "起草节拍";
  const review=req.purpose==="局部修改" || req.purpose==="反馈结果";
  const templateName=review?req.purpose:beats?"起草节拍":"写作助手";
  const template = "_shared/提示词模板/" + templateName + ".md";
  const system = fillTemplate(await read(template), meta);
  const blocks = [block(1, templateName+"指令", [template, info], system.text, system.missing)];
  const truthGuard=truthPolicy[req.purpose]==="暗示"?{current:meta.当前揭示层级,table:null as string|null}:undefined;
  let isolation:Isolation|undefined;
  let phrases:ReturnType<typeof truthPhrases>=[];
  const origins=new Map<number,{file:string;text:string}[]>();
  function finish(){
    if(isolation)for(const b of blocks){
      for(const hit of findLeaks(b.text,phrases,b.name,b.number)){
        const matches=origins.get(b.number)?.filter(o=>o.text.includes(hit.phrase)).map(o=>o.file);
        for(const source of new Set(matches?.length?matches:[b.sources.join("、") || b.name]))isolation.hits.push({...hit,source});
      }
    }
    return {blocks,base,required,isolation,truthGuard,targetSource};
  }
  async function addFiles(name: string, sources: string[], transform = (text: string, _file: string) => text) {
    const texts = await Promise.all(sources.map(async f => transform(await read(f), f)));
    origins.set(blocks.length+1,sources.map((file,i)=>({file,text:texts[i]})));
    blocks.push(block(blocks.length + 1, name, sources, texts.join("\n\n")));
    return texts;
  }
  await addFiles("通用写作规则", ["_shared/通用写作规则.md"]);
  await addFiles("本书风格画像", [root + "风格/风格画像.md"]);
  let targetSource:string|undefined;
  let base:ReviewBase|undefined, editTask:{file:string;text:string}|undefined;
  if(review){
    const file=await findSceneFile(id,req.sceneId??"",list);
    const scene=sceneParts(await read(file));
    base=reviewBase(scene);
    requireReview(base.status,req.purpose==="局部修改" && req.options?.reopen===true);
    const beat=String(scene.doc.get("节拍")??"");
    if(req.purpose==="反馈结果"){
      blocks.push(block(4,"本场节拍",[file],beat),block(5,"本场反馈问题与历轮记录",[file],base.feedback),
        block(6,"本次指令",[],"请为场景 "+req.sceneId+" 整理反馈结果表，只总结作者已经确认的结论。"));
      return {blocks,base};
    }
    const task=currentFeedback(base.feedback,base);
    if(!task)throw new StoreError("请先保存本轮回答、追加意见或批注。");
    editTask={file,text:"本场节拍：\n"+beat+"\n\n当前正文全文：\n"+base.body+"\n\n"+task+"\n\n请按模板提出逐条替换，不输出完整正文。"};
  }
  await addFiles("本书范文库", [root + "风格/范文库.md"]);
  const settings=await materialFiles(reader,root+"设定",true,true), mystery=root+"设定/谜团揭示.yaml";
  let table:string|undefined;
  if(truthGuard && settings.includes(mystery)){
    const source=await read(mystery),rows=mysteryRows(source),hidden=hiddenLayers(rows,meta.当前揭示层级);
    truthGuard.table=source;
    const restored=hidden.filter(r=>req.options?.restored?.includes(r.层级)).map(r=>r.层级);
    const remaining=hidden.filter(r=>!restored.includes(r.层级));
    isolation={current:meta.当前揭示层级,hidden:hidden.map(r=>r.层级),restored,empty:remaining.filter(r=>!r.写作暗示?.trim()).map(r=>r.层级),
      settingsBlock:blocks.length+1,whole:req.options?.whole===true && !remaining.length,hits:[]};
    phrases=truthPhrases(hidden);
    table=remaining.length?isolateTable(rows,hidden,restored):source;
  }
  await addFiles("本书设定稿", settings, (text,file)=>file===mystery?table??text:text);
  const scenes = [];
  let plan:ChapterPlan|undefined,planFile="",planVolume="";
  for (const dir of await list(root + "正文")) {
    if (!dir.isDirectory() || !/^第\d+卷$/.test(dir.name)) continue;
    if((beats || Number(meta.记忆版本)===3) && (await list(root+"正文/"+dir.name)).some(f=>f.name==="_章节.yaml")){
      const file=root+"正文/"+dir.name+"/_章节.yaml";
      const row=checkedYaml(await read(file)).toJS()?.章节?.find((r:ChapterPlan)=>Number(r.章)===chapter);
      if(row){plan=chapterPlan(row,chapter);planFile=file;planVolume=dir.name;}
    }
    for (const file of await materialFiles(reader, root + "正文/" + dir.name)) {
      const match = /\/(\d+)-(\d+)_(.+)\.md$/.exec(file);
      if (match && +match[1] <= chapter) scenes.push({ ch: +match[1], no: +match[2], id: +match[1] + "-" + +match[2], file, volume: dir.name });
    }
  }
  scenes.sort((a,b) => a.ch - b.ch || a.no - b.no);
  const volume = planVolume || scenes.find(s => s.ch===chapter)?.volume || ("第" + String(positive(meta.当前卷 ?? 1)).padStart(2, "0") + "卷");
  const outlines = await outlineFiles(reader, root + "大纲", volume);
  if (outlines.upper.length) await addFiles("全书与部大纲", outlines.upper,(text,file)=>{
    if(truthPolicy[req.purpose]!=="暗示" || file!==root+"大纲/全书.md")return text;
    isolation??={current:String(meta.当前揭示层级??"未填写"),hidden:[],restored:[],empty:[],hits:[],settingsBlock:0,whole:req.options?.whole===true};
    isolation.outlineBlock=blocks.length+1;
    return isolation?.whole?text:isolateOutline(text);
  });
  await addFiles("卷大纲", outlines.volumes, (text, file) =>
    file.split("/").at(-1)!.startsWith(volume) ? text : firstSections(text));
  const versioned=Number(meta.记忆版本)===3;
  const names=versioned?["事实","伏笔","信息差","故事时间","实体"]:["场景摘要","事实","伏笔","信息差"];
  const memory=names.map(n=>root+"记忆/"+n+".yaml");
  const memoryText=await addFiles("本书记忆",memory);
  const foreshadow=memoryText[names.indexOf("伏笔")],clueFile=memory[names.indexOf("伏笔")];
  const summaries=versioned?"[]":memoryText[0];
  const selected=versioned?await writingSummaries(id,meta,Number(volume.slice(1,-1)),chapter,blocks.length+1):null;
  if(selected)blocks.push(selected.block);
  let required:string[]|undefined;
  if(beats){
    const threads=chapterThreads(plan??chapterPlan({},chapter),checkedYaml(foreshadow).toJS()??[]);
    required=[...new Set(threads.map(t=>t.id))];
    blocks.push(block(blocks.length+1,"本章章纲",[...(planFile?[planFile]:[]),clueFile],
      (plan?stringify(plan):"本章尚无章纲。")+"\n必须包含（分配到各场节拍）：\n"+
      (threads.map(t=>t.action+" "+t.id+" · "+t.detail+"（"+t.source+(t.pending?"；尚未在正文埋设":"")+"）").join("\n")||"无计划伏笔")));
  }
  if(versioned){
    const ledger=checkedYaml(foreshadow).toJS();
    const recoveries=chapterThreads(plan??chapterPlan({},chapter),ledger).filter(t=>t.action==="回收");
    const quotes=recoveries.map(t=>ledger.find((row:{ID:string})=>row.ID===t.id)).filter(row=>row?.埋设原文);
    if(quotes.length)blocks.push({...block(blocks.length+1,"本章回收伏笔的埋设原文",[clueFile],
      quotes.map(r=>r.ID+"（"+r.埋设+"）\n"+r.埋设原文).join("\n\n")),required:true});
  }
  const recent = [...new Set(scenes.filter(s => s.ch < chapter).map(s => s.ch))].slice(req.options?.recent === 2 ? -2 : -3);
  const story: string[] = [], feedback: string[] = [], sources: string[] = [], feedbackFiles: string[] = [];
  const rows = checkedYaml(summaries).toJS();
  if (!Array.isArray(rows)) throw new StoreError("场景摘要应为逐场列出的清单。");
  for (const row of rows) {
    const ch = Number(String(row.场景).split("-")[0]);
    if (ch < chapter && !recent.includes(ch)) story.push(`### 场景 ${row.场景}　${row.标题 ?? ""}（摘要）\n${row.摘要 ?? ""}`);
  }
  const storyFiles=story.map(()=>memory[0]);
  if (story.length) sources.push(memory[0]);
  let targetFile = "", beat = "", title = "";
  for (const scene of scenes) {
    if (selected?.sealedVolumes.has(Number(scene.volume.slice(1,-1))) || scene.ch < chapter && !recent.includes(scene.ch)) continue;
    const source=await read(scene.file);
    const parsed=sceneParts(source);
    if (scene.id === req.sceneId) {
      targetFile = scene.file;targetSource=source;
      title = String(parsed.doc.get("标题") ?? "");
      beat = String(parsed.doc.get("节拍") ?? "");
    }
    if (!parsed.body) continue;
    const heading = `### 场景 ${scene.id}　${parsed.doc.get("标题")}`;
    sources.push(scene.file);storyFiles.push(scene.file);
    feedbackFiles.push(scene.file);
    story.push(heading + "\n" + parsed.body);
    feedback.push(heading + "\n" + (parsed.notes["反馈结果"] || "（尚无反馈结果）"));
  }
  blocks.push(block(blocks.length+1, "近期正文与早期摘要", sources, story.join("\n\n")));
  blocks.push(block(blocks.length+1, "近期反馈结果", feedbackFiles, feedback.join("\n\n")));
  origins.set(blocks.length-1,story.map((text,i)=>({text,file:storyFiles[i]})));
  origins.set(blocks.length,feedback.map((text,i)=>({text,file:feedbackFiles[i]})));
  if((req.purpose==="生成正文" || req.purpose==="局部修改") && Number(meta.记忆版本)===3 && req.sceneId && targetFile){
    const state=await sceneStatus({book:id,scene:req.sceneId,sceneFile:targetFile,beat,meta,read});
    blocks.push({...block(blocks.length+1,"出场人物状态",state.sources,"上一场结束时\n"+statusText(state.states)),required:true});
  }
  if(editTask){blocks.push(block(blocks.length+1,"本场节拍、当前正文与修改要求",[editTask.file],editTask.text));return finish();}
  const instruction = beats ? `请为第 ${chapter} 章起草节拍。` :
    `${beat}\n请按以上节拍写场景 ${req.sceneId || chapter + "-1"}${title ? "《" + title + "》" : ""}。`;
  blocks.push(block(blocks.length+1, beats ? "本章起草要求" : "本场景节拍与本次指令", targetFile ? [targetFile] : [],
    instruction + (req.options?.extra ? "\n" + req.options.extra : "")));
  return finish();
});
export const assemblePackage=inBookContext(async function(book:string,req:ContextRequest,io?:Reader,options:{settings?:Settings;window?:number;recall?:Recall}={}){
  const assembled=await fullPackage(book,req,io);
  const settings=options.settings??await readSettings();
  const meta=checkedYaml(await scopedReader(book,io).read(bookRoot(book)+"/book.yaml")).toJS();
  const mode=req.purpose==="反馈结果"?"全量":contextMode(settings,meta,req.mode);
  const budget=resolveBudget(settings.检索设置,options.window??resolveModel(settings,req.purpose,meta).window,payload(assembled.blocks),mode);
  if(budget.effective==="全量")return {...assembled,budget,blocks:assembled.blocks.map(b=>({...b,reason:"全量模式，沿用原有「"+b.name+"」资料"}))};
  const chosen=await retrieve(book,req,meta,assembled.blocks,assembled.isolation,settings.检索设置.召回助手?options.recall:undefined);
  return {...assembled,...chosen,budget,blocks:allocate(chosen.blocks,budget)};
});

