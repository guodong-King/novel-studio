import { randomUUID } from "node:crypto";
import { postContext,type PostBase,type PostRequest } from "./context.ts";
import { parseMemory,parseRules,parseAudit,eligibleRows,type Rule,type Scope,type AuditRow,type Audit,type MemoryItem } from "./formats.ts";
import { buildPlan,differences,ruleFile,type Decisions } from "./plan.ts";
import { readSettings,resolveModel } from "../model/settings.ts";
import { writingAccount } from "../model/codex-account.ts";
import { type ChannelId } from "../model/types.ts";
import { exclusive,loggedCall } from "../model/index.ts";
import { sceneParts,sceneNumber } from "../desk/format.ts";
import { chapterAnnotation } from "../desk/review.ts";
import { findSceneFile } from "../desk/scene-file.ts";
import { writeSettingBatch } from "../impact/records.ts";
import { readText,type FileChange } from "../store/index.ts";
import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";

export type PostResult={raw:string;note:string;items:MemoryItem[];rules:Rule[];audit?:Audit;warning?:string;stateReview?:string[]};
function empty(raw:string):PostResult{return {raw,note:"",items:[],rules:[]};}
export function parsePost(base:PostBase,raw:string):PostResult{
  const result=empty(raw);
  try{
    if(base.req.purpose==="记忆抽取")Object.assign(result,parseMemory(raw,base.cast));
    else if(base.req.purpose==="规则回写")Object.assign(result,parseRules(raw));
    else {
      const audit=parseAudit(raw);
      if(base.settingsFiles.includes(base.root+"/设定/谜团揭示.yaml") && !audit.rows.some(r=>r.检查项==="揭示层级"))throw Error("审校表缺少本章揭示层级判断，请重新审校。");
      for(const hit of base.auditHits){
        const place=hit.source+"「"+hit.phrase+"」";
        if(!audit.rows.some(r=>r.检查项==="揭示层级" && r.位置.includes(hit.source) && r.位置.includes(hit.phrase)))
          audit.rows.push({来源:"程序",检查项:"揭示层级",位置:place,问题:"命中 "+hit.level+" 的真相原句，需核对是否超限",依据:"本章章纲与谜团揭示表逐字比对",程度:"待核对",修改方向:"核对是否提前坐实了真相"});
      }
      for(const label of base.planned){
        const row=audit.rows.find(r=>r.检查项==="伏笔落实" && r.问题.startsWith(label+"："));
        if(!row || !/：(已落实|未落实|部分)/.test(row.问题))throw Error("伏笔 "+label+" 缺少落实结论，请重新审校。");
        if(!row.问题.includes("：未落实")){
          const m=/(\d+-\d+)\s*「([^」]+)」/.exec(row.位置);
          if(!m || !base.sceneFiles.some(f=>{const scene=sceneParts(base.sources[f]);return String(scene.doc.get("场景"))===m[1] && scene.body.includes(m[2]);}))throw Error(label+" 缺少本章定稿中的准确引文，请重新审校。");
        }
      }
      result.audit=audit;
    }
  }catch(e){result.warning=(e as Error).message;}
  return result;
}
import { reviewPlan,mergeAudits,mergeRule } from "./review-method.ts";
import { channelNames } from "../model/channel-info.ts";
import { auditPackage } from "./audit-context.ts";
import type { Budget } from "../context/budget.ts";
type Session={review?:Awaited<ReturnType<typeof reviewPlan>>;budget?:Budget;book:string;created:number;base:PostBase;model:ReturnType<typeof resolveModel>;home:string;result?:PostResult;
  parent?:{id:string;index:number};plan?:{token:string;files:FileChange[]};sent?:boolean};
const state=globalThis as typeof globalThis & {novelPost?:Map<string,Session>};
const sessions=state.novelPost??=new Map<string,Session>();
function session(book:string,id:string){
  const s=sessions.get(id);
  if(!s||s.book!==book||Date.now()-s.created>3600000)throw new StoreError("提案已过期，请重新预览。");
  return s;
}
export async function preparePost(book:string,req:PostRequest,channel?:ChannelId,choices:{model?:string;effort?:string}={},
  revise?:{id:string;index:number;scope:Scope;target:string}){
  if(revise){
    const parent=session(book,revise.id),r=parent.result?.rules[revise.index];
    if(!r || req.purpose!=="规则回写" || parent.base.req.sceneId!==req.sceneId)throw new StoreError("找不到原规则提案。");
    ruleFile(parent.base,revise.scope,revise.target);
    const eligible=eligibleRows(sceneParts(parent.base.sources[parent.base.sceneFile]).notes["反馈结果"]);
    const refs=r.source.match(/第\s*([\d\s、,，和及与]+)\s*条/g)?.join(" ")??r.source;
    const ids=eligible.filter(row=>refs.match(/\d+/g)?.includes(row[0])).map(row=>row[0]);
    if(!ids.length)throw new StoreError("无法定位来源反馈条目，请重新起草。");
    req={...req,redraft:{scope:revise.scope,target:revise.target,rows:ids}};
  }
  const [base,settings]=await Promise.all([postContext(book,req),readSettings()]);
  if(revise){
    const old=session(book,revise.id).base;
    for(const file of [old.sceneFile,ruleFile(old,revise.scope,revise.target)])if(old.sources[file]!==base.sources[file])throw new StoreError("规则文件或反馈已变化，请刷新并重新预览。");
  }
  const review=req.purpose==="按章审校"?await reviewPlan(settings,base.meta,req.purpose,
    base.sceneFiles.map(f=>String(sceneParts(base.sources[f]).doc.get("写作通道")??"")),req.method,channel,choices):undefined;
  const model=review?.models[0]??resolveModel(settings,req.purpose,base.meta,channel,choices);
  for(const [key,value] of sessions)if(Date.now()-value.created>3600000)sessions.delete(key);
  if(sessions.size>=64)sessions.delete(sessions.keys().next().value!);
  const audit=req.purpose==="按章审校"?await auditPackage(book,base,settings,review?Math.min(...review.models.map(m=>m.window)):model.window,req.mode):undefined;
  if(audit)base.blocks=audit.blocks;
  const id=randomUUID();
  sessions.set(id,{review,budget:audit?.budget,book,base,model,home:settings.Codex专用目录,created:Date.now(),parent:revise});
  const notice=!review && model.channel==="codex"?(await writingAccount(settings.Codex专用目录)).notice:"";
  return {id,blocks:base.blocks,budget:audit?.budget,...model,notice,reviewInfo:review?[review.method,review.models.map(m=>channelNames[m.channel]+" · "+m.model).join("、"),review.note,review.method==="双审"?mergeRule:""].filter(Boolean).join("　"):""};
}
export function sendPost(book:string,id:string,selected:number[],job:string,signal?:AbortSignal){
  return exclusive(job,async s=>{
    const p=session(book,id);
    if(p.sent)throw new StoreError("此预览已经发送，请重新预览。");
    if((p.review?.models??[p.model]).some(m=>m.channel==="codex") && p.home!==(await readSettings()).Codex专用目录)throw new StoreError("写作专用目录已更改，请重新预览。");
    const guards=p.base.req.purpose==="按章审校"?[p.base.index,...p.base.sceneFiles]:[p.base.sceneFile];
    for(const file of guards)if(await readText(file)!==p.base.sources[file])throw new StoreError("定稿或章表已变化，请刷新并重新预览。");
    const blocks=p.base.blocks.map(b=>({...b,selected:selected.includes(b.number)}));
    p.sent=true;
    const outputs=[];
    for(const model of p.review?.models??[p.model]){
      if(s.aborted)throw new StoreError("审校已取消。");
      const r=await loggedCall({book,purpose:p.base.req.purpose,...model,budget:p.budget,blocks},s);
      outputs.push({source:channelNames[model.channel],response:r,result:parsePost(p.base,r.text)});
    }
    const {response:r,result}=outputs[0];
    if(p.review){
      const warning=outputs.find(o=>o.result.warning)?.result.warning;
      result.warning=warning;
      const summary=outputs.map(o=>o.source+"："+(o.result.audit?.summary??"")).join("\n");
      result.raw=outputs.map(o=>o.source+"\n"+o.response.text).join("\n\n");
      if(!warning){
        const bodies=new Map(p.base.sceneFiles.map(f=>{const sc=sceneParts(p.base.sources[f]);return [String(sc.doc.get("场景")),sc.body];}));
        const models=mergeAudits(outputs.map(o=>({source:o.source,rows:o.result.audit!.rows.filter(r=>r.来源!=="程序")})),bodies);
        const auto=outputs.flatMap(o=>o.result.audit!.rows.filter(r=>r.来源==="程序")).filter((r,i,all)=>all.findIndex(a=>a.位置===r.位置)===i && !models.some(a=>a.检查项===r.检查项 && a.位置===r.位置));
        result.audit={rows:[...models,...auto],
          summary:[p.review.method,p.review.note,summary].filter(Boolean).join("\n")};
      }
    }
    if(p.parent){
      const parent=session(book,p.parent.id);
      const rule=result.rules[0],limit=p.base.req.redraft!;
      if(result.warning || result.rules.length!==1 || rule.scope!==limit.scope || rule.target!==limit.target)
        return {id:p.parent.id,result:parent.result,redraftRaw:r.text,warning:"重新起草未得到符合新范围的单条提案，原提案未变。"};
      parent.result!.rules[p.parent.index]=rule;
      parent.plan=undefined;
      return {id:p.parent.id,result:parent.result,redraftRaw:r.text};
    }
    p.result=result;
    return {id,result,targets:["本书风格画像",...p.base.settingsFiles.map(f=>"本书设定稿："+f.slice((p.base.root+"/设定/").length))],
      feedback:p.base.req.purpose==="规则回写"?eligibleRows(sceneParts(p.base.sources[p.base.sceneFile]).notes["反馈结果"]):[]};
  },signal);
}
export function checkPost(book:string,id:string,decisions:Decisions){
  const p=session(book,id);
  p.plan=undefined;
  if(!p.result || p.result.warning)throw new StoreError("尚无可写入的提案。");
  if(p.base.req.purpose==="记忆抽取" && (!Array.isArray(decisions.items) || decisions.items.length!==p.result.items.length ||
    decisions.items.some((r,i)=>r.table!==p.result!.items[i].table)))throw new StoreError("请核对提案中的台账条目。");
  const model=(p.review?.models??[p.model]).map(m=>[m.channel,m.model,m.effort].filter(Boolean).join(" / ")).join("、");
  const {files,checks,errors,ready}=buildPlan(p.base,[model,p.review?.method,p.review?.note].filter(Boolean).join(" · "),p.result.rules,decisions);
  if(ready)p.plan={token:randomUUID(),files};
  return {checks,errors,diffs:differences(files),token:p.plan?.token};
}
export async function commitPost(book:string,id:string,token:string){
  const p=session(book,id),plan=p.plan;
  if(!plan || plan.token!==token)throw new StoreError("请先核对最新差异。");
  // 只记抽取/回写日期，不让这个管理字段变成一版新正文。
  const stamp=p.base.modified;
  const files=plan.files.map(f=>f.file===p.base.sceneFile && stamp!==undefined?
    {...f,preserveTimes:{mtime:stamp/1000,atime:stamp/1000}}:f);
  const result=await writeSettingBatch(book,files,{reason:"作者确认"+p.base.req.purpose+"提案"});
  sessions.delete(id);return result;
}
export async function savedAudit(book:string,sceneId:string){
  const file=await findSceneFile(book,sceneId);
  const index=file.slice(0,file.lastIndexOf("/"))+"/_章节.yaml";
  const doc=checkedYaml(await readText(index)).toJS();
  return doc.章节.find((r:{章:number})=>Number(r.章)===sceneNumber(sceneId)[0])?.按章审校??null;
}
export async function previewAnnotation(book:string,chapter:number,row:AuditRow){
  const m=/(\d+-\d+)[^「」\d\n]*「([^」]+)」/.exec(row.位置);
  if(!m || sceneNumber(m[1])[0]!==chapter)throw new StoreError("位置没有本章的场景号和「原文」，请手动批注。");
  const file=await findSceneFile(book,m[1]),before=await readText(file);
  const opinion="按章审校："+row.问题+"\n修改方向："+row.修改方向;
  const result=chapterAnnotation(before,m[2],opinion);
  return {file,before,after:result.source,number:result.number,excerpt:m[2],opinion};
}
