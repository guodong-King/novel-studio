import { documentPath, openDocument } from "../lib/store/library";
import { StoreError } from "../lib/store/paths.mjs";
import { DocumentEditor } from "./document-editor";
import { bookView } from "../lib/book-view";
import { readSettings, resolveModel } from "../lib/model/settings";
import { hintPurpose, mysteryPath } from "../lib/writing-hints/formats";
import { hintLayers } from "../lib/writing-hints/layers";

async function hintSetup(book:string,source:string) {
  try {
    const [{meta},settings]=await Promise.all([bookView(book),readSettings()]);
    return {current:String(meta.当前揭示层级),layers:hintLayers(source,meta.当前揭示层级),
      defaults:resolveModel(settings,hintPurpose,meta),codexModel:resolveModel(settings,hintPurpose,meta,"codex").model};
  } catch (e) {return {error:e instanceof StoreError?e.message:"暂时无法起草，请检查谜团揭示表与作品设置。"};}
}

export async function DocumentView({ book, file }: { book: string | null; file?: string | string[] }) {
  try {
    const name = typeof file === "string" ? file : "";
    const state = await openDocument(documentPath(book, name));
    const hints=book && name===mysteryPath?await hintSetup(book,state.content):undefined;
    return <DocumentEditor key={name} book={book} file={name} initial={state} hints={hints}/>;
  } catch (error) {
    return <main><h1>无法打开文档</h1><p>{error instanceof StoreError ? error.message : "请选择文档库里的文件。"}</p>
      <a href={book === null ? "/shared" : "/books/" + encodeURIComponent(book)}>返回文档库</a></main>;
  }
}
