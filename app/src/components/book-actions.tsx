"use client";
import { useState, type FormEvent } from "react";
import { requestJson } from "./client-request";

export function NewBookForm() {
  const [open, setOpen] = useState(false),[wizard,setWizard]=useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage("");
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const { id } = await requestJson("/api/books", fields);
      window.location.assign("/books/" + id + (wizard?"/workshop":""));
    } catch (error) { setMessage((error as Error).message); setBusy(false); }
  }
  return <section className="new-book">
    <div className="actions">
      <button className="primary" aria-expanded={open} onClick={() => {setWizard(false);setOpen(!open||wizard);}}>＋ 新建作品</button>
      <button aria-expanded={open&&wizard} onClick={()=>{setWizard(true);setOpen(!open||!wizard);}}>用设定工坊向导新建</button>
      <a className="button" href="/api/export?kind=all">导出全部作品（zip）</a>
    </div>
    {open && <form className="panel book-form" onSubmit={create} noValidate>
      <label>书名<input name="title" autoFocus required /></label>
      <label>英文编号<input name="id" required autoCapitalize="none" spellCheck={false} aria-describedby="id-help" />
        <small id="id-help">用小写字母开头，可加数字和连字符，共 2～40 个字符。建好后用于打开作品。</small></label>
      <label>类型<input name="genre" /></label>
      <label>一句话介绍<textarea name="premise" rows={2} /></label>
      {message && <p className="notice" role="alert">{message}</p>}
      <div className="actions"><button className="primary" disabled={busy}>{busy ? "正在创建…" : wizard?"创建并进入设定工坊":"创建作品"}</button>
        <button type="button" disabled={busy} onClick={() => setOpen(false)}>取消</button></div>
    </form>}
  </section>;
}

export function ArchiveAction({ id, archived }: { id: string; archived: boolean }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function change() {
    setBusy(true); setMessage("");
    try { await requestJson("/api/books/" + encodeURIComponent(id), { archived: !archived }); window.location.assign("/"); }
    catch (err) { setMessage((err as Error).message); setBusy(false); }
  }
  return <div className="archive-action">{confirm ? <div className="confirmation">
    <p>归档后，这部作品会从书架收起。所有文件都会保留，随时可以恢复。</p>
    <div className="actions"><button onClick={change} disabled={busy}>确认归档</button>
      <button onClick={() => setConfirm(false)} disabled={busy}>取消</button></div>
  </div> : <button disabled={busy} onClick={() => archived ? change() : setConfirm(true)}>{archived ? "恢复到书架" : "归档这部作品"}</button>}
  {message && <p className="notice" role="alert">{message}</p>}</div>;
}
