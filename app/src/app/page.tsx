import { TopBar } from "../components/top-bar";
import { scanBookshelf, type ShelfBook } from "../lib/bookshelf";

export const dynamic = "force-dynamic";

const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
});

function BookCard({ book }: { book: ShelfBook }) {
  return (
    <article className="book-card">
      <div className="card-heading">
        <h2>{book.title}</h2>
        {book.status && <span className="status">{book.status}</span>}
      </div>
      {book.premise && <p className="premise">{book.premise}</p>}
      {book.notice && <p className="notice">{book.notice}</p>}
      {book.words !== undefined && book.modified !== undefined && (
        <dl className="book-details">
          <div><dt>总字数</dt><dd>{book.words.toLocaleString("zh-CN")} 字</dd></div>
          <div><dt>最近修改</dt><dd><time dateTime={new Date(book.modified).toISOString()}>{dateFormat.format(book.modified)}</time></dd></div>
        </dl>
      )}
    </article>
  );
}

export default async function Bookshelf() {
  let books: ShelfBook[] = [];
  let unreadable = false;
  try {
    books = await scanBookshelf();
  } catch {
    unreadable = true;
  }
  return (
    <>
      <TopBar currentWork="书架" />
      <main>
        <div className="shelf-heading">
          <div><h1>我的书架</h1>{!unreadable && <p>共 {books.length} 部作品</p>}</div>
          <button type="button" disabled><span aria-hidden="true">＋</span> 新建作品 <small>即将开放</small></button>
        </div>
        {books.length > 0 ? (
          <div className="book-grid">{books.map(book => <BookCard key={book.folder} book={book} />)}</div>
        ) : (
          <section className="empty">
            <div className="shelf-picture" aria-hidden="true"><i /><i /><i /><i /></div>
            <h2>{unreadable ? "暂时打不开书架" : "书架上还没有作品"}</h2>
            <p>{unreadable ? "请确认作品文件夹可以打开，再刷新此页。" : "首次导入《雾港》后，作品会出现在这里。"}</p>
          </section>
        )}
      </main>
    </>
  );
}
