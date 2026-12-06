import { ArchiveAction } from "../../../components/book-actions";
import { LibraryTree, documentHref } from "../../../components/library-tree";
import { bookView } from "../../../lib/book-view";
import { bookStats } from "../../../lib/bookshelf";
import { manuscript, chapterHeading, label } from "../../../lib/manuscript";
import { bookRoot, fileTree } from "../../../lib/store/library";
import { StoreError } from "../../../lib/store/paths.mjs";

export default async function BookPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const base = "/books/" + id;
  const root = bookRoot(id);
  const { title, meta, notice } = await bookView(id);
  const [tree, stats, outline] = await Promise.all([fileTree(root), bookStats(root),
    manuscript(id).then(volumes => ({ volumes, error: "" }), e => ({ volumes: [], error: "无法显示章节，请检查正文里的章节目录和场景资料。" + (e instanceof StoreError ? e.message : "") }))]);
  return <main>
    <div className="shelf-heading"><div><h1>{title}</h1>{label(meta.一句话) && <p>{label(meta.一句话)}</p>}</div>
      <span className="status">{meta.已归档 === true ? "已归档" : label(meta.状态) || "未填写状态"}</span></div>
    {notice && <p className="notice">{notice} 可在下方打开 book.yaml 修正。</p>}
    <dl className="metadata"><div><dt>总字数</dt><dd>{stats.words.toLocaleString("zh-CN")} 字</dd></div>
      {["类型", "连载平台", "当前卷", "当前揭示层级", "硬规则范围", "默认写作模型", "id"].map(key =>
        <div key={key}><dt>{key === "id" ? "英文编号" : key}</dt><dd>{label(meta[key]) || "未填写"}</dd></div>)}</dl>
    <div className="actions"><a className="button primary" href={base+"/desk"}>进入写作台</a>
      <a className="button" href={base+"/workshop"}>设定工坊向导</a><a className="button" href={base+"/entities"}>实体</a>
      <a className="button" href={base+"/ledger"}>记忆台账</a><a className="button" href={base+"/search"}>全书搜索</a>
      <a className="button" href={base+"/logs"}>调用日志</a></div>
    <div className="book-columns">
      <section className="panel"><h2>章节与场景</h2>
        {outline.error && <p className="notice">{outline.error}</p>}
        {!outline.error && !outline.volumes.length && <p>还没有正文。</p>}
        {outline.volumes.map((v, i) => <section key={i}><h3>{v.heading}</h3>
          {!v.chapters.length && <p className="muted">还没有章节。</p>}
          {v.chapters.map(ch => <div key={ch.number} className="chapter"><h4>{chapterHeading(ch)}</h4>
            {ch.scenes.length ? <ul className="scenes">{ch.scenes.map(s => <li key={s.file}>
              <a href={documentHref(base, s.file)}>{s.number}　{s.title}</a><small>{s.status || "未填写状态"} · {s.words.toLocaleString("zh-CN")} 字</small>
            </li>)}</ul> : <p className="muted">还没有场景。</p>}</div>)}</section>)}</section>
      <section id="book-library" className="panel"><h2>作品文档库</h2><LibraryTree base={base} entries={tree} /></section>
    </div>
    <section className="book-tools"><h2>导出作品</h2><div className="actions">
      <a className="button" href={`/api/export?kind=zip&book=${id}`}>导出作品文件夹（zip）</a>
      <a className="button" href={`/api/export?kind=text&book=${id}`}>导出全文（Markdown）</a></div>
      <ArchiveAction id={id} archived={meta.已归档 === true} /></section>
  </main>;
}
