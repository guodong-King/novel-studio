import { readFile } from "node:fs/promises";
import { stringify,parse } from "yaml";
import { saveVersionedFile,fileModifiedAt } from "../store/index.ts";
import { checkedPath,getPaths,hasCode,StoreError } from "../store/paths.mjs";
import { planningOutline } from "../outline/tree.ts";
import { summaryUnits } from "../summaries/catalog.ts";
import { saveSettings,readSettings,type Settings } from "../model/settings.ts";
import { edit } from "./index.ts";

export const dimensions=["风格","连贯","设定准确","人物声音"] as const;
export type Scores=Record<typeof dimensions[number],number>;
export type Side="甲"|"乙";
export type Ballot={甲:Scores;乙:Scores;总体:"甲更好"|"乙更好"|"差不多";采用:Side};
export type BlindRecord=Ballot & {编号:string;日期:string;作品:string;场景:string;卷:number;检索版:Side;上下文字数:Record<"全量"|"检索",number>;落选清单?:string[]};
export function checkBallot(b:Ballot){
  if(!b || !["甲更好","乙更好","差不多"].includes(b.总体)||!["甲","乙"].includes(b.采用)||
    b.总体!=="差不多"&&!b.总体.startsWith(b.采用) || ![b.甲,b.乙].every(s=>dimensions.every(k=>Number.isInteger(s?.[k])&&s[k]>=1&&s[k]<=5)))
    throw new StoreError("请为甲乙的四项各评 1～5 分，选择总体评价和采用稿。");
}
async function recordFile(){return checkedPath(getPaths().root,"docs/盲评记录.md");}
async function source(){
  try{return await readFile(await recordFile(),"utf8");}catch(e){if(hasCode(e,"ENOENT"))return "";throw e;}
}
function parseRecords(text:string):BlindRecord[]{return [...text.matchAll(/^`{3}yaml\s*\r?\n([\s\S]*?)^`{3}[ \t]*\r?$/gm)].map(m=>parse(m[1]));}
export async function blindRecords(){return parseRecords(await source());}
export function appendRecord(record:BlindRecord){
  return edit(async()=>{
    const before=await source();if(parseRecords(before).some(r=>r.编号===record.编号))return;
    const history=await checkedPath(getPaths().data,"docs-history/盲评记录.md");
    await saveVersionedFile(await recordFile(),history,(before.trimEnd()||"# 上下文盲评记录")+"\n\n## "+record.日期.slice(0,10)+" · "+record.作品+" · 场景 "+record.场景+"\n\n```yaml\n"+stringify(record,{lineWidth:0})+"```\n",before?{content:before}:undefined);
  });
}
export function progress(records:BlindRecord[],book:string){
  const recent:BlindRecord[]=[],seen=new Set<string>();
  for(const r of [...records].reverse()){
    if(r.作品!==book || seen.has(r.场景))continue;
    recent.push(r);seen.add(r.场景);if(recent.length===5)break;
  }
  const notWorse=recent.filter(r=>r.总体==="差不多"||r.总体.startsWith(r.检索版)).length;
  const accuracyLoss=recent.filter(r=>r[r.检索版].设定准确<=r[r.检索版==="甲"?"乙":"甲"].设定准确-2).length;
  return {count:recent.length,notWorse,accuracyLoss,ready:recent.length===5 && notWorse>=4 && accuracyLoss===0};
}
export async function blindProgress(book:string){
  const [records,settings]=await Promise.all([blindRecords(),readSettings()]);
  const retests:{volume:number;remaining:number}[]=[];
  if(settings.检索设置.模式==="检索"){
    const s=await planningOutline(book);
    for(const u of summaryUnits(s).filter(u=>u.kind==="卷摘要"&&!u.blocked)){
      const end=Math.max(...await Promise.all(u.scenes.map(n=>fileModifiedAt(s.root+"/"+n.file))));
      if(end<(Date.parse(settings.盲评切换日期??"")||0))continue;
      const after=end;
      const tested=new Set(records.filter(r=>r.作品===book&&r.卷===u.node.volume&&Date.parse(r.日期)>=after).map(r=>r.场景));
      if(tested.size<2)retests.push({volume:u.node.volume,remaining:2-tested.size});
    }
  }
  return {...progress(records,book),mode:settings.检索设置.模式,retests};
}
export async function saveGlobalSettings(next:Settings){
  const current=await readSettings();
  if(next.检索设置?.模式==="检索" && current.检索设置.模式!=="检索"){
    const records=await blindRecords();
    if(!records.some(r=>progress(records,r.作品).ready))throw new StoreError("请先完成连续五场盲评并达到切换标准。试写可在写作台临时选检索。");
    next={...next,盲评切换日期:new Date().toISOString()};
  }
  await saveSettings(next);
}
export async function switchDefault(book:string){
  if(!progress(await blindRecords(),book).ready)throw new StoreError("最近五场盲评尚未达标，未更改默认模式。");
  const s=await readSettings();await saveSettings({...s,盲评切换日期:new Date().toISOString(),检索设置:{...s.检索设置,模式:"检索"}});
}
