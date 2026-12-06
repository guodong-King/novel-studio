import { stringify } from "yaml";
import { bookMetadata } from "../manuscript.ts";
import { checkedYaml } from "../store/library.ts";
import { listDir, type BatchEntry } from "../store/index.ts";
import { StoreError, hasCode } from "../store/paths.mjs";
import { scopedBlock, inBookContext } from "../context/scope.ts";
import { materialFiles } from "../context/materials.ts";
import { fillTemplate, scopedReader } from "../context/index.ts";
import { planningOutline, numbered } from "../outline/tree.ts";
import { sceneParts } from "../desk/format.ts";
import { factsAtScene, type Fact } from "../entities/facts.ts";
import { fieldProposals } from "../postwrite/field-proposal.ts";
import { insertEntry, setField } from "../postwrite/yaml.ts";
import { memoryChange } from "../postwrite/memory.ts";
import { taskFile, type MigrationTask } from "../migrate-v3/tasks.ts";
import { chapterMaterials, chapterSummary } from "./chapter.ts";
import { summaryShelf, summaryFields, markdownSummary, targetLength, type SummaryKind, type SummaryUnit, type SummaryRow, type Shelf } from "./catalog.ts";
export async function dueVolumePatrol(book:string,scene:string){
  if(Number((await bookMetadata(book)).记忆版本)!==3)return null;
  const shelf=summaryShelf(await planningOutline(book)),u=shelf.units.find(r=>r.kind==="卷摘要"&&!r.blocked&&r.scenes.some(n=>n.sceneId===scene));
  return u && !await hasPatrolReport(shelf.s.root,u)?u.node.n:null;
}

const proposals=fieldProposals("分层摘要");
export const {generate:generateSummary,review:reviewSummary,commit:commitSummary}=proposals;
function chapterGate(u:SummaryUnit,tasks:MigrationTask[]){
  // 迁移时已经写完的章可补录，不替新章伪造审校记录。
  if(u.kind==="章摘要" && u.scenes.every(n=>n.passed) && u.scenes.length && tasks.some(t=>t.类别==="章摘要"&&t.对象===u.key&&t.状态!=="不采纳"))return "";
  return u.blocked;
}
async function taskList(shelf:Shelf):Promise<MigrationTask[]>{
  return checkedYaml(await shelf.source(shelf.s.root+"/"+taskFile)??"[]").toJS();
}
export async function summaryLedger(book:string):Promise<SummaryRow[]>{
  const shelf=summaryShelf(await planningOutline(book)),tasks=await taskList(shelf);
  return Promise.all(shelf.units.map(async u=>{
    const r=await shelf.record(u);
    const status=!r?"未生成":!r.confirmed?"未确认":await shelf.stale(u,r)?"待更新":u.through && u.through>(r.through??0)?"可续写":"已生成";
    return {kind:u.kind,key:u.key,label:u.label,volume:u.node.volume,text:r?.text??"",basis:r?.basis??{},status,
      blocked:chapterGate(u,tasks)||(r?.through && u.through!<r.through?"已收录的卷尚未重新完成。":"")};
  }));
}

// 卷报告用「第NN卷_日期.md」；部可用整部报告或覆盖全部所属卷的报告。
export async function hasPatrolReport(root:string,u:SummaryUnit){
  const files=await listDir(root+"/巡检").catch(e=>{if(e instanceof Error&&hasCode(e.cause,"ENOENT"))return [];throw e;});
  const report=(prefix:string)=>files.some(f=>f.isFile() && new RegExp("^"+prefix+"_\\d{4}-\\d{2}-\\d{2}(?:_\\d+)?\\.md$").test(f.name));
  return u.kind==="卷摘要"?report(numbered(u.node.n,"卷")):
    report(numbered(u.node.n,"部"))||u.node.children.every(v=>report(numbered(v.n,"卷")));
}

export const previewSummary=inBookContext(async function(book:string,kind:SummaryKind,key:string){
  const [s,meta]=await Promise.all([planningOutline(book),bookMetadata(book)]);
  if(Number(meta.记忆版本)!==3)throw new StoreError("这本书尚未启用分层摘要。");
  const shelf=summaryShelf(s),u=shelf.units.find(v=>v.kind===kind && v.key===key);
  if(!u)throw new StoreError("没有找到这条摘要，请刷新台账。");
  const tasks=await taskList(shelf),blocked=chapterGate(u,tasks);
  if(blocked)throw new StoreError(blocked);
  const before=await shelf.source(u.file),old=await shelf.record(u);
  if(old?.through && u.through!<old.through)throw new StoreError("已收录的卷尚未重新完成，不能把全书梗概退回较早的卷末。");
  const versions=await shelf.basis(u.scenes),guards=new Map<string,string|null>();
  const tpl="_shared/提示词模板/"+kind+".md",system=fillTemplate(await scopedReader(book).read(tpl),meta),block=scopedBlock(book);
  const blocks=[block(1,kind+"指令",[tpl],system.text,system.missing)];
  const add=(name:string,files:string[],text:string)=>blocks.push(block(blocks.length+1,name,files,text));
  const bookFile=s.root+"/book.yaml";
  add("本次范围与篇幅",[bookFile],u.label+(u.through?"（截至第 "+u.through+" 卷末）":"")+"，目标 "+targetLength(meta,kind)+"。");
  const advisory=(kind==="卷摘要"||kind==="部快照") && !await hasPatrolReport(s.root,u)?"建议先跑全局巡检。尚无覆盖本次范围的巡检报告，也可以继续生成。":"";
  const read=async(file:string)=>{
    const raw=await shelf.source(file);guards.set(file,raw);return raw;
  };
  const evidence=new Set(u.scenes.map(scene=>scene.sceneId!));
  let chapter:Awaited<ReturnType<typeof chapterMaterials>>|undefined;
  if(kind==="章摘要"){
    chapter=await chapterMaterials(book,Number(key),s);
    for(const [file,value] of Object.entries(chapter.guards))guards.set(file,value);
    add("本章定稿正文",u.scenes.map(n=>s.root+"/"+n.file),chapter.text);
  }else{
    // 优先使用确实覆盖本范围、且依据仍新的摘要。过期层不冒充新版本，回到其真实材料。
    if(kind==="全书梗概" && old?.through && old.through<u.through! && !await shelf.stale(u,old)){
      add("前次已确认的全书梗概",[u.file],old.text);
      for(const id of Object.keys(old.basis))evidence.delete(id);
    }
    const kinds:SummaryKind[]=kind==="全书梗概"?["部快照","卷摘要","章摘要"]:kind==="部快照"?["卷摘要","章摘要"]:kind==="卷摘要"?["章摘要"]:[];
    for(const level of kinds){
      for(const lower of shelf.units.filter(v=>v.kind===level && v.scenes.length && v.scenes.every(n=>evidence.has(n.sceneId!)))){
        const r=await shelf.record(lower);
        if(!r?.confirmed || await shelf.stale(lower,r))continue;
        await read(lower.file);add(lower.label,[lower.file],r.text);
        for(const n of lower.scenes)evidence.delete(n.sceneId!);
      }
    }
    const texts:string[]=[],files:string[]=[];
    for(const n of u.scenes.filter(n=>evidence.has(n.sceneId!))){
      const file=s.root+"/"+n.file,{doc,body}=sceneParts(await read(file)??"");
      if(!body || doc.get("状态")!=="已通过")throw new StoreError("场景 "+n.sceneId+" 尚无通过的定稿。");
      texts.push("场景 "+n.sceneId+"\n"+body);files.push(file);
    }
    if(files.length)add("范围内的定稿正文",files,texts.join("\n\n"));
  }
  if(kind==="部快照"||kind==="卷摘要"){
    const last=u.scenes.at(-1)!.sceneId!,factFile=s.root+"/记忆/事实.yaml";
    const facts:Fact[]=checkedYaml(await read(factFile)??"[]").toJS();
    add("末场结束时的人物与世界状态",[factFile,bookFile],stringify({状态字段:meta.状态字段??{},有效事实:factsAtScene(facts,last).map(f=>({主体:f.主体,属性:f.属性,值:f.值,类型:f.类型,出处:f.出处}))}));
    const refs=[s.root+"/记忆/伏笔.yaml",s.root+"/记忆/信息差.yaml",s.root+"/设定/谜团揭示.yaml"];
    if(kind==="部快照")refs.push(...(await materialFiles(scopedReader(book),s.root+"/设定",true,true)).filter(f=>f.endsWith(".md")));
    for(const file of refs){
      const raw=await read(file);
      if(raw)add("台账与设定参照（只取截至 "+last+" 已发生的内容）",[file],raw);
    }
  }
  if(old && !blocks.some(b=>b.sources.includes(u.file)))add("现有摘要（供修订，不作为新事实）",[u.file],old.text);
  const taskIndex=kind==="章摘要"?tasks.findIndex(t=>t.类别===kind&&t.对象===key&&t.状态==="待确认"):-1;
  const migrationFile=s.root+"/"+taskFile,taskSource=kind==="章摘要"?await read(migrationFile):null;
  const result=await proposals.preview({book,purpose:kind,advisory,meta,blocks,fields:summaryFields[kind],
    changes(fields,reject){
      if(reject)throw new StoreError("不采用可直接返回台账，不会写入。");
      for(const k of summaryFields[kind])if(typeof fields?.[k]!=="string"||!fields[k].trim())throw new StoreError("请填写「"+k+"」。");
      let after:string;
      if(chapter){
        const entry=chapterSummary(chapter,fields),source=before??"[]\n";
        const idx=checkedYaml(source).toJS().findIndex((r:{章:number})=>r.章===chapter.chapter);
        after=idx<0?insertEntry(source,[],entry):Object.entries(entry).reduce((s,[k,v])=>setField(s,[idx],k,v),source);
      }else if(kind==="场景摘要"){
        after=memoryChange(before??"[]\n",{table:kind,fields:{场景:key,标题:u.node.title.replace(/^.*? · /,""),摘要:fields.摘要.trim()}},key,versions[key]).source;
      }else after=markdownSummary(u,fields,versions,advisory?"作者确认跳过本次巡检，生成时尚无覆盖报告。":undefined);
      const files:BatchEntry[]=[{file:u.file,before,after}];
      if(taskIndex>=0 && taskSource!==null)files.push({file:migrationFile,before:taskSource,after:setField(taskSource,[taskIndex],"状态","已确认")});
      for(const [file,value] of guards)if(!files.some(f=>f.file===file))files.push({file,before:value,after:value});
      return files;
    },
    async verify(){
      const current=summaryShelf(await planningOutline(book)),next=current.units.find(v=>v.kind===kind && v.key===key);
      if(!next||chapterGate(next,await taskList(current))||next.through!==u.through ||
        JSON.stringify(await current.basis(next.scenes))!==JSON.stringify(versions))
        throw new StoreError("定稿、审校或大纲归属已变化，请重新预览。");
    },
  });
  return {...result,advisory,patrolVolume:kind==="部快照"?(await Promise.all(u.node.children.map(async v=>await hasPatrolReport(s.root,{...u,kind:"卷摘要",node:v})?0:v.n))).find(Boolean):u.node.volume,lengthTarget:targetLength(meta,kind)};
});
