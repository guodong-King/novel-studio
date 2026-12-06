"use client";
import { useEffect,useState } from "react";
import { useRouter } from "next/navigation";
import { ContextPreview, type Preview } from "./context-preview";
import { useModelTask, writing } from "./model-task";
import type { reviewMigration } from "../lib/migrate-v3/workflow";
import { countBodyWords } from "../lib/word-count";

export function FieldProposal({book,group,kind,item,label,onActive}:{book:string;group:"summary"|"migration";kind:string;item:string;label:string;onActive:(active:boolean)=>void}){
  const router=useRouter(),job=useModelTask();
  const [preview,setPreview]=useState<(Preview & {advisory?:string;lengthTarget?:string})|null>(null);
  const [draft,setDraft]=useState<Record<string,string>|null>(null),[evidence,setEvidence]=useState("");
  const [plan,setPlan]=useState<ReturnType<typeof reviewMigration>|null>(null);
  const active=job.busy || !!preview;
  useEffect(()=>{onActive(active);return ()=>onActive(false);},[active,onActive]);
  function reset(){setPreview(null);setDraft(null);setPlan(null);setEvidence("");}
  const request=(step:string,more:object={})=>writing({book,action:group+step,id:preview?.id,...more});
  return <div className="stack">
    {!preview&&<button disabled={job.busy} onClick={()=>void job.work(async()=>setPreview(await request("Preview",{kind,key:item})))}>{label}</button>}
    {preview&&!draft&&<>
      {preview.advisory&&<p className="hint">{preview.advisory}</p>}
      <ContextPreview key={preview.id} view={preview} busy={job.busy} fixedMaterials closeLabel="返回台账" close={reset} send={()=>void job.work(async()=>{
        const r=await job.generate({action:group+"Generate",book,id:preview.id});setDraft(r.draft);setEvidence(r.evidence);
      })}/></>}
    {draft&&<div className="preview-block stack"><h4>{kind} · 修改提案</h4>{evidence&&<p>草稿依据：{evidence}</p>}
      {preview?.lengthTarget&&<p>当前 {countBodyWords(Object.values(draft).join("\n"))} 字 · 目标 {preview.lengthTarget}</p>}
      {Object.entries(draft).map(([k,value])=><label key={k}>{k}{k==="别名"?"（多个称呼用顿号隔开）":""}
        <textarea value={value} disabled={job.busy} rows={value.length>300?8:3} onChange={e=>{setDraft({...draft,[k]:e.target.value});setPlan(null);}}/></label>)}
      <div className="actions">{(group==="migration"?[false,true]:[false]).map(reject=><button disabled={job.busy} key={String(reject)} onClick={()=>void job.work(async()=>{
        setPlan(null);setPlan(await request("Review",{fields:draft,reject}));
      })}>{reject?"不采纳":"查看写入差异"}</button>)}<button disabled={job.busy} onClick={reset}>暂不处理</button></div>
      {plan&&<div className="stack"><h4>确认以下改动</h4>{plan.diffs.map(f=><div key={f.file}><small>{f.file}</small>
        <div className="review-diff">{f.lines.map((l,i)=><pre className="source" key={i}>{l.add?<ins>{l.text}</ins>:<del>{l.text}</del>}</pre>)}</div></div>)}
        <button className="primary" disabled={job.busy} onClick={()=>void job.work(async()=>{
          await request("Commit",{token:plan.token});reset();router.refresh();job.setMessage("本项决定已保存。");
        })}>{group==="migration"?"确认保存本项决定":"确认写入摘要"}</button></div>}</div>}
    {job.progress}{job.message&&<p role="status" className="hint">{job.message}</p>}
  </div>;
}
