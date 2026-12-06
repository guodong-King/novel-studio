"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { previewDocument } from "../lib/preview";
import { requestJson, RequestError } from "./client-request";
import { HistoryPanel, type DocumentState } from "./history-panel";
import { ImpactWorkbench } from "./impact-workbench";
import { HintWorkbench, type HintSetup } from "./hint-workbench";

function Preview({ text }: { text: string }) {
  const { header, html } = useMemo(() => previewDocument(text), [text]);
  return <div className="preview">{header && <><h3>文件头信息</h3><pre>{header}</pre></>}
    <div dangerouslySetInnerHTML={{ __html: html }} /></div>;
}

export function DocumentEditor({ book, file, initial, hints,entryRange }: { book: string | null; file: string; initial: DocumentState; entryRange?:[number,number]; hints?:HintSetup|{error:string} }) {
  const router = useRouter();
  const [analyzing,setAnalyzing]=useState(false),[selection,setSelection]=useState(""),[reason,setReason]=useState("");
  const area=useRef<HTMLTextAreaElement>(null);
  useEffect(()=>{if(entryRange && area.current){area.current.focus();area.current.setSelectionRange(...entryRange);}},[entryRange]);
  const setting=!!book && file.startsWith("设定/");
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial.content);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [hintBusy,setHintBusy]=useState(false);
  const [conflict, setConflict] = useState(false);
  const [history, setHistory] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [destination, setDestination] = useState("");
  const leavePrompt = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);
  const base = book === null ? "/shared" : "/books/" + book;
  const url = "/api/document?" + new URLSearchParams(book === null ? { scope: "shared", file } : { book, file });
  const readOnly = book !== null && file.startsWith("归档/");
  const markdown = /\.md$/i.test(file);
  const dirty = draft !== saved.content;
  useEffect(() => { if (destination) leavePrompt.current?.scrollIntoView({ block: "center" }); }, [destination]);
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => { if (!leaving.current) { event.preventDefault(); event.returnValue = ""; } };
    function navigate(event: MouseEvent) {
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement) || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || anchor.target === "_blank") return;
      if (anchor.hash && anchor.origin === location.origin && anchor.pathname === location.pathname && anchor.search === location.search) return;
      event.preventDefault(); setDestination(anchor.href);
    }
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", navigate, true);
    return () => { window.removeEventListener("beforeunload", unload); document.removeEventListener("click", navigate, true); };
  }, [dirty]);
  function sync(state: DocumentState, notice: string) {
    setSelection("");setReason("");setSaved(state); setDraft(state.content); setMessage(notice); setConflict(false); setGeneration(n => n + 1);
    setDestination("");
    if (file === "book.yaml" || hints) router.refresh();
  }
  async function save(overwrite: boolean) {
    setBusy(true); setMessage("");
    try {
      const result = await requestJson(url, { action: "save", content: draft, revision: saved.revision, overwrite,reason });
      sync({ revision: result.revision, content: result.content ?? draft }, result.notice || "已保存。");
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) setConflict(true);
      else setMessage((error as Error).message);
    } finally { setBusy(false); }
  }
  async function reload(notice="已重新载入磁盘上的版本。") {
    setBusy(true);
    try { sync(await requestJson(url), notice); }
    catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); }
  }
  return <main className="document-page">
    <a href={base}>‹ 返回{book === null ? "共享文档库" : "作品文档库"}</a>
    <div className="shelf-heading"><div><h1>{file.split("/").at(-1)}</h1><p>{file}</p></div></div>
    {readOnly && <p className="hint">归档原件只读，不能修改。</p>}
    {book !== null && /^(正文|记忆)\//.test(file) && <p className="hint">正文和台账以后主要在写作台、台账页面操作。</p>}
    {book === null && file.startsWith("新书模板/") && <p className="hint">改这里只影响以后新建的作品。</p>}
    <div className="actions editor-actions">{!readOnly && <button className="primary" disabled={!dirty || busy || conflict || analyzing} onClick={() => save(false)}>{busy ? "处理中…" : "保存修改"}</button>}
      <button aria-expanded={history} onClick={() => setHistory(!history)}>历史版本</button>
      {dirty && <span className="notice">有未保存的修改，离开前请先保存。</span>}
      {message && <span role="status">{message}</span>}</div>
    {setting && !analyzing && dirty && <label>改动原因（直接保存可不填）<input value={reason} onChange={e=>setReason(e.target.value)}/></label>}
    {setting && !hintBusy && <ImpactWorkbench book={book!} file={file} before={saved.content} after={draft} selection={selection} reason={reason} setReason={setReason} onActive={setAnalyzing} onSaved={()=>reload("已保存设定影响分析。")}/>}
    {destination && <div className="confirmation" ref={leavePrompt} role="alert"><p>还有未保存的修改，要放弃并离开吗？</p><div className="actions">
      <button onClick={() => setDestination("")}>留下继续编辑</button>
      <button onClick={() => { leaving.current = true; window.location.assign(destination); }}>放弃修改并离开</button></div></div>}
    {conflict && <div className="confirmation" role="alert"><p>这个文件在别处被改过。</p><div className="actions">
      <button disabled={busy} onClick={()=>reload()}>重新载入（放弃我的修改）</button>
      <button disabled={busy} onClick={() => save(true)}>仍然保存（覆盖别处的修改，别处那版会存进历史）</button></div></div>}
    {history && <HistoryPanel key={generation} url={url} dirty={dirty} readOnly={readOnly || hintBusy || analyzing}
      onRestore={state => sync(state, "已回退，原来的当前版已存入历史。")} />}
    {book && hints && ("error" in hints?<p className="notice">无法起草写作暗示：{hints.error}</p>:
      <fieldset id="hints" className="hint-workspace" disabled={busy || analyzing || dirty || saved.revision!==initial.revision}>
        {dirty && <p className="notice">请先保存下面的原文修改，再起草或写入暗示。</p>}
        <HintWorkbench key={book+initial.revision} book={book} setup={hints} onWorking={setHintBusy}
          onSaved={()=>reload("写作暗示已写入，原文件已存入历史版本。")}/>
      </fieldset>)}
    <div className={!readOnly && markdown ? "editor-grid" : "editor-single"}>
      {!readOnly && <label className="editor-label">编辑原文<textarea ref={area} value={draft} readOnly={analyzing} disabled={busy || hintBusy}
        onSelect={e=>{const t=e.currentTarget;setSelection(t.value.slice(t.selectionStart,t.selectionEnd));}} spellCheck={false}
        onChange={e => { setDraft(e.target.value); setSelection(""); setMessage(""); }} /></label>}
      {markdown && <section className="preview-pane"><h2>预览</h2><Preview text={draft} /></section>}
      {readOnly && !markdown && <pre className="source">{draft}</pre>}
    </div>
  </main>;
}
