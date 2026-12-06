import { diffLines } from "diff";
import { checkedYaml } from "../store/library.ts";
import { type FileChange } from "../store/index.ts";
import { StoreError } from "../store/paths.mjs";
import { applyReplacements,locate } from "../desk/proposals.ts";
import { editSceneFields } from "../desk/format.ts";
import { sharedRules,type PostBase } from "./context.ts";
import { auditKeys,type Audit,type MemoryItem,type Rule,type Scope } from "./formats.ts";
import { memoryChange } from "./memory.ts";
import { insertEntry,setField } from "./yaml.ts";

export function ruleFile(base:PostBase,scope:Scope,target:string){
  if(scope==="所有作品" && target==="通用写作规则")return sharedRules;
  if(scope==="只限本书"){
    if(target==="本书风格画像")return base.style;
    const name=/^本书设定稿[：:]\s*(.+)$/.exec(target)?.[1];
    const exact=base.root+"/设定/"+name;
    if(name && base.settingsFiles.includes(exact))return exact;
    // 旧提案可能只记了文件名；仅在没有歧义时沿用。
    const matches=base.settingsFiles.filter(f=>f.split("/").at(-1)===name);
    if(matches.length===1)return matches[0];
  }
  throw new StoreError("范围与目标文件不符，或设定文件不存在。");
}
export type Decisions={items?:MemoryItem[];accepted:number[];audit?:Audit};
export type RowCheck={before?:unknown;after?:unknown;file?:string;error?:string};
export function dateToday(now=new Date()){return [now.getFullYear(),String(now.getMonth()+1).padStart(2,"0"),String(now.getDate()).padStart(2,"0")].join("-");}
export function buildPlan(base:PostBase,model:string,rules:Rule[],decision:Decisions,date=dateToday()){
  const {req,sources}=base,changed=new Map<string,string>(),checks:RowCheck[]=[];
  const errors:string[]=[];
  const accepted=decision.accepted;
  if(!Array.isArray(accepted)||!accepted.every(n=>Number.isInteger(n)&&n>=0))throw new StoreError("请勾选要写入的条目。");
  const current=(file:string)=>changed.get(file)??sources[file];
  const count=req.purpose==="规则回写"?rules.length:decision.items?.length??0;
  if(accepted.some(n=>n>=count))throw new StoreError("所选条目已变化。");
  function check(i:number,run:()=>RowCheck){
    try{checks.push(run());}catch(e){const message=(e as Error).message;checks.push({error:message});if(accepted.includes(i))errors.push(message);}
  }
  if(req.purpose==="记忆抽取"){
    for(const [i,item] of (decision.items??[]).entries())check(i,()=>{
      if(base.sceneVersion && item.table==="事实" && item.fields.主体==="故事时间"){
        if(!["当前","当前日期","开始","结束"].includes(item.fields.属性) || !item.fields.值?.trim())
          throw new StoreError("请核对时间属于本场，并填写当前、开始或结束。");
        const file=base.root+"/记忆/故事时间.yaml",source=current(file),rows=checkedYaml(source).toJS();
        const idx=rows.findIndex((r:{场景:string})=>r.场景===req.sceneId),before=rows[idx]??null;
        const key=item.fields.属性==="结束"?"结束":"开始";
        const after={场景:req.sceneId,开始:null,结束:null,备注:"",...before,[key]:item.fields.值};
        if(accepted.includes(i))changed.set(file,idx<0?insertEntry(source,[],after):setField(source,[idx],key,item.fields.值));
        return {file,before,after};
      }
      const file=base.root+"/记忆/"+item.table+".yaml";
      const row=memoryChange(current(file),item,req.sceneId!,base.sceneVersion);
      if(accepted.includes(i))changed.set(file,row.source);
      return {file,before:row.before,after:row.after};
    });
  }else if(req.purpose==="规则回写"){
    const groups=new Map<string,Rule[]>();
    rules.forEach((rule,i)=>check(i,()=>{
      const file=ruleFile(base,rule.scope,rule.target);
      if(locate(sources[file],rule.original)<0)throw new StoreError("原文对不上或不唯一，不能接受。");
      if(accepted.includes(i))groups.set(file,[...(groups.get(file)??[]),rule]);
      return {file,before:rule.original,after:rule.revised};
    }));
    for(const [file,items] of groups){
      try{changed.set(file,applyReplacements(sources[file],items));}catch(e){errors.push((e as Error).message);}
    }
  }else{
    const audit=decision.audit;
    if(!audit?.summary?.trim()||!Array.isArray(audit.rows) || !audit.rows.every(r=>auditKeys.every(k=>typeof r[k]==="string" && r[k].trim())))throw new StoreError("请核对问题表并填写总评。");
    const doc=checkedYaml(sources[base.index]).toJS(),idx=doc.章节.findIndex((r:{章:number})=>Number(r.章)===req.chapter);
    const next={日期:date,模型:model,问题:audit.rows.map((r,i)=>({...((r["#"] && r["#"]!==String(i+1))?{"#":r["#"]}:{}),...Object.fromEntries(auditKeys.map(k=>[k,r[k]]))})),总评:audit.summary};
    changed.set(base.index,setField(sources[base.index],["章节",idx],"按章审校",next));
    checks.push({file:base.index,before:doc.章节[idx].按章审校,after:next});
    // 不仅章表，预览时已通过的每个定稿也必须仍是原版本。
    for(const file of base.sceneFiles)changed.set(file,sources[file]);
  }
  if(req.purpose!=="按章审校" && accepted.length && !errors.length){
    changed.set(base.sceneFile,editSceneFields(sources[base.sceneFile],{[req.purpose]:date}));
  }
  const files:FileChange[]=[...changed].map(([file,after])=>({file,before:sources[file],after}));
  for(const f of files)if(f.file.endsWith(".yaml") && f.before!==f.after)checkedYaml(f.after);
  return {files,checks,errors,ready:!errors.length && files.some(f=>f.before!==f.after)};
}
export function differences(files:FileChange[]){
  return files.filter(f=>f.before!==f.after).map(f=>({file:f.file,lines:diffLines(f.before,f.after).filter(l=>l.added||l.removed).map(l=>({add:!!l.added,text:l.value}))}));
}
