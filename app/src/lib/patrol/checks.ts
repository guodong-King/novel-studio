import { namesOf,type Fact,type Entity } from "../entities/facts.ts";
import { compareScenes,sceneRefs } from "../migrate-v3/facts.ts";
import type { LedgerRow } from "../foreshadow.ts";
import type { AuditRow } from "../postwrite/formats.ts";
import { timeConflicts,type StoryTime } from "./story-time.ts";

export type PatrolScene={id:string;body:string;chapter:number;volume:number;segment:string;origin:string;file:string};
type Clue=LedgerRow&{变动历史?:{场景:string;变动:string;说明?:string}[]};
export function clueEvents(clue:Clue){
  const history=[...clue.变动历史??[]];
  // 早期账本只在状态文字里写“已回收（4-1 …）”，历史可能只有埋设。
  const event=clue.状态?.match(/^(已回收|推进)[（(]\s*(\d+-\d+)/);
  if(event && !history.some(h=>h.场景===event[2]&&h.变动.includes(event[1]==="已回收"?"回收":"推进")))
    history.push({场景:event[2],变动:event[1]==="已回收"?"回收":"推进"});
  return history;
}
export type Evidence={scenes:PatrolScene[];facts:Fact[];times:StoryTime[];entities:Entity[];clues:Clue[];
  plantBodies:Map<string,string>;orders:Record<string,string[]>};
const sentences=(s:string)=>s.match(/[^。！？\n]+[。！？]?/g)?.map(x=>x.trim()).filter(Boolean)??[];
function anchor(scene:PatrolScene,keywords:string[]){
  const lines=sentences(scene.body);
  const line=keywords.filter(Boolean).map(word=>lines.find(s=>s.includes(word))).find(Boolean)??lines[0];
  return line?.slice(0,160)??"";
}
export function repeatedPhrases(scenes:PatrolScene[]){
  type Hit={count:number;chapters:Set<number>;scene:PatrolScene;quote:string};
  const counts=new Map<string,Hit>();
  for(const scene of scenes)for(const m of scene.body.matchAll(/[\p{Script=Han}A-Za-z0-9]+/gu)){
    const phrase=m[0];
    const pattern=phrase.replace(/[\d一二两三四五六七八九十百]+(?=[处次遍个句话])/g,"N");
    const add=(key:string,quote:string)=>{
      const row=counts.get(key)??{count:0,chapters:new Set<number>(),scene,quote};
      row.count++;row.chapters.add(scene.chapter);counts.set(key,row);
    };
    if(phrase.length>=3)add(pattern,phrase);
    // 完整分句之外，统计嵌在不同长句中的相同意象或短语。
    for(const size of [4,8])for(let i=0;i+size<=phrase.length && size<phrase.length;i++){
      const word=phrase.slice(i,i+size);add(word,word);
    }
  }
  const candidates=[...counts].filter(([,r])=>r.count>=3 && r.chapters.size>=2)
    .sort(([a,x],[b,y])=>y.count-x.count || b.length-a.length);
  const kept:typeof candidates=[];
  for(const entry of candidates){
    if(!kept.some(([phrase,r])=>r.count===entry[1].count && phrase.includes(entry[0])))kept.push(entry);
    if(kept.length===30)break;
  }
  return kept;
}
export function programChecks(data:Evidence):AuditRow[]{
  const {scenes,facts,times,entities,clues,orders,plantBodies}=data;
  if(!scenes.length)return [];
  const rows:AuditRow[]=[],byId=new Map(scenes.map(s=>[s.id,s])),last=scenes.at(-1)!;
  function add(kind:string,scene:PatrolScene|undefined,problem:string,basis:string,direction:string,keywords:string[]=[],quote?:string){
    if(!scene)return;
    const excerpt=quote??anchor(scene,keywords);
    if(!excerpt || !scene.body.includes(excerpt))return;
    rows.push({检查项:kind,位置:scene.id+"「"+excerpt+"」",问题:problem,依据:basis,程度:"待核对",修改方向:direction,来源:"程序"});
  }
  const groups=new Map<string,Fact[]>();
  for(const f of [...facts].sort((a,b)=>compareScenes(a.生效起,b.生效起))){
    const name=entities.find(e=>namesOf(e).includes(f.主体))?.名称??f.主体,key=JSON.stringify([name,f.属性]);
    const prior=groups.get(key)??[];
    for(const old of prior){
      if(old.值===f.值 || old.生效止 && compareScenes(old.生效止,f.生效起)<=0)continue;
      const scene=scenes.find(s=>compareScenes(s.id,f.生效起)>=0 && (!old.生效止||compareScenes(s.id,old.生效止)<0) && (!f.生效止||compareScenes(s.id,f.生效止)<0));
      add("事实冲突",scene,name+"的「"+f.属性+"」在同一有效区间有不同值",
        [old,f].map(r=>r.ID+" "+r.生效起+" 至 "+(r.生效止??"现在")+"："+r.值).join(" ／ "),"对照两条事实的值与生效止；引文用于定位场景。",[f.值,old.值,name]);
    }
    const prev=prior.find(p=>p.ID===f.取代)??prior.at(-1),order=orders[f.属性];
    if(prev && prev.生效起!==f.生效起 && Array.isArray(order)){
      const a=order.indexOf(prev.值),b=order.indexOf(f.值);
      if(a>=0 && b>=0 && Math.abs(b-a)>1)add("状态连续",byId.get(f.生效起),name+"的"+f.属性+"跳级："+prev.值+" → "+f.值,
        prev.ID+" → "+f.ID+"；作品取值顺序："+order.join(" → "),"核对中间阶段或正文依据。",[f.值,name]);
    }
    prior.push(f);groups.set(key,prior);
  }
  for(const t of timeConflicts([...times].sort((a,b)=>compareScenes(a.场景,b.场景))))
    add("故事时间",byId.get(t.scene),t.problem,t.basis,"核对两场的开始、结束与回忆备注；引文用于定位场景。");
  for(const clue of clues){
    const plant=sceneRefs(clue.埋设)[0],history=clueEvents(clue);
    if(!plant || compareScenes(plant,last.id)>0 || clue.状态==="计划")continue;
    const past=history.filter(h=>compareScenes(h.场景,last.id)<=0);
    const recovered=past.find(h=>/回收/.test(h.变动));
    const done=!!recovered || clue.状态?.startsWith("已回收") && !history.some(h=>/回收/.test(h.变动));
    const at=byId.get(plant)??last,quote=clue.埋设原文,phrase=quote && at.body.includes(quote)?quote:undefined;
    if(!done && clue.计划回收章 && clue.计划回收章<=last.chapter)add("伏笔",at,clue.ID+" 到期未回收","埋于 "+plant+"，计划第 "+clue.计划回收章+" 章回收。","核对章纲和回收记录。",[],phrase);
    if(!done && !past.some(h=>/推进/.test(h.变动)) && (clue.计划推进章?.some(n=>n<=last.chapter) || !clue.计划推进章?.length && last.chapter>Number(plant.split("-")[0]) && clue.状态==="已埋"))
      add("伏笔",at,clue.ID+" 只埋不推","埋于 "+plant+"，截至 "+last.id+" 没有推进记录。","确认是否安排推进。",[],phrase);
    if(recovered && byId.has(recovered.场景) && (!quote || !plantBodies.get(plant)?.includes(quote)))
      add("伏笔",byId.get(recovered.场景),clue.ID+" 回收时缺少可核实的埋设原文","埋设 "+plant+"；账本引文："+(quote||"未填"),"补核埋设原句，再比对回收情节。");
  }
  for(const [term,r] of repeatedPhrases(scenes))add("重复",r.scene,"「"+term+"」跨章重复 "+r.count+" 次",
    "出现章节："+[...r.chapters].join("、"),"判断是有意复现还是需要换用表达。",[],r.quote);
  for(const scene of scenes)for(const person of entities.filter(e=>e.类型==="人物")){
    // 只认有明确指代的称谓，不能从同姓就断言是同一人。
    const names=namesOf(person).map(n=>n.replace(/[.*+?^$(){}|[\]\\]/g,"\\$&")).join("|");
    const re=new RegExp("(?:(?:"+names+")(?:(?:又|也)?被(?:人)?(?:叫作|叫做|称为|称作)|的(?:绰号|外号|别名)是|[，,]?(?:又名|人称|绰号))|(?:称呼|叫|称)(?:"+names+")为?)[「“‘]([^」”’\\n]{1,20})[」”’]","g");
    for(const m of scene.body.matchAll(re))if(!namesOf(person).includes(m[1]))add("称呼",scene,person.名称+"被称为「"+m[1]+"」，实体表未登记",
      "已登记："+namesOf(person).join("、"),"确认是新别名、误称还是人物有意用错。",[],m[0]);
  }
  return rows;
}
