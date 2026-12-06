"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ContextPreview,type Preview } from "./context-preview";
import { writing,useModelTask } from "./model-task";
import type { Ballot,Side,Scores } from "../lib/desk/blind-records";
import type { Consent } from "../lib/context/isolation";
type Active={id:string;甲:string;乙:string};
type Pick={id:string;selected:number[];consent?:Consent};
export function BlindReview({book,scene,channel,model,effort,enabled,retest,initial,refresh}:{book:string;scene:string;channel:string;model:string;effort:string;enabled:boolean;retest:boolean;initial:Active|null;refresh:()=>Promise<void>}){
  const [pair,setPair]=useState<Preview[]>([]),[picks,setPicks]=useState<Pick[]>([]),[active,setActive]=useState(initial);
  const [outcome,setOutcome]=useState<Ballot["总体"]|"">(""),[adopt,setAdopt]=useState<Side>("甲");
  const [scores,setScores]=useState({甲:{} as Scores,乙:{} as Scores});
  const [revealed,setRevealed]=useState(""),job=useModelTask(),router=useRouter();
  const open=async()=>{
    const result=await writing({book,sceneId:scene,action:"blindPreview",channel,model,effort});
    setPair(result.pair??[]);setPicks([]);setActive(result.active??null);setRevealed("");setOutcome("");setScores({甲:{} as Scores,乙:{} as Scores});
  };
  const index=picks.length,view=pair[index];
  async function confirm(selected:number[],consent?:Consent){
    const next=[...picks,{id:view.id,selected,consent}];
    if(next.length===1){setPicks(next);return;}
    setActive(await job.generate({book,sceneId:scene,action:"blindGenerate",picks:next}));setPair([]);setPicks([]);
  }
  return <section className="stack">
    {!view&&!active&&<button disabled={job.busy||!enabled} onClick={()=>void job.work(open)}>{retest?"对比生成（复测，不改定稿）":"对比生成"}</button>}
    {view&&<><p>对比生成 · 核对第 {index+1}/2 份资料。两版将使用同一型号，评分时的甲乙顺序另行随机。</p>
      <ContextPreview key={view.id} book={book} view={view} busy={job.busy} close={()=>{setPair([]);setPicks([]);}}
        restore={(levels,whole)=>void job.work(async()=>{
          const updated=await writing({action:"preview",previousId:view.id,book,chapter:Number(scene.split("-")[0]),sceneId:scene,purpose:"生成正文",mode:index?"检索":"全量",channel,model,effort,restored:levels,whole});
          setPair(pair.map((v,i)=>i===index?updated:v));
        })} send={(selected,consent)=>void job.work(()=>confirm(selected,consent))} sendLabel={index?"确认并生成两版":"确认这份资料，核对下一份"}/></>}
    {active&&<><h3>甲乙盲评</h3><div className="compare">{(["甲","乙"] as const).map(side=><article key={side}><h4>{side}</h4>
      <div className="prose-text">{active[side]}</div>{(["风格","连贯","设定准确","人物声音"] as const).map(k=><label key={k}>{k}
        <select value={scores[side][k]??""} onChange={e=>setScores({...scores,[side]:{...scores[side],[k]:Number(e.target.value)}})}>
          <option value="">请选择</option>{[1,2,3,4,5].map(v=><option key={v}>{v}</option>)}</select></label>)}</article>)}</div>
      <label>总体选择<select value={outcome} onChange={e=>setOutcome(e.target.value as Ballot["总体"])}><option value="">请选择</option>{["甲更好","乙更好","差不多"].map(v=><option key={v}>{v}</option>)}</select></label>
      {outcome==="差不多"&&<label>更愿意采用哪一版<select value={adopt} onChange={e=>setAdopt(e.target.value as Side)}><option>甲</option><option>乙</option></select></label>}
      <button disabled={job.busy||!outcome||Object.values(scores).some(s=>Object.values(s).filter(Boolean).length!==4)} onClick={()=>void job.work(async()=>{
        const r=await writing({action:"blindSubmit",book,sceneId:scene,id:active.id,ballot:{...scores,总体:outcome,采用:outcome==="差不多"?adopt:outcome[0]}});
        setActive(null);setRevealed("检索版是"+r.retrieved+"，全量版是"+(r.retrieved==="甲"?"乙":"甲")+"。"+(r.changed?"原稿已变化，本次只记录评分，没有改动正文。":r.retest?"已记录复测，未改动定稿。":"已记录评分，选中的正文已进入待审，另一稿已归入历史。"));await refresh();router.refresh();
      })}>{retest?"提交评分并揭晓":"提交评分、揭晓并选定稿"}</button></>}
    {job.progress}{job.message&&<p className="notice" role="status">{job.message}</p>}{revealed&&<p className="hint" role="status">{revealed}</p>}</section>;
}
