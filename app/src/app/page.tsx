import { TopBar } from "../components/top-bar";
import { ArchiveAction, NewBookForm } from "../components/book-actions";
import { scanBookshelf, type ShelfBook } from "../lib/bookshelf";

export const dynamic = "force-dynamic";
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
});

function BookCard({ book }: { book: ShelfBook }) {
  return <a className="book-card" href={"/books/" + encodeURIComponent(book.folder)}>
    <div className="card-heading"><h2>{book.title}</h2>{book.status && <span className="status">{book.status}</span>}</div>
    {book.premise && <p className="premise">{book.premise}</p>}
    {book.notice && <p className="notice">{book.notice}</p>}
    {book.words !== undefined && book.modified !== undefined && <dl className="book-details">
      <div><dt>总字数</dt><dd>{book.words.toLocaleString("zh-CN")} 字</dd></div>
      <div><dt>最近修改</dt><dd><time dateTime={new Date(book.modified).toISOString()}>{dateFormat.format(book.modified)}</time></dd></div>
    </dl>}
  </a>;
}

export default async function Bookshelf() {
  let all: ShelfBook[] = [];
  let unreadable = false;
  try { all = await scanBookshelf(true); } catch { unreadable = true; }
  const books = all.filter(b => !b.archived);
  const archived = all.filter(b => b.archived);
  return <><TopBar currentWork="书架" /><main>
    <div className="shelf-heading"><div><h1>我的书架</h1>{!unreadable && <p>共 {books.length} 部作品</p>}</div></div>
    <NewBookForm />
    {books.length ? <div className="book-grid">{books.map(book => <BookCard key={book.folder} book={book} />)}</div> :
      <section className="empty"><div className="shelf-picture" aria-hidden="true"><i /><i /><i /><i /></div>
        <h2>{unreadable ? "暂时打不开书架" : "书架上还没有作品"}</h2>
        <p>{unreadable ? "请确认作品文件夹可以打开，再刷新此页。" : "点击「新建作品」，开始写第一部书。"}</p></section>}
    <details className="archived"><summary>已归档的作品（{archived.length}）</summary>
      {archived.length ? archived.map(b => <div className="archive-row" key={b.folder}>
        <a href={"/books/" + encodeURIComponent(b.folder)}>{b.title}</a><ArchiveAction id={b.folder} archived /></div>) : <p>还没有归档的作品。</p>}
    </details>
  </main></>;
}
