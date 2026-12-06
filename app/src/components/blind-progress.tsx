"use client";
import { useRouter } from "next/navigation";
import { useModelTask,writing } from "./model-task";
import type { blindProgress } from "../lib/desk/blind-records";
export type Progress=Awaited<ReturnType<typeof blindProgress>>;
export function BlindProgress({book,value}:{book:string;value:Progress}){
  const job=useModelTask(),router=useRouter();
  return <section className="panel stack"><h3>上下文盲评进度</h3>
    <p>最近 {value.count}/5 场 · 检索版更好或差不多 {value.notWorse} 场 · 设定准确明显更差 {value.accuracyLoss} 场</p>
    <small>连续评满 5 个不同场景，其中至少 4 场检索版不差，且没有一场设定准确低 2 分或以上，即可切换工作室默认模式。每项满分 5 分。</small>
    {value.ready && value.mode!=="检索" && <button disabled={job.busy} onClick={()=>void job.work(async()=>{
      await writing({book,action:"blindSwitch"});job.setMessage("已将工作室默认切为检索；各书单独指定的模式不变。");router.refresh();
    })}>已达标，把全局默认切为检索</button>}
    {value.retests.map(r=><p key={r.volume} className="hint">第 {r.volume} 卷已写完，请在写作台从已通过场景中再抽 {r.remaining} 场复测。</p>)}
    {job.message&&<p role="status">{job.message}</p>}</section>;
}
