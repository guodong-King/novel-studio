import { TopBar } from "../components/top-bar";

export default function NotFound() {
  return (
    <>
      <TopBar currentWork="书架" />
      <main><section className="empty">
        <h1>找不到这一页</h1>
        <p>可以<a href="/">返回书架</a>，继续查看作品。</p>
      </section></main>
    </>
  );
}
