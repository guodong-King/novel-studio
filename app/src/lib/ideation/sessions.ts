import { randomUUID } from "node:crypto";
import { stringify } from "yaml";
import { bookRoot, checkedYaml } from "../store/library.ts";
import { listDir,readText,writeBatch,type BatchEntry } from "../store/index.ts";
import { writeSettingBatch } from "../impact/records.ts";
import { hasCode,StoreError } from "../store/paths.mjs";
import { cardsOf,type Session,type SessionItem,type SessionView } from "./types.ts";

export const sessionDir="构思/会话", archiveFile="构思/方案存档.md";
export function localDay(date=new Date()) {
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
}
export async function optionalText(file:string){
  try{return await readText(file);}catch(e){if(e instanceof Error&&hasCode(e.cause,"ENOENT"))return null;throw e;}
}
function pathFor(book:string,file:string){
  if(typeof file!=="string"||!/^\d{4}-\d\d-\d\d_[^\\/:*?"<>|\x00-\x1f]+\.md$/.test(file))throw new StoreError("请选择本书的构思会话。");
  return bookRoot(book)+"/"+sessionDir+"/"+file;
}
function section(title:string,data:unknown){
  const body=stringify(data,{lineWidth:0,blockQuote:"literal"});
  const fence="~".repeat(Math.max(3,...[...body.matchAll(/~+/g)].map(m=>m[0].length+1)));
  return "## "+title+"\n\n"+fence+"yaml\n"+body+fence+"\n";
}
export function renderSession(s:Session){
  const {轮次,选中,组合说明,否决,作者记录,...meta}=s;
  return "# "+s.标题+"\n\n"+[section("会话",meta),...轮次.map((r,i)=>section("第 "+(i+1)+" 轮 · "+r.工具+" · "+r.通道,r)),
    section("作者决定与写入记录",{选中,组合说明,否决,作者记录})].join("\n");
}
export function parseSession(text:string):Session {
  const parts=[...text.matchAll(/^## ([^\n]+)\r?\n\s*^(~{3,})yaml[ \t]*\r?\n([\s\S]*?)^\2[ \t]*\r?$/gm)];
  if(parts.length<2 || parts[0][1].trim()!=="会话" || parts.at(-1)![1].trim()!=="作者决定与写入记录")
    throw new StoreError("会话记录不完整，请检查会话、轮次和作者决定这几段。");
  const rows=parts.map(p=>checkedYaml(p[3]).toJS());
  const s:Session={...rows[0],轮次:rows.slice(1,-1),...rows.at(-1)};
  if(!s.版本||!s.标题||!s.节点||!["进行中","已结束"].includes(s.状态)||![s.选中,s.否决,s.作者记录].every(Array.isArray))
    throw new StoreError("这份会话缺少标题、节点或作者决定，请核对会话文件。");
  return s;
}
export async function sessionList(book:string):Promise<SessionItem[]>{
  let entries;
  try{entries=await listDir(bookRoot(book)+"/"+sessionDir);}catch(e){if(e instanceof Error&&hasCode(e.cause,"ENOENT"))return [];throw e;}
  return Promise.all(entries.filter(e=>e.isFile()&&/^\d{4}-\d\d-\d\d_.+\.md$/.test(e.name)).map(e=>e.name).sort().reverse().map(async file=>{
    const {标题,状态,节点名称,类别}=(await openSession(book,file)).session;
    return {file,标题,状态,节点名称,类别};
  }));
}
export async function openSession(book:string,file:string){
  const path=pathFor(book,file),source=await readText(path);
  return {file,path,source,session:parseSession(source)};
}
export type OpenSession=Awaited<ReturnType<typeof openSession>>;
export function writable(open:OpenSession,version:string) {
  if(open.session.状态==="已结束")throw new StoreError("会话已结束，不能再修改。");
  if(open.session.版本!==version)throw new StoreError("会话已变化，请重新打开后再操作。");
}
export async function persist(open:OpenSession,extra:BatchEntry[]=[]):Promise<SessionView>{
  const session={...open.session,版本:randomUUID()};
  const result=await writeSettingBatch(open.path.split("/")[1],[...extra,{file:open.path,before:open.source,after:renderSession(session)}],{reason:"作者确认构思室收敛提案："+session.标题});
  return {file:open.file,session,...result};
}
export type NewSession=Pick<Session,"标题"|"节点"|"方向"|"约束"|"参考存档"|"类别">;
export async function newSession(book:string,input:NewSession,nodeTitle:string,workshop?:{notes:NonNullable<Session["工坊"]>;extra:(file:string)=>BatchEntry[]}):Promise<SessionView>{
  const title=input.标题?.trim();
  if(!title || title.length>80 || /[\\/:*?"<>|\x00-\x1f]/.test(title))throw new StoreError("请填写不超过 80 字的标题，不使用文件名中的特殊符号。");
  if(!nodeTitle || !input.方向?.trim())throw new StoreError("请选择节点并填写构思方向或评估重点。");
  const date=localDay(),base=date+"_"+title;
  let file=base+".md";
  for(let i=2;await optionalText(pathFor(book,file))!==null;i++)file=base+"（"+i+"）.md";
  const session:Session={...(workshop?{工坊:workshop.notes}:{}),标题:title,日期:date,节点:input.节点,节点名称:nodeTitle,方向:input.方向.trim(),约束:input.约束??"",参考存档:input.参考存档===true,
    类别:input.类别==="结构评估"?"结构评估":"构思",状态:"进行中",版本:randomUUID(),轮次:[],选中:[],否决:[],组合说明:"",作者记录:[]};
  await writeBatch([...(workshop?.extra(file)??[]),{file:pathFor(book,file),before:null,after:renderSession(session)}]);
  return {file,session};
}
export type Decision={op:"保存方向"|"选择"|"否决"|"结束";方向?:string;约束?:string;参考存档?:boolean;keys?:string[];note?:string};
export async function decide(book:string,file:string,version:string,d:Decision){
  const open=await openSession(book,file),s=open.session;
  writable(open,version);
  const changes:BatchEntry[]=[],note=d.note?.trim()??"";
  if(d.op==="结束"){s.状态="已结束";s.作者记录.push("结束会话");}
  else if(d.op==="保存方向"){
    if(!d.方向?.trim())throw new StoreError("请填写构思方向。");
    Object.assign(s,{方向:d.方向.trim(),约束:d.约束??"",参考存档:d.参考存档===true});
  }else{
    const keys=[...new Set(d.keys)],all=cardsOf(s);
    if(!keys.length || keys.some(k=>s.否决.includes(k)||!all.some(c=>c.key===k)))throw new StoreError("请勾选本会话中尚未否决的方案。");
    const selected=keys.map(k=>all.find(c=>c.key===k)!);
    const names=selected.map(x=>x.key+" "+x.card.标题).join("、");
    if(d.op==="选择"){
      if(keys.length>1&&!note)throw new StoreError("请写下这些方案如何组合。");
      s.选中=keys;s.组合说明=note;s.作者记录.push((keys.length>1?"组合：":"选择：")+names+(note?"。"+note:""));
    }else if(d.op==="否决"){
      if(!note)throw new StoreError("请写下否决理由。");
      s.否决.push(...keys);
      if(s.选中.some(k=>keys.includes(k))){s.选中=s.选中.filter(k=>!keys.includes(k));s.组合说明="";}
      s.作者记录.push("否决："+names+"。理由："+note);
      const path=bookRoot(book)+"/"+archiveFile,before=await optionalText(path);
      const entry=selected.map(c=>section(c.key+" "+c.card.标题,{通道:c.round.通道,...c.card,本轮说明:c.round.结果?.说明,否决理由:note})).join("\n");
      changes.push({file:path,before,after:(before??"# 方案存档").trimEnd()+"\n\n# "+localDay()+" · "+s.标题+"\n\n会话："+file+"　节点："+s.节点名称+"\n\n"+entry});
    }else throw new StoreError("请选择有效的作者决定。");
  }
  return persist(open,changes);
}
