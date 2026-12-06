"use client";
import { useState, type ReactNode } from "react";
import { parse, stringify } from "yaml";

// 收敛的结构化结果用普通中文表单调整，不要求作者编辑文件格式。
export function WorkshopDraft({source,disabled,change}:{source:string;disabled:boolean;change:(text:string)=>void}){
  const [draft,setDraft]=useState<unknown>(()=>{try{return parse(source);}catch{return null;}});
  function field(label:string,value:unknown,update:(v:unknown)=>void):ReactNode{
    if(value && typeof value==="object"){
      const entries=Object.entries(value);
      return <fieldset className="stack" key={label}><legend>{label}</legend>{entries.length?entries.map(([key,v])=>field(Array.isArray(value)?"第 "+(Number(key)+1)+" 项":key==="POV"?"叙述视角":key,v,child=>{
        const next=Array.isArray(value)?value.map((item,i)=>String(i)===key?child:item):{...value,[key]:child};update(next);
      })):<span>无</span>}</fieldset>;
    }
    return <label key={label}>{label}<textarea rows={String(value??"").includes("\n")?4:2} value={String(value??"")} onChange={e=>update(e.target.value)}/></label>;
  }
  if(!draft||typeof draft!=="object")return <p className="notice">没有读出这一步的完整决定，请重新收敛。</p>;
  return <fieldset disabled={disabled} className="stack">{field("本次提案",draft,next=>{setDraft(next);change(stringify(next,{lineWidth:0}));})}</fieldset>;
}
