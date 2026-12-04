import { TopBar } from "../../components/top-bar";
import { ModelSettings } from "../../components/model-settings";
import { CallLogs } from "../../components/call-logs";
import { channels } from "../../lib/model";
import { readSettings } from "../../lib/model/settings";
import { hasGlobalGuidance } from "../../lib/model/codex";

export const dynamic = "force-dynamic";
export default async function SettingsPage({searchParams}:{searchParams:Promise<{log?:string}>}) {
  const {log}=await searchParams;
  const [s,c,g,a,x,guidance]=await Promise.all([readSettings(),channels.claude.status(),channels.gemini.status(),channels.api.status(),
    channels.codex.status(),hasGlobalGuidance().catch(()=>null)]);
  return <><TopBar currentWork="工作室设置"/><main className="stack"><h1>设置</h1>
    {!log && <><section className="panel"><h2>模型通道</h2>
      <dl className="metadata"><div><dt>Claude Code</dt><dd>{c.installed?"已安装 · ":""}{c.version} {c.label}</dd></div>
        <div><dt>Codex CLI</dt><dd>{x.installed?"已安装 · ":""}{x.version} {x.label}</dd></div>
        <div><dt>Gemini CLI</dt><dd>{g.label}</dd></div><div><dt>API 通道</dt><dd>{a.label}</dd></div></dl>
        {x.installed && guidance!==false && <p className="notice">{guidance?"Codex 会带入本机的全局工作说明。连接可以测试，但不会发送书稿。":"无法确认全局说明是否隔离，不会发送书稿。"}</p>}</section><ModelSettings initial={s}/></>}
    <CallLogs book="_shared" base="/settings" logKey={log}/></main></>;
}

