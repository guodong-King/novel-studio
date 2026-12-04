import { LibraryTree } from "../../components/library-tree";
import { fileTree } from "../../lib/store/library";

export default async function SharedPage() {
  return <main><div className="shelf-heading"><h1>共享文档库</h1></div>
    <section className="panel"><LibraryTree base="/shared" entries={await fileTree("_shared")} /></section>
  </main>;
}
