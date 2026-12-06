import { randomUUID } from "node:crypto";
import { isNode,isScalar,visit } from "yaml";
import { bookRoot,checkedYaml,documentPath } from "../store/library.ts";
import { type BatchEntry } from "../store/index.ts";
import { StoreError } from "../store/paths.mjs";
import { setField } from "../postwrite/yaml.ts";
import { guardPlanningDocument } from "../outline/document-lock.ts";
import { splitFrontMatter } from "../word-count.ts";
import { appendSettingAnnotation } from "../desk/review.ts";
import { sceneParts } from "../desk/format.ts";
import { changeFile,settingDiff,writeSettingBatch } from "../impact/records.ts";
import { namesOf,type Entity } from "./facts.ts";
import { searchSnapshot,type SearchHit } from "./search-index.ts";

const registry="记忆/实体.yaml";
type Proposal={book:string;oldName:string;newName:string;index:number;card:string|null;files:Map<string,string>;hits:SearchHit[]};
type Reviewed={token:string;changes:BatchEntry[];results:string[]};
type Session={created:number;proposal:Proposal;reviewed?:Reviewed};
const runtime=globalThis as typeof globalThis & {novelRenames?:Map<string,Session>};
const sessions=runtime.novelRenames??=new Map<string,Session>();
function session(book:string,id:string){
  const run=sessions.get(id);
  if(!run || run.proposal.book!==book || Date.now()-run.created>3600000)throw new StoreError("改名提案已过期，请重新查找。");
  return run;
}
// 别名和文件路径由登记表的专门决定处理；证据引文与历史原件不能随名字改写。
function protectedRanges(file:string,source:string,index:number) {
  const ranges:number[][]=[];
  if(!file.startsWith("记忆/") || !file.endsWith(".yaml"))return ranges;
  const doc=checkedYaml(source);
  visit(doc,{Pair(_,pair){
    if(isScalar(pair.key) && ["正文原句","埋设原文","截止依据","原事实","依据版本","原值","新值"].includes(String(pair.key.value))
       && isNode(pair.value) && pair.value.range)ranges.push(pair.value.range);
  }});
  if(file===registry){
    const rows:Entity[]=doc.toJS();
    rows.forEach((_,i)=>{
      for(const key of i===index?["名称","别名","设定文件"]:["设定文件"]){
        const node=doc.getIn([i,key],true);
        if(isNode(node)&&node.range)ranges.push(node.range);
      }
    });
  }
  return ranges;
}
export async function proposeRename(book:string,oldName:string,newName:string){
  newName=newName.trim();
  if(!newName || newName===oldName || /[\r\n\0]/.test(newName))throw new StoreError("请填写不同于旧名的单行新名称。");
  const snapshot=await searchSnapshot(book,[oldName]),raw=snapshot.files.get(registry);
  if(!raw)throw new StoreError("本书尚未建立实体表。");
  const entities:Entity[]=checkedYaml(raw).toJS(),index=entities.findIndex(e=>e.名称===oldName);
  if(index<0)throw new StoreError("找不到要改名的实体。");
  if(entities.some((e,i)=>i!==index && namesOf(e).includes(newName)))throw new StoreError("新名称已被另一个实体使用。");
  const entity=entities[index],card=entity.类型==="人物" && entity.设定文件?.startsWith("设定/人物/")?entity.设定文件:null;
  const files=new Map([[registry,raw]]);
  if(card && snapshot.files.has(card))files.set(card,snapshot.files.get(card)!);
  const ranges=new Map<string,number[][]>();
  const hits=snapshot.hits.filter(h=>{
    if(h.file===changeFile || !(h.file==="book.yaml" || /^(?:记忆|大纲|设定)\//.test(h.file) || h.file.endsWith("/_章节.yaml") ||
      h.scene && ["正文","节拍","场景资料"].includes(h.section)))return false;
    const source=snapshot.files.get(h.file)!;
    if(!ranges.has(h.file))ranges.set(h.file,protectedRanges(h.file,source,index));
    if(ranges.get(h.file)!.some(([start,end])=>h.at>=start && h.at<end))return false;
    files.set(h.file,source);return true;
  });
  for(const [id,s] of sessions)if(Date.now()-s.created>3600000)sessions.delete(id);
  if(sessions.size>=32)sessions.delete(sessions.keys().next().value!);
  const id=randomUUID();
  sessions.set(id,{created:Date.now(),proposal:{book,oldName,newName,card,index,hits,files}});
  return {id,oldName,newName,card,hits};
}

export function reviewRename(book:string,id:string,selected:number[],renameCard:boolean){
  const run=session(book,id);run.reviewed=undefined;
  const {oldName,newName,index,card,hits,files}=run.proposal,root=bookRoot(book)+"/";
  if(!Array.isArray(selected) || !selected.every(i=>Number.isInteger(i) && i>=0 && i<hits.length))
    throw new StoreError("请选择提案中列出的引用。");
  const chosen=new Set(selected),groups=new Map<string,SearchHit[]>(),results:string[]=[];
  for(const [i,h] of hits.entries()){
    if(h.scene && h.section==="正文")results.push((chosen.has(i)?"改正文（转为批注）":"不处理")+"："+h.scene+" 第 "+h.line+" 行，第 "+(h.at+1)+" 字处");
    if(chosen.has(i))groups.set(h.file,[...groups.get(h.file)??[],h]);
  }
  const changes:BatchEntry[]=[],modified=new Map<string,string>();
  for(const [file,items] of groups){
    const before=files.get(file)!;
    let after=before,end=before.length;
    for(const h of items.filter(h=>!(h.scene && h.section==="正文")).sort((a,b)=>b.at-a.at)){
      if(h.at+oldName.length>end)throw new StoreError("选中的两处文字重叠，请只保留一处。");
      after=after.slice(0,h.at)+newName+after.slice(h.at+oldName.length);end=h.at;
    }
    const passages=items.filter(h=>h.scene && h.section==="正文");
    if(passages.length){
      const {header,rest}=splitFrontMatter(before),body=sceneParts(before).body;
      const start=header.length+rest.indexOf(body);
      for(const h of passages){
        const offset=before.slice(start,h.at).replace(/\r\n/g,"\n").length;
        after=appendSettingAnnotation(after,oldName,"实体改名：请将这一处「"+oldName+"」改为「"+newName+"」。",offset);
      }
    }
    guardPlanningDocument(root+file,before,after);
    modified.set(file,after);
  }
  let reg=modified.get(registry)??files.get(registry)!;
  const entities:Entity[]=checkedYaml(reg).toJS();
  const aliases=[...new Set([...entities[index].别名??[],oldName])].filter(a=>a!==newName);
  reg=setField(setField(reg,[index],"名称",newName),[index],"别名",aliases);
  if(renameCard){
    if(!card || !files.has(card) || /[\\/]/.test(newName))throw new StoreError("没有可改名的人物卡，或新名称不能用作文件名。");
    const dest=card.slice(0,card.lastIndexOf("/")+1)+newName+".md";
    const target=documentPath(book,dest);
    if(card.toLowerCase()!==dest.toLowerCase()){
      changes.push({file:target,before:null,after:modified.get(card)??files.get(card)!},
        {file:root+card,before:files.get(card)!,after:null});
      modified.delete(card);
      entities.forEach((e,i)=>{if(e.设定文件===card)reg=setField(reg,[i],"设定文件",dest);});
    }
  }
  modified.set(registry,reg);
  for(const [file,after] of modified){
    if(/\.ya?ml$/i.test(file))checkedYaml(after);
    changes.push({file:root+file,before:files.get(file)!,after});
  }
  const token=randomUUID();run.reviewed={token,changes,results};
  return {token,diffs:changes.map(c=>({file:c.file.slice(root.length),diff:settingDiff(c.before??"",c.after??"")}))};
}
export async function commitRename(book:string,id:string,token:string){
  const run=session(book,id),plan=run.reviewed;
  if(!plan || plan.token!==token)throw new StoreError("请先查看本次选择的差异。");
  const {oldName,newName}=run.proposal;
  const result=await writeSettingBatch(book,plan.changes,{reason:"实体改名："+oldName+" → "+newName,analyzed:true,results:plan.results});
  sessions.delete(id);return result;
}
