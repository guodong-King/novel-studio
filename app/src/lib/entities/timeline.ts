import { namesOf,type Entity,type Fact } from "./facts.ts";
import { entityAppearances } from "./search-index.ts";
import { compareScenes,sceneRefs } from "../migrate-v3/facts.ts";
import { originScenes,type Entry } from "../postwrite/library.ts";

export async function entityTimeline(book:string,entity:Entity,facts:Fact[],clues:Entry[],gaps:Entry[]){
  const names=namesOf(entity),rows=facts.filter(r=>names.includes(r.主体));
  const events:{scene:string;kind:string;detail:string}[]=[];
  const add=(scene:string,kind:string,detail:string)=>events.push({scene,kind,detail});
  for(const r of rows){
    const old=rows.find(p=>p.ID===r.取代);
    add(r.生效起,old?"状态变化":"新增事实",r.属性+"："+(old?old.值+" → ":"")+r.值+"（"+r.ID+"）");
    for(const scene of sceneRefs(r.出处))if(scene!==r.生效起)add(scene,"事实出处",r.属性+"："+r.值+"（"+r.ID+"）");
    if(r.生效止 && !rows.some(p=>p.取代===r.ID && p.生效起===r.生效止))add(r.生效止,"失效",r.属性+"："+r.值);
    for(const h of r.变动历史??[])add(h.场景,"更正",r.属性+"："+h.原值+" → "+h.新值+"。"+h.理由+"「"+h.正文原句+"」");
  }
  const scenes=new Map<string,{terms:Set<string>;count:number}>();
  for(const hit of await entityAppearances(book,entity.名称)){
    const m=/\/(\d+)-(\d+)_/.exec(hit.file)!;
    const scene=Number(m[1])+"-"+Number(m[2]),info=scenes.get(scene)??{terms:new Set<string>(),count:0};
    info.terms.add(hit.term);info.count++;scenes.set(scene,info);
  }
  for(const [scene,info] of scenes)add(scene,"正文出场",[...info.terms].join("、")+" · "+info.count+" 处");
  for(const [table,related] of [["伏笔",clues],["信息差",gaps]] as const){
    for(const row of related){
      if(!names.some(n=>JSON.stringify(row).includes(n)))continue;
      const scenes=originScenes(table,row);
      for(const scene of scenes.length?scenes:[""]){
        const detail=table==="信息差"?row.信息+"（读者："+row.读者得知于+"；主角："+row.主角得知于+"）":
          row.ID+" · "+row.内容+" · "+(Array.isArray(row.变动历史)?row.变动历史.filter(h=>h.场景===scene).map(h=>[h.变动,h.说明].filter(Boolean).join(" · ")).join("、"):"");
        add(scene,table,detail);
      }
    }
  }
  return events.sort((a,b)=>a.scene && b.scene?compareScenes(a.scene,b.scene):Number(!!b.scene)-Number(!!a.scene));
}
