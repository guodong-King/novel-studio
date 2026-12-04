"use client";
import { useEffect, useRef, useState } from "react";
import { diffChars } from "diff";
import { parseFeedback } from "../lib/desk/feedback";
import { resultHeader,resultMarkdown,type ResultRow,type Replacement,type SelectionNote } from "../lib/desk/proposals";
import type { ReviewBase } from "../lib/desk/review";

export type ChangeSet = {id:string;raw:string;warning:string;untouched:string;items:(Replacement & {at:number})[]};
export interface Report {rows:ResultRow[];raw:string;base:ReviewBase}
export function TextDifference({before,after}:{before:string;after:string}) {
  return <div className="prose-text review-diff">{diffChars(before,after).map((part,i)=>part.added?<ins key={i}>{part.value}</ins>:
    part.removed?<del key={i}>{part.value}</del>:<span key={i}>{part.value}</span>)}</div>;
}
export function ChangeList({proposal,busy,apply}:{proposal:ChangeSet;busy:boolean;apply:(indexes:number[])=>void}) {
  const [choices,set]=useState<Record<number,"接受"|"拒绝">>({});
  const panel=useRef<HTMLElement>(null);
  useEffect(()=>{panel.current?.scrollIntoView({block:"start"});},[proposal.id]);
  const accepted=proposal.items.flatMap((_,i)=>choices[i]==="接受"?[i]:[]);
  return <section className="stack review-box" ref={panel}><h3>修改提案</h3>{proposal.warning && <p className="notice">{proposal.warning}</p>}
    <details open={!!proposal.warning}><summary>模型完整原文</summary><pre className="source">{proposal.raw}</pre></details>
    {proposal.items.length>0 && <button disabled={busy} onClick={()=>set(Object.fromEntries(proposal.items.map((p,i)=>[i,p.at>=0?"接受":"拒绝"])))}>全部接受可定位的</button>}
    {proposal.items.map((p,i)=><section key={i} className="review-item"><h4>第 {i+1} 处 · {choices[i]??"待决定"}</h4>
      {p.at<0 && <><p className="notice">原文对不上，无法自动替换（也可能超出选段）。</p>
        <details><summary>查看可手动复制的新文</summary><textarea aria-label="可手动复制的新文" readOnly value={p.revised} onFocus={e=>e.target.select()}/></details></>}
      <TextDifference before={p.original} after={p.revised}/><p>{p.reason}</p><div className="actions">
        <button disabled={busy||p.at<0} onClick={()=>set({...choices,[i]:"接受"})}>接受</button><button disabled={busy} onClick={()=>set({...choices,[i]:"拒绝"})}>拒绝</button></div>
    </section>)}
    <h4>没有改的意见</h4><div className="prose-text">{proposal.untouched||"未提供"}</div>
    {proposal.items.length>0 && <button className="primary" disabled={busy||!accepted.length} onClick={()=>apply(accepted)}>应用已接受的修改（{accepted.length}）</button>}
  </section>;
}

export function SelectableBody({body,enabled,busy,preview}:{body:string;enabled:boolean;busy:boolean;preview:(note:SelectionNote)=>void}) {
  const [selection,set]=useState<{start:number;text:string}|null>(null),[instruction,setInstruction]=useState("");
  const text=body.replace(/\r\n/g,"\n");
  function capture(el:HTMLElement){
    if(!enabled)return;
    const sel=window.getSelection();if(!sel?.rangeCount||sel.isCollapsed)return;
    const range=sel.getRangeAt(0);
    if(!el.contains(range.startContainer)||!el.contains(range.endContainer))return;
    const prefix=range.cloneRange();prefix.selectNodeContents(el);prefix.setEnd(range.startContainer,range.startOffset);
    const selected=range.toString();if(selected.trim()){set({start:prefix.toString().length,text:selected});setInstruction("");}
  }
  return <>{enabled&&<small className="muted">选中正文中的文字，可以只修改那一段。</small>}
    <article className="prose-text" tabIndex={enabled?0:undefined} onPointerUp={e=>capture(e.currentTarget)} onKeyUp={e=>capture(e.currentTarget)}>{text||"还没有选定正文。"}</article>
    {selection && enabled && <section className="hint stack selection-note" role="dialog" aria-label="选段修改" onKeyDown={e=>{if(e.key==="Escape")set(null);}}><h4>选段修改</h4><blockquote className="prose-text">{selection.text}</blockquote>
      <label>对这段的修改意见<textarea value={instruction} onChange={e=>setInstruction(e.target.value)}/></label><div className="actions">
        <button disabled={busy||!instruction.trim()} onClick={()=>{preview({...selection,instruction});set(null);}}>预览选段修改</button><button onClick={()=>set(null)}>取消选段</button></div></section>}</>;
}

export function FeedbackForm({source,editable,busy,save,revise,generateReport,manualReport,canMark}:{source:string;editable:boolean;busy:boolean;canMark:boolean;
  save:(answers:string[],extra:string)=>Promise<void>;revise:()=>void;generateReport:()=>void;manualReport:()=>void}) {
  const {questions,rounds}=parseFeedback(source);
  const [answers,setAnswers]=useState(()=>questions.map(()=>"")),[extra,setExtra]=useState("");
  const dirty=answers.some(a=>a.trim())||!!extra.trim();
  const [confirming,setConfirming]=useState(false);
  return <section className="stack"><h3>反馈问题</h3>
    {editable ? <>{questions.map((q,i)=><label key={i} className="prose-text">{q}
      <textarea rows={2} aria-label={"第 "+(i+1)+" 题回答"} value={answers[i]??""} onChange={e=>setAnswers(questions.map((_,n)=>n===i?e.target.value:answers[n]??""))}/></label>)}
      <label>追加意见<textarea value={extra} onChange={e=>setExtra(e.target.value)} rows={3}/></label>
      <button disabled={busy||!dirty} onClick={()=>void save(answers,extra)}>保存第 {(rounds.at(-1)?.number??0)+1} 轮意见</button>
      {rounds.length>0 && <details><summary>查看已保存的回答与修改记录（{rounds.length} 轮）</summary><pre className="source">{source}</pre></details>}
      <button disabled={busy||dirty||!rounds.length} onClick={revise}>根据反馈修改</button>
      {dirty && <small className="muted">保存本轮意见后，可以生成修改提案或标记通过。</small>}
      {canMark && (!confirming || dirty) && <button className="primary" disabled={busy||dirty} onClick={()=>setConfirming(true)}>标记通过</button>}
      {canMark && confirming && !dirty && <section className="confirmation stack"><strong>确定这场可以通过？</strong>
        <p>先整理反馈结果。只有确认写入表格后，状态才会变为已通过。</p>
        <button disabled={busy} onClick={()=>{setConfirming(false);generateReport();}}>确认，预览生成反馈结果</button>
        <button disabled={busy} onClick={()=>{setConfirming(false);manualReport();}}>手写反馈结果，不调用模型</button>
        <button onClick={()=>setConfirming(false)}>取消</button></section>}
      </> : <div className="prose-text">{source||"暂无"}</div>}
  </section>;
}
export function ReportEditor({report,busy,confirm,cancel}:{report:Report;busy:boolean;confirm:(rows:ResultRow[],replace:boolean)=>void;cancel:()=>void}) {
  const [rows,setRows]=useState<ResultRow[]>(report.rows.length?report.rows:[["1","是否通过","通过","—"]]),[replace,setReplace]=useState(false);
  let table="";try{table=resultMarkdown(rows);}catch{/* 尚未填完 */}
  function update(next:ResultRow[]){setRows(next);setReplace(false);}
  return <section className="panel stack"><h2>确认反馈结果</h2>
    {report.raw && <details open={!report.rows.length}><summary>{report.rows.length?"模型原文":"没有识别出完整表格，请参照原文手工填写"}</summary><pre className="source">{report.raw}</pre></details>}
    <div className="table-scroll"><table className="result-editor"><thead><tr>{resultHeader.map(h=><th key={h}>{h}</th>)}<th>操作</th></tr></thead>
      <tbody>{rows.map((row,i)=><tr key={i}>{row.map((c,j)=><td key={j}><textarea aria-label={resultHeader[j]+" 第 "+(i+1)+" 行"} rows={j===0?1:2} value={c}
        onChange={e=>update(rows.map((r,k)=>k===i?r.map((v,n)=>n===j?e.target.value:v) as ResultRow:r))}/></td>)}
        <td><button onClick={()=>update(rows.filter((_,k)=>k!==i))}>移除行</button></td></tr>)}</tbody></table></div>
    <button onClick={()=>update([...rows,[String(rows.length+1),"","","—"]])}>添加一行</button>
    {report.base.result && <><h3>与已有反馈结果对比</h3><TextDifference before={report.base.result} after={table}/>
      <label className="check-row"><input type="checkbox" checked={replace} onChange={e=>setReplace(e.target.checked)}/>我已核对，替换已有反馈结果</label></>}
    <div className="actions"><button className="primary" disabled={busy||!table||!!report.base.result&&!replace} onClick={()=>confirm(rows,replace)}>确认写入并标记已通过</button>
      <button disabled={busy} onClick={cancel}>返回审读，不写入</button></div></section>;
}

