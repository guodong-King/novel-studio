"use client";
import { useEffect, useRef, useState } from "react";
import { payload, type Block } from "../lib/context/payload";
import { channelNames, effortNames, type ChannelId, type Effort } from "../lib/model/channel-info";
export interface Preview { id:string;blocks:Block[];model:string;window:number;channel:ChannelId;effort?:Effort;notice?:string }
export function ContextPreview({view,busy,recent,send,close,shorten,fixedMaterials,sendLabel="确认发送",closeLabel="返回写作台"}:{view:Preview;busy:boolean;recent?:number;
  send:(selected:number[])=>void;close:()=>void;shorten?:()=>void;fixedMaterials?:boolean;sendLabel?:string;closeLabel?:string}) {
  const [excluded,setExcluded]=useState<number[]>([]);
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.scrollIntoView({block:"start"});},[view.id]);
  const blocks=view.blocks.map(b=>({...b,selected:!excluded.includes(b.number)}));
  const wire=payload(blocks);
  return <section className="panel stack"><div><h2 ref={heading}>发送前预览</h2><p>{channelNames[view.channel]} · {view.model}{view.effort && " · 思考深度："+effortNames[view.effort]}</p></div>
    {view.notice && <p className="notice">{view.notice}</p>}
    {blocks.map(b=><div key={b.number} className="preview-block"><label className="check-row"><input type="checkbox" checked={b.selected} disabled={busy || fixedMaterials}
      onChange={()=>setExcluded(b.selected?[...excluded,b.number]:excluded.filter(n=>n!==b.number))}/>
      第 {b.number} 块　{b.name} · {b.chars.toLocaleString()} 字 · 约 {b.tokens.toLocaleString()} token</label>
      <small className="block-source">{b.sources.join("、") || "本次指令"}</small>
      {b.missing.length>0 && <p className="notice">变量未填：{b.missing.join("、")}</p>}
      <details><summary>查看{b.number===1?"系统指令":"全文"}</summary><pre className="source">{b.text}</pre></details></div>)}
    <details><summary>查看实际发送的完整文字</summary><h3>系统提示</h3><pre className="source">{wire.system}</pre>
      <h3>发给模型的资料</h3><pre className="source">{wire.input}</pre></details>
    <p><strong>本次约发送 {wire.chars.toLocaleString()} 字（约 {wire.tokens.toLocaleString()} token）</strong></p>
    {wire.tokens > view.window*0.7 && <div className="hint">已超过所选型号容量的 70%。{recent!==2 && blocks.some(b=>b.name==="近期正文与早期摘要") && <button disabled={busy} onClick={shorten}>近期正文缩为最近 2 章</button>}</div>}
    {(!wire.system || !wire.input) && <p className="notice">发送需要系统指令和至少一块资料。</p>}
    <div className="actions"><button disabled={busy || !!view.notice || !wire.system || !wire.input} className="primary" onClick={()=>send(blocks.filter(b=>b.selected).map(b=>b.number))}>{sendLabel}</button>
      <button disabled={busy} onClick={close}>{closeLabel}</button></div></section>;
}

