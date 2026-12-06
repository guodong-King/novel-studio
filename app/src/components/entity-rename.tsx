"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { requestJson } from "./client-request";
import type { proposeRename,reviewRename } from "../lib/entities/rename";

export function EntityRename({book,name}:{book:string;name:string}){
  const router=useRouter();
  const [newName,setName]=useState(""),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const [proposal,setProposal]=useState<Awaited<ReturnType<typeof proposeRename>>|null>(null);
  const [plan,setPlan]=useState<ReturnType<typeof reviewRename>|null>(null);
  const [selected,setSelected]=useState<number[]>([]),[renameCard,setCard]=useState(false);
  const api=(action:string,data:object)=>requestJson("/api/entities",{action,book,...data});
  async function work(fn:()=>Promise<void>){
    setBusy(true);setMessage("");
    try{await fn();}catch(e){setMessage(e instanceof Error?e.message:"操作未完成。");}finally{setBusy(false);}
  }
  function reset(){setProposal(null);setPlan(null);setCard(false);setSelected([]);}
  return <details className="panel"><summary>给实体改名</summary><div className="stack">
    <form className="actions" onSubmit={e=>{e.preventDefault();void work(async()=>{reset();setProposal(await api("propose",{oldName:name,newName}));});}}>
      <label>新名称<input value={newName} required disabled={busy} onChange={e=>{setName(e.target.value);reset();}}/></label><button disabled={busy}>查找全书引用</button></form>
    {proposal&&<><p>登记名称将由「{name}」改为「{proposal.newName}」，旧名保留为别名。其他引用只处理你勾选的位置。</p>
      {proposal.card && <label className="check-row"><input type="checkbox" checked={renameCard} disabled={busy} onChange={e=>{setCard(e.target.checked);setPlan(null);}}/>同时更改人物卡文件名（{proposal.card}），并更新实体表中的路径</label>}
      {["资料引用","正文出现位置"].map((label,section)=>{
        const group=proposal.hits.map((h,i)=>({h,i})).filter(({h})=>Number(!!h.scene && h.section==="正文")===section);
        return <details key={label} open={!section}><summary>{label} · {group.length} 处</summary>
          {!!section&&<p>勾选表示“改正文”：转为写作台批注，不直接改稿。未勾选表示“不处理”。</p>}
          {group.map(({h,i})=><label className="preview-block stack" key={i}><span><input type="checkbox" checked={selected.includes(i)} disabled={busy} onChange={e=>{setSelected(e.target.checked?[...selected,i]:selected.filter(n=>n!==i));setPlan(null);}}/>{h.file} · 第 {h.line} 行</span>
            <span>{h.left}<del>{name}</del> → <ins>{proposal.newName}</ins>{h.right}</span></label>)}</details>;
      })}
      <button disabled={busy} onClick={()=>void work(async()=>{setPlan(null);setPlan(await api("review",{id:proposal.id,selected,renameCard}));})}>查看所选改动的差异</button>
      {plan&&<><h3>确认写入的文件</h3>{plan.diffs.map(f=><details key={f.file}><summary>{f.file}</summary><pre className="source">{f.diff}</pre></details>)}
        <button className="primary" disabled={busy} onClick={()=>void work(async()=>{await api("commit",{id:proposal.id,token:plan.token});reset();router.push("/books/"+book+"/entities?name="+encodeURIComponent(proposal.newName));router.refresh();})}>确认改名并写入所选项</button></>}</>}
    {message&&<p role="alert" className="notice">{message}</p>}</div></details>;
}
