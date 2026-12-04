"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Settings } from "../lib/model/settings";
import { writing, useModelTask } from "./model-task";

export function ModelSettings({initial}:{initial:Settings}) {
  const [s,set] = useState(initial);
  const job = useModelTask(), router = useRouter();
  function change<K extends keyof Settings>(key:K,value:Settings[K]) { set(old => ({...old,[key]:value})); }
  const models = ["正文模型","节拍模型","抽取模型"] as const;
  return <section className="panel"><h2>模型偏好</h2>
    <form className="settings-form" onSubmit={e=>{e.preventDefault();void job.work(async()=>{
      await writing({action:"saveSettings",settings:s}); job.setMessage("设置已保存。");router.refresh();
    });}}>
      <label>默认通道<select value={s.通道} onChange={e=>change("通道",e.target.value as Settings["通道"])}>
        {["Claude 订阅","API","Gemini 订阅"].map(n=><option key={n}>{n}</option>)}</select></label>
      <p className="muted">作品资料中指定的通道和写作型号优先。</p>
      <datalist id="models">{["opus","sonnet","haiku","fable",...Object.keys(s.上下文窗口)].filter((v,i,a)=>a.indexOf(v)===i).map(n=><option key={n} value={n}/>)}</datalist>
      {models.map(k=><div key={k} className="settings-row"><label>{k}（可选择或填写）<input required list="models" value={s[k]} onChange={e=>change(k,e.target.value)} /></label>
        <label>该型号可容纳的资料量（估算 token）<input type="number" required min="1" value={s.上下文窗口[s[k]] ?? 200000}
          onChange={e=>change("上下文窗口",{...s.上下文窗口,[s[k]]:Number(e.target.value)})}/></label></div>)}
      <div className="settings-row">{(["生成超时秒","测试超时秒"] as const).map(k=><label key={k}>{k==="生成超时秒"?"写作等候上限":"测试等候上限"}（秒）
        <input type="number" min="1" max="86400" required value={s[k]} onChange={e=>change(k,Number(e.target.value))}/></label>)}</div>
      <div className="actions"><button className="primary" disabled={job.busy}>保存设置</button>
        <button type="button" disabled={job.busy} onClick={()=>void job.work(async()=>{
          try {
            const r=await job.generate({action:"test"});
            job.setMessage(`${r.text} · ${(r.durationMs/1000).toFixed(1)} 秒 · 发送 ${r.usage.发送字数} 字，返回 ${r.usage.返回字数} 字`);
          } finally { router.refresh(); }
        })}>测试调用（已保存的通道）</button></div>
    </form>{job.progress}{job.message && <p role="status" className="hint">{job.message}</p>}</section>;
}

