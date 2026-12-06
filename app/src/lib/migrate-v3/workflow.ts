import { randomUUID } from "node:crypto";
import { stringify } from "yaml";
import { bookMetadata,manuscript } from "../manuscript.ts";
import { bookRoot,checkedYaml,documentPath } from "../store/library.ts";
import { readText,writeBatch,type FileChange } from "../store/index.ts";
import { readOptional } from "../impact/records.ts";
import { StoreError } from "../store/paths.mjs";
import { scopedBlock,inBookContext } from "../context/scope.ts";
import { fillTemplate } from "../context/index.ts";
import { findScene } from "../desk/index.ts";
import { readSettings,resolveModel } from "../model/settings.ts";
import { writingAccount } from "../model/codex-account.ts";
import { exclusive,loggedCall } from "../model/index.ts";
import { differences } from "../postwrite/plan.ts";
import { setField,insertEntry } from "../postwrite/yaml.ts";
import { chapterFields,chapterMaterials,chapterSummary,chapterTemplate } from "../summaries/chapter.ts";
import { taskKinds,taskFile,targetNames,type TaskKind,type MigrationTask } from "./tasks.ts";
import { sceneRefs } from "./facts.ts";

export async function migrationTasks(book:string):Promise<MigrationTask[]>{
  const source=await readOptional(bookRoot(book)+"/"+taskFile);
  return source===null?[]:checkedYaml(source).toJS();
}
const fieldsFor=(kind:TaskKind):readonly string[]=>kind==="章摘要"?chapterFields:kind==="故事时间"?["开始","结束","备注"]:kind==="实体别名"?["别名"]:["埋设原文"];
type Fields=Record<string,string>;
const materials=inBookContext(async function(book:string,kind:TaskKind,key:string){
  if(!taskKinds.includes(kind))throw new StoreError("请选择待确认类别。");
  const root=bookRoot(book)+"/",tasks=root+taskFile,taskSource=await readText(tasks);
  const list:MigrationTask[]=checkedYaml(taskSource).toJS();
  const taskIndex=list.findIndex(r=>r.类别===kind&&r.对象===key&&r.状态==="待确认");
  if(taskIndex<0)throw new StoreError("这项任务已处理或不存在，请刷新清单。");
  const target=root+"记忆/"+targetNames[kind]+".yaml",before=await readText(target),rows=checkedYaml(before).toJS();
  const idField={"故事时间":"场景","章摘要":"章","伏笔埋设原文":"ID","实体别名":"名称"}[kind];
  const index=rows.findIndex((r:Fields)=>String(r[idField])===key),row=rows[index];
  if((kind==="伏笔埋设原文"||kind==="实体别名")&&!row)throw new StoreError("原台账条目已不存在，请核对。");
  const tpl=kind==="章摘要"?chapterTemplate:"_shared/提示词模板/迁移补录.md",meta=await bookMetadata(book);
  const prompt=fillTemplate(await readText(tpl),meta),block=scopedBlock(book);
  const blocks=[block(1,"起草指令",[tpl],prompt.text,prompt.missing)];
  const guards:Record<string,string>={},bodies:string[]=[];
  let chapter:Awaited<ReturnType<typeof chapterMaterials>>|undefined;
  function add(name:string,files:string[],text:string){blocks.push(block(blocks.length+1,name,files,text));}
  add("本次待确认项",[tasks,target],"类别："+kind+"；对象："+key+"\n现有记录："+stringify(row??null));
  if(kind==="章摘要"){
    chapter=await chapterMaterials(book,Number(key));Object.assign(guards,chapter.guards);
    add("本章定稿正文",Object.keys(guards).filter(f=>f.endsWith(".md")),chapter.text);
    add("摘要目标篇幅",[root+"book.yaml"],"约 "+((meta.摘要篇幅 as {章?:number})?.章??300)+" 字。");
  }else if(kind==="实体别名"){
    if(row.设定文件){
      const card=documentPath(book,row.设定文件);
      if(!card.startsWith(root+"设定/"))throw new StoreError("实体的设定文件必须在本书设定目录内。");
      guards[card]=await readText(card);add("实体对应设定",[card],guards[card]);
    }
    const volumes=await manuscript(book);
    for(const s of volumes.flatMap(v=>v.chapters.flatMap(c=>c.scenes))){
      if(!s.body || s.status!=="已通过")continue;
      const excerpt=s.body.split(/\r?\n\s*\r?\n/).filter(p=>p.includes(key)).slice(0,4).join("\n");
      if(excerpt){guards[root+s.file]=await readText(root+s.file);add("正文称呼线索 "+s.number,[root+s.file],excerpt);}
    }
    const file=root+"记忆/事实.yaml",src=await readText(file);guards[file]=src;
    const evidence=checkedYaml(src).toJS().filter((f:Fields)=>[f.主体,f.属性,f.值].some(v=>String(v).includes(key)));
    if(evidence.length)add("与实体有关的事实",[file],stringify(evidence));
  }else {
    const ids=kind==="故事时间"?[key]:sceneRefs(row.埋设);
    if(!ids.length)throw new StoreError("伏笔尚无实际埋设场景，暂不能寻找原文。");
    for(const id of ids){
      const s=await findScene(book,id);
      if(!s.body || s.doc.get("状态")!=="已通过")throw new StoreError("场景 "+id+" 尚无通过的正文，请定稿后再生成。");
      guards[s.file]=s.source;bodies.push(s.body.replaceAll("\r\n","\n"));add("定稿正文 "+id,[s.file],s.body);
    }
  }
  return {kind,key,tasks,taskSource,taskIndex,target,before,index,blocks,guards,bodies,chapter,meta};
});
type Base=Awaited<ReturnType<typeof materials>>;
type Session={book:string;time:number;base:Base;model:ReturnType<typeof resolveModel>;home:string;draft?:Fields;plan?:{token:string;files:FileChange[]}};
const state=globalThis as typeof globalThis & {migrationDrafts?:Map<string,Session>};
const sessions=state.migrationDrafts??=new Map<string,Session>();
function session(book:string,id:string){
  const p=sessions.get(id);
  if(!p || p.book!==book || Date.now()-p.time>3600000)throw new StoreError("提案已过期，请重新预览。");
  return p;
}
export async function previewMigration(book:string,kind:TaskKind,key:string){
  const [base,settings]=await Promise.all([materials(book,kind,key),readSettings()]);
  const model=resolveModel(settings,"迁移补录",base.meta,undefined,{effort:"medium"});
  const notice=model.channel==="codex"?(await writingAccount(settings.Codex专用目录)).notice:"";
  for(const [id,s] of sessions)if(Date.now()-s.time>3600000)sessions.delete(id);
  if(sessions.size>=32)sessions.delete(sessions.keys().next().value!);
  const id=randomUUID();sessions.set(id,{book,time:Date.now(),base,model,home:settings.Codex专用目录});
  return {id,blocks:base.blocks,...model,notice};
}
export function generateMigration(book:string,id:string,job:string,signal?:AbortSignal){
  return exclusive(job,async stop=>{
    const p=session(book,id);
    if(p.draft)throw new StoreError("这份草稿已生成，请查看提案。");
    if(p.model.channel==="codex" && p.home!==(await readSettings()).Codex专用目录)throw new StoreError("写作专用目录已更改，请重新预览。");
    const {text}=await loggedCall({book,purpose:"迁移补录",...p.model,blocks:p.base.blocks},stop);
    const src=text.trim().replace(/^```(?:ya?ml)?\s*\n([\s\S]*?)\n```$/i,"$1");
    const parsed=checkedYaml(src).toJS(),draft:Fields={};
    for(const k of fieldsFor(p.base.kind)){
      const v=parsed?.[k];
      if(!parsed || !(k in Object(parsed)) || (v!=null && typeof v!=="string" && !(k==="别名"&&Array.isArray(v)&&v.every(s=>typeof s==="string"))))
        throw new StoreError("模型没有按要求给出「"+k+"」，可在调用日志查看原答后重试。");
      draft[k]=Array.isArray(v)?v.join("、"):v??"";
    }
    p.draft=draft;
    return {draft,evidence:typeof parsed.依据==="string"?parsed.依据:""};
  },signal);
}
function editTarget(b:Base,fields:Fields) {
  for(const k of fieldsFor(b.kind))if(typeof fields?.[k]!=="string")throw new StoreError("请核对提案字段。");
  let values:Record<string,unknown>;
  if(b.kind==="章摘要")values=chapterSummary(b.chapter!,fields);
  else if(b.kind==="故事时间"){
    if(!fields.开始.trim())throw new StoreError("无法确定开始时间，请补充或不采纳。");
    values={场景:b.key,开始:fields.开始.trim(),结束:fields.结束.trim()||null,备注:fields.备注.trim()};
  }else if(b.kind==="伏笔埋设原文"){
    const quote=fields.埋设原文.trim().replaceAll("\r\n","\n");
    if(!quote || !b.bodies.some(body=>body.includes(quote)))throw new StoreError("埋设场景正文中找不到这段连续原文，请核对或不采纳。");
    values={埋设原文:quote};
  }else{
    const existing=checkedYaml(b.before).toJS()[b.index].别名??[];
    values={别名:[...new Set([...existing,...fields.别名.split(/[、，,\n]/).map(s=>s.trim()).filter(Boolean)])]};
  }
  if(b.index<0)return insertEntry(b.before,[],values);
  let after=b.before;
  for(const [k,v] of Object.entries(values))after=setField(after,[b.index],k,v);
  return after;
}
export function reviewMigration(book:string,id:string,fields:Fields,reject=false){
  const p=session(book,id),b=p.base;p.plan=undefined;
  if(!p.draft)throw new StoreError("请先生成草稿。");
  const files:FileChange[]=[{file:b.tasks,before:b.taskSource,after:setField(b.taskSource,[b.taskIndex],"状态",reject?"不采纳":"已确认")}];
  if(!reject){
    const after=editTarget(b,fields);checkedYaml(after);
    files.push({file:b.target,before:b.before,after},...Object.entries(b.guards).map(([file,before])=>({file,before,after:before})));
  }
  const token=randomUUID();p.plan={token,files};
  return {token,diffs:differences(files)};
}
export async function commitMigration(book:string,id:string,token:string){
  const p=session(book,id);
  if(!p.plan || p.plan.token!==token)throw new StoreError("请重新查看差异后确认。");
  await writeBatch(p.plan.files);sessions.delete(id);
}
