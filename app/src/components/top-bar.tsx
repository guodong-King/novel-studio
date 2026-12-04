export function TopBar({ currentWork }: { currentWork: string }) {
  return (
    <header className="top-bar">
      <div className="bar-inner">
        <a className="brand" href="/" aria-label="小说工作室，返回书架">
          <span className="book-mark" aria-hidden="true"><i /><i /><i /></span>小说工作室
        </a>
        <strong className="context">{currentWork}</strong>
        <nav aria-label="工作室导航"><a href="/">回书架</a><a href="/shared">共享文档库</a><a href="/settings">设置</a></nav>
      </div>
    </header>
  );
}
