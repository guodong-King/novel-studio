import { IdeationRoom } from "../../../../components/ideation-room";
import { bookView } from "../../../../lib/book-view";
import { checklist } from "../../../../lib/workshop/progress";
import { roomCatalog } from "../../../../lib/ideation/context";
import { sessionList,openSession } from "../../../../lib/ideation/sessions";
import { tools } from "../../../../lib/ideation/types";
import { readSettings,resolveModel } from "../../../../lib/model/settings";
import { StoreError } from "../../../../lib/store/paths.mjs";

export default async function IdeationPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{node?:string;session?:string}>}){
  const {id}=await params,query=await searchParams,{meta,title}=await bookView(id);
  try{
    const [catalog,list,settings,checks]=await Promise.all([roomCatalog(id),sessionList(id),readSettings(),checklist()]);
    const defaults=Object.fromEntries(tools.map(tool=>[tool,resolveModel(settings,tool,meta)]));
    const active=query.session?await openSession(id,query.session):null;
    return <IdeationRoom checklist={checks} book={id} title={title} catalog={catalog} initialList={list} initialNode={query.node}
      active={active?{file:active.file,session:active.session}:null} defaults={defaults} codexModel={resolveModel(settings,"方案生成",meta,"codex").model}/>;
  }catch(e){return <main><h1>构思室</h1><p>{e instanceof StoreError?e.message:"暂时无法读取本书的构思资料。"}</p><a href={"/books/"+id+"/ideation"}>返回会话列表</a></main>;}
}
