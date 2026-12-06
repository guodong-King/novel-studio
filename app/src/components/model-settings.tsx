"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Settings } from "../lib/model/settings";
import { writing, useModelTask } from "./model-task";
import { reviewMethods,type ReviewMethod,channelNames, effortNames, effortOptions, codexTestModel, type EffortSettings, type Effort } from "../lib/model/channel-info";

export function ModelSettings({initial}:{initial:Settings}) {
  const [extraModel,setExtraModel]=useState("");
  const [s,set] = useState(initial);
  const job = useModelTask(), router = useRouter();
  function change<K extends keyof Settings>(key:K,value:Settings[K]) { set(old => ({...old,[key]:value})); }
  const models = ["正文模型","节拍模型","抽取模型"] as const;
  async function testChannel(channel?: "codex") {
    try {
      const r=await job.generate({action:"test",channel});
      job.setMessage(`${r.text} · ${(r.durationMs/1000).toFixed(1)} 秒 · 发送 ${r.usage.发送字数} 字，返回 ${r.usage.返回字数} 字`);
    } finally { router.refresh(); }
  }
  return <section className="panel"><h2>模型偏好</h2>
    <form className="settings-form" onSubmit={e=>{e.preventDefault();void job.work(async()=>{
      await writing({action:"saveSettings",settings:s}); job.setMessage("设置已保存。");router.refresh();
    });}}>
      <h3>默认审校方式</h3>{(["按章审校","全局巡检"] as const).map(k=><label key={k}>{k}<select value={s.审校方式[k]} onChange={e=>change("审校方式",{...s.审校方式,[k]:e.target.value as ReviewMethod})}>{reviewMethods.map(m=><option key={m}>{m}</option>)}</select></label>)}
      <h3>上下文与检索</h3>
      <label>默认模式<select value={s.检索设置.模式} onChange={e=>change("检索设置",{...s.检索设置,模式:e.target.value as Settings["检索设置"]["模式"]})}>{["全量","检索","自动"].map(m=><option key={m}>{m}</option>)}</select></label>
      <p>自动模式只在全量放不下时改用检索。作品资料的「检索设置 → 模式」可覆盖这里的默认值。</p>
      <label>用于输入资料的比例（%）<input required type="number" min="1" max="100" value={s.检索设置.预算比例} onChange={e=>change("检索设置",{...s.检索设置,预算比例:Number(e.target.value)})}/></label>
      <p>按中文每字 1 个、英文和空格等每 4 个字符 1 个估算 token。常驻资料先计入总量，其余按份额分配，没用完的留给前情。</p>
      <details><summary>调整各块份额（合计 100%）</summary>{Object.entries(s.检索设置.份额).map(([k,v])=><label key={k}>{k}（%）<input required type="number" min="0" max="100" value={v} onChange={e=>change("检索设置",{...s.检索设置,份额:{...s.检索设置.份额,[k]:Number(e.target.value)}})}/></label>)}</details>
      <label className="check-row"><input type="checkbox" checked={s.检索设置.召回助手} onChange={e=>change("检索设置",{...s.检索设置,召回助手:e.target.checked})}/>检索时调用召回助手（预览前使用抽取型号、低思考深度一次）</label>
      <details><summary>各型号的上下文容量</summary>{[...new Set([...Object.keys(s.上下文窗口),s.Codex抽取型号,...Object.values(s.用途型号).flatMap(Object.values).filter(Boolean)])].map(m=><label key={m}>{m}<input required min="1" type="number" value={s.上下文窗口[m]??200000} onChange={e=>change("上下文窗口",{...s.上下文窗口,[m]:Number(e.target.value)})}/></label>)}
        <label>其他型号<input value={extraModel} placeholder="例如作品单独指定的型号" onChange={e=>setExtraModel(e.target.value)}/></label>
        <button type="button" disabled={!extraModel.trim()} onClick={()=>{const key=extraModel.trim();change("上下文窗口",{...s.上下文窗口,[key]:s.上下文窗口[key]??200000});setExtraModel("");}}>添加型号容量</button></details>
      <label>默认通道<select value={s.通道} onChange={e=>change("通道",e.target.value as Settings["通道"])}>
        {Object.values(channelNames).map(n=><option key={n}>{n}</option>)}</select></label>
      <p className="muted">作品资料中指定的通道和写作型号优先。</p>
      <datalist id="models">{["opus","sonnet","haiku","fable",...Object.keys(s.上下文窗口)].filter((v,i,a)=>!v.startsWith("gpt-") && a.indexOf(v)===i).map(n=><option key={n} value={n}/>)}</datalist>
      {models.map(k=><div key={k} className="settings-row"><label>{k}（可选择或填写）<input required list="models" value={s[k]} onChange={e=>change(k,e.target.value)} /></label>
        <label>该型号可容纳的资料量（估算 token）<input type="number" required min="1" value={s.上下文窗口[s[k]] ?? 200000}
          onChange={e=>change("上下文窗口",{...s.上下文窗口,[s[k]]:Number(e.target.value)})}/></label></div>)}
      <div className="settings-row">{(["生成超时秒","测试超时秒"] as const).map(k=><label key={k}>{k==="生成超时秒"?"写作等候上限":"测试等候上限"}（秒）
        <input type="number" min="1" max="86400" required value={s[k]} onChange={e=>change(k,Number(e.target.value))}/></label>)}</div>
      <h3>Codex 订阅</h3>
      <label>写作专用 Codex 目录<input required value={s.Codex专用目录} onChange={e=>change("Codex专用目录",e.target.value)}/>
        <small>使用项目外的独立文件夹。改到新目录后，需要在其中单独登录。</small></label>
      <div className="settings-row"><label>写作型号（可自填）<input required list="codex-models" value={s.Codex型号} onChange={e=>change("Codex型号",e.target.value)}/></label>
        <datalist id="codex-models">{["gpt-6.2-astra","gpt-6.2-sol","gpt-6-luna"].map(n=><option key={n} value={n}/>)}</datalist>
      </div>
      <div className="settings-row"><label>Codex 写作等候上限（秒）<input type="number" min="1" max="86400" required value={s.Codex超时秒}
        onChange={e=>change("Codex超时秒",Number(e.target.value))}/></label><label>该型号可容纳的资料量（估算 token）
        <input type="number" min="1" required value={s.上下文窗口[s.Codex型号]??200000}
          onChange={e=>change("上下文窗口",{...s.上下文窗口,[s.Codex型号]:Number(e.target.value)})}/></label></div>
      <label>Codex 抽取与规则回写型号<input required list="codex-models" value={s.Codex抽取型号} onChange={e=>change("Codex抽取型号",e.target.value)}/></label>
      <p className="muted">记忆抽取、规则回写使用抽取型号；按章审校使用正文型号。</p>
      <details><summary>单独指定规则回写或按章审校的型号</summary>{(["规则回写","按章审校"] as const).map(k=><div key={k} className="settings-row">{(["claude","codex"] as const).map(ch=><label key={ch}>{channelNames[ch]} · {k}<input list={ch==="codex"?"codex-models":"models"} value={s.用途型号[ch][k]} placeholder={k==="规则回写"?"沿用抽取型号":"沿用正文型号"} onChange={e=>change("用途型号",{...s.用途型号,[ch]:{...s.用途型号[ch],[k]:e.target.value}})}/></label>)}</div>)}</details>
      <h3>按用途选择思考深度</h3>
      {(Object.keys(s.思考深度.claude) as (keyof EffortSettings)[]).map(key=><div className="settings-row" key={key}>
        {(["claude","codex"] as const).map(ch=><label key={ch}>{channelNames[ch]} · {key}<select value={s.思考深度[ch][key]}
          onChange={e=>change("思考深度",{...s.思考深度,[ch]:{...s.思考深度[ch],[key]:e.target.value as Effort}})}>
          {effortOptions(ch,((key==="规则回写"||key==="按章审校")&&s.用途型号[ch][key]) || (ch==="codex"?(key==="测试"?codexTestModel:["抽取","规则回写"].includes(key)?s.Codex抽取型号:s.Codex型号):s.正文模型)).map(v=><option key={v} value={v}>{effortNames[v]}</option>)}
        </select></label>)}</div>)}
      <div className="actions"><button className="primary" disabled={job.busy}>保存设置</button>
        <button type="button" disabled={job.busy} onClick={()=>void job.work(()=>testChannel())}>测试调用（已保存的通道）</button>
        <button type="button" disabled={job.busy} onClick={()=>void job.work(()=>testChannel("codex"))}>测试 Codex 订阅</button></div>
    </form>{job.progress}{job.message && <p role="status" className="hint">{job.message}</p>}</section>;
}

