import { randomUUID } from "node:crypto";
import { loggedCall,exclusive } from "../model/index.ts";
import { summaryAllowance } from "../summaries/context.ts";
import { bookMetadata } from "../manuscript.ts";
import { readSettings,resolveModel } from "../model/settings.ts";
import { channelNames,type ChannelId } from "../model/channel-info.ts";
import { writingAccount } from "../model/codex-account.ts";
import { planningOutline,lookup } from "../outline/tree.ts";
import { StoreError } from "../store/paths.mjs";
import { type BatchEntry } from "../store/index.ts";
import { assembleRoom,type RunInput } from "./context.ts";
import { openSession,writable,persist,newSession,type NewSession,type OpenSession } from "./sessions.ts";
import { type SessionView,type Round } from "./types.ts";
import { parseResult } from "./formats.ts";
import { stageWorkshop,workshopTarget } from "../workshop/proposals.ts";
import { stringify } from "yaml";
import { stageTarget } from "./targets.ts";

export async function createRoom(book:string,input:NewSession){
  const node=lookup(await planningOutline(book),input.节点);
  if(input.类别==="结构评估"&&!["卷","部"].includes(node.kind))throw new StoreError("请为结构评估选择一卷或一部。");
  return newSession(book,input,node.title);
}
type Choice={channel?:ChannelId;model?:string;effort?:string};
type Setup={book:string;open:OpenSession;input:RunInput;context:Awaited<ReturnType<typeof assembleRoom>>;
  models:ReturnType<typeof resolveModel>[];home:string};
type Review={book:string;open:OpenSession;changes:BatchEntry[]};
function memory<T>(entries:Map<string,{at:number;value:T}>,value:T){
  const id=randomUUID();
  for(const [key,row] of entries)if(Date.now()-row.at>3600000)entries.delete(key);
  if(entries.size>=48)entries.delete(entries.keys().next().value!);
  entries.set(id,{at:Date.now(),value});
  return id;
}
const runtime=globalThis as typeof globalThis & {roomPreviews?:Map<string,{at:number;value:Setup}>;roomReviews?:Map<string,{at:number;value:Review}>};
const previews=runtime.roomPreviews??=new Map<string,{at:number;value:Setup}>();
const reviews=runtime.roomReviews??=new Map<string,{at:number;value:Review}>();
function take<T extends {book:string}>(entries:Map<string,{at:number;value:T}>,book:string,id:string){
  const row=entries.get(id);
  if(!row||row.value.book!==book||Date.now()-row.at>3600000)throw new StoreError("这次预览已失效，请重新预览。");
  entries.delete(id);return row.value;
}
export async function previewRoom(book:string,file:string,version:string,input:RunInput,choice:Choice={},second:Choice={}){
  const open=await openSession(book,file);writable(open,version);
  const [meta,settings]=await Promise.all([bookMetadata(book),readSettings()]);
  const model=resolveModel(settings,input.tool,meta,choice.channel,choice);
  const models=[model];
  if(input.dual){
    if(input.tool!=="方案生成" || !["claude","codex"].includes(model.channel))throw new StoreError("两组方案请从 Claude 或 Codex 订阅通道开始。");
    models.push(resolveModel(settings,input.tool,meta,model.channel==="claude"?"codex":"claude",second));
  }
  const context=await assembleRoom(book,open.session,input,open.path,summaryAllowance(settings.检索设置,Math.min(...models.map(m=>m.window))));
  const notice=models.some(m=>m.channel==="codex")?(await writingAccount(settings.Codex专用目录)).notice:"";
  const id=memory(previews,{book,open,input,context,models,home:settings.Codex专用目录});
  return {id,blocks:context.blocks,...model,notice,models,report:context.report};
}
export function generateRoom(book:string,id:string,job:string,signal?:AbortSignal){
  return exclusive(job,async stop=>{
    const p=take(previews,book,id);
    let open=await openSession(book,p.open.file);
    writable(open,p.open.session.版本);
    if(open.source!==p.open.source)throw new StoreError("会话已变化，请重新预览。");
    if(p.models.some(m=>m.channel==="codex")&&p.home!==(await readSettings()).Codex专用目录)throw new StoreError("写作专用目录已变化，请重新预览。");
    let view:SessionView={file:open.file,session:open.session};
    for(const model of p.models){
      const response=await loggedCall({book,purpose:p.input.tool,...model,blocks:p.context.blocks},stop);
      const round:Round={时间:new Date().toISOString(),工具:p.input.tool,通道:channelNames[model.channel],型号:response.model,深度:model.effort,原文:response.text,
        本轮方向:open.session.方向,本轮约束:open.session.约束,调用记录:response.key,
        人物:p.input.people,追问:p.input.question,追问对象:p.input.about,计算报告:p.context.report||undefined,目标:p.context.proposal};
      try{
        const parsed=parseResult(round.工具,round.原文,p.input.people,new Set(p.context.known));
        if(open.session.工坊?.步骤===2 && round.工具==="方案生成" && parsed.方案.length!==3)throw new StoreError("世界观方向需要三个方案，请重新生成或填写自己的方向。");
        round.结果=parsed;
      }
      catch(e){round.提示=e instanceof StoreError?e.message:"未读出完整方案，请查看保留的原文。";}
      if(round.工具==="结构评估")open.session.类别="结构评估";
      if(round.追问)open.session.作者记录.push("追问 "+round.追问对象+"："+round.追问);
      open.session.轮次.push(round);
      view=await persist(open);
      // 两组分别落盘。第二个通道失败也不丢第一组，且不能覆盖期间的作者操作。
      if(model!==p.models.at(-1)){open=await openSession(book,open.file);writable(open,view.session.版本);}
    }
    return view;
  },signal);
}
export async function reviewRoom(book:string,file:string,version:string,index:number,newText:string){
  const open=await openSession(book,file);writable(open,version);
  const r=open.session.轮次[index],target=r?.目标,patch=r?.结果?.替换;
  if(r?.工具!=="收敛"||!target||!patch||target.已写入||open.session.类别==="结构评估")throw new StoreError("请选择尚未写入的收敛提案。");
  if(target.选案!==JSON.stringify([open.session.选中,open.session.组合说明]))throw new StoreError("作者选择已改变，请按当前选择重新收敛。");
  const s=await planningOutline(book),notes=open.session.工坊,priorNote=notes?.结论??"";
  const changes=notes?await stageWorkshop(s,open.session,target,newText):await stageTarget(s,target,{...patch,新文:newText});
  target.已写入=true;patch.新文=newText;
  const written=notes?changes.filter(c=>c.before!==c.after).map(c=>c.file.slice(s.root.length+1)).join("、")||"本步会话结论":target.文件;
  open.session.作者记录.push("确认写入第 "+(index+1)+" 轮："+written+(target.字段?" · "+target.位置+" · "+target.字段:"")+"（见该轮的原文和最终新文）。");
  const diffs=changes.filter(f=>f.before!==f.after).map(f=>({file:f.file,before:f.before??"",after:f.after??""}));
  if(notes?.结论 && priorNote!==notes.结论)diffs.push({file:open.file+" · 会话结论",before:priorNote,after:notes.结论});
  if(!diffs.length)throw new StoreError("没有需要写入的差异。");
  return {id:memory(reviews,{book,open,changes}),diffs};
}
// 作者自拟的世界观也要经过相同的差异确认，不必先调用模型。
export async function ownDirection(book:string,file:string,version:string,text:string){
  const open=await openSession(book,file);writable(open,version);
  if(open.session.工坊?.步骤!==2||!text.trim())throw new StoreError("请在世界观步骤填写自己的方向。");
  const {proposal}=await workshopTarget(await planningOutline(book),open.session,[]);
  const replacement={原文:"",新文:stringify({采用方向:text.trim()}),设定依据:"作者自拟方向",伏笔依据:[],建议新增设定:"由作者核对"};
  open.session.轮次.push({工具:"收敛",通道:"作者自拟",型号:"未调用模型",时间:new Date().toISOString(),原文:text.trim(),目标:proposal,结果:{方案:[],说明:{},替换:replacement}});
  return persist(open);
}
export async function commitRoom(book:string,id:string){
  const review=take(reviews,book,id);
  return persist(review.open,review.changes);
}
