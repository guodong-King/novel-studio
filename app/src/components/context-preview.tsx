"use client";
import { useEffect, useRef, useState } from "react";
import { payload, type Block } from "../lib/context/payload";
import { channelNames, effortNames, type ChannelId, type Effort } from "../lib/model/channel-info";
import type { Consent, Isolation } from "../lib/context/isolation";
import { SummaryWarning } from "./summary-warning";
import { allocate,overflowMessage,type Budget } from "../lib/context/budget";
export interface Preview { budget?:Budget; isolation?:Isolation; id:string;blocks:Block[];model:string;window:number;channel:ChannelId;effort?:Effort;notice?:string;reviewInfo?:string }
export function ContextPreview({view,busy,recent,send,close,shorten,fixedMaterials,book,restore,readOnly,sendDisabled,sendLabel="确认发送",closeLabel="返回写作台"}:{view:Preview;busy:boolean;recent?:number;
  book?:string; restore?:(levels:string[],whole:boolean)=>void;readOnly?:boolean; sendDisabled?:boolean; send:(selected:number[],consent?:Consent)=>void;close:()=>void;shorten?:()=>void;fixedMaterials?:boolean;sendLabel?:string;closeLabel?:string}) {
  const [excluded,setExcluded]=useState<number[]>([]);
  const [pinned,setPinned]=useState<number[]>([]);
  const [skipEmpty,setSkipEmpty]=useState(false),[allowLeaks,setAllowLeaks]=useState(false);
  const info=view.isolation;
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.scrollIntoView({block:"start"});},[view.id]);
  const all=view.budget?allocate(view.blocks,view.budget,pinned,excluded):view.blocks.map(b=>({...b,selected:!excluded.includes(b.number)}));
  const blocks=all.filter(b=>b.selected || excluded.includes(b.number));
  const dropped=all.filter(b=>!b.selected&&!excluded.includes(b.number));
  const hits=info?.hits.filter(h=>all.some(b=>b.number===h.number&&b.selected))??[];
  const wire=payload(all),over=view.budget?.effective==="检索" && wire.tokens>view.budget.limit;
  return <section className="panel stack"><div><h2 ref={heading}>发送前预览</h2><p>{channelNames[view.channel]} · {view.model}{view.effort && " · 思考深度："+effortNames[view.effort]}</p></div>
    {view.reviewInfo && <p className="hint">{view.reviewInfo}</p>}
    {view.budget && <p><strong>{view.budget.mode}{view.budget.mode==="自动"?" → "+view.budget.effective:""}</strong> · 预算 {view.budget.limit.toLocaleString()} token · 实际约 {wire.tokens.toLocaleString()} token（{wire.chars.toLocaleString()} 字） · 全量 {view.budget.fullChars.toLocaleString()} 字（约 {view.budget.fullTokens.toLocaleString()} token）</p>}
    {over && <p className="notice" role="alert">{overflowMessage}</p>}
    {!!dropped.length && <details><summary>因预算落选（{dropped.length} 块）</summary>{dropped.map(b=><p key={b.number}>{b.name} · {b.reason} · {b.omission} · {b.chars} 字 <button disabled={busy} onClick={()=>setPinned([...pinned,b.number])}>加回</button></p>)}</details>}
    {view.notice && <p className="notice">{view.notice}</p>}
    {blocks.map(b=><div key={b.number} className="preview-block"><label className="check-row"><input type="checkbox" checked={b.selected} disabled={busy || fixedMaterials || b.required}
      onChange={()=>setExcluded(b.selected?[...excluded,b.number]:excluded.filter(n=>n!==b.number))}/>
      第 {b.number} 块　{b.name} · {b.chars.toLocaleString()} 字 · 约 {b.tokens.toLocaleString()} token</label>
      {b.reason && <small className="block-source">入选理由：{b.reason}</small>}
      {!!info?.hidden.length && b.number===info.settingsBlock && <div className="hint"><strong>已按真相隔离替换为写作暗示</strong><p>当前揭示到 {info.current}。只对这一次发送生效。</p>
        {info.hidden.map(level=><label key={level} className="check-row"><input type="checkbox" disabled={busy || !restore} checked={info.restored.includes(level)} onChange={e=>restore?.(e.target.checked?[...info.restored,level]:info.restored.filter(l=>l!==level),false)}/>{level} 恢复全文</label>)}</div>}
      {info && b.number===info.outlineBlock && <div className="hint">{info.whole?"核心谜团已手动恢复全文":"已按真相隔离替换为写作暗示（核心谜团整节省略）"}
        <label className="check-row"><input type="checkbox" disabled={busy || !restore} checked={info.whole} onChange={e=>restore?.(e.target.checked?info.hidden:[],e.target.checked)}/>恢复核心谜团和各层全文</label></div>}
      {b.summaryNotes?.map(line=><p className="block-source" key={line}>{line}</p>)}
      <SummaryWarning block={b}/>
      <small className="block-source">{b.sources.join("、") || "本次指令"}</small>
      {b.missing.length>0 && <p className="notice">变量未填：{b.missing.join("、")}</p>}
      <details><summary>查看{b.number===1?"系统指令":"全文"}</summary><pre className="source">{b.text}</pre></details></div>)}
    <details><summary>查看实际发送的完整文字</summary><h3>系统提示</h3><pre className="source">{wire.system}</pre>
      <h3>发给模型的资料</h3><pre className="source">{wire.input}</pre></details>
    <p><strong>本次约发送 {wire.chars.toLocaleString()} 字（约 {wire.tokens.toLocaleString()} token）</strong></p>
    {wire.tokens > view.window*0.7 && <div className="hint">已超过所选型号容量的 70%。{recent!==2 && blocks.some(b=>b.name==="近期正文与早期摘要") && <button disabled={busy} onClick={shorten}>近期正文缩为最近 2 章</button>}</div>}
    {!!info?.empty.length && <div className="notice" role="alert"><p>{info.empty.join("、")} 的写作暗示为空。请先<a href={"/books/"+book+"/document?file="+encodeURIComponent("设定/谜团揭示.yaml")+"#hints"}>去谜团揭示表起草写作暗示</a>。</p>
      <label className="check-row"><input type="checkbox" disabled={busy} checked={skipEmpty} onChange={e=>setSkipEmpty(e.target.checked)}/>本次仍然生成（这些层不给任何内容）</label></div>}
    {!!hits.length && <div className="leak-warning" role="alert"><strong>可能泄底，请核对发送来源</strong><ul>{hits.map((h,i)=><li key={i}>{h.level} · {h.source} ·「{h.phrase}」</li>)}</ul>
      <label className="check-row"><input type="checkbox" disabled={busy} checked={allowLeaks} onChange={e=>setAllowLeaks(e.target.checked)}/>已核对出处，仍然生成</label></div>}
    {(!wire.system || !wire.input) && <p className="notice">发送需要系统指令和至少一块资料。</p>}
    <div className="actions"><button disabled={sendDisabled || readOnly || over || busy || (!!info?.empty.length && !skipEmpty) || (!!hits.length && !allowLeaks) || !!view.notice || !wire.system || !wire.input} className="primary" onClick={()=>send(blocks.filter(b=>b.selected).map(b=>b.number),{skipEmpty,allowLeaks})}>{readOnly?"仅预览，不发送":sendLabel}</button>
      <button disabled={busy} onClick={close}>{closeLabel}</button></div></section>;
}

