import { chars,estimate, type Block } from "../context/payload.ts";
import { scopedBlock } from "../context/scope.ts";
import { StoreError } from "../store/paths.mjs";
import { type Snapshot, planningOutline } from "../outline/tree.ts";
import { summaryShelf, type SummaryRecord, type SummaryUnit } from "./catalog.ts";

import type { Policy } from "../context/budget.ts";
export const summaryAllowance=(policy:Policy,window:number)=>Math.floor(window*policy.预算比例*policy.份额.摘要层/10000);
type Options={allowance?:number;part:number;planning?:boolean;volumes?:number[];chapter?:number};
export async function summaryContext(s:Snapshot,meta:Record<string,unknown>,opts:Options,number:number){
  const shelf=summaryShelf(s),sections:{unit:SummaryUnit;record:SummaryRecord}[]=[];
  const replacements:string[]=[],sealed=new Set<number>(),covered=new Set<string>();
  const allowed=(u:SummaryUnit)=>!opts.volumes || u.scenes.every(n=>opts.volumes!.includes(n.volume));
  const inRange=(u:SummaryUnit)=>!opts.chapter || u.scenes.every(n=>n.chapter<=opts.chapter!);
  async function use(unit:SummaryUnit,replace=false){
    const record=await shelf.record(unit);
    if(!record?.text || (unit.kind==="部快照" && !record.confirmed))return false;
    sections.push({unit,record});
    if(replace)for(const id of Object.keys(record.basis))covered.add(id);
    return true;
  }
  for(const u of shelf.units.filter(u=>u.kind==="部快照" && allowed(u) && inRange(u))){
    if((opts.part?u.node.part<opts.part:opts.planning && !opts.volumes) && await use(u,true)){
      sealed.add(u.node.part);
      replacements.push("第 "+u.node.part+" 部的场景摘要、章摘要改用已确认的部快照");
    }
  }
  const remaining=shelf.units.filter(u=>!sealed.has(u.node.part) && allowed(u) && inRange(u));
  const scenes=[];
  for(const u of remaining.filter(u=>u.kind==="场景摘要")){
    const r=await shelf.record(u);
    if(r)scenes.push({unit:u,record:r});
  }
  if(opts.planning){
    const limit=Number(meta.场景摘要替换阈值??Number.MAX_SAFE_INTEGER);
    if(!Number.isSafeInteger(limit)||limit<1)throw new StoreError("请在作品资料的「场景摘要替换阈值」填写正整数字数。");
    const size=scenes.reduce((sum,v)=>sum+chars(v.record.text),0);
    const tokens=estimate(scenes.map(v=>v.record.text).join("\n\n"));
    if(size>limit || tokens>(opts.allowance??Infinity)){
      replacements.push(size>limit?"场景摘要共 "+size+" 字，超过作品自定上限 "+limit+" 字":"场景摘要约 "+tokens+" token，超过摘要层份额 "+opts.allowance+" token");
      for(const kind of ["部快照","卷摘要","章摘要"] as const){
        for(const u of remaining.filter(u=>u.kind===kind)){
          const ids=new Set(u.scenes.map(n=>n.sceneId!));
          const using=scenes.filter(v=>ids.has(v.unit.key)&&!covered.has(v.unit.key));
          if(!using.length)continue;
          const r=await shelf.record(u);
          if(!r?.text || (kind==="部快照"&&!r.confirmed))continue;
          const replaced=using.filter(v=>v.unit.key in r.basis);
          if(!replaced.length)continue;
          sections.push({unit:u,record:r});
          for(const v of replaced)covered.add(v.unit.key);
          replacements.push(replaced.map(v=>v.unit.key).join("、")+" 的场景摘要改用"+u.label);
        }
      }
      if(scenes.some(v=>!covered.has(v.unit.key)))replacements.push("尚无上层摘要覆盖的场景保留原摘要");
    }
  }else{
    for(const u of remaining.filter(u=>u.kind==="章摘要"||u.kind==="卷摘要"))await use(u);
    const synopsis=shelf.units.find(u=>u.kind==="全书梗概")!;
    const r=await shelf.record(synopsis);
    if(r?.through && !Object.keys(r.basis).every(id=>covered.has(id)) && (!opts.chapter || s.all.filter(n=>n.kind==="章"&&n.volume<=r.through!).every(n=>n.n<opts.chapter!)))
      sections.push({unit:synopsis,record:r});
  }
  sections.push(...scenes.filter(v=>!covered.has(v.unit.key)));
  const stale:string[]=[];
  for(const {unit,record} of sections)if(await shelf.stale(unit,record))stale.push(unit.label);
  const block:Block=scopedBlock(s.book)(number,"已写内容的摘要（不含正文）",[...new Set(sections.map(v=>v.unit.file))],
    sections.map(({unit,record})=>"### "+unit.label+"\n"+record.text).join("\n\n")||"尚无摘要。");
  block.summaryNotes=replacements;
  block.staleSummaries=stale;
  const sceneIds=[...new Set(sections.flatMap(({unit,record})=>unit.kind==="场景摘要"?[unit.key]:Object.keys(record.basis)))];
  return {block,sealed,sceneIds};
}
export async function writingSummaries(book:string,meta:Record<string,unknown>,volume:number,chapter:number|undefined,number:number){
  const s=await planningOutline(book);
  const part=Number(s.ownership[volume]??0);
  const {block,sealed}=await summaryContext(s,meta,{part,chapter},number);
  const sealedVolumes=new Set(Object.entries(s.ownership).filter(([,p])=>sealed.has(Number(p))).map(([v])=>Number(v)));
  return {block,sealedVolumes};
}
