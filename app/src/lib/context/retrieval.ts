import { parseDocument,stringify } from "yaml";
import { scopedBlock } from "./scope.ts";
import { materialFiles } from "./materials.ts";
import { scopedReader, type ContextRequest } from "./index.ts";
import { type Block } from "./payload.ts";
import { isolateTable,hiddenLayers,mysteryRows,findLeaks,truthPhrases,omission,type Isolation } from "./isolation.ts";
import { chapterPlan,chapterThreads,list } from "../outline/fields.ts";
import { planningOutline,indexFile,type Snapshot } from "../outline/tree.ts";
import { summaryShelf,type SummaryUnit } from "../summaries/catalog.ts";
import { sceneParts } from "../desk/format.ts";
import { compareScenes,sceneRefs } from "../migrate-v3/facts.ts";
import { factsAtScene,namesOf,resolveEntity,type Entity,type Fact } from "../entities/facts.ts";
import { sceneStatus,statusText } from "../entities/status.ts";
import { settingSections,indexableSetting,sections,keywords,type SettingSection } from "../entities/setting-sections.ts";
import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { characterCards } from "../entities/cards.ts";
import { listLogs } from "../model/logs.ts";

export type RecallInput={beat:string;entities:Entity[];catalog:string[]};
export type Recall=(input:RecallInput)=>Promise<string[]>;
const yaml=(v:unknown)=>stringify(v,{lineWidth:0}).trimEnd();
const body=(b:Block)=>b.number===1?b.text:b.text.slice(b.text.indexOf("\n")+1);
export function resident(row:SettingSection,refs:unknown){
  return (Array.isArray(refs)?refs:[]).some(value=>{
    const [file,heading]=String(value).trim().split(/\s*#\s*|\s+\/\s+|\.md\s*\/\s*/);
    const short=row.file.replace(/\.md$/,"");
    const f=file.replace(/\.md$/,"");
    return (f===short || short.endsWith("/"+f)) && (!heading || row.path.includes(heading));
  });
}
async function eligibleSummaries(s:Snapshot,chapter:number,volume:number,scene:string){
  const shelf=summaryShelf(s),part=Number(s.ownership[volume]??0),sealed=new Set<number>();
  const eligible:{unit:SummaryUnit;text:string;stale:boolean}[]=[];
  for(const kind of ["部快照","卷摘要","章摘要","场景摘要","全书梗概"] as const){
    for(const unit of shelf.units.filter(u=>u.kind===kind)){
      const n=unit.node;
      if(sealed.has(n.part) || kind==="部快照" && !(n.part<part) || kind==="卷摘要" && n.volume>=volume ||
        (kind==="章摘要" || kind==="场景摘要") && n.volume!==volume ||
        kind==="章摘要" && n.chapter>=chapter || kind==="场景摘要" && compareScenes(n.sceneId!,scene)>=0)continue;
      const r=await shelf.record(unit);
      if(!r?.text || kind==="部快照" && !r.confirmed || kind==="全书梗概" && !(r.through && r.through<volume))continue;
      if(kind==="部快照")sealed.add(n.part);
      eligible.push({unit,text:r.text,stale:await shelf.stale(unit,r)});
    }
  }
  return eligible;
}
async function usedExamples(book:string,previous:string[]){
  const used=new Set<string>(),prior=new Set(previous);
  for(const row of await listLogs(book)){
    if(row.purpose!=="生成正文"||row.error||!row.sceneId||!prior.has(row.sceneId))continue;
    for(const name of row.examples)used.add(name);
  }
  return used;
}
export async function retrieve(book:string,req:ContextRequest,meta:Record<string,unknown>,full:Block[],original?:Isolation,recall?:Recall){
  const s=await planningOutline(book),io=scopedReader(book),block=scopedBlock(book),root=s.root+"/";
  const blocks:Block[]=[];
  function add(name:string,files:string[],text:string,reason:string,options:Partial<Block>={}){
    const b={...block(blocks.length+1,name,files,text),reason,...options};blocks.push(b);return b;
  }
  const keep={protected:true};
  for(const b of full.slice(0,3))blocks.push({...b,reason:"常驻写作指令与风格规则",...keep});
  const node=s.all.find(n=>n.kind==="章" && n.n===req.chapter);
  const plan=node?.plan??chapterPlan({},req.chapter),target=req.sceneId??req.chapter+"-1";
  const current=s.all.find(n=>n.sceneId===target);
  const volume=node?.volume??Number(meta.当前卷??1);
  const beat=(req.purpose==="起草节拍"?"":current?.body??"")+(req.options?.extra?"\n"+req.options.extra:"");
  const rawPlan=s.sources.get(indexFile(volume)),row=rawPlan?checkedYaml(rawPlan).toJS()?.章节?.find((c:{章:number})=>Number(c.章)===req.chapter):null;
  const signals=beat+"\n"+yaml(plan)+"\n"+list(row?.地点).join("、");
  const previous=s.all.filter(n=>n.sceneId&&n.present&&compareScenes(n.sceneId,target)<0).sort((a,b)=>compareScenes(a.sceneId!,b.sceneId!));
  const memory=(name:string)=>root+"记忆/"+name+".yaml";
  const table=async(name:string)=>checkedYaml(await io.read(memory(name))).toJS()??[];
  const versioned=Number(meta.记忆版本)===3;
  const entities:Entity[]=versioned?await table("实体"):[];
  const settingsFiles=await materialFiles(io,root+"设定",true,true);
  const sharedCards=new Set(entities.filter(e=>e.设定文件&&entities.some(o=>o!==e && o.设定文件===e.设定文件)).map(e=>root+e.设定文件));
  const cards=await characterCards(settingsFiles,sharedCards);
  for(const card of cards)if(!resolveEntity(entities,card.name))entities.push({名称:card.name,类型:"人物",别名:[],设定文件:card.file.slice(root.length)});
  const structured=parseDocument(beat);
  const fields=structured.errors.length?{}:structured.toJS()??{};
  const declared=[...plan.出场,...list(fields.出场人物??fields.出场??fields.人物),...list(fields.POV??fields.视角)];
  // 自由格式节拍也认行首的人物/视角栏；正文里泛提的人只算被提及。
  for(const m of beat.matchAll(/^(?:出场(?:人物)?|人物|POV|视角)\s*[:：]\s*(.+)$/gmi))declared.push(...list(m[1].replace(/^\[|\]$/g,"")));
  const cast=new Set(declared.map(name=>resolveEntity(entities,name)?.名称??
    entities.find(e=>e.类型==="人物"&&namesOf(e).some(n=>name.includes(n)))?.名称??name));
  const indexed=new Map(await Promise.all(settingsFiles.filter(f=>indexableSetting(f.slice(root.length))).map(async f=>[f.slice(root.length),await io.read(f)] as const)));
  const excerpts=await settingSections(book,indexed,entities,beat+"\n"+list(row?.地点).join("、"));
  const summaries=await eligibleSummaries(s,req.chapter,volume,target);
  const reveal=root+"设定/谜团揭示.yaml",raw=settingsFiles.includes(reveal)?await io.read(reveal):null;
  const revealRows=raw?mysteryRows(raw):[];
  const hidden=original&&revealRows.length?hiddenLayers(revealRows,meta.当前揭示层级):[],phrases=truthPhrases(hidden);
  const sectionKey=(v:SettingSection)=>v.file+" # "+v.title;
  const catalog=[...entities.map(e=>e.名称),...summaries.map(v=>v.unit.label),...excerpts.filter(v=>!v.file.startsWith("设定/人物/")).map(sectionKey),...s.ledger.map(r=>r.ID)];
  const input={beat:beat+"\n"+yaml(plan),entities,catalog};
  if(recall && findLeaks(yaml(input),phrases,"召回助手资料",1).length)throw new StoreError("召回助手的目录或节拍含未揭示真相，请关闭助手后在预览里核对。");
  const suggestions=new Set(recall?(await recall(input)).filter(v=>catalog.includes(v)):[]);
  const layers=new Set([plan.揭示,...String(fields.揭示层级??fields.揭示??"").match(/L(?:\d+|∞)/g)??[]].filter(Boolean));
  const related=entities.filter(e=>cast.has(e.名称)||namesOf(e).some(n=>signals.includes(n))||suggestions.has(e.名称));
  const match=(text:string,people=related)=>people.find(e=>namesOf(e).some(n=>text.includes(n)));
  const castEntities=entities.filter(e=>cast.has(e.名称));
  const assistant="召回助手建议";
  const reason=(key:string,normal:string)=>suggestions.has(key)?assistant+" · "+normal:normal;
  for(const [key,text] of indexed)if(key==="设定/硬规则.md")add("硬规则",[root+key],text,"常驻硬规则，保留全文",keep);
  for(const person of new Set([...cast,...related.filter(e=>e.类型==="人物").map(e=>e.名称)])){
    const entity=resolveEntity(entities,person),card=cards.find(c=>c.name===person)??cards.find(c=>c.file===root+entity?.设定文件&&cards.filter(k=>k.file===c.file).length===1);
    if(cast.has(person)){
      add("人物卡 · "+person,card?[card.file]:[],card?.full??entity?.备注??person+"（尚无人物卡）","出场人物，保留整张卡",{...keep,group:"人物"});
    }else add("配角概要 · "+person,card?[card.file]:[memory("实体")],(card?.summary??person+"："+(entity?.备注||"身份待补")).replace(/\s*\n\s*/g," "),reason(person,"被提及但不出场，只取一行"),{group:"人物",trimRank:4});
  }
  if(versioned && (current?.file||node?.file)){
    const state=await sceneStatus({book,scene:target,sceneFile:root+(current?.file??node!.file),beat,meta,castNames:[...cast]});
    add("出场人物状态",state.sources,"上一场结束时\n"+statusText(state.states),"按生效区间取出场人物的当前状态",{...keep,group:"人物"});
  }
  const isolation=original?{...original,hits:[] as Isolation["hits"],settingsBlock:0,outlineBlock:undefined as number|undefined}:undefined;
  if(raw!==null){
    const masked=original?isolateTable(revealRows,hidden,original.restored):raw;
    const b=add("谜团揭示",[reveal],masked,original?"按当前揭示层级提供真相或写作暗示":"起草节拍可读谜团全文",keep);
    if(isolation)isolation.settingsBlock=b.number;
  }
  if(isolation && original?.outlineBlock){
    const file=root+"大纲/全书.md";
    isolation.outlineBlock=add("全书核心谜团",[file],isolation.whole?await io.read(file):omission,"沿用全书核心谜团隔离",keep).number;
  }
  for(const section of excerpts){
    const always=resident(section,meta.常驻设定);
    if(section.file==="设定/硬规则.md"||section.file.startsWith("设定/人物/")&&!always)continue;
    const entity=related.find(e=>section.entities.includes(e.名称));
    const key=sectionKey(section),layer=section.text.match(/L(?:\d+|∞)/g)?.find(l=>layers.has(l));
    if(always||entity||layer||section.term||suggestions.has(key)){
      add(section.title,[root+section.file],section.text,always?"作品指定的常驻设定":reason(key,entity?reason(entity.名称,"设定提到"+entity.名称):layer?"章纲或节拍指定揭示层级 "+layer:section.term?"节拍提到「"+section.term+"」":"补充设定"),
        always?keep:{group:"设定节选",trimRank:entity||layer?undefined:2});
    }
  }
  const chapterBlock=full.find(b=>b.name==="本章章纲");
  const chapterText=row?yaml(row):yaml(plan);
  const requiredThreads=chapterBlock?body(chapterBlock).split("\n必须包含").slice(1).join("\n必须包含"):"";
  add("本章章纲",chapterBlock?.sources??(node?[root+node.file]:[]),chapterText+(requiredThreads?"\n必须包含"+requiredThreads:""),"本章章纲与揭示上限，保留全文",keep);
  const exampleFile=root+"风格/范文库.md",exampleSource=await io.read(exampleFile);
  const focus=(beat.match(/^风格侧重\s*[:：]\s*(.+)$/m)?.[1]??"")+" "+plan.风格侧重;
  const used=await usedExamples(book,previous.slice(-3).map(n=>n.sceneId!));
  const samples=sections(exampleSource,exampleFile).filter(p=>/^#{2,6}\s/.test(p.text)&&!p.title.includes("待补充") && p.text.includes("\n"));
  const score=(title:string)=>keywords(focus).filter(t=>title.includes(t)).length;
  const matching=samples.filter(p=>score(p.title)>0),pool=matching.length?matching:samples;
  pool.sort((a,b)=>Number(used.has(a.title))-Number(used.has(b.title))||score(b.title)-score(a.title));
  for(const p of pool.slice(0,2))add("范文 · "+p.title,[exampleFile],p.text,"风格侧重「"+(focus.trim()||"未指定")+"」，最近三场用过的排后",{group:"范文",example:p.title});
  const facts=await table("事实") as Fact[];
  const effective=versioned?factsAtScene(facts,target,undefined,"before"):facts;
  const selectedFacts=effective.filter(f=>match([f.主体,f.值].join(" ")));
  for(const subject of new Set(selectedFacts.map(f=>f.主体))){
    add("有效事实 · "+subject,[memory("事实")],yaml(selectedFacts.filter(f=>f.主体===subject)),"相关实体，取上一场结束时有效的事实",{group:"事实与信息差"});
  }
  const gaps=(await table("信息差") as Record<string,unknown>[]).filter(g=>match(yaml(g),castEntities));
  if(gaps.length)add("出场人物的信息差",[memory("信息差")],yaml(gaps),"涉及出场人物的知情与未知",{group:"事实与信息差"});
  const threads=chapterThreads(plan,s.ledger);
  const beatIds=new Set(beat.match(/F\d+/g)??[]);
  const recoverIds=new Set([...beat.matchAll(/回收\s*[:：]?\s*\[?((?:F\d+(?:[、，,和及与\s]+)?)+)/g)].flatMap(m=>m[1].match(/F\d+/g)??[]));
  for(const id of [...recoverIds,...threads.filter(t=>t.action==="回收").map(t=>t.id)]){
    if(!s.ledger.some(clue=>clue.ID===id))throw new StoreError(id+" 计划回收，但伏笔账本缺少这条记录。请先补齐埋设依据。");
  }
  for(const clue of s.ledger){
    const actions=threads.filter(t=>t.id===clue.ID).map(t=>t.action);
    const explicit=beatIds.has(clue.ID),recover=actions.includes("回收")||recoverIds.has(clue.ID);
    const due=!!clue.计划回收章 && clue.计划回收章<req.chapter && clue.状态!=="已回收";
    const who=match(yaml(clue),related.filter(e=>cast.has(e.名称)||e.类型==="地点"));
    if(actions.length||explicit||due||suggestions.has(clue.ID))add("伏笔 "+clue.ID,[memory("伏笔")],yaml(clue),reason(clue.ID,actions.length?"本章计划"+actions.join("、"):due?"已过计划回收章，仍未回收":"节拍引用的伏笔"),{group:"伏笔",protected:recover});
    else if(who && clue.状态==="已埋")add("伏笔概要 "+clue.ID,[memory("伏笔")],clue.ID+" · "+clue.内容,"与"+who.名称+"有关的已埋伏笔",{group:"伏笔",trimRank:4});
    if(recover && !clue.埋设原文){
      const plant=previous.find(n=>sceneRefs(clue.埋设).includes(n.sceneId!));
      const original=plant?sceneParts(await io.read(root+plant.file)).body:"";
      if(!original)throw new StoreError(clue.ID+" 计划回收，但没有埋设原文。请先在台账确认原句。");
      add(clue.ID+" 埋设原场全文",[root+plant!.file],original,"埋设原句待确认，带入原场全文以免漏掉依据",{...keep,group:"伏笔"});
    }
  }
  const chapters=new Set([...new Set(previous.map(n=>n.chapter))].slice(-3));
  let previousBody=false;
  const feedback=new Map<number,{file:string;text:string}[]>();
  for(const n of [...previous].reverse()){
    if(previousBody && n.chapter!==req.chapter && !chapters.has(n.chapter))continue;
    const file=root+n.file,scene=sceneParts(await io.read(file));
    if(!scene.body)continue;
    if(!previousBody||n.chapter===req.chapter)add("场景 "+n.sceneId+" 全文",[file],scene.body,previousBody?"本章已写场景":"上一场已写正文",{...keep,group:"前情"});
    previousBody=true;
    const result=scene.notes["反馈结果"]?.trim();
    if(result && chapters.has(n.chapter))feedback.set(n.chapter,[{file,text:n.sceneId+"\n"+result},...feedback.get(n.chapter)??[]]);
  }
  for(const [chapter,rows] of feedback)add("第 "+chapter+" 章反馈",rows.map(r=>r.file),rows.map(r=>r.text).join("\n\n"),"最近三章的反馈结果",{group:"近期反馈",protected:chapter===Math.max(...feedback.keys()),trimRank:chapter===Math.max(...feedback.keys())?undefined:5,age:chapter});
  for(const {unit:u,text,stale} of summaries){
    const scene=u.kind==="场景摘要",chapter=u.kind==="章摘要";
    if(scene && !match(text,castEntities) && !suggestions.has(u.label))continue;
    add(u.label,[u.file],text,reason(u.label,scene?"同卷场景摘要" + (match(text,castEntities)?"涉及出场人物":"补充前情"):chapter?"本卷前章按章摘要":"更早卷部的压缩记忆或全书梗概"),{
      group:scene||chapter?"前情":"摘要层",protected:u.kind==="全书梗概",trimRank:chapter?3:u.kind==="全书梗概"?undefined:scene?undefined:1,age:u.scenes[0]?.chapter??0,staleSummaries:stale?[u.label]:[]});
  }
  const last=full.at(-1)!;
  add(last.name,last.sources,body(last),"本场节拍与本次要求，保留全文",keep);
  if(isolation)for(const b of blocks)isolation.hits.push(...findLeaks(b.text,phrases,b.sources.join("、")||b.name,b.number));
  return {blocks,isolation};
}
