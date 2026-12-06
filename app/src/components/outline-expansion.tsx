"use client";
import { useState } from "react";
import { stringify } from "yaml";
import { chapterClueUses, chapterPlan, flatten, volumeRules, volumeChecks, type OutlineNode, type Scope, type Proposal, type State } from "../lib/outline/fields";
import type { openOutline,reviewExpansion } from "../lib/outline/planning";
import { channelNames } from "../lib/model/channel-info";
import { ContextPreview,type Preview } from "./context-preview";
import { ModelChoices,useModelChoices,useModelTask,type ModelDefaults,writing } from "./model-task";
import { TextDifference } from "./scene-review";
import { ChapterFields } from "./chapter-fields";
import { PlannedClues,type ClueCard } from "./planned-clues";
import { temporaryClueId,type PlannedClue } from "../lib/foreshadow";

export type OutlineView=Awaited<ReturnType<typeof openOutline>>;
type Props={workshop?:string;book:string;view:OutlineView;node:OutlineNode;defaults:ModelDefaults;codexModel:string;saved:(view:OutlineView)=>void};
type Card=Proposal & {accepted:boolean;opinion:string;source:string};
type Confirmation=Awaited<ReturnType<typeof reviewExpansion>>;
function defaultsFor(view:OutlineView,n:OutlineNode){
  const rules=volumeRules(n.body),previous=flatten(view.tree).filter(c=>c.kind==="章"&&c.volume<n.n).map(c=>c.n);
  const first=n.children.find(c=>!c.started)?.n??Math.max(0,...previous,...n.children.map(c=>c.n))+1;
  const end=Math.max(first,...rules.segments.map(s=>s.last),...n.children.map(c=>c.n));
  return {start:first,end,count:available(n,first,end,false),confirmed:false};
}
function available(n:OutlineNode,start:number,end:number,confirmed:boolean){
  return Math.max(0,end-start+1-n.children.filter(c=>c.n>=start&&c.n<=end&&(c.started||(!confirmed&&c.state==="已确认"))).length);
}
function Checks({node,view,cards,clues}:{node:OutlineNode;view:OutlineView;cards:Card[];clues:ClueCard[]}){
  const [only,setOnly]=useState(false);
  const plans=new Map(node.children.map(c=>[c.n,c.plan!]));
  for(const card of cards)if(card.plan&&(!only||card.accepted))plans.set(card.n,card.plan);
  const numbers=[...plans.keys()],seg=volumeRules(node.body).segments;
  const report=volumeChecks([...plans.values()],view.ledger,node.body,Math.min(...numbers,...seg.map(s=>s.first)),Math.max(...numbers,...seg.map(s=>s.last)),
    clues.filter(c=>!only||c.accepted).map(c=>c.clue));
  return <section className="preview-block stack"><h3>整卷检查</h3>
    <label className="check-row"><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/>只把勾选接受的提案计入检查</label>
    <div><strong>卷纲各段承接</strong>{report.coverage.map(r=><p key={r.name}>{r.name} · {r.chapters.length?"第 "+r.chapters.join("、")+" 章":"尚无章承接"}{r.outside.length?"；第 "+r.outside.join("、")+" 章标了本段但不在其章号范围内":""}</p>)}{!report.coverage.length&&<p>未识别到分段章号表，请对照卷纲人工核对。</p>}</div>
    <div><strong>本卷计划回收的伏笔（含新提案）</strong>{report.recovery.map(r=><p key={r.id}>{r.id} · 第 {r.chapter} 章 · {r.placed?"已安排回收":"缺少回收落点"}</p>)}{!report.recovery.length&&<p>本卷尚无指定回收章的伏笔。</p>}</div>
    <div><strong>连续轻重</strong><p>{report.rhythm.join("；")||"没有连续三章同为一种轻重。"}</p></div></section>;
}
function Version({book,view,node,scope,defaults,codexModel,saved,label,workshop}:{scope:Scope;label:string}&Props){
  const choice=useModelChoices(),job=useModelTask();
  const [preview,setPreview]=useState<Preview|null>(null),[batch,setBatch]=useState(""),[origin,setOrigin]=useState("");
  const [cards,setCards]=useState<Card[]>([]),[raw,setRaw]=useState(""),[note,setNote]=useState(""),[revise,setRevise]=useState(false);
  const [clues,setClues]=useState<ClueCard[]>([]),[reserved,setReserved]=useState<string[]>([]);
  const [review,setReview]=useState<Confirmation|null>(null),[state,setState]=useState<State>("草案"),[insert,setInsert]=useState(scope.start);
  const chapter=node.kind==="卷",kind=chapter?"章":node.kind==="部"?"卷":"部";
  const existing=(n:number)=>flatten(view.tree).find(c=>c.kind===kind&&c.n===n);
  const lockReason=(p:Proposal)=>{
    if(existing(p.n)?.state==="已锁定")return "此节点已锁定，请先手动解锁。";
    if(p.upper && view.tree.state==="已锁定"){
      const old=Object.keys(view.ownership).filter(v=>view.ownership[v]===p.n).map(Number);
      if(kind==="卷"?view.ownership[p.n]!==node.n:JSON.stringify(old.sort((a,b)=>a-b))!==JSON.stringify([...p.upper.包含卷].sort((a,b)=>a-b)))
        return "这会改变已锁定全书的卷归属，请先解锁全书。";
    }
    return "";
  };
  function update(i:number,patch:Partial<Card>){setReview(null);setCards(cs=>cs.map((c,j)=>i===j?{...c,accepted:false,...patch}:c));}
  function prepare(rework:boolean){void job.work(async()=>{
    const items=cards.filter(c=>c.opinion.trim()).map(c=>({proposal:c,opinion:c.opinion}));
    const v=await writing({action:"expandPreview",book,workshop,snapshot:view.id,key:node.key,channel:choice.channel,model:choice.model,effort:choice.effort,scope,
      revise:rework?{id:batch,items,clues:clues.map(c=>c.clue),reserved}:undefined});
    setPreview(v);setRevise(rework);setReview(null);
  });}
  function send(){void job.work(async()=>{
    const v=preview!;
    try{
      const r=await job.generate({action:"expandSend",book,id:v.id});
      setRaw(r.raw);
      if(r.warning){job.setMessage(r.warning+" 已保留原文，未改动现有提案。");return;}
      const fresh:Card[]=r.proposals.map((p:Proposal)=>({...p,accepted:false,opinion:"",source:channelNames[v.channel]+" · "+r.model}));
      const added:ClueCard[]=r.clues.map((clue:PlannedClue)=>({clue,accepted:false}));
      setClues(cs=>revise?[...cs,...added]:added);
      setReserved(ids=>[...(revise?ids:[]),...added.map(c=>c.clue.临时编号)]);
      if(revise)setCards(cs=>cs.map(c=>fresh.find(f=>f.n===c.n)??c));
      else{setBatch(v.id);setCards(fresh);setOrigin(channelNames[v.channel]+" · "+r.model);}
      setNote(r.note);job.setMessage(revise?"所选行已按意见再改，其余提案不变。":"提案尚未写入，请逐项核对。");
    }finally{setPreview(null);}
  });}
  const selected=cards.filter(c=>c.accepted&&!lockReason(c));
  const chosenClues=clues.filter(c=>c.accepted).map(c=>c.clue);
  const available=new Set([...view.ledger.map(r=>r.ID),...chosenClues.map(c=>c.临时编号)]);
  const knownTemporary=new Set(reserved);
  const uses=(c:Card)=>c.plan?chapterClueUses(c.plan,knownTemporary):[];
  const missing=(c:Card)=>uses(c).filter(({id})=>!available.has(id));
  const missingSelected=selected.some(c=>missing(c).length);
  return <section className="panel stack"><h3>{label}{origin?" · "+origin:""}</h3>
    {!preview && <fieldset className="outline-fields stack" disabled={job.busy}><legend>生成设置</legend>
      <ModelChoices {...choice} defaults={defaults} codexModel={codexModel}/>
      <button onClick={()=>prepare(false)}>{cards.length?"整表重来 · 重新预览":"预览上下文"}</button></fieldset>}
    {preview&&<ContextPreview fixedMaterials view={preview} busy={job.busy} close={()=>setPreview(null)} send={send} sendLabel={revise?"按意见再改":"生成规划提案"} closeLabel="返回规划"/>}
    {job.progress}{job.message&&<p className="hint" role="status">{job.message}</p>}
    {raw&&<details><summary>查看本次模型原文</summary><pre className="source">{raw}</pre></details>}
    {batch&&!preview&&<fieldset className="outline-fields stack" disabled={job.busy}><legend>逐项核对</legend>
      {chapter&&<PlannedClues key={batch} cards={clues} onChange={next=>{setClues(next);setReview(null);}}/>}
      {chapter&&<div className="preview outline-table"><table><caption>章纲提案表</caption>
        <thead><tr>{["章","章名与段","功能","轻重","伏笔","揭示","采用"].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{cards.map(c=>c.plan&&<tr key={c.n} className={lockReason(c)?"locked-proposal":""}><th><a href={"#proposal-"+label+c.n}>{c.n}</a></th>
          <td>{c.plan.章名}<br/><small>{c.plan.段}</small></td><td>{c.plan.功能.join("、")}</td><td>{c.plan.轻重}</td>
          <td>{(["新埋","推进","回收"] as const).filter(k=>c.plan!.伏笔[k].length).map(k=>k+" "+c.plan!.伏笔[k].join("、")).join("；")||"无"}</td>
          <td>{c.plan.揭示}</td><td>{lockReason(c)?"需解锁":c.accepted?"已选":"未选"}</td></tr>)}</tbody></table></div>}
      {chapter && <Checks node={node} view={view} cards={cards} clues={clues}/>}
      {note&&<details open><summary>模型的{chapter?"整卷检查":"规划说明"}</summary><p className="prose-text">{note}</p></details>}
      {cards.map((c,i)=>{
        const old=existing(c.n),locked=lockReason(c),before=chapter?old?.plan:old?.body,after=c.plan??c.upper?.大纲;
        return <article key={c.n} id={"proposal-"+label+c.n} className={"preview-block stack "+(locked?"locked-proposal":"")}><h4>第 {c.n} {kind} · {c.plan?.章名??c.upper?.名称} · {old?"修改":"新增"}</h4>
          <small>{c.source}</small>
          {locked&&<strong className="notice">{locked}</strong>}
          {missing(c).map(({field,id})=><p key={field+id} className="notice">第 {c.n} 章“{field}”引用的 {id} {temporaryClueId.test(id)?"未接受或已移除。请接受对应新伏笔，或改掉章纲里的引用。":"不在本书账本中，请修改引用。"}</p>)}
          <details><summary>编辑提案与查看差异</summary>{c.plan?<ChapterFields plan={c.plan} onChange={plan=>update(i,{plan})}/>:
            c.upper&&<div className="stack"><label>名称<input value={c.upper.名称} onChange={e=>update(i,{upper:{...c.upper!,名称:e.target.value}})}/></label>
              {kind==="部"&&<label>包含卷号（用顿号隔开）<input key={c.n+"vol"+c.basis} defaultValue={c.upper.包含卷.join("、")} onChange={e=>update(i,{upper:{...c.upper!,包含卷:e.target.value.split(/[、，,\s]+/).filter(Boolean).map(Number)}})}/></label>}
              <label>大纲<textarea rows={7} value={c.upper.大纲} onChange={e=>update(i,{upper:{...c.upper!,大纲:e.target.value}})}/></label></div>}
            <TextDifference before={typeof before==="string"?before:before?stringify(before):""} after={typeof after==="string"?after:stringify(after)}/></details>
          {c.plan&&<p>{c.plan.梗概}</p>}{c.upper&&<p className="prose-text">{c.upper.大纲}</p>}
          <small>依据：{c.basis}</small>{c.suggestion&&<p className="hint">建议新增设定（不写入）：{c.suggestion}</p>}
          <label className="check-row"><input type="checkbox" disabled={!!locked} checked={c.accepted&&!locked} onChange={e=>update(i,{accepted:e.target.checked})}/>接受第 {c.n} {kind}</label>
          <label>给这一{kind}的再改意见<input value={c.opinion} onChange={e=>update(i,{opinion:e.target.value})}/></label>
          <button onClick={()=>{setCards(cs=>cs.filter(v=>v!==c));setReview(null);}}>从提案表移除（不删原稿）</button></article>;
      })}
      <button disabled={!cards.some(c=>c.opinion.trim())} onClick={()=>prepare(true)}>只再改填了意见的行</button>
    </fieldset>}
    {batch&&!preview&&<fieldset className="outline-fields stack" disabled={job.busy}><legend>采用提案</legend>
      <div className="actions"><label>要插入的{kind}号<input type="number" min={1} value={insert||""} onChange={e=>setInsert(+e.target.value)}/></label>
      <button onClick={()=>void job.work(async()=>{
        const old=existing(insert);
        if(!Number.isInteger(insert)||insert<1||cards.some(c=>c.n===insert)||(chapter&&(insert<scope.start||insert>scope.end||old?.started||old?.state==="已确认"&&!scope.confirmed)))
          throw new Error("请选择本次可规划且表中没有的编号。");
        const entry=chapter?{plan:old?.plan??chapterPlan({章名:"待定"},insert)}:{upper:{编号:insert,名称:"待定",大纲:old?.body??"",包含卷:[]}};
        setCards(cs=>[...cs,{...entry,n:insert,basis:"作者手工插入",source:"手工提案",suggestion:"",accepted:false,opinion:""}].sort((a,b)=>a.n-b.n));setReview(null);
      })}>插入一行</button></div>
      <label>章纲或新大纲的写入状态<select value={state} onChange={e=>{setState(e.target.value as State);setReview(null);}}><option>草案</option><option>已确认</option></select></label>
      {missingSelected&&<p className="notice">所选章纲有未解决的伏笔引用，不能写入。</p>}
      <button disabled={(!selected.length&&!chosenClues.length)||missingSelected} onClick={()=>void job.work(async()=>setReview(await writing({action:"expandReview",book,id:batch,rows:selected,state,clues:chosenClues})))}>
        核对写入差异（{selected.length} 项{chosenClues.length?"，另有 "+chosenClues.length+" 条新伏笔":""}）</button>
      {review&&<div className="confirmation stack"><h4>最后确认 · {review.count} 项大纲{review.additions.length?"，新增 "+review.additions.length+" 条计划伏笔":""}</h4>
        <p>{review.files.join("、")}</p>
        {review.additions.map(({temp,row})=><article className="preview-block" key={temp}><strong>{temp} → {row.ID} · 新增到伏笔账本</strong>
          <p>{row.内容}</p><p>状态：计划（尚未埋设） · 重要度：{row.重要度} · 关联谜团：{row.关联谜团||"无"}</p>
          <p>{row.埋设} · 推进章：{row.计划推进章.join("、")||"无"} · 回收章：{row.计划回收章??"待定"}</p>
          <p>依据：{row.依据}</p><p>所选章纲将同步替换编号：{selected.filter(c=>uses(c).some(use=>use.id===temp)).map(c=>"第 "+c.n+" 章").join("、")||"没有引用此编号的所选章纲"}</p></article>)}
        {chapter?<><strong>已有伏笔计划的变动</strong>{review.ledger.length?review.ledger.map(v=><div key={v.id+v.field}>{v.id} · {v.field}：{v.before} → {v.after}</div>):<p>已有伏笔计划无变化。</p>}</>:
          <><strong>全书的卷归属</strong>{[...new Set([...Object.keys(view.ownership),...Object.keys(review.mapping)])].map(v=><p key={v}>第 {v} 卷：{view.ownership[v]?"第 "+view.ownership[v]+" 部":"未分配"} → {review.mapping[v]?"第 "+review.mapping[v]+" 部":"未分配"}</p>)}</>}
        <button className="primary" onClick={()=>void job.work(async()=>saved(await writing({action:"expandCommit",book,token:review.token})))}>确认一起写入</button></div>}
    </fieldset>}
  </section>;
}
export function OutlineExpansion(props:Props){
  const {node,view}=props,chapter=node.kind==="卷";
  const [scope,setScope]=useState(()=>defaultsFor(view,node)),[two,setTwo]=useState(false);
  function change(part:Partial<Scope>){const next={...scope,...part};next.count=available(node,next.start,next.end,next.confirmed);setScope(next);}
  return <section className="stack"><h2>{chapter?"展开章纲":node.kind==="全书"?"全书展开为部":"部展开为卷"}</h2>
    {chapter && <fieldset className="outline-fields stack"><legend>规划范围</legend><div className="thread-fields">
      {([["start","起始章"],["end","结束章"],["count","规划章数"]] as const).map(([k,label])=><label key={k}>{label}<input type="number" min={1} value={scope[k]||""}
        onChange={e=>k==="count"?setScope({...scope,count:+e.target.value}):change({[k]:+e.target.value})}/></label>)}</div>
      <label className="check-row"><input type="checkbox" checked={scope.confirmed} onChange={e=>change({confirmed:e.target.checked})}/>一起重规划已确认但未动笔的章</label>
      <small>已动笔章仅作前文参照。默认保留已确认章{node.children.filter(c=>!c.started&&c.state==="已确认").map(c=>" · 第 "+c.n+" 章").join("")}。</small></fieldset>}
    <label className="check-row"><input type="checkbox" checked={two} onChange={e=>setTwo(e.target.checked)}/>出两个版本对比（可分别选通道）</label>
    <div className={two?"compare":"stack"} key={JSON.stringify(scope)}><Version {...props} scope={scope} label="方案一"/>{two&&<Version {...props} scope={scope} label="方案二"/>}</div>
    <a href={"/books/"+props.book+"/logs"}>查看调用日志</a>
  </section>;
}
