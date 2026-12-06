import { channels } from "../model/index.ts";
import { channelNames,reviewMethods,type ChannelId,type ReviewMethod } from "../model/channel-info.ts";
import { preferredChannel,resolveModel,type Settings } from "../model/settings.ts";
import { StoreError } from "../store/paths.mjs";
import type { AuditRow } from "./formats.ts";

export const mergeRule="同一检查项、同一场景，且两段引文在正文中的位置重叠才合并。不能唯一定位时只合并完全相同的引文；无引文的章审条目须位置和问题都相同。";
export function majorityChannel(origins:string[],fallback:ChannelId):ChannelId {
  const counts=new Map<ChannelId,number>();
  for(const value of origins){
    const id=(Object.keys(channelNames) as ChannelId[]).find(k=>value.split("·")[0].trim()===channelNames[k] || value.split("·")[0].trim()===k);
    if(id)counts.set(id,(counts.get(id)??0)+1);
  }
  return [...counts].sort((a,b)=>b[1]-a[1] || Number(b[0]===fallback)-Number(a[0]===fallback))[0]?.[0]??fallback;
}
export async function reviewPlan(settings:Settings,meta:Record<string,unknown>,purpose:"按章审校"|"全局巡检",origins:string[],method:ReviewMethod=settings.审校方式[purpose],
  override?:ChannelId,choices:{model?:string;effort?:string}={}) {
  if(!reviewMethods.includes(method))throw new StoreError("请选择审校方式。");
  const same=method==="同通道" && override?override:majorityChannel(origins,override??preferredChannel(settings,meta)),other=same==="claude"?"codex":"claude";
  const resolve=(ch:ChannelId)=>resolveModel(settings,purpose,meta,ch,choices);
  let note="",ids:ChannelId[]=method==="同通道"?[same]:method==="交叉"?[other]:[same,other];
  let unavailable:ChannelId|undefined;
  if(method!=="同通道"){
    const usable=async(ch:ChannelId)=>{
      const status=await channels[ch].status();
      return (ch==="api"?status.label==="已检测到密钥":status.loggedIn===true) && !("notice" in status && status.notice);
    };
    if(!await usable(other)){
      unavailable=other;ids=[same];note=channelNames[other]+" 未登录或不可用，已退回同通道。";
    }else if(method==="双审" && !await usable(same)){
      unavailable=same;ids=[other];note=channelNames[same]+" 未登录或不可用，仅由 "+channelNames[other]+" 审校，不标共识。";
    }
  }
  const models=ids.map(resolve);
  if(purpose==="全局巡检")models.sort((a,b)=>b.window-a.window);
  return {method,models,note,forceSegments:purpose==="全局巡检" && unavailable!==undefined && resolve(unavailable).window>models[0].window};
}
export function citations(location:string,strict=false){
  const results:{scene:string;quote:string}[]=[],pattern=/(\d+-\d+)\s*「/g;
  let end=0,match;
  const separator=(s:string)=>/^(?:[\s、，,；;／/。·→与和]|场景)*$/.test(s);
  while((match=pattern.exec(location))){
    if(strict && !separator(location.slice(end,match.index)))return [];
    const start=pattern.lastIndex;
    let depth=1;
    end=start;
    while(end<location.length && depth){
      const c=location[end++];if(c==="「")depth++;else if(c==="」")depth--;
    }
    if(depth)return [];
    const quote=location.slice(start,end-1);
    if(!quote.trim()||quote.includes("\n"))return [];
    results.push({scene:match[1],quote});pattern.lastIndex=end;
  }
  return strict && !separator(location.slice(end))?[]:results;
}
function sameIssue(a:AuditRow,b:AuditRow,bodies:Map<string,string>){
  if(a.检查项!==b.检查项)return false;
  // 两个伏笔或规则可以指向同一句话，不混淆不同编号。
  const ids=(s:string)=>[...new Set(s.match(/\b(?:F|R|E)\d+\b/g)??[])].sort().join(",");
  const x=ids(a.问题),y=ids(b.问题);
  if(x && y && x!==y)return false;
  if(a.检查项==="伏笔落实"){
    const verdict=(s:string)=>s.match(/(?:新埋|推进|回收)[：:]\s*(?:已落实|未落实|部分)/)?.[0];
    if(verdict(a.问题)!==verdict(b.问题))return false;
  }
  const left=citations(a.位置),right=citations(b.位置);
  if(!left.length||!right.length)return a.位置===b.位置 && a.问题===b.问题;
  return left.some(l=>right.some(r=>{
    if(l.scene!==r.scene)return false;
    if(l.quote===r.quote)return true;
    const body=bodies.get(l.scene)??"",i=body.indexOf(l.quote),j=body.indexOf(r.quote);
    return i>=0 && j>=0 && i===body.lastIndexOf(l.quote) && j===body.lastIndexOf(r.quote) &&
      i<j+r.quote.length && j<i+l.quote.length;
  }));
}
export function mergeAudits(reviews:{source:string;rows:AuditRow[]}[],bodies:Map<string,string>){
  const merged:{row:AuditRow;sources:Set<string>}[]=[];
  for(const {source,rows} of reviews)for(const row of rows){
    const match=merged.find(r=>!r.sources.has(source)&&sameIssue(row,r.row,bodies));
    if(match)match.sources.add(source);
    else merged.push({row,sources:new Set([source])});
  }
  return merged.map(({row,sources},i)=>({...row,"#":String(i+1),来源:sources.size>1?"共识":Array.from(sources)[0]}));
}
