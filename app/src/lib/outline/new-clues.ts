import { StoreError } from "../store/paths.mjs";
import { formalClueId,nextClueNumber,plantDescription,recoveryDescription,temporaryClueId,type LedgerRow,type PlannedClue } from "../foreshadow.ts";
import { actions,chapterClueUses,type ChapterPlan } from "./fields.ts";

const chapter=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&n>0;
export function parseNewClues(input:unknown):PlannedClue[]{
  if(!Array.isArray(input))throw new StoreError("“计划新伏笔”应为清单，没有时请写空清单。");
  const seen=new Set<string>();
  return input.map((r:Partial<PlannedClue>)=>{
    if(!r||typeof r.临时编号!=="string"||!temporaryClueId.test(r.临时编号))throw new StoreError("新伏笔请用“新1、新2”这样的临时编号，不要自行分配 F 编号。");
    const id=r.临时编号;
    if(seen.has(id))throw new StoreError("临时编号 "+id+" 重复，请为每条新伏笔单独编号。");
    seen.add(id);
    if(typeof r.内容!=="string"||!r.内容.trim()||typeof r.依据!=="string"||!r.依据.trim())throw new StoreError(id+" 缺少伏笔内容或依据。");
    if(!r.重要度||!["高","中","低"].includes(r.重要度))throw new StoreError(id+" 的重要度请选择高、中或低。");
    if(r.关联谜团!=null&&typeof r.关联谜团!=="string")throw new StoreError(id+" 的关联谜团请填写文字或留空。");
    if(!chapter(r.计划埋设章))throw new StoreError(id+" 的计划埋设章应为正整数。");
    if(!Array.isArray(r.计划推进章)||!r.计划推进章.every(chapter))throw new StoreError(id+" 的计划推进章应为章号清单，没有时可留空清单。");
    const plant=r.计划埋设章,recover=r.计划回收章??null;
    if(recover!==null&&(!chapter(recover)||recover<plant))throw new StoreError(id+" 的回收章不能早于埋设章，可暂时留空。");
    if(r.计划推进章.some(n=>n<plant || (recover!==null && n>recover)))throw new StoreError(id+" 的推进章不能早于埋设或晚于回收。");
    return {临时编号:id,内容:r.内容.trim(),依据:r.依据.trim(),重要度:r.重要度,关联谜团:r.关联谜团?.trim()??"",
      计划埋设章:plant,计划推进章:[...new Set(r.计划推进章)].sort((a,b)=>a-b),计划回收章:recover};
  });
}
export function checkClueRefs(plans:ChapterPlan[],temporary:Set<string>,existing?:Set<string>,knownTemporary=temporary){
  for(const p of plans)for(const {field,id} of chapterClueUses(p,knownTemporary)){
    if(temporaryClueId.test(id)){
      if(!temporary.has(id))throw new StoreError("第 "+p.章+" 章“"+field+"”引用的 "+id+" 没有对应的已选新伏笔，请接受该伏笔或修改章纲引用。");
    }else if(!/^F\d+$/.test(id)||(existing&&!existing.has(id))){
      throw new StoreError("第 "+p.章+" 章引用的 "+id+" 不是本书已有的伏笔编号。新伏笔请先用临时编号提案。");
    }
  }
}
export function checkClueBasis(notes:string[],existing:Set<string>){
  for(const note of notes)for(const id of note.match(/(?<![A-Za-z0-9_])F\d+(?![A-Za-z0-9_])/g)??[]){
    if(!existing.has(id))throw new StoreError("依据中引用的 "+id+" 在本书账本中不存在，请核对编号。");
  }
}
export function resolveNewClues(plans:ChapterPlan[],clues:PlannedClue[],ledger:LedgerRow[],reserved:string[],versioned=false){
  const definitions=new Map(clues.map(c=>[c.临时编号,c]));
  checkClueRefs(plans,new Set(definitions.keys()),new Set(ledger.map(r=>r.ID)),new Set([...reserved,...definitions.keys()]));
  const first=nextClueNumber(ledger);
  const ids=new Map(clues.map((c,i)=>[c.临时编号,formalClueId(first+i)]));
  const replaceText=(s:string)=>s.replace(/新[1-9]\d*/g,id=>ids.get(id)??id);
  const resolved=plans.map(p=>{
    const threads={...p.伏笔};
    for(const a of actions)threads[a]=p.伏笔[a].map(id=>{
      const c=definitions.get(id);
      if(!c)return id;
      const matches=a==="新埋"?p.章===c.计划埋设章:a==="推进"?c.计划推进章.includes(p.章):p.章===c.计划回收章;
      if(!matches)throw new StoreError("第 "+p.章+" 章安排“"+a+" "+id+"”，与这条新伏笔的计划章号不一致。请修改章号或引用后再确认。");
      return ids.get(id)!;
    });
    return {...p,章名:replaceText(p.章名),段:replaceText(p.段),梗概:replaceText(p.梗概),风格侧重:replaceText(p.风格侧重),
      出场:p.出场.map(replaceText),章末钩子:replaceText(p.章末钩子),伏笔:threads};
  });
  const additions=clues.map(c=>({temp:c.临时编号,row:{ID:ids.get(c.临时编号)!,内容:replaceText(c.内容),埋设:plantDescription(c.计划埋设章),
    计划回收:recoveryDescription(c.计划回收章),...(versioned?{埋设原文:""}:{}),状态:"计划",变动历史:[],重要度:c.重要度,关联谜团:c.关联谜团,
    计划埋设章:c.计划埋设章,计划推进章:c.计划推进章,计划回收章:c.计划回收章,依据:replaceText(c.依据)}}));
  return {resolved,additions};
}
