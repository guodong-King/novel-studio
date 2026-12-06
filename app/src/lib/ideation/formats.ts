import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { type Basis,type Output,type Tool } from "./types.ts";

function fail(reason:string):never {throw new StoreError(reason+"。请查看保留的模型原文，或重新生成。");}
function required(row:Record<string,unknown>,key:string) {
  const v=row?.[key];
  if(typeof v!=="string" || !v.trim())fail("缺少“"+key+"”的文字");
  return v;
}
function fields(row:Record<string,unknown>,keys:string[]){
  return Object.fromEntries(keys.map(k=>[k,required(row,k)]));
}
function basis(row:Record<string,unknown>,known?:Set<string>):Basis {
  const ids=row?.伏笔依据;
  if(!Array.isArray(ids) || ids.some(id=>typeof id!=="string" || !/^F\d+$/.test(id) || known&&!known.has(id)))
    fail("伏笔依据应为本书已有的伏笔编号清单，没有时写 []");
  return {设定依据:required(row,"设定依据"),伏笔依据:ids,建议新增设定:required(row,"建议新增设定")};
}
export function parseResult(tool:Tool,raw:string,people:string[]=[],known?:Set<string>):Output {
  const fences=[...raw.matchAll(/^`{3}ya?ml[ \t]*\r?\n([\s\S]*?)^`{3}[ \t]*\r?$/gmi)];
  if(fences.length!==1)fail("没有读到一份完整的结果");
  const data=checkedYaml(fences[0][1]).toJS();
  if(!data || typeof data!=="object" || Array.isArray(data))fail("结果格式不完整");
  const out:Output={方案:[],说明:{}};
  if(tool==="收敛"){
    if(typeof data.原文!=="string" || typeof data.新文!=="string" || data.原文===data.新文)fail("请给出不同的原文与新文");
    out.替换={原文:data.原文,新文:data.新文,...basis(data,known)};
    return out;
  }
  const key={方案生成:"方案",人物推演:"人物反应",反套路检查:"走向",结构评估:"薄弱环节"}[tool];
  const rows=data[key];
  if(!Array.isArray(rows)||!rows.length||rows.some(r=>!r||typeof r!=="object"))fail("缺少“"+key+"”清单");
  if(tool==="结构评估"){
    if(rows.length<3||rows.length>5)fail("报告需要三至五条薄弱环节");
    out.说明=fields(data,["节奏分析","戏份分析","伏笔分析","揭示分析"]);
    out.薄弱环节=rows.map(r=>({问题:required(r,"问题"),追问:required(r,"追问"),...basis(r,known)}));
    return out;
  }
  if(tool==="方案生成" && (rows.length<2||rows.length>3))fail("需要两至三个方案");
  if(tool==="反套路检查"){
    const e=data.读者预期;
    if(!Array.isArray(e)||e.length!==3||e.some(v=>typeof v!=="string"||!v.trim())||rows.length!==3)fail("需要三种预期和三种走向");
    out.说明={读者预期:e.map((v,i)=>(i+1)+". "+v).join("\n")};
  }
  if(tool==="人物推演"){
    if(people.length && (rows.length!==people.length||people.some(p=>!rows.some(r=>r.人物===p))))fail("请逐一回应所选人物");
    out.说明=fields(data,["冲突","意外而合理"]);
  }
  const keys=tool==="方案生成"?["走向","好在哪","代价","后续影响","伏笔关系","硬规则","揭示层级","套路程度"]:
    tool==="人物推演"?["欲望","恐惧","行动"]:["事件","合理性","硬规则核对","揭示层级核对"];
  out.方案=rows.map(r=>({标题:required(r,tool==="人物推演"?"人物":"标题"),内容:fields(r,keys),...basis(r,known)}));
  return out;
}
