import { randomUUID } from "node:crypto";
import { stringify } from "yaml";
import { readSettings } from "../model/settings.ts";
import { channelNames,type ReviewMethod } from "../model/channel-info.ts";
import { exclusive,loggedCall } from "../model/index.ts";
import { readText } from "../store/index.ts";
import { StoreError } from "../store/paths.mjs";
import { reviewPlan,mergeAudits,citations } from "../postwrite/review-method.ts";
import { parseAudit,auditKeys,type AuditRow } from "../postwrite/formats.ts";
import { dateToday } from "../postwrite/plan.ts";
import { patrolMaterials,patrolBatches,crossSegmentBlocks,categories,type Batch } from "./context.ts";
import { saveReport,type PatrolReport } from "./reports.ts";

async function prepare(book:string,first:number,last:number,method?:ReviewMethod){
  const [materials,settings]=await Promise.all([patrolMaterials(book,first,last),readSettings()]);
  const plan=await reviewPlan(settings,materials.meta,"全局巡检",materials.scenes.map(s=>s.origin),method);
  const runs=plan.models.map(model=>{
    const limit=Math.floor(model.window*settings.检索设置.预算比例/100);
    return {model,limit,...patrolBatches(materials,limit,plan.forceSegments)};
  });
  return {book,materials,runs,plan,home:settings.Codex专用目录,time:Date.now()};
}
type Session=Awaited<ReturnType<typeof prepare>>;
const runtime=globalThis as typeof globalThis & {patrolRuns?:Map<string,Session>};
const sessions=runtime.patrolRuns??=new Map<string,Session>();
export async function previewPatrol(book:string,first:number,last:number,method?:ReviewMethod){
  const p=await prepare(book,first,last,method),id=randomUUID();
  for(const [key,r] of sessions)if(Date.now()-r.time>3600000)sessions.delete(key);
  if(sessions.size>=16)sessions.delete(sessions.keys().next().value!);sessions.set(id,p);
  return {id,checks:p.materials.checks,method:p.plan.method,note:p.plan.note,runs:p.runs.map(r=>({...r.model,segmented:r.segmented,batches:r.batches,
    cross:r.segmented?crossSegmentBlocks(p.materials,["发送时附上该通道各段总评与已核实引文。"],r.limit):[]}))};
}
function validate(raw:string,batch:Batch,bodies:Map<string,string>){
  let audit;
  try{audit=parseAudit(raw);}catch{throw new StoreError("巡检问题表格式不完整，未保存报告。原答可在调用日志查看。");}
  for(const row of audit.rows){
    const refs=citations(row.位置,true);
    if(!categories.includes(row.检查项)||auditKeys.some(k=>!row[k]?.trim()) || !refs.length ||
      refs.some(r=>!batch.ids.includes(r.scene)||!bodies.get(r.scene)?.includes(r.quote)))
      throw new StoreError("巡检条目缺少有效的检查项、场景或逐字原句，未保存报告。请在调用日志核对原答。");
  }
  return audit;
}
export function runPatrol(book:string,id:string,job:string,signal?:AbortSignal){
  return exclusive(job,async stop=>{
    const p=sessions.get(id);
    if(!p||p.book!==book||Date.now()-p.time>3600000)throw new StoreError("巡检预览已过期，请重新选择范围。");
    if(p.runs.some(r=>r.model.channel==="codex") && p.home!==(await readSettings()).Codex专用目录)throw new StoreError("写作专用目录已变化，请重新预览。");
    const m=p.materials,guards=[...m.guards].map(([file,before])=>({file,before,after:before}));
    for(const g of guards)if(await readText(g.file)!==g.before)throw new StoreError("正文或巡检资料已变化，请重新预览。");
    const bodies=new Map(m.scenes.map(sc=>[sc.id,sc.body])),reviews:{source:string;rows:AuditRow[]}[]=[],summaries:string[]=[],channels:string[]=[];
    for(const run of p.runs){
      const source=channelNames[run.model.channel],notes:string[]=[],rows:AuditRow[]=[];
      channels.push(source+" · "+run.model.model+" · "+(run.segmented?"分段及跨段核对":"整段连读"));
      const inspect=async(batch:Batch)=>{
        if(stop.aborted)throw new StoreError("巡检已取消，未保存报告。");
        const r=await loggedCall({book,purpose:"全局巡检",...run.model,blocks:batch.blocks},stop);
        const a=validate(r.text,batch,bodies);
        rows.push(...a.rows);notes.push(batch.label+"\n"+a.summary+"\n"+stringify(a.rows));
        summaries.push(source+" · "+batch.label+"\n"+a.summary);
      };
      for(const batch of run.batches)await inspect(batch);
      if(run.segmented)await inspect({label:"跨段核对",ids:[...bodies.keys()],blocks:crossSegmentBlocks(m,notes,run.limit)});
      reviews.push({source,rows:rows.filter((r,i)=>rows.findIndex(o=>o.位置===r.位置&&o.问题===r.问题&&o.检查项===r.检查项)===i)});
    }
    const rows=[...m.checks,...mergeAudits(reviews,bodies).filter(r=>!m.checks.some(c=>c.位置===r.位置 && c.问题===r.问题 && c.检查项===r.检查项))];
    const report:PatrolReport={范围:m.prefix+"（第 "+m.first+"～"+m.last+" 章）",日期:dateToday(),审校方式:p.plan.method,通道:channels,说明:p.plan.note||"按所选方式完成。",
      总评:summaries.join("\n\n"),问题:rows.map((r,i)=>({...r,"#":String(i+1),处理:"待处理"}))};
    const name=await saveReport(book,m.prefix,report,guards);sessions.delete(id);
    return {name,report};
  },signal);
}
