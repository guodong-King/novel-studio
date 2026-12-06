import { notFound } from "next/navigation";
import { bookView } from "../../../../lib/book-view";
import { deskIndex } from "../../../../lib/desk";
import { readSettings } from "../../../../lib/model/settings";
import { reportNames } from "../../../../lib/patrol/reports";
import { PatrolWorkbench } from "../../../../components/patrol-workbench";

export default async function PatrolPage({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{volume?:string}>}){
  const {id}=await params,{volume}=await searchParams,{meta,title}=await bookView(id);
  if(Number(meta.记忆版本)!==3)notFound();
  const [index,settings,names]=await Promise.all([deskIndex(id),readSettings(),reportNames(id)]);
  const chapters=index.filter(ch=>ch.scenes.length && !ch.missing.length && ch.scenes.every(s=>["待审","已通过"].includes(s.status)));
  return <main className="document-page stack"><nav className="desk-nav"><a href={"/books/"+id+"/ledger"}>← 记忆台账</a><a href={"/books/"+id+"/logs"}>调用日志</a></nav>
    <h1>《{title}》全局巡检</h1>{volume&&<p className="hint">先核对第 {volume} 卷，再回到台账生成卷摘要或部快照。</p>}
    <PatrolWorkbench book={id} names={names} chapters={chapters.map(c=>({n:c.chapter,volume:c.volume}))} volume={Number(volume)||Number(meta.当前卷)||1} initialMethod={settings.审校方式.全局巡检}/>
  </main>;
}
