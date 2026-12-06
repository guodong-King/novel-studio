import type { LedgerRow, PlannedClue } from "../foreshadow.ts";
export type { LedgerRow } from "../foreshadow.ts";
export const states = ["草案","已确认","已锁定"] as const;
export type State = typeof states[number];
export const roles = ["推进","转折","铺垫","爽点","世界观展开","情感"];
export const actions = ["新埋","推进","回收"] as const;
export type Action = typeof actions[number];
export type Threads = Record<Action,string[]>;
export type ChapterPlan = {
  章:number; 章名:string; 段:string; 功能:string[]; 梗概:string; 风格侧重:string; 轻重:string;
  出场:string[]; 伏笔:Threads; 揭示:string; 章末钩子:string; 计划字数:number|string;
};
export function list(value:unknown):string[] {
  return [...new Set((Array.isArray(value)?value:typeof value==="string"?value.split(/[、，,／/]/):[])
    .map(v=>String(v).trim()).filter(Boolean))];
}
export function chapterPlan(row:Partial<ChapterPlan>,n:number):ChapterPlan {
  return {章:n,章名:String(row.章名??""),段:String(row.段??""),功能:list(row.功能),梗概:String(row.梗概??""),
    风格侧重:String(row.风格侧重??""),轻重:String(row.轻重??""),出场:list(row.出场),
    伏笔:{新埋:list(row.伏笔?.新埋),推进:list(row.伏笔?.推进),回收:list(row.伏笔?.回收)},
    揭示:String(row.揭示??""),章末钩子:String(row.章末钩子??""),计划字数:row.计划字数??""};
}
// 三栏是正式引用位置。作者在梗概、钩子等文字中提及本方案的临时编号时，也随之核对。
export function chapterClueUses(plan:ChapterPlan,knownTemporary:Set<string>){
  const uses:{field:string;id:string}[]=actions.flatMap(field=>plan.伏笔[field].map(id=>({field,id})));
  for(const [field,text] of Object.entries({章名:plan.章名,段:plan.段,梗概:plan.梗概,风格侧重:plan.风格侧重,出场:plan.出场.join("、"),章末钩子:plan.章末钩子})){
    for(const id of new Set(text.match(/新[1-9]\d*/g)??[]))if(knownTemporary.has(id))uses.push({field,id});
  }
  return uses;
}
export function chapterThreads(plan:ChapterPlan,ledger:LedgerRow[]) {
  return actions.flatMap(action=>{
    const planned=plan.伏笔[action];
    const inLedger=ledger.filter(r=>{
      if(action==="回收")return r.计划回收章===plan.章;
      if("计划埋设章" in r)return action==="新埋"?r.状态==="计划"&&r.计划埋设章===plan.章:r.计划推进章?.includes(plan.章);
      // 旧条目用同一个推进字段记录新埋和推进，结合章纲区分。
      return r.计划推进章?.includes(plan.章)&&(action==="新埋"?planned.includes(r.ID):!plan.伏笔.新埋.includes(r.ID)||planned.includes(r.ID));
    }).map(r=>r.ID);
    return [...new Set([...planned,...inLedger])].map(id=>{
      const row=ledger.find(r=>r.ID===id);
      return {id,action,detail:row?.内容??"",pending:row?.状态==="计划",
        source:planned.includes(id)?inLedger.includes(id)?"章纲与账本":"仅章纲":"仅账本"};
    });
  });
}
export type Kind="全书"|"部"|"卷"|"章"|"场";
export type OutlineNode={
  key:string;kind:Kind;n:number;title:string;state:State;display:string;file:string;body:string;children:OutlineNode[];
  words:number;passed:number;total:number;started:boolean;due:string[];volume:number;part:number;chapter:number;
  plan?:ChapterPlan;remarks?:string;audit?:string;auditPassed?:boolean;threads?:ReturnType<typeof chapterThreads>;sceneStatus?:string;sceneId?:string;present:boolean;
};
export function flatten(node:OutlineNode):OutlineNode[] {return [node,...node.children.flatMap(flatten)];}
export function volumeRules(body:string) {
  const segments=[...body.matchAll(/^\s*\|\s*([^|\n]+?)\s*\|\s*(?:第\s*)?(\d+)\s*(?:[～~—–至到-]\s*(\d+))?\s*章?\s*\|/gm)]
    .filter(m=>!/^(\d+|#)$/.test(m[1])).map(m=>({name:m[1].trim(),first:+m[2],last:+(m[3]??m[2])}));
  const limit=body.match(/(?:揭示(?:层级|上限)|只揭示|最多揭示)[^。\n]{0,25}?(L(?:\d+|∞))/)?.[1]??"";
  return {segments,limit};
}
export function volumeChecks(plans:ChapterPlan[],ledger:LedgerRow[],body:string,first:number,last:number,newClues:PlannedClue[]=[]) {
  const {segments}=volumeRules(body),ordered=[...plans].sort((a,b)=>a.章-b.章);
  const coverage=segments.map(s=>({name:s.name,chapters:ordered.filter(p=>p.段.trim()===s.name && p.章>=s.first && p.章<=s.last).map(p=>p.章),
    outside:ordered.filter(p=>p.段.trim()===s.name && (p.章<s.first || p.章>s.last)).map(p=>p.章)}));
  const recoveries=[...ledger,...newClues.map(c=>({ID:c.临时编号,计划回收章:c.计划回收章}))];
  const recovery=recoveries.filter(r=>r.计划回收章!=null && r.计划回收章>=first && r.计划回收章<=last)
    .map(r=>({id:r.ID,chapter:r.计划回收章!,placed:ordered.some(p=>p.章===r.计划回收章 && p.伏笔.回收.includes(r.ID))}));
  const rhythm:string[]=[];
  for(let i=0;i<ordered.length;){
    let j=i+1;
    while(j<ordered.length && ordered[j].章===ordered[j-1].章+1 && ordered[j].轻重===ordered[i].轻重)j++;
    if(ordered[i].轻重 && j-i>=3)rhythm.push("第 "+ordered[i].章+"～"+ordered[j-1].章+" 章连续为“"+ordered[i].轻重+"”");
    i=j;
  }
  return {coverage,recovery,rhythm};
}
export type UpperPlan={编号:number;名称:string;大纲:string;包含卷:number[]};
export type Proposal={n:number;plan?:ChapterPlan;upper?:UpperPlan;basis:string;suggestion:string};
export type Scope={start:number;end:number;count:number;confirmed:boolean};
