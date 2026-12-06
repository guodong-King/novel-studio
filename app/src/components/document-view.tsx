import { isMap,isSeq } from "yaml";
import { checkedYaml,documentPath, openDocument } from "../lib/store/library";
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

export async function DocumentView({ book, file,entry }: { entry?:string; book: string | null; file?: string | string[] }) {
  try {
    const name = typeof file === "string" ? file : "";
    const state = await openDocument(documentPath(book, name));
    const hints=book && name===mysteryPath?await hintSetup(book,state.content):undefined;
    let entryRange:[number,number]|undefined;
    if(entry && /^\d+$/.test(entry) && /^记忆\/(事实|伏笔)\.yaml$/.test(name)){
      const seq=checkedYaml(state.content.replace(/\r\n/g,"\n")).contents;
      const node=isSeq(seq)?seq.items[Number(entry)]:null;
      if(isMap(node)&&node.range)entryRange=[node.range[0],node.range[1]];
    }
    return <DocumentEditor entryRange={entryRange} key={name} book={book} file={name} initial={state} hints={hints}/>;
  } catch (error) {
    return <main><h1>无法打开文档</h1><p>{error instanceof StoreError ? error.message : "请选择文档库里的文件。"}</p>
      <a href={book === null ? "/shared" : "/books/" + encodeURIComponent(book)}>返回文档库</a></main>;
  }
}
