export function TopBar({ currentWork }: { currentWork: string }) {
  return (
    <header className="top-bar">
      <div className="bar-inner">
        <a className="brand" href="/" aria-label="小说工作室，返回书架">
          <span className="book-mark" aria-hidden="true"><i /><i /><i /></span>
          小说工作室
        </a>
        <div className="context"><span>当前作品</span><b>{currentWork}</b></div>
      </div>
    </header>
  );
}
