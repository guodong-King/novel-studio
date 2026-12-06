export function TopBar({ currentWork,book,patrol }: { currentWork: string;book?:string;patrol?:boolean }) {
  return (
    <header className="top-bar">
      <div className="bar-inner">
        <a className="brand" href="/" aria-label="小说工作室，返回书架">
          <span className="book-mark" aria-hidden="true"><i /><i /><i /></span>小说工作室
        </a>
        <strong className="context">{currentWork}</strong>
        <nav aria-label="工作室导航">{book && <><a href={"/books/"+book+"/outline"}>大纲</a><a href={"/books/"+book+"/ideation"}>构思室</a><a href={"/books/"+book+"/desk"}>写作台</a><a href={"/books/"+book+"/entities"}>实体</a>{patrol&&<a href={"/books/"+book+"/patrol"}>巡检</a>}<a href={"/books/"+book+"#book-library"}>文档库</a></>}<a href="/">回书架</a><a href="/shared">共享文档库</a><a href="/settings">设置</a></nav>
      </div>
    </header>
  );
}
