"use client";
import { useEffect,useState } from "react";
import { actions,list,roles,type ChapterPlan } from "../lib/outline/fields";

function Names({label,values,onChange}:{label:string;values:string[];onChange:(v:string[])=>void}){
  const [text,set]=useState(values.join("、"));
  useEffect(()=>{set(current=>list(current).join("、")===values.join("、")?current:values.join("、"));},[values]);
  return <label>{label}<input value={text} placeholder="多项用顿号隔开" onChange={e=>{set(e.target.value);onChange(list(e.target.value));}}/></label>;
}
export function ChapterFields({plan,onChange,readOnly=false}:{plan:ChapterPlan;onChange:(p:ChapterPlan)=>void;readOnly?:boolean}){
  const set=(key:keyof ChapterPlan,value:unknown)=>onChange({...plan,[key]:value});
  return <fieldset className="outline-fields stack" disabled={readOnly}><legend>第 {plan.章} 章章纲</legend>
    <div className="settings-row">{(["章名","段"] as const).map(k=><label key={k}>{k}<input value={plan[k]} onChange={e=>set(k,e.target.value)}/></label>)}</div>
    <div><strong>功能</strong><div className="actions">{roles.map(v=><label className="check-row" key={v}><input type="checkbox" checked={plan.功能.includes(v)}
      onChange={e=>set("功能",e.target.checked?[...plan.功能,v]:plan.功能.filter(s=>s!==v))}/>{v}</label>)}</div></div>
    <label>梗概<textarea rows={4} value={plan.梗概} onChange={e=>set("梗概",e.target.value)}/></label>
    <div className="settings-row"><label>风格侧重<input value={plan.风格侧重} onChange={e=>set("风格侧重",e.target.value)}/></label>
      <label>轻重<select value={plan.轻重} onChange={e=>set("轻重",e.target.value)}>{["","轻","中","重"].map(v=><option key={v} value={v}>{v||"待定"}</option>)}</select></label></div>
    <Names label="出场人物" values={plan.出场} onChange={v=>set("出场",v)}/>
    <div className="thread-fields">{actions.map(k=><Names label={"伏笔 · "+k} key={k} values={plan.伏笔[k]} onChange={v=>set("伏笔",{...plan.伏笔,[k]:v})}/>)}</div>
    <div className="settings-row"><label>揭示层级<select value={plan.揭示} onChange={e=>set("揭示",e.target.value)}>
      {[...new Set(["","L0","L1","L2","L3","L4","L5","L∞",plan.揭示])].map(v=><option key={v} value={v}>{v||"待定"}</option>)}</select></label>
      <label>计划字数<input value={plan.计划字数} onChange={e=>set("计划字数",/^\d+$/.test(e.target.value)?Number(e.target.value):e.target.value)}/></label></div>
    <label>章末钩子<textarea rows={2} value={plan.章末钩子} onChange={e=>set("章末钩子",e.target.value)}/></label>
  </fieldset>;
}
