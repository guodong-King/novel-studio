"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { writing,useModelTask } from "./model-task";
import { steps,type ProgressRow,type ChecklistItem,type Rating } from "../lib/workshop/steps";
import type { SessionView } from "../lib/ideation/types";

async function openStep(book:string,step:number,op:string){
  const {file}=await writing({book,action:"workshopStep",step,op});
  if(["进入","重做","回访"].includes(op))location.assign("/books/"+book+"/ideation?session="+encodeURIComponent(file));
}
export function WorkshopProgress({book,title,rows}:{book:string;title:string;rows:ProgressRow[]}){
  const job=useModelTask(),router=useRouter();
  const go=(n:number,op:string)=>void job.work(async()=>{await openStep(book,n,op);if(op==="跳过")router.refresh();});
  return <main className="document-page stack"><a href={"/books/"+book}>← 作品首页</a>
    <header><h1>设定工坊向导</h1><p>《{title}》 · 已完成 {rows.filter(r=>r.状态==="已完成").length} / 9 步</p></header>
    <p>每一步都有独立的构思会话。可以跳过，也可以重新讨论；重做不会删除已写入的内容。</p>
    {job.message&&<p role="alert" className="notice">{job.message}</p>}
    {rows.map(r=><section className="panel" key={r.步骤}><div className="outline-heading"><h2>第 {r.步骤} 步 · {r.名称}</h2><span className="status">{r.状态}</span></div>
      <p>{steps[r.步骤-1].output}</p><div className="actions">
      <button disabled={job.busy} onClick={()=>go(r.步骤,"进入")}>{r.状态==="已完成"?"查看会话":r.状态==="进行中"?"继续这一步":"进入这一步"}</button>
      {r.状态==="进行中"||r.状态==="已完成"?<button disabled={job.busy} onClick={()=>go(r.步骤,"重做")}>另开会话重做</button>:null}
      {["未开始","进行中"].includes(r.状态)&&<button disabled={job.busy} onClick={()=>go(r.步骤,"跳过")}>跳过</button>}</div></section>)}</main>;
}
function RatingRow({row,initial,disabled,save,go}:{row:ChecklistItem;initial?:Rating;disabled:boolean;save:(r:Rating)=>Promise<void>;go:()=>Promise<void>}){
  const old=initial??{判断:"待评",依据:""};
  const [value,setValue]=useState<Rating>(old);
  const dirty=value.依据!==old.依据||value.判断!==old.判断;
  return <fieldset className="stack" disabled={disabled}><legend>{row.name}</legend>
    <p>{row.question}</p><div>达标表现：{row.pass}<br/>常见不足：{row.miss}</div>
    <label>自评<select value={value.判断} onChange={e=>setValue({...value,判断:e.target.value as Rating["判断"]})}>{["待评","达标","不达标"].map(x=><option key={x}>{x}</option>)}</select></label>
    <label>依据或待改之处<input value={value.依据} onChange={e=>setValue({...value,依据:e.target.value})}/></label>
    <div className="actions"><button disabled={!dirty} onClick={()=>void save(value)}>保存这项自评</button>
      {value.判断==="不达标"&&<button disabled={dirty} onClick={()=>void go()}>回到第 {row.back} 步 · {steps[row.back-1].title}</button>}</div></fieldset>;
}
export function WorkshopPanel({book,view,checklist,saved,busy}:{book:string;view:SessionView;checklist:ChecklistItem[];saved:(v:SessionView)=>void;busy:boolean}){
  const job=useModelTask(),[own,setOwn]=useState("");
  const notes=view.session.工坊!,n=notes.步骤,base="/books/"+book;
  const disabled=busy||job.busy||view.session.状态==="已结束";
  const save=(input:object)=>job.work(async()=>saved(await writing({book,file:view.file,version:view.session.版本,action:"workshopCheck",input})));
  return <section className="panel stack"><nav><a href={base+"/workshop"}>← 九步进度</a></nav><h2>第 {n} 步 · {steps[n-1].title}</h2>
    <p>本步产出：{steps[n-1].output}。先讨论方案，选定后在“下一轮”选“收敛”，核对差异再写入。</p>
    <fieldset disabled={disabled}><legend>拍板清单</legend>{Object.entries(notes.拍板).map(([item,state])=><label className="check-row" key={item}>
      <input type="checkbox" checked={state==="已定"} onChange={e=>void save({item,done:e.target.checked})}/>{item} · {state}</label>)}</fieldset>
    {n===2&&<fieldset className="stack" disabled={disabled}><legend>也可以用自己的方向</legend><label>我的世界观方向<textarea value={own} onChange={e=>setOwn(e.target.value)}/></label>
      <button disabled={!own.trim()} onClick={()=>void job.work(async()=>{saved(await writing({book,file:view.file,version:view.session.版本,action:"ownDirection",text:own}));setOwn("");})}>把我的方向列为提案（不调用模型）</button></fieldset>}
    {n===5&&<section className="stack"><h3>吸引力自评</h3>{checklist.map(row=><RatingRow key={row.name} row={row} initial={notes.自评[row.name]} disabled={disabled}
      save={rating=>save({item:row.name,rating})} go={()=>job.work(async()=>{await openStep(book,row.back,"回访");})}/>)}</section>}
    {n===8&&<p>已有场景不会被覆盖，新的三场接在第一章末尾。采用后，到写作台确认节拍、生成、审读并标记通过。<a className="button" href={base+"/desk?chapter=1&scene="+encodeURIComponent(notes.试写首场??"1-1")}>去写作台</a></p>}
    {n===9&&<div className="actions">{[["全书0","从全书展开为部"],["部1","从第一部展开为卷"],["卷1","从第一卷展开章纲"]].map(([k,v])=><a key={k} className="button" href={base+"/outline?node="+encodeURIComponent(k)+"&workshop="+encodeURIComponent(view.file)}>{v}</a>)}</div>}
    {notes.结论&&<p>已确认结论：{notes.结论}</p>}
    {view.session.状态!=="已结束"&&<button disabled={disabled} onClick={()=>void job.work(async()=>{await writing({book,action:"workshopStep",op:"完成",step:n,file:view.file,version:view.session.版本});location.assign(base+"/workshop");})}>标记本步完成，回到进度</button>}
    {job.message&&<p role="alert" className="notice">{job.message}</p>}</section>;
}
