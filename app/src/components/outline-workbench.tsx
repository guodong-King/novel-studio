"use client";
import { useState } from "react";
import { previewDocument } from "../lib/preview";
import { actions, flatten, states, type OutlineNode,type State } from "../lib/outline/fields";
import { ModelDefaults,useModelTask,writing } from "./model-task";
import { ChapterFields } from "./chapter-fields";
import { OutlineExpansion,type OutlineView } from "./outline-expansion";
import { HistoryPanel } from "./history-panel";

const icons:Record<string,string>={草案:"○",已确认:"✓",已锁定:"▣",写作中:"◐",已完成:"●"};
const labelState=(n:OutlineNode)=>icons[n.display]+" "+n.display+(n.state==="已锁定"&&n.display!=="已锁定"?" · 已锁定":"");
function Branch({n,active,select}:{n:OutlineNode;active:string;select:(k:string)=>void}){
  const [open,setOpen]=useState(n.kind!=="章");
  return <li><div className="outline-branch">{!!n.children.length?<button className="twist" aria-expanded={open} aria-label={(open?"收起":"展开")+n.title}
    onClick={()=>setOpen(!open)}>{open?"▾":"▸"}</button>:<span className="twist"/>}
    <button className="node-select" aria-current={active===n.key?"true":undefined} onClick={()=>select(n.key)}>
      <strong>{n.title}</strong><small>{labelState(n)}{(n.kind==="卷"||n.kind==="章")&&" · "+n.words.toLocaleString("zh-CN")+" 字 · "+n.passed+"/"+n.total+" 场通过"}</small>
      {!!n.due.length&&<span className="overdue">到期未收 · {n.due.join("、")}</span>}</button></div>
    {open&&!!n.children.length&&<ul>{n.children.map(c=><Branch key={c.key} n={c} active={active} select={select}/>)}</ul>}</li>;
}
type Props={workshop?:string;initialNode?:string;book:string;title:string;initial:OutlineView;defaults:ModelDefaults;codexModel:string};
const operationNames={add:"新增子节点",insert:"在本章前插章",up:"上移",down:"下移",split:"拆分本章",merge:"合并后一章",delete:"删除节点"};
type Op=keyof typeof operationNames;
function Details({book,view,n,saved,defaults,codexModel,workshop}:{workshop?:string;book:string;view:OutlineView;n:OutlineNode;saved:(v:OutlineView)=>void;defaults:ModelDefaults;codexModel:string}){
  const job=useModelTask(),[edit,setEdit]=useState(false),[expanding,setExpanding]=useState(false),[history,setHistory]=useState(false);
  const [body,setBody]=useState(n.body),[plan,setPlan]=useState(n.plan),[state,setState]=useState<State>(n.state),[reason,setReason]=useState("");
  const [remarks,setRemarks]=useState(n.remarks??"");
  const [op,setOp]=useState<Op|null>(null),[name,setName]=useState(""),[first,setFirst]=useState(n.plan?.梗概??""),[second,setSecond]=useState("");
  const locked=n.state==="已锁定",doc=["全书","部","卷"].includes(n.kind);
  const act=(action:string,command:object)=>void job.work(async()=>saved(await writing({book,action,snapshot:view.id,key:n.key,command})));
  const dest="/books/"+book+"/desk?chapter="+n.chapter+(n.sceneId?"&scene="+encodeURIComponent(n.sceneId):"");
  return <section className="panel stack"><header className="outline-heading"><div><small>{n.kind}大纲</small><h2>{n.title}</h2></div><span className="status">{labelState(n)}</span></header>
    {job.message&&<p className="notice" role="alert">{job.message}</p>}
    {!!n.due.length&&<p className="overdue">到期未回收：{n.due.join("、")}。计划回收章已有通过的正文，账本仍标为“已埋”。</p>}
    {n.kind==="章"&&<><p>{n.started?"已动笔，章号固定":"未动笔"} · {n.words.toLocaleString("zh-CN")} 字 · {n.passed}/{n.total} 场通过</p>
      <section className="preview-block"><h3>本章伏笔计划</h3>{actions.map(a=><div key={a}><strong>{a}</strong>
        {n.threads?.filter(t=>t.action===a).length?n.threads.filter(t=>t.action===a).map(t=><p key={t.id}>{t.id} · {t.detail||"账本未填内容"} <small>（{t.source}{t.pending?"，尚未在正文埋设":""}{t.source.startsWith("仅")?"，两处计划不一致":""}）</small></p>):<span className="muted">　无</span>}</div>)}</section></>}
    <div className="actions">
      {doc&&<button className="primary" onClick={()=>setExpanding(!expanding)}>{expanding?"返回节点详情":n.kind==="卷"?"展开章纲":n.kind==="部"?"展开为卷":"展开为部"}</button>}
      {n.kind==="章"&&<a className="button primary" href={dest+"#chapter-beats"}>展开为场 · 起草本章节拍</a>}
      {(n.kind==="章"||n.kind==="场")&&<a className="button" href={dest}>去写作台</a>}
      <a className="button" href={"/books/"+book+"/ideation?node="+encodeURIComponent(n.key)}>打开构思室</a>
    </div>
    {expanding?<OutlineExpansion workshop={workshop} book={book} view={view} node={n} defaults={defaults} codexModel={codexModel} saved={saved}/>:
      <><section className="stack"><div className="actions">{!locked&&<button onClick={()=>{setEdit(!edit);setBody(n.body);setPlan(n.plan);setRemarks(n.remarks??"");}}>{edit?"放弃本次编辑":doc?"编辑大纲":n.kind==="章"?"编辑章纲":"编辑节拍"}</button>}
        {doc&&<button onClick={()=>setHistory(!history)}>历史版本</button>}{locked&&<strong>已锁定，只读</strong>}</div>
        {history&&<HistoryPanel url={"/api/outline-history?"+new URLSearchParams({book,snapshot:view.id,key:n.key})} readOnly={locked} dirty={edit}
          onRestore={()=>void job.work(async()=>saved(await writing({action:"outlineLoad",book})))}/>}
        {doc?<>{edit&&<label>大纲正文<textarea rows={14} value={body} onChange={e=>setBody(e.target.value)}/></label>}
          <div className="preview outline-document" dangerouslySetInnerHTML={{__html:previewDocument(body).html||"尚无大纲正文。"}}/></>:
          plan?<ChapterFields plan={plan} readOnly={!edit||locked} onChange={setPlan}/>:
          <><p>场景状态：{n.sceneStatus??"尚无场景文件"}</p>{edit?<label>场景节拍<textarea rows={10} value={body} onChange={e=>setBody(e.target.value)}/></label>:
            <details open><summary>本场节拍</summary><pre className="source">{n.body||"尚未填写"}</pre></details>}</>}
        {n.kind==="章"&&<><label>作者备注<textarea value={remarks} readOnly={!edit||locked} onChange={e=>setRemarks(e.target.value)}/></label>
          <details><summary>按章审校记录</summary><pre className="source">{n.audit||"尚无记录"}</pre></details></>}
        {edit&&<button className="primary" disabled={job.busy} onClick={()=>act("outlineEdit",{op:"edit",body,plan,remarks})}>保存修改</button>}
      </section>
      <fieldset className="outline-fields stack" disabled={job.busy||edit}><legend>规划状态</legend>
        <label>手动状态<select value={state} onChange={e=>setState(e.target.value as State)}>{states.map(s=><option key={s}>{s}</option>)}</select></label>
        {locked&&["全书","部"].includes(n.kind)&&state!==n.state&&<label>解锁原因（记入变更记录）<input value={reason} onChange={e=>setReason(e.target.value)}/></label>}
        <button disabled={state===n.state} onClick={()=>act("outlineEdit",{op:"state",state,reason})}>{locked?"手动解锁":"保存规划状态"}</button></fieldset>
      {!locked&&<fieldset className="outline-fields stack" disabled={job.busy||edit}><legend>节点操作</legend><div className="actions">
        {(Object.keys(operationNames) as Op[]).filter(o=>o==="add"?n.kind!=="场":["insert","split","merge"].includes(o)?n.kind==="章":n.kind!=="全书").map(o=>
          <button key={o} onClick={()=>setOp(o)}>{o==="add"?"新增"+({全书:"部",部:"卷",卷:"章",章:"场",场:""}[n.kind]):operationNames[o]}</button>)}</div>
        {op&&<div className="confirmation stack"><strong>{operationNames[op]} · {n.title}</strong>
          {["add","insert","split"].includes(op)&&<label>新节点名称<input value={name} onChange={e=>setName(e.target.value)}/></label>}
          {op==="split"&&<><label>原章保留的梗概<textarea value={first} onChange={e=>setFirst(e.target.value)}/></label>
            <label>分给后一章的梗概<textarea value={second} onChange={e=>setSecond(e.target.value)}/></label><p>原有场景留在前一章。</p></>}
          {op==="merge"&&<p>把下一章的梗概、人物、功能、伏笔、钩子和场景并入本章，保留本章的章名、段和风格。</p>}
          {op==="delete"&&<p>删除此节点{n.kind==="章"?"及其未动笔场景":""}。引用被删章的计划将取消。</p>}
          {n.kind==="章"&&op!=="add"&&<small>会同步调整未动笔章号、场号和伏笔计划，触及已有正文或锁定节点时不写入。</small>}
          <div className="actions"><button onClick={()=>act("outlineStructure",{op,name,first,second})}>确认{operationNames[op]}</button><button onClick={()=>setOp(null)}>取消</button></div></div>}</fieldset>}
      </>}
  </section>;
}
export function OutlineWorkbench({book,title,initial,initialNode,workshop,defaults,codexModel}:Props){
  const [view,setView]=useState(initial),[selected,setSelected]=useState(flatten(initial.tree).find(n=>n.key===initialNode)?.key??initial.tree.key),[notice,setNotice]=useState("");
  const n=flatten(view.tree).find(c=>c.key===selected)??view.tree;
  function saved(next:OutlineView){setView(next);setNotice("已保存，树和伏笔计划已更新。");}
  return <main className="document-page"><div className="shelf-heading"><div><h1>大纲</h1><p>《{title}》</p></div></div>
    {notice&&<p role="status" className="hint">{notice}</p>}
    <div className="outline-layout"><aside className="panel outline-nav"><h2>大纲树</h2><ul><Branch n={view.tree} active={n.key}
      select={k=>{setSelected(k);setNotice("");}}/></ul></aside>
      <Details workshop={workshop} key={view.id+n.key} book={book} view={view} n={n} defaults={defaults} codexModel={codexModel} saved={saved}/></div></main>;
}
