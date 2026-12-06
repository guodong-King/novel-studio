import { BlindProgress } from "../../components/blind-progress";
import { blindProgress } from "../../lib/desk/blind-records";
import { scanBookshelf } from "../../lib/bookshelf";
import { TopBar } from "../../components/top-bar";
import { ModelSettings } from "../../components/model-settings";
import { CallLogs } from "../../components/call-logs";
import { channels } from "../../lib/model";
import { readSettings } from "../../lib/model/settings";
import { writingAccount } from "../../lib/model/codex-account";
import { CodexAccount } from "../../components/codex-account";

export const dynamic = "force-dynamic";
export default async function SettingsPage({searchParams}:{searchParams:Promise<{log?:string}>}) {
  const {log}=await searchParams;
  if (log) return <><TopBar currentWork="工作室设置"/><main className="stack"><h1>调用日志</h1>
    <CallLogs book="_shared" base="/settings" logKey={log}/></main></>;
  const s=await readSettings(),books=(await scanBookshelf(false,false)).filter(b=>!b.archived&&/^[a-z][a-z0-9-]{1,39}$/.test(b.folder)&&!!b.title&&!b.notice);
  const [c,g,a,account]=await Promise.all([channels.claude.status(),channels.gemini.status(),channels.api.status(),writingAccount(s.Codex专用目录)]);
  return <><TopBar currentWork="工作室设置"/><main className="stack"><h1>设置</h1>
    <section className="panel"><h2>模型通道</h2>
      <dl className="metadata"><div><dt>Claude Code</dt><dd>{c.installed?"已安装 · ":""}{c.version} {c.label}</dd></div>
        <div><dt>Gemini CLI</dt><dd>{g.label}</dd></div><div><dt>API 通道</dt><dd>{a.label}</dd></div></dl>
    </section><CodexAccount key={account.home} account={account}/><ModelSettings key={s.检索设置.模式} initial={s}/>
    {await Promise.all(books.map(async b=><section key={b.folder}><h2>《{b.title}》</h2><BlindProgress book={b.folder} value={await blindProgress(b.folder)}/></section>))}
    <CallLogs book="_shared" base="/settings" logKey={log}/></main></>;
}

