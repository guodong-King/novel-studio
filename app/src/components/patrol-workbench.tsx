"use client";
import { useState } from "react";
import { reviewMethods,channelNames,type ReviewMethod } from "../lib/model/channel-info";
import type { previewPatrol } from "../lib/patrol/workflow";
import type { PatrolReport,PatrolIssue,Handling,reviewHandling } from "../lib/patrol/reports";
import { ContextPreview } from "./context-preview";
import { writing,useModelTask } from "./model-task";

type Props={book:string;chapters:{n:number;volume:number}[];volume:number;names:string[];initialMethod:ReviewMethod};
type Decision=Handling["action"];
type Option={key:string;label:string;fields:Record<string,string>};
const actions:Decision[]=["转为批注","改台账","后文解释","不处理"];
function Issue({book,name,row,index,refresh}:{book:string;name:string;row:PatrolIssue;index:number;refresh:()=>Promise<void>}){
  const job=useModelTask(),[action,setAction]=useState<Decision|null>(null),[note,setNote]=useState("");
  const [quote,setQuote]=useState("");
  const [table,setTable]=useState("事实"),[options,setOptions]=useState<Option[]>([]),[i,select]=useState(0),[field,setField]=useState(""),[value,setValue]=useState("");
  const [plan,setPlan]=useState<Awaited<ReturnType<typeof reviewHandling>>|null>(null);
  function pick(opts:Option[],n:number,k=Object.keys(opts[n]?.fields??{})[0]??""){
    select(n);setField(k);setValue(opts[n]?.fields[k]??"");setPlan(null);
  }
  async function loadTable(t:string){setTable(t);setOptions([]);setPlan(null);const opts:Option[]=await writing({action:"patrolOptions",book,table:t});setOptions(opts);pick(opts,0);}
  return <article className="preview-block stack"><h3>{index+1}. {row.检查项} · {row.来源}</h3>
    <p>{row.问题}</p><blockquote>{row.位置}</blockquote><p>依据：{row.依据}</p><p>{row.程度} · {row.修改方向}</p>
    {row.处理!=="待处理"?<strong>{row.处理}</strong>:<><div className="actions">{actions.map(a=><button key={a} disabled={job.busy} onClick={()=>void job.work(async()=>{
      setAction(a);setPlan(null);if(a==="改台账")await loadTable(table);
    })}>{a}</button>)}</div>
    {action==="转为批注"&&<details><summary>原句不唯一时补充定位</summary><label>粘贴含原句、更长的一段正文<textarea value={quote} onChange={e=>{setQuote(e.target.value);setPlan(null);}}/></label></details>}
    {action==="改台账"&&<div className="stack"><label>要更正的台账<select disabled={job.busy} value={table} onChange={e=>void job.work(()=>loadTable(e.target.value))}>{["事实","实体","故事时间","伏笔","信息差"].map(t=><option key={t}>{t}</option>)}</select></label>
      {options.length?<><label>条目<select value={i} onChange={e=>pick(options,Number(e.target.value))}>{options.map((r,n)=><option key={n} value={n}>{r.label}</option>)}</select></label>
        <label>字段<select value={field} onChange={e=>pick(options,i,e.target.value)}>{Object.keys(options[i].fields).map(k=><option key={k}>{k}</option>)}</select></label>
        <label>建议的新值<textarea value={value} onChange={e=>{setValue(e.target.value);setPlan(null);}}/></label></>:<p>没有可更正的条目。</p>}</div>}
    {action==="后文解释"&&<label>写给后文的说明（会进入写作上下文，请勿写入未揭示的真相）<textarea value={note} onChange={e=>{setNote(e.target.value);setPlan(null);}}/></label>}
    {action&&<button disabled={job.busy || action==="改台账"&&!options.length} onClick={()=>void job.work(async()=>setPlan(await writing({action:"patrolReview",book,name,index,decision:{action,note,quote,table,row:i,key:options[i]?.key,field,value}})))}>查看「{action}」写入差异</button>}
    {plan&&<div className="stack">{plan.diffs.map(d=><details open key={d.file}><summary>{d.file}</summary><div className="review-diff">{d.lines.map((l,n)=><pre className="source" key={n}>{l.add?<ins>{l.text}</ins>:<del>{l.text}</del>}</pre>)}</div></details>)}
      {plan.explanation&&<p>同时写入设定变更记录：待后文解释 · {plan.explanation}</p>}
      <button className="primary" disabled={job.busy} onClick={()=>void job.work(async()=>{await writing({action:"patrolCommit",book,token:plan.token});await refresh();})}>确认写入并更新报告</button></div>}</>}
    {job.message&&<p role="status">{job.message}</p>}</article>;
}
export function PatrolWorkbench({book,chapters,volume,names,initialMethod}:Props){
  const job=useModelTask(),own=chapters.filter(c=>c.volume===volume);
  const [first,setFirst]=useState((own[0]??chapters[0])?.n??0),[last,setLast]=useState((own.at(-1)??chapters.at(-1))?.n??0),[method,setMethod]=useState(initialMethod);
  const [preview,setPreview]=useState<Awaited<ReturnType<typeof previewPatrol>>|null>(null),[batch,setBatch]=useState(0);
  const [reports,setReports]=useState(names),[name,setName]=useState(""),[report,setReport]=useState<PatrolReport|null>(null);
  const batches=preview?.runs.flatMap(r=>[...r.batches,...r.cross.length?[{label:"跨段核对（预览，不含尚未生成的分段结论）",blocks:r.cross}]:[]].map(b=>({...r,...b})))??[],current=batches[batch];
  async function open(n:string){const content=await writing({action:"patrolRead",book,name:n});setName(n);setReport(content);}
  return <><section className="panel stack"><h2>检查章节范围</h2>
    {chapters.length?<><div className="actions">{[{label:"起始章",v:first,set:setFirst},{label:"结束章",v:last,set:setLast}].map(c=><label key={c.label}>{c.label}<select disabled={job.busy||!!preview} value={c.v} onChange={e=>c.set(Number(e.target.value))}>
      {chapters.map(ch=><option key={ch.n} value={ch.n}>第 {ch.volume} 卷 · 第 {ch.n} 章</option>)}</select></label>)}
      <label>审校方式<select disabled={job.busy||!!preview} value={method} onChange={e=>setMethod(e.target.value as ReviewMethod)}>{reviewMethods.map(m=><option key={m}>{m}</option>)}</select></label></div>
      {!preview&&<button disabled={job.busy||first>last} onClick={()=>void job.work(async()=>{
        setPreview(await writing({action:"patrolPreview",book,first,last,method}));setBatch(0);
      })}>先做程序检查，预览巡检资料</button>}</>:<p>有已选定正文的章节后，就可以巡检。</p>}
    {preview&&current&&<><p>程序找到 {preview.checks.length} 条待核对项。{preview.note}</p>
      <details><summary>查看程序检查结果</summary>{preview.checks.map((r,i)=><p key={i}>{r.位置} · {r.问题} · {r.依据}</p>)}</details>
      <label>查看各次发送资料<select value={batch} onChange={e=>setBatch(Number(e.target.value))}>{batches.map((b,i)=><option key={i} value={i}>{channelNames[b.channel]} · {b.segmented?"分段":"一次连读"} · {b.label}</option>)}</select></label>
      <ContextPreview key={preview.id+batch} view={{...current,id:preview.id+batch}} fixedMaterials busy={job.busy} close={()=>setPreview(null)} closeLabel="重选范围" sendLabel="按预览运行全部巡检" send={()=>void job.work(async()=>{
        const r=await job.generate({action:"patrolRun",book,id:preview.id});setPreview(null);setName(r.name);setReport(r.report);setReports(v=>[r.name,...v]);job.setMessage("巡检报告已保存。");
      })}/></>}
    {job.progress}{job.message&&<p className="hint" role="status">{job.message}</p>}</section>
    <section className="panel stack"><h2>巡检报告</h2>{reports.length?<label>打开报告<select disabled={job.busy} value={name} onChange={e=>void job.work(()=>open(e.target.value))}>
      <option value="" disabled>请选择报告</option>{reports.map(n=><option key={n}>{n}</option>)}</select></label>:<p>本书还没有巡检报告。</p>}
      {report&&<><h3>{report.范围}</h3><p>{report.审校方式} · {report.通道.join("、")} · {report.说明}</p>
        <a href={"/books/"+book+"/document?file="+encodeURIComponent("巡检/"+name)}>在文档库阅读报告</a>
        <details><summary>总评</summary><p className="prose-text">{report.总评}</p></details>{!report.问题.length&&<p>本次未发现问题。</p>}
        {report.问题.map((row,i)=><Issue key={name+i} {...{book,name,index:i,row}} refresh={()=>open(name)}/>)}</>}</section></>;
}
