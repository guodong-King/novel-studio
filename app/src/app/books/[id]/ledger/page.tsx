import { pendingExplanations } from "../../../../lib/impact/records";
import { EntityFacts } from "../../../../components/entity-facts";
import type { Entity,Fact } from "../../../../lib/entities/facts";
import { deskIndex } from "../../../../lib/desk";
import { bookView } from "../../../../lib/book-view";
import { ledgers } from "../../../../lib/postwrite/formats";
import { readLedgers,columns,ledgerMarkdown,originScenes,hookState,extraLedgers,cellText } from "../../../../lib/postwrite/library";
import { documentHref } from "../../../../components/library-tree";
import { MigrationTasks } from "../../../../components/migration-tasks";
import { migrationTasks } from "../../../../lib/migrate-v3/workflow";
import { SummaryLedger } from "../../../../components/summary-ledger";
import { summaryLedger } from "../../../../lib/summaries/workflow";

export default async function Ledger({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{at?:string;scene?:string;subject?:string;state?:string;markdown?:string}>}){
  const {id}=await params,base="/books/"+id,q=await searchParams;
  const {title,meta}=await bookView(id),versioned=Number(meta.记忆版本)===3;
  const [tables,pending,tasks,summaries]=await Promise.all([readLedgers(id,versioned),pendingExplanations(id),migrationTasks(id),versioned?summaryLedger(id):[]]);
  const available=versioned?(await deskIndex(id)).flatMap(ch=>ch.scenes.map(s=>s.id)):[];
  const names=[...ledgers,...(versioned?extraLedgers:[])];
  const scenes=[...new Set(names.flatMap(k=>tables[k]!.flatMap(row=>originScenes(k,row))))].sort((a,b)=>a.localeCompare(b,"en",{numeric:true}));
  const md=q.markdown?ledgerMarkdown(title,tables,typeof meta.主角==="string"?meta.主角:undefined):"";
  return <main className="document-page stack"><nav className="desk-nav"><a href={base}>← 作品页</a><a href={base+"/search"}>全书搜索</a>{versioned&&<a href={base+"/patrol"}>全局巡检</a>}</nav><h1>《{title}》记忆台账</h1>
    {versioned&&<SummaryLedger book={id} items={summaries}/>}
    <MigrationTasks book={id} items={tasks}/>
    <section className="panel"><h2>待后文解释</h2>{pending.length?<ul>{pending.map((note,i)=><li key={i}>{note}</li>)}</ul>:<p>目前没有待解释的设定变更。</p>}</section>
    <form className="model-choices"><label>出处场景<select name="scene" defaultValue={q.scene}><option value="">全部场景</option>{scenes.map(s=><option key={s}>{s}</option>)}</select></label>
    {versioned&&<label>有效事实截至<select name="at" defaultValue={q.at}><option value="">显示所有区间</option>{available.map(s=><option key={s}>{s}</option>)}</select></label>}
    <label>事实主体<input name="subject" defaultValue={q.subject}/></label><label>伏笔状态<select name="state" defaultValue={q.state}><option value="">全部状态</option>{["计划","已埋","推进","已回收","其它"].map(s=><option key={s} value={s}>{s==="计划"?"计划（尚未埋设）":s}</option>)}</select></label><button>筛选</button></form>
    {names.map(k=>versioned && k==="事实"?<EntityFacts key={k} base={base} entities={tables.实体 as unknown as Entity[]} facts={tables.事实 as unknown as Fact[]}
      at={available.includes(q.at??"")?q.at:undefined} scene={q.scene} subject={q.subject}/>:<section key={k} className="panel stack"><div className="actions"><h2>{k}</h2><a href={documentHref(base,"记忆/"+k+".yaml")}>在文档库编辑</a></div>
    <div className="ledger-scroll"><table><thead><tr>{columns[k].map(c=><th key={c}>{c}</th>)}{k==="伏笔"&&<th>变动历史</th>}</tr></thead><tbody>{tables[k]!.filter(r=>(!q.scene||originScenes(k,r).includes(q.scene))&&(k!=="事实"||!q.subject||String(r.主体).includes(q.subject))&&(k!=="伏笔"||!q.state||hookState(r)===q.state)).map((r,i)=><tr key={i}>{columns[k].map(c=><td key={c}>{cellText(r[c])}</td>)}{k==="伏笔"&&<td><details><summary>查看</summary>{Array.isArray(r.变动历史)&&r.变动历史.map((h,j)=><p key={j}>{h.场景}　{h.变动}　{h.说明}</p>)}</details></td>}</tr>)}</tbody></table></div></section>)}
    <section className="panel stack"><a className="button" href="?markdown=1#markdown">生成 Markdown 视图</a>{md&&<div id="markdown"><a download={title+" · 记忆台账.md"} href={"data:text/markdown;charset=utf-8,"+encodeURIComponent(md)}>下载完整台账</a><pre className="source">{md}</pre></div>}</section></main>;
}
