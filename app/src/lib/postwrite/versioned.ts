import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { factsAtScene,namesOf,resolveEntity,type Entity,type Fact } from "../entities/facts.ts";
import { compareScenes,factVersion } from "../migrate-v3/facts.ts";
import { insertEntry,setField } from "./yaml.ts";
import type { Fields,MemoryItem } from "./formats.ts";

function required(f:Fields,key:string) {
  if(!f[key]?.trim())throw new StoreError("请填写「"+key+"」。");
  return f[key].trim();
}
function versionedFact(source:string,f:Fields,scene:string,entities:Entity[],body:string) {
  const op=required(f,"操作"),name=required(f,"主体"),attribute=required(f,"属性");
  const entity=resolveEntity(entities,name);
  if(!entity)throw new StoreError("请先勾选登记新实体，或将主体改为已登记的名称："+name);
  const quote=required(f,"正文原句"),reason=required(f,"理由");
  if(!body.replace(/\r\n/g,"\n").includes(quote.replace(/\r\n/g,"\n")))throw new StoreError("本场定稿正文中找不到这句原文，请逐字核对。");
  const rows:Fact[]=checkedYaml(source).toJS();
  const related=rows.filter(r=>namesOf(entity).includes(r.主体) && r.属性===attribute);
  const active=factsAtScene(related,scene);
  const evidence={正文原句:quote,理由:reason};
  const value=op==="失效"?"":required(f,"值");
  const next=()=>({...factVersion({主体:entity.名称,属性:attribute,值:value,出处:scene},
    1+Math.max(0,...rows.map(r=>Number(/^E(\d+)$/.exec(r.ID)?.[1]??0)))),...evidence});
  if(op==="新增"){
    if(active.length)throw new StoreError("本场已有这项事实，请核对是否属于状态变化或更正。");
    const added=next(),type=required(f,"类型");
    if(!["恒定","状态","关系"].includes(type))throw new StoreError("类型请选择恒定、状态或关系。");
    added.类型=type;
    const later=related.filter(r=>compareScenes(r.生效起,scene)>0).sort((a,b)=>compareScenes(a.生效起,b.生效起))[0];
    if(later && type==="恒定")throw new StoreError("后文已有这项事实，不能新增重叠的恒定事实。");
    added.生效止=later?.生效起??null;
    return {source:insertEntry(source,[],added),before:null,after:added};
  }
  const id=required(f,"原事实"),old=related.find(r=>r.ID===id);
  if(!old || compareScenes(old.生效起,scene)>0)throw new StoreError("原事实编号、主体、属性或场次对不上，请重新核对。");
  const i=rows.indexOf(old);
  if(op==="更正"){
    if(value===old.值)throw new StoreError("更正前后的值相同，不必写入。");
    const history=[...old.变动历史??[],{场景:scene,原值:old.值,新值:value,...evidence}];
    source=setField(setField(source,[i],"值",value),[i],"变动历史",history);
    return {source,before:old,after:{...old,值:value,变动历史:history}};
  }
  if(!["失效","状态变化"].includes(op))throw new StoreError("事实操作请选择新增、状态变化、更正或失效。");
  if(active.length!==1 || active[0]!==old || old.生效起===scene || old.类型==="恒定")
    throw new StoreError("只能结束本场之前已生效的唯一状态或关系。原记录有误请选更正。");
  const closed={...old,生效止:scene,截止依据:quote,截止理由:reason};
  source=setField(setField(setField(source,[i],"生效止",scene),[i],"截止依据",quote),[i],"截止理由",reason);
  if(op==="失效")return {source,before:old,after:closed};
  if(value===old.值)throw new StoreError("状态变化前后的值相同，不必写入。");
  const added={...next(),类型:old.类型,取代:old.ID,生效止:old.生效止};
  // 回填早先场次时保留已经确认的后续区间，并把紧接的新旧版本接好。
  rows.forEach((r,j)=>{if(r.取代===old.ID && r.生效起===old.生效止)source=setField(source,[j],"取代",added.ID);});
  return {source:insertEntry(source,[],added),before:old,after:[closed,added]};
}
export function versionedChange(source:string,item:MemoryItem,scene:string,entitySource:string,body:string) {
  const f=item.fields,entities:Entity[]=checkedYaml(entitySource).toJS();
  if(item.table==="事实")return versionedFact(source,f,scene,entities,body);
  if(item.table==="实体"){
    const name=required(f,"名称"),type=required(f,"类型");
    if(!["人物","地点","物品","组织","超凡物","其他"].includes(type))throw new StoreError("请核对新实体的类型。");
    const aliases=[...new Set((f.别名??"").split(/[、，,]/).map(a=>a.trim()).filter(a=>a && a!==name))];
    if([name,...aliases].some(n=>resolveEntity(entities,n)))throw new StoreError("名称或别名已经登记，请核对是否为同一实体。");
    const added={名称:name,类型:type,别名:aliases,设定文件:null,首次出现:scene,备注:f.备注??""};
    return {source:insertEntry(source,[],added),before:null,after:added};
  }
  if(item.table!=="故事时间" || f.场景!==scene)throw new StoreError("故事时间的场景号必须是本场。");
  const times=checkedYaml(source).toJS(),i=times.findIndex((r:{场景:string})=>r.场景===scene);
  if(![f.开始,f.结束,f.备注].some(v=>v?.trim()))throw new StoreError("请写明时间，未交代可在备注说明。");
  const before=times[i]??null,after={...before,场景:scene,开始:f.开始?.trim()||null,结束:f.结束?.trim()||null,备注:f.备注??""};
  if(i<0)source=insertEntry(source,[],after);
  else for(const key of ["开始","结束","备注"])source=setField(source,[i],key,after[key]);
  return {source,before,after};
}
