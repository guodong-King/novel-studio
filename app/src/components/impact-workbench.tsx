"use client";
import { useState } from "react";
import { categories,treatments,type ImpactItem,type Decision,type LedgerTarget } from "../lib/impact/types";
import { ContextPreview,type Preview } from "./context-preview";
import { ModelChoices,useModelChoices,type ModelDefaults,writing,useModelTask } from "./model-task";
import { documentHref } from "./library-tree";

type Choice=Partial<Decision>;
export function ImpactWorkbench({book,file,before,after,selection,onActive,onSaved,reason,setReason}:{
  book:string;file:string;before:string;after:string;selection:string;onActive:(v:boolean)=>void;onSaved:()=>Promise<void>;reason:string;setReason:(s:string)=>void;
}){
  const model=useModelChoices();
  const job=useModelTask(),base="/books/"+book;
  const [subject,setSubject]=useState<{description:string;selection?:string;defaults:ModelDefaults;codexModel:string}>();
  const [terms,setTerms]=useState(""),[view,setView]=useState<(Preview&{hitCount:number})>();
  const [items,setItems]=useState<ImpactItem[]>(),[choices,setChoices]=useState<Choice[]>([]),[targets,setTargets]=useState<LedgerTarget[]>([]);
  const [saved,setSaved]=useState<{editTargets:LedgerTarget[];sceneIds:string[]}>();
  function clear(){setSubject(undefined);setView(undefined);setItems(undefined);onActive(false);}
  function start(selected?:string){void job.work(async()=>{
    const r=await writing({book,file,before,after,selection:selected,action:"impactStart"});
    setSubject({description:r.description,selection:selected,defaults:r.defaults,codexModel:r.codexModel});setTerms(r.terms.join("、"));setView(undefined);setItems(undefined);setSaved(undefined);onActive(true);
  });}
  function choose(i:number,patch:Choice){setChoices(prev=>prev.map((c,j)=>j===i?{...c,...patch}:c));}
  return <section className="panel stack"><h2>设定影响分析</h2>
    {!subject && <div className="actions"><button disabled={job.busy||before===after} onClick={()=>start()}>分析影响</button>
      <button disabled={job.busy||!selection.trim()} onClick={()=>start(selection)}>分析这段的影响</button><small>修改后可分析差异，也可在下方原文中选一段分析。</small></div>}
    {subject && <><h3>{subject.selection?"这段设定":"本次修改（－原文，＋新文）"}</h3><pre className="line-diff">{subject.description}</pre>
      {!items && !view && <ModelChoices {...model} defaults={subject.defaults} codexModel={subject.codexModel}/>}
      {!items && <><label>搜索关键词（可增删，用顿号或换行分隔）<textarea value={terms} disabled={job.busy} onChange={e=>{setTerms(e.target.value);setView(undefined);}}/></label>
        <button disabled={job.busy} onClick={()=>void job.work(async()=>{setView(await writing({book,file,before,after,selection:subject.selection,action:"impactPreview",channel:model.channel,model:model.model,effort:model.effort,terms:terms.split(/[、，,\n]/)}));})}>{view?"重新搜索":"搜索全书并预览"}</button></>}
      {view && !items && <><p>搜索命中 {view.hitCount} 处，可在预览中展开查看前后文。</p><ContextPreview key={view.id} view={view} busy={job.busy} fixedMaterials closeLabel="返回调整关键词" sendLabel="发送并分析影响" close={()=>setView(undefined)} send={()=>void job.work(async()=>{
        const r=await job.generate({action:"impactSend",book,id:view.id});setItems(r.items);setTargets(r.targets);
        setChoices(r.items.map((item:ImpactItem)=>({scene:item.category==="正文场景"?item.ref:"",quote:item.quote,ledger:item.category==="事实条目"?"事实/"+item.ref:item.category==="伏笔"?"伏笔/"+item.ref:""})));
      })}/></>}
      {items && <>{categories.map(cat=><section key={cat}><h3>{cat}</h3>{!items.some(item=>item.category===cat) && <p>未列出影响。</p>}
        {items.map((item,i)=>item.category===cat && <div className="preview-block stack" key={i}><strong>{item.ref} · {item.impact}</strong>{item.quote && <blockquote>{item.quote}</blockquote>}
          <label>处理方式<select disabled={job.busy} value={choices[i].action??""} onChange={e=>choose(i,{action:e.target.value as Decision["action"]})}><option value="">请选择</option>{treatments.map(t=><option key={t}>{t}</option>)}</select></label>
          {choices[i].action==="改正文" && <><label>批注场景号<input value={choices[i].scene??""} onChange={e=>choose(i,{scene:e.target.value})}/></label><label>用于定位的正文原句<textarea value={choices[i].quote??""} onChange={e=>choose(i,{quote:e.target.value})}/></label></>}
          {choices[i].action==="改台账" && <label>要编辑的条目<select value={choices[i].ledger??""} onChange={e=>choose(i,{ledger:e.target.value})}><option value="">请选择</option>{targets.map(t=><option key={t.table+t.index} value={t.table+"/"+t.ref}>{t.table} · {t.ref} · {t.label}</option>)}</select>保存后打开所选条目编辑，不自动替换。</label>}</div>)}</section>)}
        <label>本次原因（必填）<textarea value={reason} onChange={e=>setReason(e.target.value)}/></label>
        <button className="primary" disabled={job.busy||!reason.trim()||choices.some(c=>!c.action)} onClick={()=>void job.work(async()=>{
          const result=await writing({book,id:view!.id,action:"impactCommit",reason,choices});setSaved(result);clear();await onSaved();
        })}>{after===before?"记录分析和处理决定":"保存设定、批注和处理决定"}</button></>}
      <button disabled={job.busy} onClick={()=>{clear();job.setMessage("");}}>取消分析，返回编辑</button></>}
    {saved && <div className="hint"><p>已写入设定变更记录。</p>{saved.editTargets.map((t,i)=><p key={i}><a href={documentHref(base,"记忆/"+t.table+".yaml")+"&entry="+t.index}>打开 {t.ref} 的原文编辑</a></p>)}
      {saved.sceneIds.map(id=><p key={id}><a href={base+"/desk?chapter="+id.split("-")[0]+"&scene="+id}>到场景 {id} 处理批注</a></p>)}</div>}
    {job.progress}{job.message && <p role="alert" className="notice">{job.message}</p>}
  </section>;
}
