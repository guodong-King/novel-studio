"use client";
import { useState } from "react";
import type { HintLayer } from "../lib/writing-hints/layers";
import type { HintProposal } from "../lib/writing-hints/formats";
import { ContextPreview, type Preview } from "./context-preview";
import { ModelChoices, useModelChoices, useModelTask, writing, type ModelDefaults } from "./model-task";
import { TextDifference } from "./scene-review";

export type HintSetup={current:string;layers:HintLayer[];defaults:ModelDefaults;codexModel:string};
type Card=HintProposal & {before:string;accepted:boolean;opinion:string};

export function HintWorkbench({book,setup,onWorking,onSaved}:{book:string;setup:HintSetup;onWorking:(v:boolean)=>void;onSaved:()=>Promise<void>}) {
  const choices=useModelChoices(),job=useModelTask();
  const [selected,setSelected]=useState(()=>setup.layers.filter(l=>l.selected).map(l=>l.level));
  const [view,setView]=useState<Preview|null>(null),[batch,setBatch]=useState("");
  const [cards,setCards]=useState<Card[]>([]),[revising,setRevising]=useState("");
  function work(action:()=>Promise<void>) {
    onWorking(true);
    void job.work(action).finally(()=>onWorking(false));
  }
  function edit(level:string,change:Partial<Card>) {
    setCards(old=>old.map(c=>c.level===level?{...c,...change}:c));
  }
  async function preview(card?:Card) {
    const {channel,model,effort}=choices;
    const revise=card?{id:batch,level:card.level,hint:card.hint,opinion:card.opinion}:undefined;
    const next=await writing({action:"hintPreview",book,levels:selected,channel,model,effort,revise});
    setRevising(card?.level??"");setView(next);
  }
  async function send() {
    const id=view!.id;
    try {
      const result:{id:string;proposals:(HintProposal & {before:string})[]}=await job.generate({action:"hintSend",book,id});
      if (revising) edit(revising,{...result.proposals[0],accepted:false,opinion:""});
      else setCards(result.proposals.map(p=>({...p,accepted:false,opinion:""})));
      setBatch(result.id);
      job.setMessage(revising?revising+" 已按意见再改，其他提案未变。":"提案已生成，尚未写入。");
    } finally {setView(null);}
  }
  const accepted=cards.filter(c=>c.accepted);
  return <section className="panel stack" aria-label="起草写作暗示">
    <div><h2>起草写作暗示</h2><p>当前揭示到 {setup.current}。默认选中更高且暗示为空的层，已填写的层也可以重写。</p></div>
    {!view && <fieldset className="stack" disabled={job.busy}><legend>选择起草层级</legend>
      {setup.layers.map(l=><label className="check-row" key={l.level}><input type="checkbox" checked={selected.includes(l.level)}
        onChange={e=>setSelected(e.target.checked?[...selected,l.level]:selected.filter(v=>v!==l.level))}/>
        {l.level} · {l.status} · {l.hint.trim()?"暗示已填":"暗示为空"}</label>)}
      <ModelChoices {...choices} defaults={setup.defaults} codexModel={setup.codexModel}/>
      <button disabled={!selected.length} onClick={()=>work(()=>preview())}>预览上下文</button>
    </fieldset>}
    {view && <ContextPreview key={view.id} view={view} fixedMaterials busy={job.busy} close={()=>setView(null)}
      send={()=>work(send)} sendLabel={revising?"生成 "+revising+" 的新提案":"生成写作暗示"} closeLabel="返回提案"/>}
    {job.progress}{job.message && <p className="hint" role="status">{job.message}</p>}
    {!view && cards.length>0 && <fieldset className="stack" disabled={job.busy}><legend>逐层核对提案</legend>
      {cards.map(c=><article key={c.level} className="preview-block stack">
        <h3>{c.level} 写作暗示</h3><details open><summary>原写作暗示</summary><p className="prose-text">{c.before||"（空）"}</p></details>
        <label>拟写入的文字<textarea rows={6} value={c.hint} onChange={e=>edit(c.level,{hint:e.target.value,accepted:false})}/></label>
        <div><h4>与原文的差异</h4><TextDifference before={c.before} after={c.hint}/></div>
        <p className="prose-text">依据：{c.basis}</p>
        {c.suggestion && <aside className="hint"><strong>建议新增设定（不写入）</strong><p className="prose-text">{c.suggestion}</p></aside>}
        <label className="check-row"><input type="checkbox" checked={c.accepted} onChange={e=>edit(c.level,{accepted:e.target.checked})}/>接受这一层（未选即不接受）</label>
        <label>给 {c.level} 的修改意见<textarea rows={2} value={c.opinion} onChange={e=>edit(c.level,{opinion:e.target.value})}/></label>
        <button disabled={!c.opinion.trim()} onClick={()=>work(()=>preview(c))}>再改 {c.level}</button>
      </article>)}
      <button className="primary" disabled={!accepted.length} onClick={()=>work(async()=>{
        await writing({action:"hintCommit",book,id:batch,edits:accepted.map(({level,hint})=>({level,hint}))});
        setCards([]);await onSaved();
      })}>写入所选（{accepted.length} 层）</button>
    </fieldset>}
    <a href={"/books/"+book+"/logs"}>查看调用日志</a>
  </section>;
}
