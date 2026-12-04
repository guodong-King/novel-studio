import { documentPath, openDocument } from "../lib/store/library";
import { StoreError } from "../lib/store/paths.mjs";
import { DocumentEditor } from "./document-editor";

export async function DocumentView({ book, file }: { book: string | null; file?: string | string[] }) {
  try {
    const name = typeof file === "string" ? file : "";
    const state = await openDocument(documentPath(book, name));
    return <DocumentEditor key={name} book={book} file={name} initial={state} />;
  } catch (error) {
    return <main><h1>无法打开文档</h1><p>{error instanceof StoreError ? error.message : "请选择文档库里的文件。"}</p>
      <a href={book === null ? "/shared" : "/books/" + encodeURIComponent(book)}>返回文档库</a></main>;
  }
}
