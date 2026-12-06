import { randomInt,randomUUID } from "node:crypto";
import { checkedPreview,prepare,type Choices } from "./preview.ts";
import type { Consent } from "../context/isolation.ts";
import { exclusive,loggedCall } from "../model/index.ts";
import { saveLog,type CallLog } from "../model/logs.ts";
import { readData,writeData,removeData } from "../store/managed.ts";
import { bookRoot } from "../store/library.ts";
import { StoreError,hasCode } from "../store/paths.mjs";
import { sceneNumber,splitCandidate } from "./format.ts";
import { findScene,addDraft,chooseDraft } from "./index.ts";
import { appendRecord,checkBallot,type Ballot,type Side,type BlindRecord } from "./blind-records.ts";
import type { ChannelId } from "../model/channel-info.ts";
import { payload } from "../context/payload.ts";
import { overflowMessage } from "../context/budget.ts";

type Pick={id:string;selected:number[];consent?:Consent};
type Trial={id:string;source:string;order:["全量"|"检索","全量"|"检索"];logs:string[];volume:number;drafts?:string[];ballot?:Ballot};
function dir(book:string,scene:string){bookRoot(book);sceneNumber(scene);return "drafts/"+book+"/"+scene;}
async function pending(book:string,scene:string):Promise<Trial|null>{
  try{return JSON.parse(await readData(dir(book,scene)+"/盲评.json"));}catch(e){if(hasCode(e,"ENOENT"))return null;throw e;}
}
const persist=(book:string,scene:string,t:Trial)=>writeData(dir(book,scene)+"/盲评.json",JSON.stringify(t));
async function results(t:Trial):Promise<CallLog[]>{return Promise.all(t.logs.map(async file=>JSON.parse(await readData(file))));}
export function blindOrder(coin=()=>randomInt(2)):Trial["order"]{return coin()?["检索","全量"]:["全量","检索"];}
async function publicView(t:Trial){
  const logs=await results(t);
  const texts=t.order.map(mode=>splitCandidate(logs.find(l=>l.budget?.effective===mode)!.text).body);
  return {id:t.id,甲:texts[0],乙:texts[1]};
}
export async function pendingBlind(book:string,scene:string){const t=await pending(book,scene);return t?publicView(t):null;}
export async function prepareBlind(book:string,scene:string,channel?:ChannelId,choices:Choices={}){
  const active=await pendingBlind(book,scene);if(active)return {active};
  const chapter=sceneNumber(scene)[0];
  const pair=[];
  for(const mode of ["全量","检索"] as const)pair.push(await prepare(book,{purpose:"生成正文",chapter,sceneId:scene,mode},channel,choices));
  return {pair};
}
export function generateBlind(book:string,scene:string,picks:Pick[],jobId:string,signal?:AbortSignal){
  return exclusive(jobId,async stop=>{
    if(!Array.isArray(picks)||picks.length!==2 || picks.some(p=>!Array.isArray(p?.selected)))throw new StoreError("请先核对两版资料。");
    const existing=await pending(book,scene);if(existing)return publicView(existing);
    const pair=await Promise.all(picks.map(p=>checkedPreview(book,p.id,p.selected,p.consent,true)));
    const [a,b]=pair.map(v=>v.p);
    if(a.req.purpose!=="生成正文"||b.req.purpose!==a.req.purpose||a.req.sceneId!==scene||b.req.sceneId!==scene||
      a.budget.mode!=="全量"||b.budget.mode!=="检索"||a.model!==b.model||a.effort!==b.effort||a.channel!==b.channel||!a.targetSource||a.targetSource!==b.targetSource)
      throw new StoreError("两版必须使用同一场节拍和型号，请重新对比。");
    for(const {p,job} of pair){
      const wire=payload(job.blocks);
      if(!wire.system||!wire.input)throw new StoreError("两版都需要保留系统指令和至少一块资料。");
      if(p.budget.effective==="检索" && wire.tokens>p.budget.limit)throw new StoreError(overflowMessage);
    }
    const id=randomUUID(),logs:string[]=[];
    try{
      for(const {job} of pair){
        if(stop.aborted)throw new StoreError("对比生成已取消。");
        // 第二次发送前也重查真相和节拍；两次调用都成功才开放盲评。
        const pick=picks[logs.length];await checkedPreview(book,pick.id,pick.selected,pick.consent,true);
        const withheld=dir(book,scene)+"/"+id+"-"+logs.length+".json";
        await loggedCall({...job,blindId:id,withheld},stop);logs.push(withheld);
      }
      const file=(await findScene(book,scene)).file;
      const t:Trial={id,source:a.targetSource,volume:Number(file.match(/\/第(\d+)卷\//)?.[1]),order:blindOrder(),logs};
      await persist(book,scene,t);return publicView(t);
    }catch(e){
      for(const file of logs){await saveLog(JSON.parse(await readData(file)));await removeData(file);}
      throw e;
    }
  },signal);
}
export function submitBlind(book:string,scene:string,id:string,ballot:Ballot){
  return exclusive(id,async()=>{
    checkBallot(ballot);
    const t=await pending(book,scene);
    if(!t||t.id!==id)throw new StoreError("这次盲评已提交或不存在，请刷新。");
    const current=await findScene(book,scene),retest=current.doc.get("状态")==="已通过";
    const changed=t.source!==current.source;
    const {甲,乙,总体,采用}=ballot;
    const votes=t.ballot??{甲,乙,总体,采用}; // 发布失败后的重试沿用第一次提交的决定。
    t.ballot=votes;await persist(book,scene,t);
    const [full,retrieved]=await results(t),side:Side=t.order[0]==="检索"?"甲":"乙";
    const record:BlindRecord={编号:id,日期:new Date().toISOString(),作品:book,场景:scene,卷:t.volume,检索版:side,上下文字数:{全量:full.usage.发送字数,检索:retrieved.usage.发送字数},...votes};
    if(votes.总体!=="差不多"&&!votes.总体.startsWith(side))record.落选清单=(retrieved.excluded??[]).map(b=>b.name+" · "+b.reason+" · "+b.omission+"（"+b.sources.join("、")+"）");
    await appendRecord(record);
    for(const log of [full,retrieved])await saveLog(log);
    if(!retest&&!changed){
      t.drafts??=[];
      for(const log of [full,retrieved].slice(t.drafts.length)){
        t.drafts.push(await addDraft(book,scene,log.text,{channel:log.channel,model:log.meta.codex?.reportedModel??log.meta.init?.model??log.model,effort:log.effort}));
        await persist(book,scene,t);
      }
      await chooseDraft(book,scene,t.drafts[votes.采用===side?1:0],t.source);
    }
    await removeData(dir(book,scene)+"/盲评.json");
    for(const file of t.logs)await removeData(file);
    return {retrieved:side,retest,changed};
  });
}
