"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { annotationSegments, type AnnotationChange, type LocatedAnnotation } from "../lib/desk/annotations";

export type PersistAnnotation = (change:AnnotationChange)=>Promise<string>;
export type AnnotationJump = {id:number};

function excerpt(text:string) {
  const chars=Array.from(text.replace(/\s+/g," "));
  return chars.slice(0,42).join("")+(chars.length>42?"…":"");
}

function NoteItem({note,busy,persist,jump}:{note:LocatedAnnotation;busy:boolean;persist:PersistAnnotation;jump?:(id:number)=>void}) {
  const [draft,setDraft]=useState<{original:string;value:string}|null>(null);
  const [error,setError]=useState("");
  async function submit(change:AnnotationChange) {
    const message=await persist(change);
    setError(message);
    if(!message)setDraft(null);
  }
  return <div className="annotation-item">
    {jump && note.at>=0 ?
      <button className="annotation-link" onClick={()=>jump(note.id)} aria-label={"定位批注 "+note.id}>批注 {note.id} · {excerpt(note.text)}</button> :
      <strong>批注 {note.id} · {excerpt(note.text)}</strong>}
    {note.at<0 && <><p className="notice">原文已变化，找不到位置</p><details><summary>查看原文</summary><blockquote className="prose-text">{note.text}</blockquote></details></>}
    {note.rejectedProposal!==undefined && <details><summary>未采纳的提议</summary>
      <blockquote className="prose-text">{note.rejectedProposal || "（删除这段原文）"}</blockquote></details>}
    {draft===null ? <><p className="prose-text">{note.opinion}</p><div className="actions">
      <button disabled={busy} onClick={()=>{setDraft({original:note.opinion,value:note.opinion});setError("");}}>编辑</button>
      <button disabled={busy} onClick={()=>void submit({kind:"delete",id:note.id})}>删除</button></div></> :
      <><label>批注 {note.id} 的意见<textarea rows={3} autoFocus value={draft.value} onChange={e=>setDraft({...draft,value:e.target.value})}/></label>
        {draft.original!==note.opinion && <p className="notice">这条意见已更新，请取消后重新编辑。</p>}
        <div className="actions"><button disabled={busy||!draft.value.trim()||draft.original!==note.opinion} onClick={()=>void submit({kind:"edit",id:note.id,opinion:draft.value})}>保存批注</button>
          <button disabled={busy} onClick={()=>{setDraft(null);setError("");}}>取消</button></div></>}
    {error && <p className="notice" role="alert">{error}</p>}
  </div>;
}

export function AnnotationList({notes,busy,persist,jump}:{notes:LocatedAnnotation[];busy:boolean;persist:PersistAnnotation;jump:(id:number)=>void}) {
  return <section className="annotation-list" aria-label="本轮批注"><h4>本轮批注（{notes.length}）</h4>
    {notes.map(note=><NoteItem key={note.id} note={note} busy={busy} persist={persist} jump={jump}/>)}
  </section>;
}

type Anchor={left:number;top:number;bottom:number};
type Card = {anchor:Anchor;draft:{start:number;text:string}} | {anchor:Anchor;ids:number[]};

// inline 元素和跨段选区可以有多个矩形。优先贴近点击的那一行，而不是整段的外接矩形。
function nearLine(rects:DOMRectList,point?:{x:number;y:number}) {
  const lines=Array.from(rects).filter(r=>r.height>0);
  return (point && lines.find(r=>point.y>=r.top-2 && point.y<=r.bottom+2 && point.x>=r.left-4 && point.x<=r.right+4)) ||
    lines.filter(r=>r.bottom>0 && r.top<window.innerHeight).at(-1) || lines.at(-1);
}

export function AnnotatedBody({body,enabled,busy,notes,persist,jump}:{body:string;enabled:boolean;busy:boolean;notes:LocatedAnnotation[];
  persist:PersistAnnotation;jump:AnnotationJump|null}) {
  const host=useRef<HTMLDivElement>(null),article=useRef<HTMLElement>(null),panel=useRef<HTMLElement>(null);
  const captured=useRef(false),trigger=useRef<HTMLElement|null>(null);
  const [card,setCard]=useState<Card|null>(null),[opinion,setOpinion]=useState(""),[error,setError]=useState("");
  const text=body.replace(/\r\n/g,"\n");
  const segments=useMemo(()=>annotationSegments(text,notes),[text,notes]);
  const related=card && "ids" in card ? notes.filter(n=>card.ids.includes(n.id)) : [];
  const show=enabled && card && ("draft" in card || related.length>0);

  function anchor(rect:DOMRect):Anchor {
    const parent=host.current!.getBoundingClientRect();
    return {left:rect.left-parent.left,top:rect.top-parent.top,bottom:rect.bottom-parent.top};
  }
  function close(restoreFocus=false) {
    setCard(null);setError("");
    if(restoreFocus)(trigger.current?.isConnected?trigger.current:article.current)?.focus({preventScroll:true});
  }
  function capture(point?:{x:number;y:number}) {
    const el=article.current,sel=window.getSelection();
    if(!enabled || busy || !el || !sel?.rangeCount || sel.isCollapsed)return;
    const range=sel.getRangeAt(0);
    if(!el.contains(range.startContainer)||!el.contains(range.endContainer))return;
    const value=range.toString(),rect=nearLine(range.getClientRects(),point);
    if(!value.trim()||!rect)return;
    // 编号是 CSS 角标，不是文本节点，Range 长度始终只计算原文。
    const prefix=range.cloneRange();
    prefix.selectNodeContents(el);prefix.setEnd(range.startContainer,range.startOffset);
    const start=prefix.toString().length;
    if(text.slice(start,start+value.length)!==value)return;
    captured.current=true;trigger.current=el;setOpinion("");setError("");
    setCard({anchor:anchor(rect),draft:{start,text:value}});
  }
  function inspect(el:HTMLElement,ids:number[],point?:{x:number;y:number}) {
    const rect=nearLine(el.getClientRects(),point);
    if(!rect || !enabled || busy)return;
    trigger.current=el;setError("");setCard({anchor:anchor(rect),ids});
  }
  useLayoutEffect(()=>{
    if(!show || !host.current || !panel.current || !card)return;
    const root=host.current,box=panel.current;
    const position=()=>{
      const bounds=root.getBoundingClientRect(),a=card.anchor,gap=6;
      const below=bounds.top+a.bottom+gap;
      const above=bounds.top+a.top-box.offsetHeight-gap;
      const limit=window.innerHeight-box.offsetHeight-gap;
      const screenTop=below<=limit ? below : Math.max(gap,Math.min(above,limit));
      box.style.top=(screenTop-bounds.top)+"px";
      box.style.left=Math.max(0,Math.min(a.left,root.clientWidth-box.offsetWidth))+"px";
    };
    position();
    const observer=new ResizeObserver(position);
    observer.observe(box);observer.observe(root);
    return ()=>observer.disconnect();
  },[show,card]);
  useEffect(()=>{
    if(!show)return;
    panel.current?.focus({preventScroll:true});
    function outside(e:PointerEvent){
      if(!panel.current?.contains(e.target as Node))setCard(null);
    }
    document.addEventListener("pointerdown",outside);
    return ()=>document.removeEventListener("pointerdown",outside);
  },[show,card]);
  useEffect(()=>{
    if(!jump)return;
    const hits=article.current?.querySelectorAll<HTMLElement>('[data-annotation-ids~="'+jump.id+'"]');
    if(!hits?.length)return;
    setCard(null);
    hits[0].scrollIntoView({block:"center"});hits[0].focus({preventScroll:true});
    for(const el of hits)el.animate([{backgroundColor:"#efa948"},{backgroundColor:getComputedStyle(el).backgroundColor}],{duration:950});
  },[jump]);

  return <div className="annotated-body" ref={host}>
    {enabled && <small className="muted">选中文字可加入批注，读完后一起修改。</small>}
    <article className="prose-text" ref={article} tabIndex={enabled?0:undefined}
      onPointerDown={()=>{captured.current=false;}}
      onPointerUp={e=>capture({x:e.clientX,y:e.clientY})}
      onKeyUp={e=>{if(e.key==="Shift")capture();}}>
      {!text ? "还没有选定正文。" : segments.map(s=>!s.ids.length ? s.text :
        <span key={s.start} role="button" tabIndex={0} className={"annotated-range"+(s.ids.length>1?" overlap":"")}
          data-annotation-ids={s.ids.join(" ")} data-badge={s.ends.length?s.ends.join("·"):undefined}
          aria-label={"批注 "+s.ids.join("、")+"，"+excerpt(s.text)}
          onClick={e=>{if(!captured.current)inspect(e.currentTarget,s.ids,{x:e.clientX,y:e.clientY});}}
          onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();inspect(e.currentTarget,s.ids);}}}>{s.text}</span>)}
    </article>
    {show && <section className="annotation-card panel" ref={panel} role="dialog" aria-label={"draft" in card?"添加批注":"原文批注"} tabIndex={-1}
      onKeyDown={e=>{if(e.key==="Escape")close(true);}}>
      {"draft" in card ? <><h4>添加批注</h4><blockquote className="prose-text">{card.draft.text}</blockquote>
        <label>批注意见<textarea rows={3} value={opinion} onChange={e=>setOpinion(e.target.value)}/></label>
        <div className="actions"><button className="primary" disabled={busy||!opinion.trim()} onClick={async()=>{
          const message=await persist({kind:"add",...card.draft,opinion});
          if(message){setError(message);return;}
          window.getSelection()?.removeAllRanges();close(true);
        }}>加入批注</button><button disabled={busy} onClick={()=>close(true)}>取消</button></div>
        {error && <p className="notice" role="alert">{error}</p>}</> :
        <><div className="annotation-heading"><h4>原文批注</h4><button onClick={()=>close(true)}>关闭</button></div>
          {related.map(note=><NoteItem key={note.id} note={note} busy={busy} persist={persist}/>)}</>}
    </section>}
  </div>;
}
