import { stringify } from "yaml";
import { checkedYaml } from "../store/library.ts";
import { fileModifiedAt } from "../store/index.ts";
import { readOptional } from "../impact/records.ts";
import { volumeRules, flatten, type OutlineNode } from "../outline/fields.ts";
import { front, numbered, type Snapshot } from "../outline/tree.ts";
import { compareScenes } from "../migrate-v3/facts.ts";
import { StoreError } from "../store/paths.mjs";

export const chapterFields=["情节推进","人物变化","章末钩子"] as const;
export const summaryFields={
  场景摘要:["摘要"],章摘要:chapterFields,
  卷摘要:["情节","卷末状态","埋下和回收的伏笔","揭示进度"],
  部快照:["剧情摘要","世界状态","人物状态","未回收伏笔","信息差","揭示进度","本部新增的规则和设定"],
  全书梗概:["全书梗概"],
} as const;
export type SummaryKind=keyof typeof summaryFields;
export type Versions=Record<string,string>;
export type SummaryUnit={kind:SummaryKind;key:string;label:string;file:string;node:OutlineNode;scenes:OutlineNode[];blocked:string;through?:number};
export type SummaryRecord={text:string;basis:Versions;confirmed:boolean;through?:number};
export type SummaryRow={kind:SummaryKind;key:string;label:string;text:string;status:string;blocked:string;volume:number;basis:Versions};
export const sceneTable="记忆/场景摘要.yaml",chapterTable="记忆/章摘要.yaml";
const isComplete=(n:OutlineNode)=>n.children.length>0 && n.children.every(scene=>scene.present && scene.passed===1);
function volumeComplete(v:OutlineNode){
  if(!v.children.length || !v.children.every(isComplete))return false;
  const chapters=new Set(v.children.map(c=>c.n));
  return volumeRules(v.body).segments.every(({first,last})=>
    last-first+1<=chapters.size && v.children.filter(c=>c.n>=first && c.n<=last).length===last-first+1);
}
export function summaryUnits(s:Snapshot):SummaryUnit[]{
  const volumes=s.all.filter(n=>n.kind==="卷").sort((a,b)=>a.n-b.n);
  const complete=new Set(volumes.filter(volumeComplete).map(n=>n.n));
  const units:SummaryUnit[]=[];
  function add(node:OutlineNode,kind:SummaryKind,file:string,blocked:string,through?:number){
    const key=node.sceneId??String(node.n);
    const scenes=flatten(node).filter(n=>n.kind==="场" && (through===undefined||n.volume<=through))
      .sort((a,b)=>compareScenes(a.sceneId!,b.sceneId!));
    const label=node.kind==="场"?"场景 "+key+" 摘要":node.kind==="全书"?kind:"第 "+key+" "+node.kind+(kind==="部快照"?"快照":"摘要");
    units.push({kind,key,file:s.root+"/"+file,node,scenes,blocked,label,through});
  }
  for(const n of s.all){
    if(n.kind==="场")add(n,"场景摘要",sceneTable,n.passed?"":"请先通过本场正文。");
    if(n.kind==="章"){
      add(n,"章摘要",chapterTable,!isComplete(n)?"本章还有未通过或缺稿的场景。":n.auditPassed?"":"请先在按章审校中确认本章通过。");
    }
    if(n.kind==="卷")add(n,"卷摘要","记忆/卷摘要/"+numbered(n.n,"卷")+".md",complete.has(n.n)?"":"本卷尚未写完，请先完成卷纲范围内的各章。");
    if(n.kind==="部"){
      const owned=Object.entries(s.ownership).filter(([,part])=>Number(part)===n.n);
      const done=owned.length>0 && owned.every(([no])=>complete.has(Number(no)));
      add(n,"部快照","记忆/部快照/"+numbered(n.n,"部")+".md",done?"":"本部尚未写完，请先完成归属本部的各卷。");
    }
  }
  let through=0;
  for(const n of [...new Set([...volumes.map(v=>v.n),...Object.keys(s.ownership).map(Number)])].sort((a,b)=>a-b)){
    if(!complete.has(n))break;
    through=n;
  }
  add(s.tree,"全书梗概","记忆/全书梗概.md",through?"":"第一卷写完后可生成全书梗概。",through);
  return units;
}

// 同一次组装共享文件读数。只有真正选用某一层时才打开该层的摘要文件。
export function summaryShelf(s:Snapshot){
  const units=summaryUnits(s),files=new Map<string,Promise<string|null>>(),versions=new Map<string,Promise<string>>();
  const tables=new Map<string,Promise<Map<string,Record<string,unknown>>>>();
  function source(file:string){
    if(!files.has(file))files.set(file,readOptional(file));
    return files.get(file)!;
  }
  function version(scene:OutlineNode){
    if(!scene.present)return Promise.resolve("");
    if(!versions.has(scene.key))versions.set(scene.key,fileModifiedAt(s.root+"/"+scene.file).then(ms=>new Date(ms).toISOString()));
    return versions.get(scene.key)!;
  }
  async function basis(scenes:OutlineNode[]):Promise<Versions>{
    return Object.fromEntries(await Promise.all(scenes.map(async scene=>[scene.sceneId!,await version(scene)])));
  }
  async function record(u:SummaryUnit):Promise<SummaryRecord|null>{
    if(u.kind==="场景摘要"||u.kind==="章摘要"){
      const field=u.kind==="场景摘要"?"场景":"章";
      if(!tables.has(u.file))tables.set(u.file,source(u.file).then(raw=>{
        const rows=checkedYaml(raw??"[]").toJS();
        if(!Array.isArray(rows))throw new StoreError(u.kind+"应逐条列出。");
        return new Map(rows.map(r=>[String(r[field]),r]));
      }));
      const row=(await tables.get(u.file)!).get(u.key);
      if(!row)return null;
      const text=u.kind==="章摘要"?chapterFields.map(k=>k+"："+(row[k]??"")).join("\n"):String(row.摘要??"");
      return {text,basis:typeof row.依据版本==="string"?{[u.key]:row.依据版本}:row.依据版本 as Versions??{},confirmed:true};
    }
    const raw=await source(u.file);
    if(raw===null)return null;
    const {meta,rest}=front(raw);
    return {text:rest.trim(),basis:meta.依据版本??{},confirmed:meta.已确认===true,through:meta.截至卷};
  }
  async function stale(u:SummaryUnit,r:SummaryRecord){
    const scenes=u.kind==="全书梗概"?s.all.filter(n=>n.kind==="场" && n.volume<=(r.through??0)):u.scenes;
    const current=await basis(scenes);
    return !scenes.length || Object.keys(r.basis).length!==scenes.length ||
      scenes.some(n=>!current[n.sceneId!] || current[n.sceneId!]!==r.basis[n.sceneId!]);
  }
  return {s,units,record,basis,stale,source};
}
export type Shelf=ReturnType<typeof summaryShelf>;
export function summaryFile(file:string){
  return /\/记忆\/(?:场景摘要\.yaml|章摘要\.yaml|卷摘要\/[^/]+\.md|部快照\/[^/]+\.md|全书梗概\.md)$/.test(file);
}
export function targetLength(meta:Record<string,unknown>,kind:SummaryKind){
  const key=({场景摘要:"场景",章摘要:"章",卷摘要:"卷",部快照:"部",全书梗概:"全书"} as const)[kind];
  const sizes=meta.摘要篇幅 as Record<string,number|number[]>|undefined;
  const size=sizes?.[key]??{场景:[100,200],章:300,卷:1500,部:3000,全书:2000}[key];
  if(!(Array.isArray(size)?size:[size]).every(n=>Number.isSafeInteger(n)&&n>0))throw new StoreError("请在作品资料的「摘要篇幅」填写正整数字数。");
  return (Array.isArray(size)?size.join("～"):size)+" 字";
}
export function markdownSummary(u:SummaryUnit,fields:Record<string,string>,versions:Versions,patrol?:string){
  const meta={已确认:true,...(patrol?{巡检决定:patrol}:{}),...(u.through?{截至卷:u.through}:{}),依据版本:versions};
  return "---\n"+stringify(meta)+"---\n\n# "+u.label+"\n\n"+
    summaryFields[u.kind].map(k=>(u.kind==="全书梗概"?"":"## "+k+"\n\n")+fields[k].trim()).join("\n\n")+"\n";
}
