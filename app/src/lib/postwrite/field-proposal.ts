import { randomUUID } from "node:crypto";
import type { Block } from "../context/payload.ts";
import { exclusive, loggedCall } from "../model/index.ts";
import { readSettings, resolveModel } from "../model/settings.ts";
import { writingAccount } from "../model/codex-account.ts";
import { writeBatch, type BatchEntry } from "../store/index.ts";
import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { differences } from "./plan.ts";

type Fields=Record<string,string>;
type Input={advisory?:string;book:string;purpose:string;meta:Record<string,unknown>;blocks:Block[];fields:readonly string[];
  changes:(fields:Fields,reject:boolean)=>BatchEntry[];verify?:()=>Promise<void>};
type Session={input:Input;time:number;model:ReturnType<typeof resolveModel>;home:string;generated:boolean;plan?:{token:string;files:BatchEntry[]}};
const state=globalThis as typeof globalThis & {fieldProposals?:Record<string,Map<string,Session>>};
// 迁移补录和分层摘要共用同一条确认链；作者改过任何字段都要重新核对差异。
export function fieldProposals(group:string){
  const registry=state.fieldProposals??={};
  const sessions=registry[group]??=new Map<string,Session>();
  function session(book:string,id:string){
    const p=sessions.get(id);
    if(!p || p.input.book!==book || Date.now()-p.time>3600000)throw new StoreError("提案已过期，请重新预览。");
    return p;
  }
  async function preview(input:Input){
    const settings=await readSettings(),model=resolveModel(settings,input.purpose,input.meta);
    const notice=model.channel==="codex"?(await writingAccount(settings.Codex专用目录)).notice:"";
    for(const [id,s] of sessions)if(Date.now()-s.time>3600000)sessions.delete(id);
    if(sessions.size>=32)sessions.delete(sessions.keys().next().value!);
    const id=randomUUID();sessions.set(id,{input,time:Date.now(),model,home:settings.Codex专用目录,generated:false});
    return {id,blocks:input.blocks,...model,notice};
  }
  function generate(book:string,id:string,job:string,signal?:AbortSignal,skipPatrol=false){
    return exclusive(job,async stop=>{
      const p=session(book,id);
      if(p.generated)throw new StoreError("这份草稿已生成，请查看提案。");
      if(p.model.channel==="codex" && p.home!==(await readSettings()).Codex专用目录)throw new StoreError("写作专用目录已更改，请重新预览。");
      if(p.input.advisory && !skipPatrol)throw new StoreError("请先跑全局巡检，或明确确认跳过本次巡检。");
      const {purpose,blocks,fields}=p.input;
      const {text}=await loggedCall({book,purpose,...p.model,blocks,isolationNotes:p.input.advisory?["作者确认：无覆盖报告，跳过本次巡检后生成"+purpose+"。"]:undefined},stop);
      const parsed=checkedYaml(text.trim().replace(/^`{3}(?:ya?ml)?\s*\n([\s\S]*?)\n`{3}$/i,"$1")).toJS();
      const draft:Fields={};
      for(const k of fields){
        const v=parsed?.[k];
        if(!parsed || !(k in Object(parsed)) || (v!=null && typeof v!=="string" && !(k==="别名"&&Array.isArray(v)&&v.every(s=>typeof s==="string"))))
          throw new StoreError("模型没有按要求给出「"+k+"」，可在调用日志查看原答后重试。");
        draft[k]=Array.isArray(v)?v.join("、"):v??"";
      }
      p.generated=true;
      return {draft,evidence:typeof parsed.依据==="string"?parsed.依据:""};
    },signal);
  }
  function review(book:string,id:string,fields:Fields,reject=false){
    const p=session(book,id);p.plan=undefined;
    if(!p.generated)throw new StoreError("请先生成草稿。");
    const files=p.input.changes(fields,reject),token=randomUUID();p.plan={token,files};
    return {token,diffs:differences(files.filter(f=>f.before!==f.after).map(f=>({file:f.file,before:f.before??"",after:f.after??""})))};
  }
  async function commit(book:string,id:string,token:string){
    const p=session(book,id);
    if(!p.plan||p.plan.token!==token)throw new StoreError("请重新查看差异后确认。");
    await writeBatch(p.plan.files,p.input.verify);sessions.delete(id);
  }
  return {preview,generate,review,commit};
}
