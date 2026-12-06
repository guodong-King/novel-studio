import { list } from "../outline/fields.ts";
import { scenePov } from "../ideation/report.ts";
import { bookRoot, checkedYaml } from "../store/library.ts";
import { readText } from "../store/index.ts";
import { factsAtScene,namesOf,resolveEntity,type Entity } from "./facts.ts";

export type CastState={name:string;groups:string[];fields:{name:string;value:string}[]};
type Options={book:string;scene:string;sceneFile:string;beat:string;body?:string;castNames?:string[];meta:Record<string,unknown>;read?:typeof readText};
export async function sceneStatus({book,scene,sceneFile,beat,body="",castNames,meta,read=readText}:Options) {
  const root=bookRoot(book)+"/",index=sceneFile.slice(0,sceneFile.lastIndexOf("/"))+"/_章节.yaml";
  const entityFile=root+"记忆/实体.yaml",factFile=root+"记忆/事实.yaml";
  const sources=[root+"book.yaml",index,sceneFile,entityFile,factFile];
  const [entities,facts,chapter]=await Promise.all([entityFile,factFile,index].map(async f=>checkedYaml(await read(f)).toJS()));
  const cast=new Map<string,Entity>();
  const declared=castNames?[...castNames]:list(chapter.章节?.find((c:{章:number})=>Number(c.章)===Number(scene.split("-")[0]))?.出场);
  const pov=scenePov(beat);
  if(!castNames && pov && !(entities as Entity[]).some(e=>namesOf(e).some(n=>pov.includes(n))))declared.push(pov);
  for(const name of declared){
    const person=resolveEntity(entities,name)??{名称:name,类型:"人物",别名:[]};
    if(person.类型==="人物")cast.set(person.名称,person);
  }
  for(const e of entities as Entity[]){
    if(!castNames && e.类型==="人物" && namesOf(e).some(n=>beat.includes(n)||body.includes(n)))cast.set(e.名称,e);
  }
  const states:CastState[]=[],definitions=Object.entries(meta.状态字段??{});
  const previous=factsAtScene(facts,scene,undefined,"before");
  for(const person of cast.values()){
    const known=previous.filter(f=>resolveEntity(entities,f.主体)?.名称===person.名称 && f.类型==="状态");
    let card="";
    const file=person.设定文件;
    if(file?.startsWith("设定/人物/")){
      card=await read(root+file);sources.push(root+file);
      if((entities as Entity[]).some(other=>other.类型==="人物" && other.名称!==person.名称 && other.设定文件===file))
        card=card.split(/\r?\n/).filter(line=>{
          const firstCell=/^\s*\|([^|]+)\|/.exec(line);
          return namesOf(person).some(n=>(firstCell?.[1]??line).includes(n));
        }).join("\n");
    }
    const groups=definitions.filter(([group,fields])=>{
      if(group==="通用" || namesOf(person).includes(group))return true;
      if(resolveEntity(entities,group)?.类型==="人物")return false;
      return person.状态组?.includes(group) || person.备注?.includes(group) || card.includes(group)
        || list(fields).includes("品级") && /[一二三四五六七八九十\d]+品/.test(card)
        || known.some(f=>list(fields).includes(f.属性) && definitions.filter(([,v])=>list(v).includes(f.属性)).length===1);
    });
    const fields=[...new Set(groups.flatMap(([,v])=>list(v)))].map(name=>({
      name,value:known.filter(f=>f.属性===name).map(f=>f.值).join(" ／ ")||"未记录",
    }));
    states.push({name:person.名称,groups:groups.map(([group])=>group),fields});
  }
  return {states,sources:[...new Set(sources)]};
}
export function statusText(states:CastState[]){
  return states.map(s=>s.name+"（"+s.groups.join("、")+"）\n"+s.fields.map(f=>f.name+"："+f.value).join("\n")).join("\n\n")||"节拍和章纲尚未列出人物。";
}
