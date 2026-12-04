"use client";
import { useEffect, useState } from "react";
import { requestJson } from "./client-request";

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

