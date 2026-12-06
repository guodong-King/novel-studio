"use client";
import { useState } from "react";
import { WorkshopDraft } from "./workshop-draft";
import { diffLines } from "diff";
import { previewDocument } from "../lib/preview";
import { cardKey,type Basis,type Round,type Session } from "../lib/ideation/types";

export function ReportText({text}:{text:string}){
  return <div className="preview outline-document" dangerouslySetInnerHTML={{__html:previewDocument(text).html}}/>;
}
function Evidence({data}:{data:Basis}) {
  return <p className="muted">设定依据：{data.设定依据}　伏笔：{data.伏笔依据.join("、")||"无"}　建议新增设定：{data.建议新增设定}</p>;
}
export function FileDiff({before,after}:{before:string;after:string}){
  return <pre className="source review-diff">{diffLines(before,after).map((part,i)=>part.added?<ins key={i}>{part.value}</ins>:
    part.removed?<del key={i}>{part.value}</del>:<span key={i}>{part.value}</span>)}</pre>;
}
type Props={r:Round;i:number;s:Session;checked:string[];toggle:(id:string)=>void;ask:(id:string)=>void;follow:(question:string)=>void;
  review:(i:number,text:string)=>void;locked:boolean;busy:boolean};
export function IdeationRound({r,i,s,checked,toggle,ask,follow,review,locked,busy}:Props){
  const [edit,setEdit]=useState(r.结果?.替换?.新文??"");
  const closed=s.状态==="已结束",target=r.目标,replacement=r.结果?.替换;
  return <article className="panel stack"><header><h3>第 {i+1} 轮 · {r.工具}</h3><strong>{r.通道}</strong> · {r.型号}</header>
    {r.追问&&<p>追问 {r.追问对象}：{r.追问}</p>}
    {r.提示&&<p className="notice" role="alert">{r.提示} 原文已保留。</p>}
    {r.计算报告&&<details open><summary>结构评估 · 计算部分</summary><ReportText text={r.计算报告}/></details>}
    {Object.entries(r.结果?.说明??{}).map(([k,v])=><p key={k}><strong>{k}</strong>　{v}</p>)}
    {r.结果?.方案.map((c,j)=>{
      const key=cardKey(i,j),no=s.否决.includes(key);
      return <section key={key} className="preview-block stack"><label className="check-row"><input type="checkbox" disabled={closed||no||busy}
        checked={checked.includes(key)} onChange={()=>toggle(key)}/><strong>{key} · {c.标题}</strong>{no?"（已否决）":s.选中.includes(key)?"（已选定）":""}</label>
        {Object.entries(c.内容).map(([k,v])=><div key={k}><strong>{k}</strong>　{v}</div>)}<Evidence data={c}/>
        {!closed&&<button disabled={busy} onClick={()=>ask(key)}>追问这个方案</button>}</section>;
    })}
    {r.结果?.薄弱环节?.map((w,j)=><section className="preview-block stack" key={j}><strong>{w.问题}</strong><p>{w.追问}</p><Evidence data={w}/>
      <button disabled={busy} onClick={()=>follow(w.追问)}>从这条问题开一个新会话</button></section>)}
    {target&&replacement&&<section className={(locked?"locked-proposal ":"")+"preview-block stack"}><h3>收敛提案 · {target.文件} {target.字段}</h3>
      {locked&&<p>目标已锁定，不能接受。请手动解锁后重新收敛。</p>}
      {s.工坊?<WorkshopDraft source={replacement.新文} disabled={!!(closed||locked||target.已写入||busy)} change={setEdit}/>:<><label>原文<pre className="source">{replacement.原文||"（原来为空）"}</pre></label>
      <label>新文<textarea rows={5} value={target.已写入?replacement.新文:edit} readOnly={closed||locked||target.已写入||busy} onChange={e=>setEdit(e.target.value)}/></label></>}
      <Evidence data={replacement}/>
      {target.已写入?<strong>作者已确认写入</strong>:!closed&&<button disabled={locked||busy} onClick={()=>review(i,edit)}>核对写入差异</button>}
    </section>}
    <details><summary>{r.通道==="作者自拟"?"查看自己的原稿":"查看模型原文"}</summary><pre className="source">{r.原文}</pre></details>
    {r.调用记录&&<a href={"logs?log="+encodeURIComponent(r.调用记录)}>查看本轮调用日志</a>}
    {!closed&&r.工具!=="收敛"&&<button disabled={busy} onClick={()=>ask(String(i+1))}>追问这一轮</button>}
  </article>;
}
