export type PlannedClue={
  临时编号:string; 内容:string; 重要度:"高"|"中"|"低"; 关联谜团:string;
  计划埋设章:number; 计划推进章:number[]; 计划回收章:number|null; 依据:string;
};
export type LedgerRow={
  ID:string;内容?:string;状态?:string;埋设?:string;埋设原文?:string;计划回收?:string;
  计划埋设章?:number|null;计划推进章?:number[];计划回收章?:number|null;
};
export const temporaryClueId=/^新[1-9]\d*$/;
export function nextClueNumber(rows:{ID:string}[]) {
  return rows.reduce((max,row)=>Math.max(max,Number(/^F(\d+)$/.exec(row.ID)?.[1]??0)),0)+1;
}
export const formalClueId=(n:number)=>"F"+String(n).padStart(2,"0");
export const plantDescription=(n:number|null)=>n==null?"待安排埋设（尚未埋设）":"计划在第 "+n+" 章埋设（尚未埋设）";
export const recoveryDescription=(n:number|null)=>n==null?"待定":"计划在第 "+n+" 章回收";

// 改号后同步系统生成的说明，不覆盖作者手写的文字或真实埋设场景。
export function planLabels(row:LedgerRow,updates:{计划埋设章?:number|null;计划回收章?:number|null}){
  const labels:{埋设?:string;计划回收?:string}={};
  if("计划埋设章" in row){
    if(updates.计划埋设章!==undefined && row.状态==="计划" && row.埋设===plantDescription(row.计划埋设章??null))
      labels.埋设=plantDescription(updates.计划埋设章);
    if(updates.计划回收章!==undefined && row.计划回收===recoveryDescription(row.计划回收章??null))
      labels.计划回收=recoveryDescription(updates.计划回收章);
  }
  return labels;
}
export function remapClueChapters(row:LedgerRow,remap:(chapter:number)=>number|null){
  const updates:Pick<LedgerRow,"计划埋设章"|"计划推进章"|"计划回收章">={};
  if(row.计划埋设章!=null)updates.计划埋设章=remap(row.计划埋设章);
  if(row.计划回收章!=null)updates.计划回收章=remap(row.计划回收章);
  if(row.计划推进章)updates.计划推进章=[...new Set(row.计划推进章.map(remap).filter(n=>n!==null))].sort((a,b)=>a-b);
  return {...updates,...planLabels(row,updates)};
}
