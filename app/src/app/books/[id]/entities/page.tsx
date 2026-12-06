import { bookView } from "../../../../lib/book-view";
import { deskIndex } from "../../../../lib/desk";
import { namesOf,factsAtScene,type Entity,type Fact } from "../../../../lib/entities/facts";
import { entityTimeline } from "../../../../lib/entities/timeline";
import { readLedgers } from "../../../../lib/postwrite/library";
import { documentHref } from "../../../../components/library-tree";
import { EntityRename } from "../../../../components/entity-rename";

type Query={name?:string;scene?:string;q?:string;type?:string};
export default async function Entities({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<Query>}){
  const {id}=await params,q=await searchParams,base="/books/"+id,{title,meta}=await bookView(id);
  if(Number(meta.记忆版本)!==3)return <main><h1>实体</h1><p>这部作品还没有版本化的实体台账。</p></main>;
  const [tables,chapters]=await Promise.all([readLedgers(id,true),deskIndex(id)]);
  const entities=tables.实体 as unknown as Entity[],facts=tables.事实 as unknown as Fact[];
  const scenes=chapters.flatMap(c=>c.scenes);
  const options=entities.filter(e=>(!q.type || e.类型===q.type) && namesOf(e).some(n=>n.includes(q.q??"")));
  const entity=options.find(e=>namesOf(e).includes(q.name??""))??options[0];
  const scene=scenes.find(s=>s.id===q.scene)?.id??scenes.at(-1)?.id;
  const valid=scene && entity?factsAtScene(facts,scene,entity):[];
  const timeline=entity?await entityTimeline(id,entity,facts,tables.伏笔,tables.信息差):[];
  function href(name:string){return "?"+new URLSearchParams({name,scene:scene??"",q:q.q??"",type:q.type??""});}
  return <main className="document-page stack"><nav className="desk-nav"><a href={base}>← 作品页</a><a href={base+"/ledger"}>记忆台账</a></nav>
    <h1>《{title}》实体</h1><div className="room-layout"><aside className="panel stack"><form className="stack">
      <label>名称或别名<input name="q" defaultValue={q.q}/></label><label>类型<select name="type" defaultValue={q.type}><option value="">全部类型</option>
        {[...new Set(entities.map(e=>e.类型))].map(t=><option key={t}>{t}</option>)}</select></label><button>筛选实体</button></form>
      <nav className="stack">{options.map(e=><a aria-current={e===entity?"page":undefined} key={e.名称} href={href(e.名称)}>{e.名称} · {e.类型}</a>)}</nav></aside>
    {entity?<div className="stack"><section className="panel stack"><h2>{entity.名称}</h2><p>{entity.类型} · 别名：{entity.别名?.join("、")||"未登记"}</p>
      {entity.设定文件&&<a href={documentHref(base,entity.设定文件)}>在文档库打开{entity.类型==="人物"?"人物卡":"设定文件"}</a>}
      <form className="actions"><input type="hidden" name="name" value={entity.名称}/><input type="hidden" name="q" value={q.q??""}/><input type="hidden" name="type" value={q.type??""}/>
        <label>查看某一场时的状态<select name="scene" defaultValue={scene}>{scenes.map(s=><option key={s.id} value={s.id}>{s.id}　{s.title}</option>)}</select></label><button>查看</button></form>
      {!valid.length?<p>该场尚无有效事实。</p>:<dl>{valid.map(f=><div key={f.ID}><dt>{f.属性}</dt><dd>{f.值}</dd></div>)}</dl>}</section>
      <EntityRename key={entity.名称} book={id} name={entity.名称}/>
      <section className="panel stack"><h2>实体时间线</h2>{!timeline.length&&<p>尚无出场或关联记录。</p>}
        {timeline.map((e,i)=><article key={i}><strong>{scenes.some(s=>s.id===e.scene)?<a href={base+"/desk?chapter="+e.scene.split("-")[0]+"&scene="+e.scene}>{e.scene}</a>:e.scene||"未定场次"} · {e.kind}</strong><p>{e.detail}</p></article>)}</section></div>:<p>没有符合条件的实体。</p>}</div></main>;
}
