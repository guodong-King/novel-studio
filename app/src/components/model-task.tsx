"use client";
import { useEffect, useState } from "react";
import { requestJson } from "./client-request";

import { channelNames, effortNames, effortOptions, type ChannelId, type Effort } from "../lib/model/channel-info";

export const writing = (body: object) => requestJson("/api/writing",body);
export function useModelTask() {
  const [task,setTask] = useState<{id:string;start:number} | null>(null);
  const [elapsed,setElapsed] = useState(0);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  useEffect(() => {
    if (!task) return;
    const timer = setInterval(() => setElapsed(Math.floor((Date.now()-task.start)/1000)),500);
    return () => clearInterval(timer);
  },[task]);
  async function work(fn: () => Promise<void>) {
    setMessage(""); setBusy(true);
    try { await fn(); } catch (e) { setMessage(e instanceof Error ? e.message : "操作没有完成。"); }
    finally { setBusy(false); }
  }
  async function generate(body: object) {
    const id = crypto.randomUUID();
    setElapsed(0); setTask({id,start:Date.now()});
    try { return await writing({ ...body, jobId:id }); }
    finally { setTask(null); }
  }
  const progress = task && <div className="hint" role="status">正在等待模型，已用 {elapsed} 秒
    <button type="button" onClick={async () => { try { await writing({action:"cancel",jobId:task.id}); }
      catch (e) { setMessage((e as Error).message); } }}>取消调用</button></div>;
  return { busy, work, generate, progress, message, setMessage };
}


export function useModelChoices() {
  const [channel,setChannel]=useState(""),[model,setModel]=useState(""),[effort,setEffort]=useState("");
  return {channel,setChannel,model,setModel,effort,setEffort};
}
export type ModelDefaults={channel:ChannelId;model:string;effort?:Effort};
export function ModelChoices({channel,setChannel,model,setModel,effort,setEffort,defaults,codexModel}:ReturnType<typeof useModelChoices> & {defaults:ModelDefaults;codexModel:string}) {
  const ch=(channel||defaults.channel) as ChannelId,levels=effortOptions(ch,model||(ch==="codex"?codexModel:defaults.model));
  return <div className="model-choices"><label>通道<select value={channel} onChange={e=>{setChannel(e.target.value);setEffort("");setModel("");}}><option value="">沿用默认（{channelNames[defaults.channel]}）</option><option value="claude">Claude 订阅</option><option value="codex">Codex 订阅</option></select></label>
      <label>型号<input value={model} placeholder={ch===defaults.channel?defaults.model:"按用途设置"} onChange={e=>{setModel(e.target.value);setEffort("");}}/></label>
      <label>思考深度<select value={effort} disabled={!levels.length} onChange={e=>setEffort(e.target.value)}><option value="">{ch===defaults.channel && defaults.effort?"默认（"+effortNames[defaults.effort]+"）":"按用途设置"}</option>{levels.map(v=><option key={v} value={v}>{effortNames[v]}</option>)}</select></label></div>;
}
