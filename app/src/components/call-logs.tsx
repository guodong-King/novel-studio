import { listLogs, readLog } from "../lib/model/logs";
import { channelNames, effortNames } from "../lib/model/channel-info";

function field(title:string, value:string) {
  return <details className="log-field"><summary>{title}</summary><pre className="source">{value || "（空）"}</pre></details>;
}
export async function CallLogs({book,base,logKey}:{book:string;base:string;logKey?:string}) {
  if (logKey) {
    const log=await readLog(book,logKey);
    const init=log.meta.init;
    const x=log.meta.codex;
    return <section className="panel"><a href={base}>← 返回日志列表</a><h2>{log.purpose}</h2>
      <p>{new Date(log.time).toLocaleString("zh-CN")} · {channelNames[log.channel]}
        {" · "}{log.model}{log.effort && " · 思考深度："+effortNames[log.effort]} · {log.error ? "失败" : "成功"} · {(log.durationMs/1000).toFixed(1)} 秒</p>
      <p>发送 {log.usage.发送字数} 字，返回 {log.usage.返回字数} 字</p>
      {log.budget && <><p>上下文模式：{log.budget.mode}（实际{log.budget.effective}） · 预算 {log.budget.limit} token · 全量 {log.budget.fullChars} 字</p>
        <details><summary>落选清单（{log.excluded?.length??0}）</summary>{log.excluded?.map(b=><p key={b.number}>{b.name} · {b.reason} · {b.omission}</p>)}</details></>}
      {log.isolationNotes?.map(note=><p className="notice" key={note}>{note}</p>)}
      {log.error && <p className="notice">{log.error}</p>}
      {log.channel==="codex" && <div className="hint">
        <p>工具：{x?.toolEvents ? "已阻止，输出已丢弃" : x?.completed ? "已关闭" : "未确认"}{x && `（本次工具事件 ${x.toolEvents} 个）`}</p>
        <p>运行目录：{log.meta.cwd ? log.meta.cwd+"（空目录）" : "未启动"}</p>
        <p>系统提示：{log.meta.argv.some(v=>v.startsWith("model_instructions_file="))?"已替换为本次写作指令":"未替换"}</p>
        {x?.writingHome && <p>家目录：写作专用（{x.writingHome}）</p>}
        <p>AGENTS.md：{x?.agents==="absent" ? (x.writingHome?"专用目录中不存在":"未加载") : x?.agents==="present"?"存在全局说明，未隔离":"未确认"}</p>
        {x && <><p>型号：{x.reportedModel ?? x.model}（{x.reportedModel?"由模型通道回报":"启动时指定，事件流未另报型号"}）</p>
          <p>思考深度：{effortNames[x.effort]} · 会话编号：{x.threadId??"未建立"}</p></>}</div>}
      {log.channel==="claude" && <div className="hint">
        <p>工具列表：{!init ? "未收到启动信息" : init.tools.length ? init.tools.join("、") : "空（已关闭）"}</p>
        <p>外部连接（MCP）：{init ? JSON.stringify(init.mcp_servers) : "未确认"}</p>
        <p>运行目录：{log.meta.cwd ? log.meta.cwd + "（空目录）" : "未启动"}</p>
        {log.meta.argv.includes("--system-prompt-file") && <p>系统提示：已替换为本系统的写作指令</p>}</div>}
      <h3>发送的资料</h3><ol>{log.blocks.map(b=><li key={b.number} value={b.number}>{b.name} · {b.selected?"已勾选":"未发送"} · {b.chars} 字 · 约 {b.tokens} token
        {b.reason && <small>入选理由：{b.reason}</small>}<small className="block-source">{b.sources.join("、") || "本次指令"}</small></li>)}</ol>
      {field("系统提示全文",log.system)}{field("标准输入全文",log.input)}{field("解析出的正文",log.text)}
      {field("启动参数",JSON.stringify(log.meta.argv,null,2))}{field("启动信息",JSON.stringify(x ?? init,null,2))}
      {field("用量",JSON.stringify(log.usage,null,2))}{field("原始输出",log.channel==="claude" ?
        log.meta.raw.replace(/("(?:total_cost_usd|costUSD)"\s*:\s*)[\d.eE+-]+/g,'$1"〔订阅不计价〕"') : log.meta.raw)}
      {log.meta.stderr && field("原始诊断信息",log.meta.stderr)}</section>;
  }
  const logs=await listLogs(book);
  return <section className="panel logs"><h2>{book==="_shared"?"测试调用日志":"作品调用日志"}</h2>
    {logs.length ? <div className="table-scroll"><table><thead><tr>{["时间","用途","通道","型号","发送字数","返回字数","耗时","结果"].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{logs.map(r=><tr key={r.key}><td><a href={base+"?log="+encodeURIComponent(r.key)}>{new Date(r.time).toLocaleString("zh-CN")}</a></td>
        <td>{r.purpose}</td><td>{channelNames[r.channel]}</td><td>{r.model}{r.effort && " · "+effortNames[r.effort]}</td><td>{r.usage.发送字数}</td><td>{r.usage.返回字数}</td><td>{(r.durationMs/1000).toFixed(1)} 秒</td><td>{r.error?"失败":"成功"}</td></tr>)}</tbody></table></div> : <p className="muted">还没有调用记录。</p>}</section>;
}

