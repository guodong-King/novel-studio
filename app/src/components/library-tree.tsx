import type { TreeEntry } from "../lib/store/library";

export function documentHref(base: string, file: string) { return base + "/document?file=" + encodeURIComponent(file); }

const folders = ["设定", "风格", "大纲", "构思", "归档", "正文", "记忆"];
export function LibraryTree({ entries, base }: { entries: TreeEntry[]; base: string }) {
  function rows(nodes: TreeEntry[]) {
    return <ul className="file-list">{nodes.map(e => <li key={e.file}>{e.children ?
      <details><summary>{e.name}{base !== "/shared" && e.file === "归档" && <small>只读</small>}</summary>
        {e.children.length ? rows(e.children) : <p className="folder-note">{base === "/shared" && e.file === "提示词模板" ?
          "还没有模板，M2 起由系统提供" : "这个文件夹还是空的。"}</p>}</details> :
      <a href={documentHref(base, e.file)}>{e.name}</a>}</li>)}</ul>;
  }
  const ordered = base === "/shared" ? entries : [...entries].sort((a, b) => {
    const rank = (e: TreeEntry) => e.file === "book.yaml" ? -1 : folders.includes(e.file) ? folders.indexOf(e.file) : 10;
    return rank(a) - rank(b);
  });
  return rows(ordered);
}
