"use client";
import { useState } from "react";
import type { PlannedClue } from "../lib/foreshadow";

export type ClueCard={clue:PlannedClue;accepted:boolean};
function ClueEditor({card,change,remove}:{card:ClueCard;change:(card:ClueCard)=>void;remove:()=>void}){
  const {clue}=card;
  const [steps,setSteps]=useState(clue.计划推进章.join("、"));
  function edit(patch:Partial<PlannedClue>){change({clue:{...clue,...patch},accepted:false});}
  return <article className="preview-block stack">
    <h4>{clue.临时编号} · {clue.内容}</h4>
    <details><summary>修改伏笔计划</summary><div className="stack">
      <label>内容<textarea value={clue.内容} onChange={e=>edit({内容:e.target.value})}/></label>
      <div className="settings-row"><label>重要度<select value={clue.重要度} onChange={e=>edit({重要度:e.target.value as PlannedClue["重要度"]})}>
        {["高","中","低"].map(v=><option key={v}>{v}</option>)}</select></label>
        <label>关联谜团（可空）<input value={clue.关联谜团} onChange={e=>edit({关联谜团:e.target.value})}/></label></div>
      <div className="thread-fields"><label>计划埋设章<input type="number" min={1} value={clue.计划埋设章||""} onChange={e=>edit({计划埋设章:Number(e.target.value)})}/></label>
        <label>计划推进章（用顿号隔开）<input value={steps} onChange={e=>{setSteps(e.target.value);
          edit({计划推进章:e.target.value.split(/[、，,\s]+/).filter(Boolean).map(Number)});}}/></label>
        <label>计划回收章（可空）<input type="number" min={1} value={clue.计划回收章??""} onChange={e=>edit({计划回收章:e.target.value?Number(e.target.value):null})}/></label></div>
      <label>依据<textarea value={clue.依据} onChange={e=>edit({依据:e.target.value})}/></label>
    </div></details>
    <p>{clue.重要度}重要度 · 第 {clue.计划埋设章||"？"} 章埋设 · 推进章 {clue.计划推进章.join("、")||"待定"} · 回收章 {clue.计划回收章??"待定"}</p>
    <label className="check-row"><input type="checkbox" checked={card.accepted} onChange={e=>change({...card,accepted:e.target.checked})}/>接受新伏笔 {clue.临时编号}</label>
    <button onClick={remove}>从方案移除 {clue.临时编号}</button>
  </article>;
}
export function PlannedClues({cards,onChange}:{cards:ClueCard[];onChange:(cards:ClueCard[])=>void}){
  return <section className="stack"><h3>计划新伏笔</h3>
    <p>{cards.length?"这里只作规划。确认写入时分配正式编号，不会记作已埋。":"本方案没有待写入的新伏笔。"}</p>
    {cards.map((card,i)=><ClueEditor key={card.clue.临时编号} card={card}
      change={next=>onChange(cards.map((v,j)=>i===j?next:v))} remove={()=>onChange(cards.filter((_,j)=>i!==j))}/>)}</section>;
}
