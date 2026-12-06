"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { writing, useModelTask } from "./model-task";
import { ContextPreview, type Preview } from "./context-preview";
import type { getScene, deskIndex } from "../lib/desk";
import type { BeatDraft } from "../lib/desk/format";
import { countBodyWords } from "../lib/word-count";
import { missingInBeats } from "../lib/outline/beat-check";
import type { Purpose } from "../lib/context/payload";
import { splitCandidate } from "../lib/desk/sections";
import { channelNames, effortNames, effortOptions, type ChannelId } from "../lib/model/channel-info";

import { BlindReview } from "./blind-review";
import { BlindProgress,type Progress } from "./blind-progress";
import { ChangeList, FeedbackForm, ReportEditor, type ChangeSet, type Report } from "./scene-review";
import {parseResult} from "../lib/desk/proposals";
import { parseFeedback } from "../lib/desk/feedback";
import { locateAnnotations, type AnnotationChange } from "../lib/desk/annotations";
import { AnnotatedBody, AnnotationList, type AnnotationJump } from "./annotations";

type Scene = Awaited<ReturnType<typeof getScene>>;
type Index = Awaited<ReturnType<typeof deskIndex>>;
export function WritingDesk({book,title,chapters,chapter,initial,preferred,codexModel,blind,progress}:{blind:{id:string;甲:string;乙:string}|null;progress:Progress;book:string;title:string;chapters:Index;chapter:number;initial:Scene|null;preferred:ChannelId;codexModel:string}) {
  const [mode,setMode]=useState("");
  const [channel,setChannel]=useState(""),[model,setModel]=useState(""),[effort,setEffort]=useState("");
  const [reopen,setReopen]=useState(false),[changes,setChanges]=useState<ChangeSet|null>(null);
  const [report,setReport]=useState<Report|null>(null);
  const [excerpt,setExcerpt]=useState(""),[focus,setFocus]=useState("");
  const [jump,setJump]=useState<AnnotationJump|null>(null);
  const available=effortOptions((channel||preferred) as ChannelId,model || codexModel);
  const [scene,setScene]=useState(initial), [beat,setBeat]=useState(initial?.beat ?? "");
  const [target,setTarget]=useState(chapter), [extra,setExtra]=useState("");
  const [view,setView]=useState<Preview|null>(null), [purpose,setPurpose]=useState<Purpose>("起草节拍"),[recent,setRecent]=useState(3);
  const [proposal,setProposal]=useState<BeatDraft|null>(null),[raw,setRaw]=useState("");
  const [picked,setPicked]=useState(initial?.drafts[0]?.name ?? ""),[other,setOther]=useState("");
  const desk="/books/"+book+"/desk", job=useModelTask(), router=useRouter();
  const act=(body:object)=>writing({...body,book});
  const refreshScene=async()=>{if(scene){const s:Scene=await act({action:"scene",sceneId:scene.id});setScene(s);setBeat(s.beat);}};
  const go=(ch:number,id?:string)=>router.push(desk+"?chapter="+ch+(id?"&scene="+encodeURIComponent(id):""));
  const preview=(why:Purpose,n=3,restored:string[]=[],whole=false)=>void job.work(async()=>{
    setView(await act({action:"preview",mode,previousId:view?.id,restored,whole,channel,effort,model,purpose:why,chapter:why==="起草节拍"?target:chapter,
      sceneId:why==="起草节拍"?undefined:scene?.id,reopen,extra:why==="起草节拍"?extra:"",recent:n}));
    setRecent(n);setPurpose(why);
  });
  const canWrite=scene && ["节拍已确认","待审"].includes(scene.status) && beat===scene.beat;
  const current=scene?.drafts.find(v=>v.name===picked);
  const candidate=current && splitCandidate(current.text);
  const comparison=other && scene?.drafts.find(v=>v.name===other);
  const notes=scene?.notes;
  const base=scene && {body:scene.body,status:scene.status,feedback:scene.notes["反馈问题"]??"",result:scene.notes["反馈结果"]??""};
  const feedback=useMemo(()=>parseFeedback(notes?.["反馈问题"]??"",{
    status:scene?.status??"",result:notes?.["反馈结果"]??"",
  }),[notes,scene?.status]);
  const located=useMemo(()=>locateAnnotations(scene?.body??"",feedback.current.annotations),[scene?.body,feedback]);
  const editable=!!scene && (scene.status==="待审" || scene.status==="已通过"&&reopen);
  const reviewStage=scene?.status==="待审" || scene?.status==="已通过";
  const origin=(v:Scene["drafts"][number])=>v.origin?channelNames[v.origin.channel]+" · "+v.origin.model+(v.origin.effort?" · "+effortNames[v.origin.effort]:""):"旧版 · 来源未记录";
  const next=Math.max(0,...chapters.map(c=>c.chapter))+1;
  const numbers=[...new Set([...chapters.map(c=>c.chapter),chapter,next])].sort((a,b)=>a-b);
  const here=chapters.find(c=>c.chapter===chapter);
  const pending=[...(here?.missing??[]),...(here?.scenes??[]).filter(s=>(s.id===scene?.id?scene.status:s.status)!=="已通过").map(s=>s.id)];
  const post=(purpose:string)=>"/books/"+book+"/post?purpose="+encodeURIComponent(purpose)+"&chapter="+chapter+"&scene="+encodeURIComponent(scene?.id??"");
  function captureExcerpt(e:React.SyntheticEvent<HTMLDivElement>){
    if(scene?.status!=="已通过"||reopen)return;
    const selected=window.getSelection();
    if(selected?.rangeCount && e.currentTarget.contains(selected.getRangeAt(0).commonAncestorContainer))setExcerpt(selected.toString().trim());
  }
  function persistBeat(confirm=false) {
    if (!scene) return;
    void job.work(async()=>{
      await act({action:"beat",sceneId:scene.id,beat,confirm,reopen,expectedSource:scene.source});
      await refreshScene();
      job.setMessage(reviewStage?"节拍已保存，正文和审改进度不变。":confirm?"节拍已确认。":"节拍草案已保存。");
    });
  }
  async function saveRoundEdit(command:object,notice:(round:number)=>string):Promise<string> {
    let error="";
    await job.work(async()=>{
      try {
        const r=await act({...command,sceneId:scene!.id,base:{...base,source:scene!.source},reopen});
        // 本页写入成功，推进文件基线，但保留尚未保存的节拍输入。
        setScene(prev=>prev && {...prev,source:r.source,notes:{...prev.notes,反馈问题:r.feedback}});
        job.setMessage(notice(r.round));
      } catch(e) {
        error=e instanceof Error?e.message:"本轮意见未保存。";
        job.setMessage(error);
      }
    });
    return error;
  }
  const persistAnnotation=(change:AnnotationChange)=>saveRoundEdit({action:"annotation",change},
    ()=>change.kind==="delete"?"已删除批注。":"批注已保存。");
  function submit(selected:number[],consent?:{skipEmpty?:boolean;allowLeaks?:boolean}) { void job.work(async()=>{
    const result=await job.generate({action:"send",book,id:view!.id,selected,...consent});
    setView(null);
    if(purpose==="起草节拍"){setRaw(result.text);setProposal(result.proposal||null);job.setMessage(result.warning||"节拍草案已返回，尚未写入书稿。");}
    else if(purpose==="局部修改"){setChanges(result.changeSet);job.setMessage("修改提案已返回，尚未写入正文。");}
    else if(purpose==="反馈结果"){setReport(result.report);job.setMessage("请核对反馈结果，确认后才会标记通过。");}
    else {await refreshScene();setPicked(result.draft);setOther("");job.setMessage("候选版本已保存，当前正文没有改变。");}
  });}
  return <main className="document-page stack">
    <nav className="desk-nav"><a href={"/books/"+book}>← 作品页</a><a href={"/books/"+book+"/logs"}>调用日志</a></nav>
    <div className="shelf-heading"><div><h1>《{title}》写作台</h1><p>当前场景　{scene?scene.id+"　"+scene.title:"第 "+chapter+" 章 · 尚未选择场景"}</p></div>
      {scene && <span className="status">{scene.status}</span>}</div>
    {!view && !report && <div className="model-choices"><label>本次上下文<select value={mode} onChange={e=>setMode(e.target.value)}><option value="">沿用作品或全局设置</option>{["全量","检索","自动"].map(m=><option key={m}>{m}</option>)}</select></label><label>本次写作通道<select value={channel} disabled={job.busy} onChange={e=>{setChannel(e.target.value);setModel("");setEffort("");}}>
      <option value="">沿用默认（{channelNames[preferred]}）</option><option value="claude">Claude 订阅</option><option value="codex">Codex 订阅</option>
    </select></label><label>本次型号<input value={model} placeholder="按作品与用途设置" onChange={e=>{setModel(e.target.value);setEffort("");}}/></label>
    <label>本次思考深度<select disabled={!available.length} value={effort} onChange={e=>setEffort(e.target.value)}>
      <option value="">{available.length?"按作品与用途设置":"通道不提供"}</option>{available.map(e=><option key={e} value={e}>{effortNames[e]}</option>)}</select></label></div>}
    {job.progress}{job.message && <p className="hint" role="status">{job.message}</p>}
    {view && <ContextPreview key={view.id} book={book} restore={(levels,whole)=>preview(purpose,recent,levels,whole)} readOnly={purpose==="生成正文"&&!canWrite} view={view} busy={job.busy} recent={recent} send={submit} close={()=>setView(null)} shorten={()=>preview(purpose,2,view.isolation?.restored,view.isolation?.whole)}/>}
    {!view && !report && <BlindProgress book={book} value={progress}/>}
    {report && <ReportEditor report={report} busy={job.busy} cancel={()=>setReport(null)} confirm={(rows,replace)=>void job.work(async()=>{
      const approved=await act({action:"approve",sceneId:scene!.id,base:report.base,rows,replace,confirmed:true});setReport(null);setChanges(null);setReopen(false);await refreshScene();router.refresh();job.setMessage("已写入反馈结果，场景已通过。");
      if(approved.patrol)router.push("/books/"+book+"/patrol?volume="+approved.patrol);
    })}/>}
    <div className="desk-grid" hidden={!!view||!!report}><section className="panel stack"><h2>节拍</h2>
      <label>章节<select disabled={job.busy} value={chapter} onChange={e=>go(Number(e.target.value))}>
        {numbers.map(n=><option key={n} value={n}>第 {n} 章　{chapters.find(c=>c.chapter===n)?.title || "待起草"}</option>)}</select></label>
      <label>场景<select disabled={job.busy || !here?.scenes.length} value={scene?.id || ""} onChange={e=>go(chapter,e.target.value)}>
        {!scene && <option value="">还没有场景</option>}{here?.scenes.map(s=><option key={s.id} value={s.id}>{s.id}　{s.title} · {s.id===scene?.id?scene.status:s.status}</option>)}</select></label>
      {scene && <><label>本场景节拍<textarea rows={12} readOnly={job.busy || (reviewStage && !editable)} value={beat} onChange={e=>setBeat(e.target.value)}/></label>
        {reviewStage ? (editable ? <><button disabled={job.busy || !beat.trim()} onClick={()=>persistBeat()}>保存节拍</button>
          <small className="muted">只更新节拍，正文和审改进度不变</small></> : <small className="muted">点“继续修改”后可编辑节拍。</small>) :
          <div className="actions">{[false,true].map(confirm=><button key={String(confirm)} disabled={job.busy || !beat.trim()}
            onClick={()=>persistBeat(confirm)}>{confirm?"确认节拍":"保存节拍草案"}</button>)}</div>}</>}
      {pending.length>0 && <small className="muted">按章审校还需通过：{pending.join("、")}</small>}
      {!!here?.scenes.length && (!pending.length||here.reviewed) && <a className="button" href={post("按章审校")}>{pending.length?"查看上次审校":"按章审校"}</a>}
      <label id="chapter-beats">要起草的章号<input type="number" min={1} value={target||""} onChange={e=>setTarget(Number(e.target.value))}/></label>
      <label>本章附加要求（选填）<textarea rows={3} value={extra} onChange={e=>setExtra(e.target.value)}/></label>
      <button disabled={job.busy||target<1} onClick={()=>preview("起草节拍")}>起草本章节拍</button>
      {raw && <section className="stack"><h3>本次节拍草案</h3><details open><summary>模型原文（含整体设计与需要你拍板）</summary><pre className="source">{raw}</pre></details>
        {proposal && <><label>第 {proposal.chapter} 章章名<input value={proposal.title} onChange={e=>setProposal({...proposal,title:e.target.value})}/></label>
          <label>章末钩子<textarea value={proposal.hook} onChange={e=>setProposal({...proposal,hook:e.target.value})}/></label>
          {proposal.beats.map((b,i)=><label key={i}>第 {i+1} 场节拍<textarea rows={9} value={b} onChange={e=>setProposal({...proposal,beats:proposal.beats.map((v,j)=>j===i?e.target.value:v)})}/></label>)}
          {!!proposal.required?.length && <p className={missingInBeats(proposal.beats,proposal.required).length?"notice":"hint"}>本章“必须包含”核对：{missingInBeats(proposal.beats,proposal.required).join("、")||"已全部列入节拍"}{missingInBeats(proposal.beats,proposal.required).length?" 尚未列入任何场景的“必须包含”。":""}</p>}
          <button className="primary" disabled={job.busy} onClick={()=>void job.work(async()=>{
            const r=await act({action:"adopt",...proposal});setRaw("");setProposal(null);router.refresh();go(proposal.chapter,r.ids[0]);job.setMessage("已采用节拍。");
          })}>采用这些节拍</button></>}</section>}
    </section><section className="panel stack"><h2>正文</h2>
      {scene ? <><p className="muted">当前正文 · {countBodyWords(scene.body)} 字</p>{scene.status==="已通过"&&!reopen && <button onClick={()=>{setReopen(true);job.setMessage("已开放审改；实际修改正文时将回到待审。");}}>继续修改</button>}
        <div onMouseUp={captureExcerpt} onKeyUp={captureExcerpt}><AnnotatedBody key={scene.id+scene.body} body={scene.body} enabled={editable} busy={job.busy} notes={editable?located:[]} persist={persistAnnotation} jump={jump}/></div>
        {scene.status==="已通过"&&!reopen&&<fieldset className="stack"><legend>收入本书范文库</legend><p>在上方正文中选取想保留的一段。</p>
          {excerpt&&<blockquote className="prose-text">{excerpt}</blockquote>}<label>风格侧重（可选）<input value={focus} onChange={e=>setFocus(e.target.value)}/></label>
          <button disabled={job.busy||!excerpt} onClick={()=>void job.work(async()=>{await act({action:"collectExcerpt",sceneId:scene.id,excerpt,focus});setExcerpt("");job.setMessage("选段已收入本书范文库。");})}>把选中段落加入范文库</button></fieldset>}
        {changes && <ChangeList key={changes.id} proposal={changes} busy={job.busy} apply={decisions=>void job.work(async()=>{
          const r=await act({action:"applyChanges",id:changes.id,sceneId:scene.id,...decisions});setChanges(null);await refreshScene();router.refresh();job.setMessage(r.message);
        })}/>}
        <div><button className="primary" disabled={job.busy || !canWrite} onClick={()=>preview("生成正文")}>{scene.drafts.length?"再生成一版":"生成"}</button>
          {!canWrite && <button disabled={job.busy} onClick={()=>preview("生成正文")}>仅预览正文上下文</button>}
          {!canWrite && scene.status!=="已通过" && <p className="muted">先确认本场节拍，再生成候选版本。</p>}</div>
        <BlindReview book={book} scene={scene.id} channel={channel} model={model} effort={effort} initial={blind} enabled={!!canWrite||scene.status==="已通过"} retest={scene.status==="已通过"} refresh={refreshScene}/>
        {scene.drafts.length>0 && <><h3>候选版本</h3><label>查看版本<select value={picked} onChange={e=>{setPicked(e.target.value);if(e.target.value===other)setOther("");}}>
          {scene.drafts.map((v,i)=><option key={v.name} value={v.name}>版本 {scene.drafts.length-i} · {origin(v)} · {v.name.slice(11,19).replaceAll("-",":")}（世界时）</option>)}</select></label>
          {scene.drafts.length>1 && <label>并排对比<select value={other} onChange={e=>setOther(e.target.value)}><option value="">不对比</option>
            {scene.drafts.map((v,i)=>v.name!==picked && <option key={v.name} value={v.name}>版本 {scene.drafts.length-i} · {origin(v)}</option>)}</select></label>}
          {candidate && <><p className="muted">所选候选 · 正文 {countBodyWords(candidate.body)} 字</p>
            {candidate.warning && <p className="notice">{candidate.warning}</p>}
            <div className={comparison?"compare":"stack"}><article className="prose-text">{candidate.body}</article>
              {comparison && <article className="prose-text">{splitCandidate(comparison.text).body}</article>}</div>
            <details><summary>候选完整原文</summary><pre className="source">{current?.text}</pre></details></>}
          <button disabled={job.busy || !current} onClick={()=>void job.work(async()=>{const r=await act({action:"choose",sceneId:scene.id,name:picked});await refreshScene();setOther("");setPicked("");job.setMessage(r.warning||"正文已选定，其他候选已收入历史版本。");})}>选定这一版</button></>}
        </> : <p className="muted">采用本章节拍并确认场景后，即可生成正文。</p>}</section>
      <aside className="panel stack">{scene?.cast && <section><h2>出场人物状态</h2><small>上一场结束时 · 据已保存的节拍与章纲</small>
        <details><summary>人物和字段怎样选取</summary><p>按章纲出场名单、节拍视角，以及节拍中的名称和别名识别人。人人核对通用字段，也核对以本人名称或别名命名的组。其他组看实体的状态组、备注、人物卡里的组名或品级，以及此前只属于该组的状态字段。共用人物卡只看本人的记录。“未记录”不等于“没有”。</p></details>
        {!scene.cast.length && <p>节拍和章纲尚未列出人物。</p>}
        {scene.cast.map(s=><details open key={s.name}><summary>{s.name}</summary><dl>{s.fields.map(f=><div key={f.name}><dt>{f.name}</dt><dd>{f.value}</dd></div>)}</dl></details>)}</section>}
        <h2>当前场景审读</h2>{["自检","与节拍的偏差"].map(k=><section key={k}><h3>{k}</h3>
        <div className="prose-text">{notes?.[k]||"暂无"}</div></section>)}
        {scene && base && <><FeedbackForm key={JSON.stringify([scene.id,feedback.original,feedback.current.number])} feedback={feedback} source={base.feedback} editable={editable} busy={job.busy} canMark={scene.status==="待审"}
          save={(answers,extra)=>saveRoundEdit({action:"answers",answers,extra},round=>"已保存第 "+round+" 轮意见。")}
          revise={()=>preview("局部修改")} generateReport={()=>preview("反馈结果")}
          manualReport={()=>setReport({raw:"",rows:parseResult(base.result),base})}>
          <AnnotationList notes={located} busy={job.busy} persist={persistAnnotation} jump={id=>setJump({id})}/>
        </FeedbackForm>
          {base.result && <details><summary>已有反馈结果</summary><pre className="source">{base.result}</pre></details>}
          {scene.status==="已通过" && <div className="stack"><p className="hint">{scene.extracted?"本场已于 "+scene.extracted+" 写入过台账，再次抽取可能产生重复。":"下一步：抽取记忆。"}</p>
            <a className="button" href={post("记忆抽取")}>抽取记忆</a>
            {parseResult(base.result).some(r=>r[3].trim() && !/^[-—–－]+$/.test(r[3].trim()))&&<a className="button" href={post("规则回写")}>规则回写</a>}</div>}</>}
      </aside></div></main>;
}

