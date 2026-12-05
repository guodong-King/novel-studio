"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { diffChars } from "diff";
import { hasOpinions, type parseFeedback } from "../lib/desk/feedback";
import { resultHeader,resultMarkdown,type ProposalDecisions,type ResultRow,type Replacement } from "../lib/desk/proposals";
import type { ReviewBase } from "../lib/desk/review";

export type ChangeSet = {id:string;raw:string;warning:string;untouched:string;items:(Replacement & {at:number})[]};
export interface Report {rows:ResultRow[];raw:string;base:ReviewBase}
export function TextDifference({before,after}:{before:string;after:string}) {
  return <div className="prose-text review-diff">{diffChars(before,after).map((part,i)=>part.added?<ins key={i}>{part.value}</ins>:
    part.removed?<del key={i}>{part.value}</del>:<span key={i}>{part.value}</span>)}</div>;
}
export function ChangeList({proposal,busy,apply}:{proposal:ChangeSet;busy:boolean;apply:(decisions:ProposalDecisions)=>void}) {
  const [choices,setChoices]=useState<Record<number,"接受"|"再改"|"不改">>({});
  const [opinions,setOpinions]=useState<Record<number,string>>({});
  const panel=useRef<HTMLElement>(null);
  useEffect(()=>{panel.current?.scrollIntoView({block:"start"});},[proposal.id]);
  const accepted=proposal.items.flatMap((_,i)=>choices[i]==="接受"?[i]:[]);
  const rework=proposal.items.flatMap((_,index)=>choices[index]==="再改"?[{index,opinion:opinions[index]??""}]:[]);
  const undecided=proposal.items.filter((_,i)=>!choices[i]).length;
  const missingOpinion=rework.some(r=>!r.opinion.trim());
  return <section className="stack review-box" ref={panel}><h3>修改提案</h3>{proposal.warning && <p className="notice">{proposal.warning}</p>}
    <details open={!!proposal.warning}><summary>模型完整原文</summary><pre className="source">{proposal.raw}</pre></details>
    {proposal.items.length>0 && <button disabled={busy||!proposal.items.some(p=>p.at>=0)} onClick={()=>{
      setChoices(previous=>{
        const next={...previous};
        proposal.items.forEach((p,i)=>{if(p.at>=0)next[i]="接受";});
        return next;
      });
    }}>全部接受可定位的</button>}
    {proposal.items.map((p,i)=><section key={i} className="review-item"><h4>第 {i+1} 处 · {choices[i]??"待决定"}</h4>
      {p.at<0 && <><p className="notice">原文对不上，无法自动替换。</p>
        <details><summary>查看可手动复制的新文</summary><textarea aria-label="可手动复制的新文" readOnly value={p.revised} onFocus={e=>e.target.select()}/></details></>}
      <TextDifference before={p.original} after={p.revised}/><p>{p.reason}</p><div className="actions">
        {(["接受","再改","不改"] as const).map(choice=><button key={choice} aria-pressed={choices[i]===choice}
          className={choices[i]===choice?"primary":undefined} disabled={busy||(choice==="接受"&&p.at<0)}
          onClick={()=>setChoices({...choices,[i]:choice})}>{choice}</button>)}</div>
      {choices[i]==="再改" && <label>再改意见（必填）
        <textarea rows={2} required disabled={busy} aria-label={"第 "+(i+1)+" 处再改意见"} placeholder="这个改法哪里不对？希望怎样改？"
          value={opinions[i]??""} onChange={e=>setOpinions({...opinions,[i]:e.target.value})}/></label>}
    </section>)}
    <h4>没有改的意见</h4><div className="prose-text">{proposal.untouched||"未提供"}</div>
    {proposal.items.length>0 && <div className="stack">
      {undecided>0 && <small className="muted">还有 {undecided} 条未决定，将按不改处理。</small>}
      {missingOpinion && <small className="notice">请填完再改意见。</small>}
      <button className="primary" disabled={busy||missingOpinion||(!accepted.length&&!rework.length)}
        onClick={()=>apply({accepted,rework})}>应用决定</button></div>}
  </section>;
}

export function FeedbackForm({feedback,source,editable,busy,save,revise,generateReport,manualReport,canMark,children}:{feedback:ReturnType<typeof parseFeedback>;source:string;children:ReactNode;editable:boolean;busy:boolean;canMark:boolean;
  save:(answers:string[],extra:string)=>Promise<string>;revise:()=>void;generateReport:()=>void;manualReport:()=>void}) {
  const {questions,rounds,current}=feedback;
  // 批注写入只更新磁盘基线；未提交的表单独立保留，直到作者显式保存成功。
  const [draft,setDraft]=useState<{answers:string[];extra:string}|null>(null);
  const {answers,extra}=draft??current;
  const dirty=answers.some((a,i)=>a!==current.answers[i]) || extra!==current.extra;
  const [confirming,setConfirming]=useState(false);
  return <section className="stack"><h3>反馈问题</h3>
    {editable ? <>{questions.map((q,i)=><label key={i} className="prose-text">{q}
      <textarea rows={2} aria-label={"第 "+(i+1)+" 题回答"} value={answers[i]??""} onChange={e=>setDraft({answers:questions.map((_,n)=>n===i?e.target.value:answers[n]??""),extra})}/></label>)}
      <label>追加意见<textarea aria-label="追加意见" value={extra} onChange={e=>setDraft({answers,extra:e.target.value})} rows={3}/></label>
      <button disabled={busy||!dirty} onClick={async()=>{
        const error=await save(answers,extra);
        if(!error)setDraft(latest=>latest===draft?null:latest);
      }}>保存第 {current.number} 轮意见</button>
      {children}
      {rounds.length>0 && <details><summary>查看已保存的回答与修改记录（{rounds.length} 轮）</summary><pre className="source">{source}</pre></details>}
      <button disabled={busy||dirty||!hasOpinions(current)} onClick={revise}>根据反馈修改</button>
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

