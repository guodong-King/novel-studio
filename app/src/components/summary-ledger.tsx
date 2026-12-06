"use client";
import { useState } from "react";
import type { SummaryKind, SummaryRow } from "../lib/summaries/catalog";
import { FieldProposal } from "./field-proposal";

const levels:SummaryKind[]=["场景摘要","章摘要","卷摘要","部快照","全书梗概"];
export function SummaryLedger({book,items}:{book:string;items:SummaryRow[]}){
  const [kind,level]=useState<SummaryKind>("章摘要"),[key,choose]=useState(""),[active,setActive]=useState(false);
  const rows=items.filter(r=>r.kind===kind),row=rows.find(r=>r.key===key)??rows[0];
  const stale=items.filter(r=>r.status==="待更新");
  return <section id="summaries" className="panel stack"><h2>分层摘要</h2>
    {stale.length?<details open><summary>待更新 · {stale.length} 条</summary><div className="actions">{stale.map(r=>
      <button disabled={active} key={r.kind+r.key} onClick={()=>{level(r.kind);choose(r.key);}}>{r.label}</button>)}</div></details>:<p>目前没有待更新的摘要。</p>}
    <div className="actions"><label>摘要层级 <select disabled={active} value={kind} onChange={e=>{level(e.target.value as SummaryKind);choose("");}}>
      {levels.map(k=><option key={k}>{k}</option>)}</select></label>
      {!!rows.length&&<label>选择条目 <select disabled={active} value={row.key} onChange={e=>choose(e.target.value)}>
        {rows.map(r=><option key={r.key} value={r.key}>{r.volume?"第 "+r.volume+" 卷 · ":""}{r.label} · {r.status}</option>)}</select></label>}</div>
    {row?<div className="stack"><h3>{row.label} · {row.status}</h3>
      {row.text&&<><div className="prose-text">{row.text}</div><details><summary>查看依据版本</summary>
        {Object.entries(row.basis).map(([scene,date])=><div key={scene}>{scene}　{date}</div>)}</details></>}
      {row.kind==="部快照"&&<p>确认后，后面各部使用这份快照，不再带入本部的场景摘要和章摘要。回收伏笔时仍保留埋设原文。</p>}
      {row.blocked?<p>{row.blocked}</p>:<FieldProposal key={kind+row.key} book={book} group="summary" kind={kind} item={row.key} onActive={setActive}
        label={row.status==="可续写"?"滚动更新梗概":row.text?"重新生成摘要":"生成草稿"}/>}</div>:<p>大纲中还没有这一层的条目。</p>}
  </section>;
}
