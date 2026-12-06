"use client";
import { useState } from "react";
import { FieldProposal } from "./field-proposal";
import { taskKinds,type TaskKind,type MigrationTask } from "../lib/migrate-v3/tasks";

function Category({book,kind,items}:{book:string;kind:TaskKind;items:MigrationTask[]}){
  const pending=items.filter(t=>t.状态==="待确认"),[choice,setChoice]=useState(""),[active,setActive]=useState(false);
  const key=pending.some(t=>t.对象===choice)?choice:pending[0]?.对象;
  const done=items.filter(t=>t.状态!=="待确认");
  return <div className="stack"><h3>{kind} · 待确认 {pending.length} 项</h3>
    {key&&<><label>选择条目 <select disabled={active} value={key} onChange={e=>setChoice(e.target.value)}>
      {pending.map(t=><option key={t.对象}>{t.对象}</option>)}</select></label>
      <FieldProposal key={key} book={book} group="migration" kind={kind} item={key} label="生成草稿" onActive={setActive}/></>}
    {!!done.length&&<details><summary>已处理 {done.length} 项</summary>{done.map(t=><p key={t.对象}>{t.对象} · {t.状态}</p>)}</details>}
  </div>;
}
export function MigrationTasks({book,items}:{book:string;items:MigrationTask[]}){
  if(!items.length)return null;
  return <section className="panel stack" id="migration"><h2>迁移待确认任务</h2><p>每次处理一项。先预览发送资料，再核对草稿；只有确认保存才会改动台账。</p>
    {taskKinds.map(kind=><Category key={kind} book={book} kind={kind} items={items.filter(r=>r.类别===kind)}/>)}</section>;
}
