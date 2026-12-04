"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { WritingAccount } from "../lib/model/codex-account";
import { useModelTask, writing } from "./model-task";

export function CodexAccount({account}:{account:WritingAccount}) {
  const router = useRouter();
  const task = useModelTask();
  const [refreshing, startRefresh] = useTransition();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [log, setLog] = useState("");
  const busy = refreshing || task.busy;
  function refresh() {
    setConfirmLogout(false);
    startRefresh(()=>router.refresh());
  }
  return <section className="panel stack"><h2>写作专用 Codex 登录</h2>
    <dl className="metadata">
      <div><dt>专用目录</dt><dd className="block-source">{account.home}</dd></div>
      <div><dt>Codex CLI</dt><dd>{account.version || (account.installed?"已安装":"未确认")}</dd></div>
      <div><dt>登录状态</dt><dd>{account.label}</dd></div>
    </dl>
    <p>目录内的说明和配置文件：{account.files===null?"未能检查":account.files.length ? account.files.join("、") : "均不存在"}</p>
    <small className="muted">检查 AGENTS.override.md、AGENTS.md、config.toml、dispatch.config.toml 和 .env。写作不会加载用户配置或派工配置。</small>
    {account.notice && <p className="notice">{account.notice}</p>}
    <div className="actions">
      <button type="button" disabled={busy || !account.validHome || !account.installed || account.loggedIn} onClick={()=>void task.work(async()=>{
        await writing({action:"codexLogin",home:account.home});
        task.setMessage("已打开写作专用登录窗口。完成浏览器登录后，请点“刷新状态”。");
      })}>登录写作专用 Codex</button>
      <button type="button" disabled={busy} onClick={refresh}>{refreshing?"正在刷新…":"刷新状态"}</button>
      <button type="button" disabled={busy || !!account.notice} onClick={()=>void task.work(async()=>{
        setLog("");
        try {
          const r=await task.generate({action:"codexIsolation"});
          task.setMessage("模型回复："+r.text+"　｜　本次工具事件 "+r.toolEvents+" 个");
          setLog(r.key);
        } finally { refresh(); }
      })}>隔离自检</button>
      {!confirmLogout && <button type="button" disabled={busy || !account.installed || account.label==="未登录"}
        onClick={()=>setConfirmLogout(true)}>退出写作专用登录</button>}
    </div>
    {confirmLogout && <div className="confirmation" role="group" aria-label="确认退出"><p>退出这个目录的 ChatGPT 登录？不会退出你日常使用的 Codex。</p>
      <div className="actions"><button type="button" disabled={busy} onClick={()=>setConfirmLogout(false)}>不退出</button>
        <button type="button" disabled={busy} onClick={()=>void task.work(async()=>{
          await writing({action:"codexLogout",home:account.home,confirmed:true});
          task.setMessage("已退出写作专用登录。"); refresh();
        })}>确认退出</button></div></div>}
    {task.progress}{task.message && <p className="hint" role="status">{task.message}</p>}
    {log && <a href={"/settings?log="+encodeURIComponent(log)}>查看本次自检日志</a>}
  </section>;
}

