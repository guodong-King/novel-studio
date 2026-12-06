"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ContextPreview,type Preview } from "./context-preview";
import { useModelTask,writing } from "./model-task";
import { taskKinds,type TaskKind,type MigrationTask } from "../lib/migrate-v3/tasks";
import type { reviewMigration } from "../lib/migrate-v3/workflow";

function Category({book,kind,items}:{book:string;kind:TaskKind;items:MigrationTask[]}){
  const router=useRouter(),job=useModelTask(),pending=items.filter(t=>t.状态==="待确认");
  const [choice,setChoice]=useState(""),[preview,setPreview]=useState<Preview|null>(null);
  const [draft,setDraft]=useState<Record<string,string>|null>(null),[evidence,setEvidence]=useState("");
  const [plan,setPlan]=useState<ReturnType<typeof reviewMigration>|null>(null);
  const key=pending.some(t=>t.对象===choice)?choice:pending[0]?.对象;
  function reset(){setPreview(null);setDraft(null);setPlan(null);}
  const request=(action:string,more:object={})=>writing({book,action,id:preview?.id,...more});
  const done=items.filter(t=>t.状态!=="待确认");
  return <div className="stack"><h3>{kind} · 待确认 {pending.length} 项</h3>
    {!!pending.length && <div className="actions"><label>选择条目 <select disabled={!!preview||job.busy} value={key} onChange={e=>setChoice(e.target.value)}>
      {pending.map(t=><option key={t.对象}>{t.对象}</option>)}</select></label>
      {!preview&&<button disabled={job.busy} onClick={()=>void job.work(async()=>setPreview(await request("migrationPreview",{kind,key})))}>生成草稿</button>}</div>}
    {preview&&!draft&&<ContextPreview key={preview.id} view={preview} busy={job.busy} fixedMaterials closeLabel="返回任务" close={reset} send={()=>void job.work(async()=>{
      const r=await job.generate({action:"migrationGenerate",book,id:preview.id});setDraft(r.draft);setEvidence(r.evidence);
    })}/>}
    {draft&&<div className="preview-block stack"><h4>{key} · 修改提案</h4>{evidence&&<p>草稿依据：{evidence}</p>}
      {Object.entries(draft).map(([k,value])=><label key={k}>{k}{k==="别名"?"（多个称呼用顿号隔开）":""}
        <textarea value={value} disabled={job.busy} rows={3} onChange={e=>{setDraft({...draft,[k]:e.target.value});setPlan(null);}}/></label>)}
      <div className="actions">{[false,true].map(reject=><button disabled={job.busy} key={String(reject)} onClick={()=>void job.work(async()=>{
        setPlan(null);setPlan(await request("migrationReview",{fields:draft,reject}));
      })}>{reject?"不采纳":"查看写入差异"}</button>)}<button disabled={job.busy} onClick={reset}>暂不处理</button></div>
      {plan&&<div className="stack"><h4>确认以下改动</h4>{plan.diffs.map(f=><div key={f.file}><small>{f.file}</small>
        <div className="review-diff">{f.lines.map((l,i)=><pre className="source" key={i}>{l.add?<ins>{l.text}</ins>:<del>{l.text}</del>}</pre>)}</div></div>)}
        <button className="primary" disabled={job.busy} onClick={()=>void job.work(async()=>{
          await request("migrationCommit",{token:plan.token});reset();router.refresh();job.setMessage("本项决定已保存。");
        })}>确认保存本项决定</button></div>}</div>}
    {job.progress}{job.message&&<p role="status" className="hint">{job.message}</p>}
    {!!done.length&&<details><summary>已处理 {done.length} 项</summary>{done.map(t=><p key={t.对象}>{t.对象} · {t.状态}</p>)}</details>}
  </div>;
}
export function MigrationTasks({book,items}:{book:string;items:MigrationTask[]}){
  if(!items.length)return null;
  return <section className="panel stack" id="migration"><h2>迁移待确认任务</h2><p>每次处理一项。先预览发送资料，再核对草稿；只有确认保存才会改动台账。</p>
    {taskKinds.map(kind=><Category key={kind} book={book} kind={kind} items={items.filter(r=>r.类别===kind)}/>)}</section>;
}
