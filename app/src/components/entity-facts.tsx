import { compareScenes } from "../lib/migrate-v3/facts";
import { factsAtScene,resolveEntity,type Entity,type Fact } from "../lib/entities/facts";
import { documentHref } from "./library-tree";

export function EntityFacts({base,facts,entities,at,scene,subject}:{base:string;facts:Fact[];entities:Entity[];at?:string;scene?:string;subject?:string}){
  const valid=at?factsAtScene(facts,at):facts;
  const groups=new Map<string,Fact[]>();
  for(const f of valid){
    const e=resolveEntity(entities,f.主体),name=e?.名称??f.主体;
    if(subject && ![name,...e?.别名??[]].some(n=>n.includes(subject)))continue;
    if(scene && !f.出处?.includes(scene) && !f.变动历史?.some(h=>h.场景===scene))continue;
    groups.set(name,[...groups.get(name)??[],f]);
  }
  const label=(f:Fact)=>f.ID+"（"+f.生效起+" 起）";
  return <section className="panel stack"><div className="actions"><h2>事实</h2><a href={documentHref(base,"记忆/事实.yaml")}>在文档库编辑</a></div>
    {!groups.size&&<p>没有符合条件的事实。</p>}
    {[...groups].map(([name,rows])=><section key={name}><h3><a href={base+"/entities?name="+encodeURIComponent(name)}>{name}</a></h3>
      <div className="ledger-scroll"><table><thead><tr>{["编号","属性","值","类型","生效起","生效止（不含）","取代链","出处","锁定","更正历史"].map(k=><th key={k}>{k}</th>)}</tr></thead><tbody>
        {rows.sort((a,b)=>compareScenes(a.生效起,b.生效起)).map(f=>{
          const chain=[f],seen=new Set([f.ID]);
          let old=facts.find(p=>p.ID===f.取代);
          while(old&&!seen.has(old.ID)){chain.unshift(old);seen.add(old.ID);const id=old.取代;old=facts.find(p=>p.ID===id);}
          return <tr key={f.ID}><td>{f.ID}</td><td>{f.属性}</td><td>{f.值}</td><td>{f.类型}</td><td>{f.生效起}</td><td>{f.生效止||"仍有效"}</td>
            <td>{chain.map(label).join(" → ")}</td><td>{f.出处.join("、")}</td><td>{f.锁定?"是":"否"}</td><td>{f.变动历史?.length?<details><summary>{f.变动历史.length} 次更正</summary>{f.变动历史.map((h,i)=><p key={i}>{h.场景} · {h.原值} → {h.新值}<br/>{h.理由}<br/>「{h.正文原句}」</p>)}</details>:"—"}</td></tr>;
        })}</tbody></table></div></section>)}</section>;
}
