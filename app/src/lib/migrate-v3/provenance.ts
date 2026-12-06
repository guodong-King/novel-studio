import { channelNames } from "../model/channel-info.ts";
import type { CallLog } from "../model/logs.ts";
import { readSections } from "../desk/sections.ts";

export function writingOrigin(scene:{number:string;file:string;body:string},logs:{key:string;log:CallLog}[]) {
  const candidates=logs.filter(({log})=>!log.error && log.purpose==="生成正文" && log.blocks.some(b=>
    b.selected!==false && b.name.includes("本场") && b.sources.includes(scene.file)));
  if(!scene.body.trim())return {channel:"尚未定稿",basis:candidates.length?"只有未采用的候选稿，正文为空。":"只有节拍，正文为空。"};
  // 对照当前正文，而非最近一次调用；同场重写或只做局部修改不会误算为选稿。
  const paras=(s:string)=>s.trim().replaceAll("\r\n","\n").split(/\n\s*\n/).map(p=>p.trim());
  const body=new Set(paras(scene.body));
  const ranked=candidates.map(c=>{
    const draft=paras(readSections(c.log.text).body);
    const exact=draft.join("\n\n")===paras(scene.body).join("\n\n");
    const count=draft.filter(p=>p.length>=12 && body.has(p)).length;
    return {...c,exact,count};
  }).filter(c=>c.exact||c.count>=2).sort((a,b)=>Number(b.exact)-Number(a.exact)||b.count-a.count);
  const match=ranked[0], next=ranked[1];
  if(match && !(next && match.exact===next.exact && match.count===next.count)){
    const {log,key}=match,model=log.meta?.codex?.reportedModel??log.meta?.init?.model??log.model;
    return {channel:channelNames[log.channel]+" · "+model,basis:key+"（"+(match.exact?"正文一致":match.count+" 段正文逐字一致")+"）"};
  }
  if(Number(scene.number.split("-")[0])<=4 && !candidates.length)return {channel:"对话（v1 之前）",basis:"作者确认第 1～4 章在对话中写作，无对应定稿日志。"};
  return {channel:"来源待核对",basis:"无法从本场生成日志唯一确认采用稿，未猜测通道。"};
}
