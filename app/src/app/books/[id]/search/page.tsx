import { bookView } from "../../../../lib/book-view";
import { searchBook } from "../../../../lib/postwrite/library";
import { documentHref } from "../../../../components/library-tree";

export default async function Search({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{q?:string}>}){
  const {id}=await params,{q=""}=await searchParams,base="/books/"+id;
  const [{title},hits]=await Promise.all([bookView(id),searchBook(id,q)]);
  return <main className="document-page stack"><nav className="desk-nav"><a href={base}>← 作品页</a><a href={base+"/ledger"}>记忆台账</a></nav><h1>《{title}》全书搜索</h1>
    <form className="actions"><label>关键词<input name="q" defaultValue={q} required/></label><button className="primary">搜索</button></form>
    {q && <p>{hits.length?"找到 "+hits.length+" 处":"没有找到对应文字。"}</p>}
    {hits.map((h,i)=><article key={i} className="panel"><a href={h.scene?base+"/desk?chapter="+h.scene.split("-")[0]+"&scene="+h.scene:documentHref(base,h.file)}>{h.file} · {h.scene} {h.section} · 第 {h.line} 行</a><p>{h.left}<mark>{q}</mark>{h.right}</p></article>)}</main>;
}
