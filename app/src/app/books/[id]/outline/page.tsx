import { OutlineWorkbench } from "../../../../components/outline-workbench";
import { openOutline } from "../../../../lib/outline/planning";
import { bookView } from "../../../../lib/book-view";
import { readSettings,resolveModel } from "../../../../lib/model/settings";
import { StoreError } from "../../../../lib/store/paths.mjs";

export default async function OutlinePage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{node?:string;workshop?:string}>}){
  const {id}=await params,{title,meta}=await bookView(id);
  try{
    const [initial,settings]=await Promise.all([openOutline(id),readSettings()]);
    return <OutlineWorkbench workshop={(await searchParams).workshop} initialNode={(await searchParams).node} book={id} title={title} initial={initial} defaults={resolveModel(settings,"展开章纲",meta)}
      codexModel={resolveModel(settings,"展开章纲",meta,"codex").model}/>;
  }catch(e){return <main><h1>无法显示大纲</h1><p>{e instanceof StoreError?e.message:"未能读取本书的大纲和章节目录。"}</p></main>;}
}
