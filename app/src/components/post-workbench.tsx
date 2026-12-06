"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ContextPreview,type Preview } from "./context-preview";
import { TextDifference } from "./scene-review";
import { writing,useModelTask,useModelChoices,ModelChoices } from "./model-task";
import { reviewMethods,type ReviewMethod,type ChannelId,type Effort } from "../lib/model/channel-info";
import { auditKeys,ledgers,factOperations,type Audit,type AuditRow,type PostPurpose,type Scope,type MemoryItem } from "../lib/postwrite/formats";
import type { PostResult,checkPost } from "../lib/postwrite/workflow";

type Checked=ReturnType<typeof checkPost>;
type Props={defaultMethod:ReviewMethod;book:string;title:string;purpose:PostPurpose;chapter:number;scene:string;defaults:{channel:ChannelId;model:string;effort?:Effort};codexModel:string;
  saved:{日期:string;模型:string;问题:AuditRow[];总评:string;通过?:boolean}|null};
const display=(v:unknown)=>typeof v==="string"?v:v==null?"":JSON.stringify(v,null,2);
function editableKeys({table,fields}:MemoryItem,versioned:boolean){
  const op=fields.操作;
  if(table==="实体")return ["名称","类型","别名","备注"];
  if(table==="故事时间")return ["场景","开始","结束","备注"];
  if(versioned && table==="事实")return ["操作","主体","属性",...(op==="新增"?["类型"]:["原事实"]),...(op==="失效"?[]:["值"]),"正文原句","理由"];
  const required=table==="场景摘要"?["场景","标题","摘要"]:table==="事实"?["操作","主体","属性",...(op==="修改"?["原值"]:[]),"值","出处"]:
    table==="伏笔"?["操作",...(op==="新增"?["内容","计划回收"]:["ID","说明","新状态"])]:["操作","信息","读者得知于","主角得知于"];
  return [...new Set([...required,...Object.keys(fields)])];
}
function Transfer({row,book,chapter}:{row:AuditRow;book:string;chapter:number}){
  const job=useModelTask(),[confirm,setConfirm]=useState<{file:string;expected:string;excerpt:string;opinion:string;number:number}|null>(null);
  const request={action:"auditAnnotation",book,chapter,row};
  return <div className="stack"><button disabled={job.busy} onClick={()=>void job.work(async()=>setConfirm(await writing(request)))}>转为批注</button>
    {confirm&&<div className="hint"><p>{confirm.file} · 新开第 {confirm.number} 轮，不改正文和状态。</p><blockquote>{confirm.excerpt}</blockquote><p>{confirm.opinion}</p>
      <button disabled={job.busy} onClick={()=>void job.work(async()=>{await writing({...request,confirmed:true,expected:confirm.expected});setConfirm(null);job.setMessage("批注已保存。");})}>确认添加批注</button>
      <button onClick={()=>setConfirm(null)}>取消</button></div>}{job.message&&<p role="status">{job.message}</p>}</div>;
}
export function PostWorkbench({book,title,purpose,chapter,scene,defaults,codexModel,saved,defaultMethod}:Props){
  const job=useModelTask(),router=useRouter(),desk="/books/"+book+"/desk?chapter="+chapter+"&scene="+scene;
  const choices=useModelChoices(),{channel,effort,model}=choices;
  const [method,setMethod]=useState(defaultMethod);
  const [mode,setMode]=useState("");
  const [preview,setPreview]=useState<Preview|null>(null),[id,setId]=useState(""),[result,setResult]=useState<PostResult|null>(null);
  const [items,setItems]=useState<MemoryItem[]>([]),[accepted,setAccepted]=useState<number[]>([]),[audit,setAudit]=useState<Audit>();
  const [scopes,setScopes]=useState<Scope[]>([]),[checked,setChecked]=useState<Checked|null>(null),[final,setFinal]=useState(false);
  const [redraft,setRedraft]=useState<number|null>(null),[redraftRaw,setRedraftRaw]=useState("");
  const [targets,setTargets]=useState<string[]>([]),[dest,setDest]=useState<Record<number,string>>({}),[feedback,setFeedback]=useState<string[][]>([]);
  const act=(data:object)=>writing({book,...data});
  function invalidate(){setFinal(false);setChecked(null);}
  function toggle(i:number,on:boolean){setAccepted(a=>on?[...a.filter(n=>n!==i),i]:a.filter(n=>n!==i));invalidate();}
  async function open(i:number|null=null){
    setRedraft(i);
    const scope=i===null?null:scopes[i];
    const revise=i===null?undefined:{id,index:i,scope,target:scope==="所有作品"?"通用写作规则":dest[i]||"本书风格画像"};
    setPreview(await act({action:"postPreview",mode,method,purpose,chapter,sceneId:scene,...(purpose!=="按章审校"||method==="同通道"?{channel,effort,model}:{}),revise}));
  }
  async function send(selected:number[]){
    const r=await job.generate({action:"postSend",book,id:preview!.id,selected});
    setPreview(null);setFinal(false);
    if(r.redraftRaw)setRedraftRaw(r.redraftRaw);
    const output:PostResult=r.result;
    setId(r.id);setResult(output);
    if(r.warning){job.setMessage(r.warning);return;}
    const keep=redraft===null?[]:accepted.filter(n=>n!==redraft);
    setAccepted(keep);
    if(redraft===null){setItems(output.items);setAudit(output.audit);setScopes(output.rules.map(x=>x.scope));setTargets(r.targets);setDest({});setFeedback(r.feedback);setRedraftRaw("");}
    if(!output.warning)setChecked(await act({action:"postCheck",id:r.id,decisions:{accepted:keep,items:output.items,audit:output.audit}}));
    job.setMessage(output.warning||"提案已返回，尚未写入。");
  }
  function edit(i:number,key:string,value:string){
    setItems(old=>old.map((r,n)=>n===i?{...r,fields:{...r.fields,[key]:value}}:r));invalidate();
  }
  function checkButton(i:number,label:string){
    const error=checked?.checks[i]?.error;
    return <label className="check-row"><input type="checkbox" checked={accepted.includes(i)} disabled={job.busy || !!error&&!accepted.includes(i)} onChange={e=>toggle(i,e.target.checked)}/>{label}</label>;
  }
  async function check(){
    const r=await act({action:"postCheck",id,decisions:{accepted,items,audit}});setChecked(r);setFinal(!!r.token);
    if(r.errors.length)job.setMessage(r.errors.join("；"));else if(!r.token)job.setMessage("没有要写入的变化。");
  }
  return <main className="document-page stack"><nav className="desk-nav"><a href={desk}>← 写作台</a><a href={"/books/"+book+"/ledger"}>记忆台账</a><a href={"/books/"+book+"/logs"}>调用日志</a></nav>
    <h1>{purpose} · 《{title}》{purpose==="按章审校"?"第 "+chapter+" 章":scene}</h1>
    {!preview&&<section className="panel stack">{purpose==="按章审校"&&<label>审校方式<select value={method} onChange={e=>setMethod(e.target.value as ReviewMethod)}>{reviewMethods.map(m=><option key={m}>{m}</option>)}</select></label>}{(purpose!=="按章审校"||method==="同通道")&&<ModelChoices defaults={defaults} codexModel={codexModel} {...choices}/>}
      {purpose==="按章审校"&&<label>本次上下文<select value={mode} onChange={e=>setMode(e.target.value)}><option value="">沿用作品或全局设置</option>{["全量","检索","自动"].map(m=><option key={m}>{m}</option>)}</select></label>}
      <button disabled={job.busy} onClick={()=>void job.work(()=>open())}>预览{purpose}资料</button></section>}
    {job.progress}{job.message&&<p role="status" className="hint">{job.message}</p>}
    {preview&&<ContextPreview key={preview.id} view={preview} recent={2} shorten={()=>{}} busy={job.busy} close={()=>setPreview(null)} send={sel=>void job.work(()=>send(sel))}/>}
    {!preview&&result&&<section className="panel stack"><h2>本次提案</h2><details open={!!result.warning}><summary>模型原文</summary><pre className="source">{result.raw}</pre></details>
      {redraftRaw&&<details open><summary>重新起草的原文</summary><pre className="source">{redraftRaw}</pre></details>}
      {result.note&&<div><h3>{purpose==="记忆抽取"?"需要你确认":"不建议写入的条目"}</h3><div className="prose-text">{result.note}</div></div>}
      {result.stateReview && <details><summary>逐人状态核对</summary>{result.stateReview.map(s=><p key={s}>{s}</p>)}</details>}
      {purpose==="记忆抽取"&&(result.stateReview?["实体","场景摘要","故事时间",...factOperations,"伏笔","信息差"]:ledgers).map(group=>{
        const matches=(r:MemoryItem)=>r.table===group || r.table==="事实" && (r.fields.操作===group || group==="新增" && !factOperations.some(op=>op===r.fields.操作));
        return <section className="stack" key={group}><h3>{group==="实体"?"建议登记的新实体":factOperations.some(op=>op===group)?"事实 · "+group:group}</h3>
        {!items.some(matches)&&<small>没有变化</small>}{items.map((r,i)=>matches(r)&&<article className="preview-block stack" key={i}>
        {checkButton(i,"采用第 "+(i+1)+" 条")}<div className="post-fields">{editableKeys(r,!!result.stateReview).map(k=><label key={k}>{k}{k==="操作"?<select value={r.fields[k]??""} onChange={e=>edit(i,k,e.target.value)}>{(r.table==="伏笔"?["新增","推进","回收","改状态"]:r.table==="事实" && result.stateReview?factOperations:["新增","修改"]).map(s=><option key={s}>{s}</option>)}</select>:<textarea rows={(r.fields[k]?.length??0)>45?3:1} value={r.fields[k]??""} onChange={e=>edit(i,k,e.target.value)}/>}</label>)}</div>
        {checked?.checks[i]?.error?<p className="notice">{checked.checks[i].error}</p>:checked?.checks[i]&&<details><summary>与现有条目对比</summary><TextDifference before={display(checked.checks[i].before)} after={display(checked.checks[i].after)}/></details>}</article>)}</section>;})}
      {result.rules.map((r,i)=><article className="preview-block stack" key={i}><h3>{r.source}</h3><p>{r.reason}</p><p>目标：{checked?.checks[i]?.file??r.target}</p>
        {feedback.filter(row=>r.source.match(/\d+/g)?.includes(row[0])).map(row=><blockquote key={row[0]}>{row[3]}</blockquote>)}
        <fieldset><legend>作用范围</legend>{(["只限本书","所有作品"] as Scope[]).map(scope=><label className="check-row" key={scope}><input type="radio" name={"scope-"+i} checked={scopes[i]===scope} onChange={()=>{setScopes(old=>old.map((s,n)=>n===i?scope:s));toggle(i,false);}}/>{scope}</label>)}</fieldset>
        {scopes[i]==="所有作品"&&<p className="notice">这会影响所有作品。</p>}
        {scopes[i]==="只限本书"&&scopes[i]!==r.scope&&<label>重新起草的目标<select value={dest[i]??"本书风格画像"} onChange={e=>setDest({...dest,[i]:e.target.value})}>{targets.map(t=><option key={t}>{t}</option>)}</select></label>}
        <TextDifference before={r.original} after={r.revised}/>
        {checked?.checks[i]?.error&&<div className="notice">{checked.checks[i].error}<button onClick={()=>void job.work(()=>navigator.clipboard.writeText(r.revised))}>复制新文</button></div>}
        {scopes[i]!==r.scope?<button disabled={job.busy} onClick={()=>void job.work(()=>open(i))}>按新范围重新起草</button>:checkButton(i,"接受这条规则（未选即不采用）")}</article>)}
      {audit&&<section className="stack"><h3>审校问题</h3>{audit.rows.map((row,i)=><div className="preview-block stack" key={i}><strong>{row.来源}</strong><div className="post-fields">{(["#",...auditKeys] as const).map(k=><label key={k}>{k}<textarea rows={2} value={row[k]??String(i+1)} onChange={e=>{setAudit({...audit,rows:audit.rows.map((r,n)=>n===i?{...r,[k]:e.target.value}:r)});invalidate();}}/></label>)}</div><button onClick={()=>{setAudit({...audit,rows:audit.rows.filter((_,n)=>n!==i)});invalidate();}}>删除此行</button></div>)}
      <label>总评<textarea rows={4} value={audit.summary} onChange={e=>{setAudit({...audit,summary:e.target.value});invalidate();}}/></label>
      <label className="check-row"><input type="checkbox" checked={audit.passed===true} onChange={e=>{setAudit({...audit,passed:e.target.checked});invalidate();}}/>我已核对本章，确认按章审校通过（可生成章摘要）</label></section>}
      {!result.warning&&<button disabled={job.busy} onClick={()=>void job.work(check)}>核对写入差异</button>}
      {final&&checked?.token&&<section className="stack"><h3>确认以下文件改动</h3>{checked.diffs.map(f=><div key={f.file}><h4>{f.file}</h4>{f.file==="_shared/通用写作规则.md"&&<p className="notice">这会影响所有作品</p>}<div className="review-diff">{f.lines.map((l,i)=><pre className="source" key={i}>{l.add?<ins>{l.text}</ins>:<del>{l.text}</del>}</pre>)}</div></div>)}
        <button className="primary" disabled={job.busy} onClick={()=>void job.work(async()=>{await act({action:"postCommit",id,token:checked.token});setResult(null);setChecked(null);setFinal(false);router.refresh();job.setMessage("已写入并保留历史版本。");})}>确认写入{purpose==="规则回写"?"已接受的规则":purpose==="记忆抽取"?"所选台账":"本章审校"}</button></section>}
    </section>}
    {!preview&&saved&&<section className="panel stack"><h2>已保存的按章审校</h2>{saved.通过&&<a href={"/books/"+book+"/ledger#summaries"}>本章已通过 · 去生成章摘要</a>}<small>{saved.日期} · {saved.模型}</small><p className="prose-text">{saved.总评}</p>{saved.问题?.map((r,i)=><article key={i} className="preview-block"><h3>{r.检查项} · {r.程度} {r.来源}</h3><p>{r.位置}</p><p>{r.问题}</p><p>依据：{r.依据}</p><p>修改方向：{r.修改方向}</p><Transfer row={r} book={book} chapter={chapter}/></article>)}</section>}
  </main>;
}
