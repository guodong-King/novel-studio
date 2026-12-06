import { randomUUID } from "node:crypto";
import { stringify } from "yaml";
import { bookRoot,checkedYaml,documentPath } from "../store/library.ts";
import { readText,type BatchEntry } from "../store/index.ts";
import { StoreError,hasCode } from "../store/paths.mjs";
import { scopedBlock,inBookContext } from "../context/scope.ts";
import { fillTemplate } from "../context/index.ts";
import { searchTerms,type Entry } from "../postwrite/library.ts";
import { findScene } from "../desk/index.ts";
import { appendSettingAnnotation } from "../desk/review.ts";
import { guardPlanningDocument } from "../outline/document-lock.ts";
import { readSettings,resolveModel } from "../model/settings.ts";
import { writingAccount } from "../model/codex-account.ts";
import { exclusive,loggedCall } from "../model/index.ts";
import { settingDiff,writeSettingBatch } from "./records.ts";
import { keywords,parseImpact } from "./formats.ts";
import { treatments,type Decision,type ImpactItem,type LedgerTarget } from "./types.ts";
import { sceneRefs } from "../migrate-v3/facts.ts";

type Input={file:string;before:string;after:string;selection?:string};
function subject(input:Input){
  const {file,before,after,selection}=input;
  if(!file.startsWith("设定/"))throw new StoreError("请从本书的设定文档开始分析。");
  if(selection!==undefined){
    if(!selection.trim()||!after.replace(/\r\n/g,"\n").includes(selection.replace(/\r\n/g,"\n")))throw new StoreError("请在设定原文中选中要分析的文字。");
    return selection;
  }
  const diff=settingDiff(before,after);
  if(!diff)throw new StoreError("还没有设定改动。可先修改，或选中一段原文分析。");
  return diff;
}
export function startImpact(input:Input){
  const description=subject(input);
  return {description,terms:keywords(description)};
}
async function optional(path:string,fallback:string){
  try{return await readText(path);}catch(e){if(e instanceof Error&&hasCode(e.cause,"ENOENT"))return fallback;throw e;}
}
export const impactContext=inBookContext(async function (book:string,input:Input,terms:string[]){
  const block=scopedBlock(book);
  const description=subject(input),root=bookRoot(book)+"/",file=documentPath(book,input.file);
  if(await readText(file)!==input.before)throw new StoreError("设定底稿已变化，请重新载入再分析。");
  if(!Array.isArray(terms)||!terms.every(t=>typeof t==="string"))throw new StoreError("请逐个填写搜索词。");
  const queries=[...new Set(terms.map(t=>t.trim()).filter(Boolean))];
  const hits=await searchTerms(book,queries);
  const template="_shared/提示词模板/影响分析.md",meta=checkedYaml(await readText(root+"book.yaml")).toJS();
  const prompt=fillTemplate(await readText(template),meta);
  const blocks=[block(1,"影响分析指令",[template],prompt.text,prompt.missing)];
  const add=(name:string,files:string[],s:string)=>blocks.push(block(blocks.length+1,name,files,s));
  add(input.selection?"这段设定":"修改前后差异",[file],description);
  const matches=hits.map(h=>h.file+" · "+(h.scene?h.scene+" · ":"")+h.section+" · 第 "+h.line+" 行（"+h.term+"）\n"+h.left+h.term+h.right);
  add("全书搜索命中及前后文",[...new Set(hits.map(h=>root+h.file))],matches.join("\n\n")||"没有命中");
  const scenes=new Set(hits.filter(h=>h.scene).map(h=>h.scene));
  const targets:LedgerTarget[]=[],ledgerSources:Record<string,string>={};
  for(const table of ["事实","伏笔"] as const){
    const path=root+"记忆/"+table+".yaml",source=await readText(path);
    ledgerSources[path]=source;
    const rows=checkedYaml(source).toJS();
    if(!Array.isArray(rows))throw new StoreError(table+"台账不是逐条列出的清单。");
    const related:string[]=[];
    rows.forEach((r:Entry,i:number)=>{
      const ref=String(r.ID??(table+"-"+(i+1))),label=String(r.内容??[r.主体,r.属性].join(" · "));
      targets.push({table,index:i,ref,label});
      const text=stringify(r,{lineWidth:0});
      if(queries.some(t=>text.includes(t)||ref===t) || sceneRefs(r.出处??r.埋设).some(s=>scenes.has(s)))
        related.push("编号："+ref+"\n"+text);
    });
    add("相关"+table+"条目",[path],related.join("\n")||"未找到相关条目。");
  }
  for(const [name,rel] of [["硬规则","设定/硬规则.md"],["谜团揭示表全文","设定/谜团揭示.yaml"]]){
    const path=root+rel;
    add(name,[path],await optional(path,"本书尚无此文件。"));
  }
  return {blocks,description,meta,targets,ledgerSources,hits};
});
type Run={created:number;book:string;input:Input;base:Awaited<ReturnType<typeof impactContext>>;
  model:ReturnType<typeof resolveModel>;home:string;items?:ImpactItem[]};
const runtime=globalThis as typeof globalThis & {novelImpacts?:Map<string,Run>};
const runs=runtime.novelImpacts??=new Map<string,Run>();
function get(book:string,id:string){
  const run=runs.get(id);
  if(!run || run.book!==book || Date.now()-run.created>3600000)throw new StoreError("分析已过期，请重新搜索并预览。");
  return run;
}
export async function impactDefaults(book:string){
  const settings=await readSettings(),meta=checkedYaml(await readText(bookRoot(book)+"/book.yaml")).toJS();
  return {defaults:resolveModel(settings,"影响分析",meta),codexModel:resolveModel(settings,"影响分析",meta,"codex").model};
}
export async function previewImpact(book:string,input:Input,terms:string[],channel?:"claude"|"codex",choices:{model?:string;effort?:string}={}){
  const [base,settings]=await Promise.all([impactContext(book,input,terms),readSettings()]);
  const model=resolveModel(settings,"影响分析",base.meta,channel,choices);
  const id=randomUUID();
  for(const [key,v] of runs)if(Date.now()-v.created>3600000)runs.delete(key);
  if(runs.size>=32)runs.delete(runs.keys().next().value!);
  runs.set(id,{book,input,created:Date.now(),base,model,home:settings.Codex专用目录});
  const notice=model.channel==="codex"?(await writingAccount(settings.Codex专用目录)).notice:"";
  return {id,blocks:base.blocks,...model,notice,hitCount:base.hits.length};
}
export function generateImpact(book:string,id:string,job:string,signal?:AbortSignal){
  return exclusive(job,async stop=>{
    const p=get(book,id);
    if(p.items)throw new StoreError("这次分析已有清单，请重新搜索再分析。");
    if(p.model.channel==="codex" && p.home!==(await readSettings()).Codex专用目录)throw new StoreError("写作专用目录已更改，请重新预览。");
    const {text}=await loggedCall({book,purpose:"影响分析",...p.model,blocks:p.base.blocks},stop);
    const items=parseImpact(text);
    for(const item of items){
      if(item.category==="正文场景" && !(await findScene(book,item.ref)).body.replace(/\r\n/g,"\n").includes(item.quote.replace(/\r\n/g,"\n")))throw new StoreError("场景 "+item.ref+" 找不到模型所引的原文。请重新分析，完整回答仍在调用日志中。");
      const table=item.category==="事实条目"?"事实":item.category==="伏笔"?"伏笔":undefined;
      if(table && !p.base.targets.some(t=>t.table===table && t.ref===item.ref))throw new StoreError("模型列出的 "+item.ref+" 在台账里不存在。请重新分析。");
    }
    p.items=items;
    return {items,targets:p.base.targets};
  },signal);
}
export async function commitImpact(book:string,id:string,reason:string,choices:Decision[]){
  const p=get(book,id),{input,base,items}=p;
  if(!items || !reason.trim() || !Array.isArray(choices) || choices.length!==items.length)
    throw new StoreError("请填写原因，并为清单中的每项选择处理方式。");
  const file=documentPath(book,input.file);
  guardPlanningDocument(file,input.before,input.after);
  const changes=new Map<string,BatchEntry>([[file,{file,before:input.before,after:input.after}]]);
  const affected:string[]=[],results:string[]=[],editTargets:LedgerTarget[]=[],sceneIds:string[]=[];
  for(const [i,item] of items.entries()){
    const d=choices[i];
    if(!d || !treatments.includes(d.action))throw new StoreError("请为每个受影响项选择一种处理方式。");
    const label=item.category+" "+item.ref+" · "+item.impact;
    affected.push(label+(item.quote?"「"+item.quote+"」":""));
    if(d.action==="改正文"){
      const scene=d.scene?.trim()||(item.category==="正文场景"?item.ref:""),quote=d.quote?.trim()||item.quote;
      const target=await findScene(book,scene);
      const c=changes.get(target.file)??{file:target.file,before:target.source,after:target.source};
      c.after=appendSettingAnnotation(c.after!,quote,"设定变更："+reason+"\n"+base.description+"\n"+label+"\n引文：「"+quote+"」");
      changes.set(c.file,c);sceneIds.push(scene);
      results.push("改正文："+label+"（已转为场景 "+scene+" 的批注，未修改正文）");
    }else if(d.action==="改台账"){
      const target=base.targets.find(t=>t.table+"/"+t.ref===d.ledger);
      if(!target)throw new StoreError("请选择要编辑的台账条目。");
      const path=bookRoot(book)+"/记忆/"+target.table+".yaml",source=base.ledgerSources[path];
      changes.set(path,{file:path,before:source,after:source});
      editTargets.push(target);
      results.push("改台账："+label+"（待作者编辑 "+target.table+"/"+target.ref+"，未自动改写）");
    }else results.push((d.action==="后文解释"?"待后文解释":"不处理")+"："+label);
  }
  const result=await writeSettingBatch(book,[...changes.values()],{analyzed:true,reason,selection:input.selection,affected,results});
  runs.delete(id);
  return {...result,editTargets,sceneIds:[...new Set(sceneIds)]};
}
