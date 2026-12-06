import { stringify } from "yaml";
import { fillTemplate,scopedReader } from "../context/index.ts";
import { hiddenLayers,mysteryRows,truthPhrases,findLeaks } from "../context/isolation.ts";
import { materialFiles } from "../context/materials.ts";
import { inBookContext,scopedBlock } from "../context/scope.ts";
import { payload,type Block } from "../context/payload.ts";
import { sceneParts,positive } from "../desk/format.ts";
import { planningOutline,numbered } from "../outline/tree.ts";
import { volumeRules } from "../outline/fields.ts";
import { summaryUnits } from "../summaries/catalog.ts";
import { compareScenes,sceneRefs } from "../migrate-v3/facts.ts";
import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { readOptional } from "../impact/records.ts";
import { clueEvents,programChecks,type Evidence,type PatrolScene } from "./checks.ts";

export const categories=["事实冲突","故事时间","状态连续","硬规则","信息差","伏笔","重复","称呼","设定漂移"];
export const patrolMaterials=inBookContext(async function(book:string,first:number,last:number){
  positive(first);positive(last);
  if(last<first)throw new StoreError("结束章不能早于起始章。");
  const s=await planningOutline(book),io=scopedReader(book),root=s.root+"/",block=scopedBlock(book);
  const cache=new Map<string,string>();
  async function read(file:string){if(!cache.has(file))cache.set(file,await io.read(file));return cache.get(file)!;}
  const bookFile=root+"book.yaml",meta=checkedYaml(await read(bookFile)).toJS();
  if(Number(meta.记忆版本)!==3)throw new StoreError("本书尚未启用版本化台账。");
  const chapters=s.all.filter(n=>n.kind==="章" && n.n>=first && n.n<=last).sort((a,b)=>a.n-b.n);
  if(chapters[0]?.n!==first || chapters.at(-1)?.n!==last)throw new StoreError("请选择本书已有的起始章和结束章。");
  const volumes=s.all.filter(n=>n.kind==="卷" && chapters.some(ch=>ch.volume===n.n));
  const segments=new Map(volumes.map(v=>[v.n,volumeRules(v.body).segments]));
  const scenes:PatrolScene[]=[];
  for(const ch of chapters){
    if(!ch.children.length)throw new StoreError("第 "+ch.n+" 章还没有定稿，请缩小范围。");
    for(const n of ch.children){
      if(!n.present)throw new StoreError("场景 "+n.sceneId+" 缺稿，请缩小范围。");
      const file=root+n.file,{doc,body}=sceneParts(await read(file));
      if(!body || !["已通过","待审"].includes(String(doc.get("状态"))))throw new StoreError("场景 "+n.sceneId+" 还没有选定正文，请缩小范围。");
      const segment=segments.get(n.volume)?.find(seg=>seg.first<=ch.n && seg.last>=ch.n)?.name || ch.plan?.段 || "第 "+ch.n+" 章";
      scenes.push({id:n.sceneId!,body,file,volume:n.volume,chapter:ch.n,origin:String(doc.get("写作通道")??""),segment:numbered(n.volume,"卷")+" · "+segment});
    }
  }
  scenes.sort((a,b)=>compareScenes(a.id,b.id));
  const template="_shared/提示词模板/全局巡检.md",system=fillTemplate(await read(template),meta);
  const common=[block(1,"全局巡检指令",[template],system.text,system.missing)];
  const add=(name:string,files:string[],content:string)=>common.push(block(common.length+1,name,files,content));
  const settings=await materialFiles(io,root+"设定",true,true);
  for(const f of settings)add("审校用设定 · "+f.slice(root.length),[f],await read(f));
  const indexes=[...new Set(chapters.map(c=>root+c.file))];
  for(const ch of chapters)cache.set(root+ch.file,s.sources.get(ch.file)!);
  add("逐章揭示上限与计划",[bookFile,...indexes],stringify({当前揭示层级:meta.当前揭示层级,状态字段:meta.状态字段,状态字段取值:meta.状态字段取值,章纲:chapters.map(c=>c.plan)}));
  for(const v of volumes)if(v.present){cache.set(root+v.file,s.sources.get(v.file)!);add("卷纲 · "+v.title,[root+v.file],v.body);}
  const table=async(k:string)=>{const f=root+"记忆/"+k+".yaml",raw=await read(f);add(k,[f],raw);return checkedYaml(raw).toJS()??[];};
  const facts=await table("事实"),times=await table("故事时间"),entities=await table("实体"),clues:Evidence["clues"]=await table("伏笔");
  await table("信息差");
  const plantBodies=new Map(scenes.map(sc=>[sc.id,sc.body]));
  for(const c of clues){
    if(!clueEvents(c).some(h=>/回收/.test(h.变动) && scenes.some(sc=>sc.id===h.场景)))continue;
    const id=sceneRefs(c.埋设)[0],n=s.all.find(n=>n.sceneId===id && n.present && n.kind==="场");
    if(n && !plantBodies.has(id))plantBodies.set(id,sceneParts(await read(root+n.file)).body);
    if(n && c.埋设原文 && plantBodies.get(id)?.includes(c.埋设原文))add(c.ID+" 已核实的埋设原句",[root+n.file],id+"「"+c.埋设原文+"」");
  }
  const checks=programChecks({scenes,facts,times,entities,clues,plantBodies,orders:meta.状态字段取值??{}});
  const truth=cache.get(root+"设定/谜团揭示.yaml");
  if(truth){
    const layers=mysteryRows(truth);
    for(const ch of chapters){
      if(!ch.plan?.揭示)continue;
      const phrases=truthPhrases(hiddenLayers(layers,ch.plan.揭示));
      for(const sc of scenes.filter(sc=>sc.chapter===ch.n))for(const hit of findLeaks(sc.body,phrases,sc.id,0))
        checks.push({检查项:"信息差",位置:sc.id+"「"+hit.phrase+"」",问题:"正文命中 "+hit.level+" 的真相原句",
          依据:"本章揭示上限 "+ch.plan.揭示,程度:"待核对",修改方向:"对照语境判断是否提前坐实，而非仅有措辞巧合。",来源:"程序"});
    }
  }
  add("程序已发现的问题（不要重复报告）",[],stringify(checks));
  const summaries:Block[]=[];
  for(const name of ["章摘要","场景摘要"]){
    const f=root+"记忆/"+name+".yaml",raw=await readOptional(f);
    if(raw){
      cache.set(f,raw);
      const rows=checkedYaml(raw).toJS().filter((r:{章?:number;场景?:string})=>{const n=Number(r.章??r.场景?.split("-")[0]);return n>=first&&n<=last;});
      if(rows.length)summaries.push(block(20+common.length+summaries.length,name,[f],stringify(rows)));
    }
  }
  const volume=summaryUnits(s).find(u=>u.kind==="卷摘要"&&!u.blocked&&u.scenes.length===scenes.length&&u.scenes.every(n=>scenes.some(sc=>sc.id===n.sceneId)));
  const prefix=volume?numbered(volume.node.n,"卷"):"范围_第"+first+"至"+last+"章";
  return {book,meta,guards:cache,common,scenes,checks,summaries,prefix,first,last};
});
export type Materials=Awaited<ReturnType<typeof patrolMaterials>>;
export type Batch={label:string;blocks:Block[];ids:string[]};
export function patrolBatches(m:Materials,limit:number,force=false){
  const make=(scenes:PatrolScene[],label:string):Batch=>{
    const block=scopedBlock(m.book);
    return {label,ids:scenes.map(s=>s.id),blocks:[...m.common,block(m.common.length+1,label,scenes.map(s=>s.file),scenes.map(s=>"### 场景 "+s.id+"\n"+s.body).join("\n\n"))]};
  };
  const full=make(m.scenes,"所选范围全部正文"),fits=(b:Batch)=>payload(b.blocks).tokens<=limit;
  if(!force && fits(full))return {segmented:false,batches:[full]};
  const batches:Batch[]=[];
  // 即使参考书本身很大，也不把“整套设定 + 一场”当作不可拆的最小单位。
  // 每次保留同一场和系统指令，将参考材料分册读完；末次仍做跨段核对。
  function splitReferences(scene:PatrolScene){
    const block=scopedBlock(m.book),base=make([scene],scene.segment),body=base.blocks.at(-1)!;
    const known=m.checks.filter(r=>r.位置.startsWith(scene.id+"「")).map(r=>r.检查项+"："+r.问题);
    const core=[m.common[0],body,block(body.number+1,"分册检查",[],"单独对照本册材料。未附的设定不是缺失的证据，不重复程序已发现的项目。\n"+known.join("\n"))];
    const makePart=(refs:Block[]):Batch=>({ids:[scene.id],label:scene.segment+" · "+scene.id+" 参照分册",blocks:[...core,...refs]});
    let refs:Block[]=[];
    for(const ref of m.common.slice(1)){
      if(refs.length && !fits(makePart([...refs,ref]))){batches.push(makePart(refs));refs=[];}
      if(fits(makePart([ref]))){refs.push(ref);continue;}
      // 超长的单份台账按原行切片，不在一句引文或一个值的中间截断。
      const lines=ref.text.slice(ref.text.indexOf("\n")+1).split("\n");
      const slice=(lines:string[])=>block(ref.number,ref.name+"（节选）",ref.sources,lines.join("\n"));
      let start=0;
      while(start<lines.length){
        let low=start,high=lines.length;
        while(low<high){
          const mid=Math.ceil((low+high)/2);
          if(fits(makePart([slice(lines.slice(start,mid))])))low=mid;else high=mid-1;
        }
        if(low===start)throw new StoreError("单场正文和一行参照都放不下，请换用上下文更大的型号。");
        batches.push(makePart([slice(lines.slice(start,low))]));start=low;
      }
    }
    if(refs.length)batches.push(makePart(refs));
  }
  let group:PatrolScene[]=[];
  for(const scene of m.scenes){
    if(group.length && (group[0].segment!==scene.segment || !fits(make([...group,scene],scene.segment)))){
      batches.push(make(group,group[0].segment));group=[];
    }
    group.push(scene);
    if(group.length===1 && !fits(make(group,scene.segment))){splitReferences(scene);group=[];}
  }
  if(group.length)batches.push(make(group,group[0].segment));
  return {segmented:true,batches};
}
export function crossSegmentBlocks(m:Materials,notes:string[],limit:number){
  const block=scopedBlock(m.book),refs=m.common.filter(b=>b.number===1 || ["事实","信息差","伏笔","故事时间","程序已发现的问题（不要重复报告）","逐章揭示上限与计划"].includes(b.name));
  const blocks=[...refs,...m.summaries,block(m.common.length+30,"跨段核对",[],notes.join("\n\n")+"\n用事实表、摘要与分段引文核对跨段问题；只列分段尚未发现的矛盾。")];
  if(payload(blocks).tokens>limit)throw new StoreError("跨段核对材料仍然放不下，请换用上下文更大的型号。未生成不完整的报告。");
  return blocks;
}
