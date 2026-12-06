"use client";
import { useEffect,useState } from "react";
import { useRouter } from "next/navigation";
import type { SyncOffer } from "../lib/impact/records";
import { writing } from "./model-task";

export function RevealSync({book}:{book:string}){
  const [offer,setOffer]=useState<SyncOffer>(),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
  const router=useRouter();
  const dismissedKey="novel-reveal-declined/"+book;
  useEffect(()=>{
    let active=true;
    async function onFocus(){
      try{
        const {offer:current}=await writing({action:"revealStatus",book});
        if(!active)return;
        if(!current){localStorage.removeItem(dismissedKey);setOffer(undefined);}
        else if(localStorage.getItem(dismissedKey)!==JSON.stringify([current.current,current.level]))setOffer(current);
      }catch{ /* 文档格式问题在文档页显示，不妨碍作者打开它修复。 */ }
    }
    void onFocus();window.addEventListener("focus",onFocus);
    const receive=(event:Event)=>{const next=(event as CustomEvent<SyncOffer>).detail;if(next.book===book){setMessage("");setOffer(next);}};
    window.addEventListener("novel-reveal",receive);return ()=>{active=false;window.removeEventListener("focus",onFocus);window.removeEventListener("novel-reveal",receive);};
  },[book,dismissedKey]);
  if(!offer)return message?<p role="status" className="hint">{message}</p>:null;
  return <aside className="confirmation" role="alert"><p>{offer.level} 刚标为已揭示。是否将作品的当前揭示层级从 {offer.current} 同步到 {offer.level}？同步后，正文写作可以看到这一层及以下层级的全文。</p>
    <button disabled={busy} onClick={async()=>{setBusy(true);try{await writing({action:"syncRevealed",book,level:offer.level});setMessage("已同步作品的揭示层级。");setOffer(undefined);router.refresh();}catch(e){setMessage((e as Error).message);}finally{setBusy(false);}}}>确认同步</button>
    <button disabled={busy} onClick={()=>{localStorage.setItem(dismissedKey,JSON.stringify([offer.current,offer.level]));setOffer(undefined);setMessage("未更改作品的揭示层级。");}}>不同步</button>{message && <p>{message}</p>}</aside>;
}
