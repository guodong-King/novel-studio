import { parseDocument } from "yaml";
import { cells, parseResult } from "../desk/proposals.ts";

export const ledgers=["场景摘要","事实","伏笔","信息差"] as const;
export type Ledger=typeof ledgers[number];
export type Fields=Record<string,string>;
export const factOperations=["新增","状态变化","更正","失效"] as const;
export type MemoryItem={table:Ledger|"故事时间"|"实体";fields:Fields};
export type Scope="只限本书"|"所有作品";
export interface Rule {source:string;scope:Scope;target:string;reason:string;original:string;revised:string}
export const auditKeys=["检查项","位置","问题","依据","程度","修改方向"] as const;
export type AuditRow=Record<typeof auditKeys[number],string>&{"#"?:string;来源?:string};
export type Audit={rows:AuditRow[];summary:string;passed?:boolean};
export const postPurposes=["记忆抽取","规则回写","按章审校"] as const;
export type PostPurpose=typeof postPurposes[number];
export function eligibleRows(result:string){return parseResult(result).filter(r=>r[3].trim() && !/^[-—–－]+$/.test(r[3].trim()));}
function split(raw:string,heading:string){
  const s=raw.replace(/\r\n/g,"\n").trim();
  const match=new RegExp("^##[ \\t]+"+heading+"[ \\t]*$","m").exec(s);
  if(!match)throw Error("缺少“"+heading+"”，请查看模型原文。");
  return [s.slice(0,match.index).trim(),s.slice(match.index+match[0].length).trim()];
}
export function parseMemory(raw:string,cast?:{name:string;fields:{name:string}[]}[]){
  const [main,note]=split(raw,"需要你确认"), m=/^```ya?ml\s*\n([\s\S]*?)\n```$/i.exec(main);
  if(!m)throw Error("未找到完整的台账 YAML 清单。");
  const doc=parseDocument(m[1]);
  if(doc.errors.length)throw Error("台账清单格式不正确。");
  const data=doc.toJS(),items:MemoryItem[]=[];
  const tables:MemoryItem["table"][]=cast?["实体","场景摘要","故事时间","事实","伏笔","信息差"]:[...ledgers];
  for(const table of tables){
    const value=data?.[table==="实体"?"建议登记的新实体":table];
    const rows=table==="场景摘要" || table==="故事时间"?[value]:value;
    if(!Array.isArray(rows))throw Error("缺少清单："+table);
    for(const row of rows){
      if(!row || typeof row!=="object" || Array.isArray(row) || !Object.entries(row).every(([k,v])=>v===null || typeof v==="string"||typeof v==="number" ||
        (table==="事实" && k==="出处" || table==="实体" && k==="别名") && Array.isArray(v) && v.every(s=>typeof s==="string")))throw Error(table+"条目格式不正确。");
      items.push({table,fields:Object.fromEntries(Object.entries(row).map(([k,v])=>[k,Array.isArray(v)?v.join("、"):String(v??"")]))});
    }
  }
  if(cast){
    const reviews=data.状态核对;
    if(!Array.isArray(reviews))throw Error("缺少出场人物的状态核对清单。");
    const stateReview=cast.map(s=>{
      const row=reviews.find(r=>r?.人物===s.name);
      if(!row || !Array.isArray(row.字段) || !s.fields.every(f=>row.字段.includes(f.name)) || typeof row.结论!=="string" || !row.结论.trim())
        throw Error(s.name+" 的状态字段未核对完整，请重新抽取。");
      return s.name+" · "+s.fields.map(f=>f.name).join("、")+"："+row.结论;
    });
    return {items,note,stateReview};
  }
  return {items,note};
}
export function parseRules(raw:string){
  const [main,note]=split(raw,"不建议写入的条目"),rules:Rule[]=[];
  for(const part of main?main.split(/^<<<规则提案[ \t]*\n/m):[]){
    if(!part.trim())continue;
    const m=/^来源[：:] *(.+)\n建议范围[：:] *(只限本书|所有作品) *\n写入位置[：:] *(.+)\n理由[：:] *(.+)\n<<<原文[ \t]*\n([\s\S]+?)\n===新文[ \t]*\n([\s\S]+?)\n>>>$/.exec(part.trim());
    if(!m || !main.startsWith("<<<规则提案"))throw Error("规则提案格式不完整，请查看原文。");
    rules.push({source:m[1].trim(),scope:m[2] as Scope,target:m[3].trim(),reason:m[4].trim(),original:m[5],revised:m[6]});
  }
  return {rules,note};
}
export function parseAudit(raw:string):Audit {
  const [main,summary]=split(raw,"总评");
  const [header,divider,...lines]=main.split("\n").map(cells);
  if(header?.join("|")!==["#",...auditKeys].join("|") || divider?.length!==7 || !divider.every(c=>/^:?-+:?$/.test(c)) || !lines.length || lines.some(r=>r.length!==7)||!summary)throw Error("审校表或总评格式不完整。");
  const rows=lines.filter(r=>!(r[0]==="—" && r[3]==="未发现问题")).map(r=>Object.fromEntries(["#",...auditKeys].map((k,i)=>[k,r[i]])) as AuditRow);
  return {rows,summary};
}
