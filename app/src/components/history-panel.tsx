"use client";
import { useEffect, useMemo, useState } from "react";
import { diffLines } from "diff";
import { requestJson } from "./client-request";

export interface DocumentState { content: string; revision: string }
interface VersionView { id: string; content: string; current: DocumentState }

const format = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
function timeLabel(id: string) {
  const iso = id.slice(0, 11) + id.slice(11, 19).replaceAll("-", ":") + id.slice(19, 24);
  return format.format(new Date(iso));
}

export function HistoryPanel({ url, readOnly, dirty, onRestore }: {
  url: string; readOnly: boolean; dirty: boolean; onRestore: (state: DocumentState) => void;
}) {
  const [versions, setVersions] = useState<string[]>([]);
  const [selected, setSelected] = useState<VersionView>();
  const [tab, setTab] = useState<"text" | "diff">("text");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    requestJson(url + "&history=1").then(data => { if (active) setVersions(data.versions); })
      .catch(e => { if (active) setMessage(e.message); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [url]);
  async function choose(id: string) {
    setBusy(true); setConfirm(false); setMessage("");
    try { const view = await requestJson(url + "&version=" + encodeURIComponent(id)); setSelected({ id, ...view }); }
    catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  async function restore() {
    if (!selected) return;
    setBusy(true); setMessage("");
    try { onRestore(await requestJson(url, { action: "restore", version: selected.id, revision: selected.current.revision })); }
    catch (error) { setMessage((error as Error).message + " 请重新选择版本，查看当前差异后再试。"); setConfirm(false); }
    finally { setBusy(false); }
  }
  const changes = useMemo(() => selected && tab === "diff" ?
    diffLines(selected.content, selected.current.content, { stripTrailingCr: true }) : [], [selected, tab]);
  return <section className="panel history"><h2>历史版本</h2>
    {message && <p role="alert" className="notice">{message}</p>}
    {busy && <p role="status">正在读取或保存，请稍候…</p>}
    {!busy && !versions.length && !message && <p>还没有历史版本。修改并保存后，上一版会出现在这里。</p>}
    <div className="version-list">{versions.map((id, i) => <button disabled={busy} key={id} aria-pressed={selected?.id === id}
      onClick={() => choose(id)}>{timeLabel(id)} · 第 {versions.length - i} 版</button>)}</div>
    {selected && <><h3>{timeLabel(selected.id)}</h3>
      <div className="actions"><button aria-pressed={tab === "text"} onClick={() => setTab("text")}>查看这一版全文</button>
        <button aria-pressed={tab === "diff"} onClick={() => setTab("diff")}>与当前版对比</button></div>
      {tab === "text" ? <pre className="source">{selected.content}</pre> :
        <div><p className="muted">从历史版到磁盘当前版，＋ 是新增，－ 是删去。</p>
          {changes.every(c => !c.added && !c.removed) ? <p>两版内容相同。</p> :
            <pre className="line-diff">{changes.map((c, i) => <span key={i} className={c.added ? "added" : c.removed ? "removed" : ""}>
              {c.value.replace(/\n$/, "").split("\n").map((line, j) => <span className="diff-row" key={j}>{c.added ? "＋ " : c.removed ? "－ " : "　 "}{line}</span>)}</span>)}</pre>}
        </div>}
      {!readOnly && (confirm ? <div className="confirmation"><p>用这一版替换当前文件？磁盘上的当前版会存入历史。{dirty && "编辑框里未保存的修改会放弃。"}</p>
        <div className="actions"><button disabled={busy} onClick={restore}>确认回退</button><button disabled={busy} onClick={() => setConfirm(false)}>取消</button></div></div> :
        <button disabled={busy} onClick={() => setConfirm(true)}>回退到这一版</button>)}</>}
  </section>;
}
