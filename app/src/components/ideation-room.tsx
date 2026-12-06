"use client";
import { useState } from "react";
import { ContextPreview,type Preview } from "./context-preview";
import { ModelChoices,useModelChoices,useModelTask,writing,type ModelDefaults } from "./model-task";
import { channelNames,effortNames,effortOptions } from "../lib/model/channel-info";
import { cardsOf,chapterFields,tools,type RoomCatalog,type SessionItem,type SessionView,type Tool } from "../lib/ideation/types";
import { FileDiff,IdeationRound,ReportText } from "./ideation-round";

import { WorkshopPanel } from "./workshop";
import type { ChecklistItem } from "../lib/workshop/steps";

type Props={checklist:ChecklistItem[];book:string;title:string;catalog:RoomCatalog;initialList:SessionItem[];initialNode?:string;active:SessionView|null;
  defaults:Record<string,ModelDefaults>;codexModel:string};
type OpenProps=Pick<Props,"book"|"checklist"|"catalog"|"defaults"|"codexModel"> & {view:SessionView;saved:(view:SessionView)=>void};
type View=Preview & {models:ModelDefaults[];report:string};
type Review={id:string;diffs:{file:string;before:string;after:string}[]};
function OpenRoom({book,checklist,view,catalog,defaults,codexModel,saved}:OpenProps){
  const {session:s,file}=view,closed=s.状态==="已结束",job=useModelTask(),choices=useModelChoices();
  const [direction,setDirection]=useState(s.方向),[limit,setLimit]=useState(s.约束),[archive,setArchive]=useState(s.参考存档);
  const [tool,setTool]=useState<Tool>(s.类别==="结构评估"?"结构评估":"方案生成"),[people,setPeople]=useState<string[]>([]);
  const [dual,setDual]=useState(false),[secondModel,setSecondModel]=useState(""),[secondEffort,setSecondEffort]=useState("");
  const [checked,setChecked]=useState(s.选中),[note,setNote]=useState(s.组合说明),[reason,setReason]=useState("");
  const [about,setAbout]=useState(""),[question,setQuestion]=useState("");
  const [preview,setPreview]=useState<View|null>(null),[review,setReview]=useState<Review|null>(null);
  const node=catalog.nodes.find(n=>n.key===s.节点);
  const [target,setTarget]=useState(node?.kind==="场"?node.parent??"":s.节点),[field,setField]=useState("梗概");
  const other=(choices.channel||defaults[tool].channel)==="claude"?"codex":"claude";
  const base={book,file,version:s.版本};
  function reset(){setPreview(null);setReview(null);}
  const decision=(d:object)=>void job.work(async()=>{
    const v:SessionView=await writing({...base,action:"roomDecide",decision:d});
    saved(v);setChecked(v.session.选中);setNote(v.session.组合说明);setReason("");reset();
  });
  const directions={op:"保存方向",方向:direction,约束:limit,参考存档:archive};
  const dirty=direction!==s.方向||limit!==s.约束||archive!==s.参考存档;
  function inspect(){void job.work(async()=>{
    reset();
    let version=s.版本;
    if(dirty){const v=await writing({...base,action:"roomDecide",decision:directions});saved(v);version=v.session.版本;}
    const input={tool,people:tool==="人物推演"?people:undefined,dual:tool==="方案生成"&&dual,
      question:about?question.trim():undefined,about:about||undefined,target:tool==="收敛"?{位置:target,字段:target.startsWith("章")?field:undefined}:undefined};
    setPreview(await writing({...base,version,action:"roomPreview",input,channel:choices.channel,model:choices.model,effort:choices.effort,secondModel,secondEffort}));
  });}
  function send(){if(!preview)return;void job.work(async()=>{
    try{saved(await job.generate({action:"roomSend",book,id:preview.id}));setAbout("");setQuestion("");}
    catch(e){saved(await writing({book,file,action:"roomOpen"}));throw e;}
    finally{setPreview(null);}
  });}
  function ask(key:string){
    reset();const r=s.轮次[Number(key.split("-")[0])-1];setTool(r.工具);setPeople(r.人物??[]);setAbout(key);setQuestion("");
    requestAnimationFrame(()=>document.getElementById("room-question")?.focus());
  }
  function fork(q:string){void job.work(async()=>{
    saved(await writing({book,action:"roomCreate",input:{标题:"追问 · "+q.replace(/[\\/:*?"<>|\r\n]/g," ").slice(0,48),节点:s.节点,方向:q,约束:s.约束,参考存档:s.参考存档,类别:"构思"}}));
  });}
  const assessment=s.类别==="结构评估"||tool==="结构评估";
  return <div className="stack">{s.工坊&&<WorkshopPanel book={book} view={view} saved={saved} checklist={checklist} busy={job.busy||!!preview||!!review}/>}
    <header className="panel stack"><div className="outline-heading"><h2>{s.标题}</h2><span className="status">{s.状态}</span></div>
    <p>{s.节点名称} · {s.日期} · {s.轮次.length} 轮</p>
    <fieldset disabled={closed||job.busy||!!preview||!!review} className="stack"><label>方向、情境或剧情点<textarea value={direction} onChange={e=>setDirection(e.target.value)}/></label>
      <label>约束<textarea value={limit} onChange={e=>setLimit(e.target.value)}/></label>
      <label className="check-row"><input type="checkbox" checked={archive} onChange={e=>setArchive(e.target.checked)}/>参考存档（发散时附上否决理由）</label>
      {!closed&&<div className="actions"><button disabled={!dirty} onClick={()=>decision(directions)}>保存方向与约束</button>
        {!s.工坊&&<button disabled={dirty} onClick={()=>decision({op:"结束"})}>标记结束</button>}</div>}</fieldset></header>
    {job.message&&<p role="alert" className="notice">{job.message}</p>}{job.progress}
    {s.轮次.map((r,i)=><IdeationRound key={i} r={r} i={i} s={s} checked={checked} toggle={k=>setChecked(checked.includes(k)?checked.filter(v=>v!==k):[...checked,k])}
      ask={ask} follow={fork} locked={!!r.目标?.锁定||catalog.nodes.some(n=>n.key===r.目标?.位置&&n.state==="已锁定")} busy={job.busy||!!preview||!!review}
      review={(index,newText)=>void job.work(async()=>{reset();setReview(await writing({...base,action:"roomReview",index,newText}));})}/>)}
    {review&&<section className="panel stack"><h2>确认写入</h2><p>红色为原文，绿色为新文。确认前不更改作品。</p>
      {review.diffs.map(d=><div key={d.file}><strong>{d.file}</strong><FileDiff before={d.before} after={d.after}/></div>)}
      <div className="actions"><button className="primary" disabled={job.busy} onClick={()=>void job.work(async()=>{
        saved(await writing({book,action:"roomCommit",id:review.id}));setReview(null);
      })}>确认写入作品</button><button disabled={job.busy} onClick={()=>setReview(null)}>返回修改提案</button></div></section>}
    {!closed&&!!cardsOf(s).length&&<fieldset className="panel stack" disabled={job.busy||!!review||!!preview}><legend>作者决定</legend>
      <p>勾选上方的方案，可以跨轮、跨通道组合。当前已保存：{s.选中.join("、")||"尚未选择"}。</p>
      <label>组合说明<textarea value={note} onChange={e=>setNote(e.target.value)}/></label><button disabled={!checked.length} onClick={()=>decision({op:"选择",keys:checked,note})}>保存选择或组合</button>
      <label>否决理由<input value={reason} onChange={e=>setReason(e.target.value)}/></label><button disabled={!checked.length||!reason.trim()} onClick={()=>decision({op:"否决",keys:checked,note:reason})}>否决勾选方案并存档</button></fieldset>}
    {!!s.作者记录.length&&<details className="panel"><summary>作者决定与写入记录</summary><ul>{s.作者记录.map((v,i)=><li key={i}>{v}</li>)}</ul></details>}
    {!closed&&!review&&!preview&&<fieldset className="panel stack" disabled={job.busy}><legend>下一轮</legend>
      <label>构思工具<select value={tool} onChange={e=>{setTool(e.target.value as Tool);setAbout("");setQuestion("");}}>{tools.map(t=><option key={t}
        disabled={(s.类别==="结构评估"&&t!=="结构评估")||(t==="结构评估"&&(!["部","卷"].includes(node?.kind??"")||s.轮次.some(r=>r.工具!=="结构评估")))||(t==="收敛"&&!s.选中.length)}>{t}</option>)}</select></label>
      {tool==="人物推演"&&<fieldset><legend>参与推演的人物</legend>{catalog.people.map(n=><label className="check-row" key={n}><input type="checkbox" checked={people.includes(n)} onChange={()=>setPeople(people.includes(n)?people.filter(v=>v!==n):[...people,n])}/>{n}</label>)}</fieldset>}
      {tool==="收敛"&&!s.工坊&&<><label>写入目标<select value={target} onChange={e=>setTarget(e.target.value)}><optgroup label="大纲与章纲">{catalog.nodes.filter(n=>n.kind!=="场").map(n=><option key={n.key} value={n.key}>{n.title}{n.state==="已锁定"?"（已锁定）":""}</option>)}</optgroup>
        <optgroup label="设定文件">{catalog.settings.map(f=><option key={f}>{f}</option>)}</optgroup></select></label>
        {target.startsWith("章")&&<label>章纲字段<select value={field} onChange={e=>setField(e.target.value)}>{chapterFields.map(k=><option key={k}>{k}</option>)}</select></label>}</>}
      {about&&<><label>追问 {about}<textarea id="room-question" value={question} onChange={e=>setQuestion(e.target.value)}/></label><button onClick={()=>{setAbout("");setQuestion("");}}>取消追问</button></>}
      <ModelChoices {...choices} defaults={defaults[tool]} codexModel={codexModel}/>
      {tool==="方案生成"&&<label className="check-row"><input type="checkbox" checked={dual} onChange={e=>setDual(e.target.checked)}/>两个通道各出一组</label>}
      {tool==="方案生成"&&dual&&<div className="model-choices"><strong>第二组 · {channelNames[other]}</strong><label>第二组型号<input value={secondModel} placeholder="按用途设置" onChange={e=>{setSecondModel(e.target.value);setSecondEffort("");}}/></label>
        <label>第二组思考深度<select value={secondEffort} onChange={e=>setSecondEffort(e.target.value)}><option value="">按用途设置</option>{effortOptions(other,secondModel||codexModel).map(x=><option key={x} value={x}>{effortNames[x]}</option>)}</select></label></div>}
      {assessment&&<p>先看本地统计，再决定是否请模型分析。结构评估只出报告，不写入大纲。</p>}
      <button className="primary" disabled={!direction.trim()||(tool==="人物推演"&&!people.length)||(!!about&&!question.trim())} onClick={inspect}>预览{tool}的上下文</button></fieldset>}
    {preview&&<>{preview.report&&<section className="panel"><h2>结构评估 · 本地计算</h2><ReportText text={preview.report}/></section>}
      {preview.models.length>1&&<p>同一份上下文将分两次发送：{preview.models.map(m=>channelNames[m.channel]+" · "+m.model+" · "+(m.effort?effortNames[m.effort]:"默认")).join(" / ")}。结果按通道分别保留。</p>}
      <ContextPreview key={preview.id} view={preview} busy={job.busy} fixedMaterials send={send} close={()=>setPreview(null)} sendLabel={preview.models.length>1?"确认发送，分别生成两组":"确认发送并生成"} closeLabel="返回构思室"/></>}
  </div>;
}
export function IdeationRoom({book,checklist,title,catalog,initialList,initialNode,active,defaults,codexModel}:Props){
  const [list,setList]=useState(initialList),[view,setView]=useState(active),job=useModelTask();
  const [node,setNode]=useState(catalog.nodes.find(n=>n.key===initialNode)?.key??catalog.nodes.find(n=>n.kind==="卷")?.key??"全书0");
  const [name,setName]=useState(""),[dir,setDir]=useState(""),[limit,setLimit]=useState(""),[archive,setArchive]=useState(false),[assessment,setAssessment]=useState(false);
  function update(v:SessionView|null){
    setView(v);
    const url=new URL(location.href);url.searchParams.delete("session");
    if(v){url.searchParams.set("session",v.file);setList(rows=>[{file:v.file,标题:v.session.标题,状态:v.session.状态,节点名称:v.session.节点名称,类别:v.session.类别},...rows.filter(r=>r.file!==v.file)]);}
    window.history.replaceState(null,"",url);
  }
  function fresh(){update(null);setName("");setDir("");setLimit("");setArchive(false);setAssessment(false);}
  return <main className="document-page"><div className="shelf-heading"><div><h1>构思室</h1><p>《{title}》</p></div></div>
    <div className="room-layout"><aside className="panel stack"><h2>会话</h2><button onClick={fresh}>新建会话</button>
      {list.length===0?<p className="muted">尚无会话。</p>:list.map(row=><button className="node-select" aria-current={view?.file===row.file?"true":undefined} key={row.file}
        disabled={job.busy} onClick={()=>void job.work(async()=>update(await writing({book,file:row.file,action:"roomOpen"})))}><strong>{row.标题}</strong><small>{row.状态} · {row.节点名称}</small></button>)}</aside>
      <div>{job.message&&<p className="notice" role="alert">{job.message}</p>}
      {view?<OpenRoom checklist={checklist} key={view.file} book={book} catalog={catalog} defaults={defaults} codexModel={codexModel} view={view} saved={update}/>:
        <form className="panel stack" onSubmit={e=>{e.preventDefault();void job.work(async()=>update(await writing({book,action:"roomCreate",input:{标题:name,节点:node,方向:dir,约束:limit,参考存档:archive,类别:assessment?"结构评估":"构思"}})));}}>
          <h2>新建构思会话</h2><label>会话标题<input required maxLength={80} value={name} onChange={e=>setName(e.target.value)}/></label>
          <label>选定节点<select value={node} onChange={e=>{setNode(e.target.value);setAssessment(false);}}>{catalog.nodes.map(n=><option value={n.key} key={n.key}>{n.kind} · {n.title}</option>)}</select></label>
          <label>方向或评估重点<textarea required value={dir} onChange={e=>setDir(e.target.value)} placeholder="例如：卷末的转折中，谁会第一个改变立场？"/></label>
          <label>约束<textarea value={limit} onChange={e=>setLimit(e.target.value)}/></label>
          <label className="check-row"><input type="checkbox" checked={archive} onChange={e=>setArchive(e.target.checked)}/>参考存档</label>
          {["卷","部"].includes(catalog.nodes.find(n=>n.key===node)?.kind??"")&&<label className="check-row"><input type="checkbox" checked={assessment} onChange={e=>setAssessment(e.target.checked)}/>本次只做结构评估</label>}
          <button className="primary" disabled={job.busy}>创建会话</button></form>}</div></div></main>;
}
