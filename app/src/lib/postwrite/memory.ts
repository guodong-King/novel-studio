import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { insertEntry,setField } from "./yaml.ts";
import { ledgers, type MemoryItem,type Fields } from "./formats.ts";
import { formalClueId,nextClueNumber } from "../foreshadow.ts";
import { compareScenes,factVersion,sceneRefs } from "../migrate-v3/facts.ts";
import { versionedChange } from "./versioned.ts";

export function memoryChange(source:string,item:MemoryItem,scene:string,version?:string,evidence?:{entities:string;body:string}){
  if(version && ["事实","实体","故事时间"].includes(item.table)){
    if(!evidence)throw new StoreError("请重新预览，以本场定稿和实体表核对提案。");
    return versionedChange(source,item,scene,evidence.entities,evidence.body);
  }
  const {table,fields:f}=item;
  if(table==="实体" || table==="故事时间" || !ledgers.includes(table)||!f||!Object.values(f).every(v=>typeof v==="string"))throw new StoreError("台账条目格式不正确。");
  const rows=checkedYaml(source).toJS();
  if(!Array.isArray(rows))throw new StoreError(table+"不是清单。");
  function fields(...keys:string[]){
    for(const k of keys)if(!f[k]?.trim())throw new StoreError("请填写“"+k+"”。");
    return Object.fromEntries(keys.map(k=>[k,f[k]]));
  }
  function match(test:(r:Fields)=>boolean,optional=false){
    const ids=rows.flatMap((r:Fields,i:number)=>test(r)?[i]:[]);
    if(ids.length===1)return ids[0];
    if(!ids.length && optional)return -1;
    throw new StoreError("无法唯一定位原条目，请核对原值、改为新增或不采用。");
  }
  let index=-1,values:Fields={},history:Fields|undefined;
  if(table==="场景摘要"){
    values=fields("场景","标题","摘要");
    if(version)values.依据版本=version;
    if(values.场景!==scene)throw new StoreError("摘要的场景号必须是本场。");
    index=match(r=>r.场景===scene,true);
    if(index<0){
      const at=rows.findIndex(r=>String(r.场景).localeCompare(scene,"en",{numeric:true})>0);
      return {source:insertEntry(source,[],values,at<0?rows.length:at),before:null,after:values};
    }
  }else if(table==="事实"){
    values=fields("主体","属性","值","出处");
    if(f.操作==="修改"){
      fields("原值");
      index=match(r=>r.主体===f.主体&&r.属性===f.属性&&String(r.值)===f.原值);
    }else if(f.操作!=="新增")throw new StoreError("事实操作应为新增或修改。");
    if(version || rows.some(r=>r.ID && r.生效起)){
      const {主体,属性,值,出处}=values;
      const next=factVersion({主体,属性,值,出处},1+Math.max(0,...rows.map(r=>Number(/^E(\d+)$/.exec(r.ID)?.[1]??0))));
      if(!next.出处.includes(scene))throw new StoreError("事实出处应包括本场，请核对。");
      next.生效起=scene;
      const matches=rows.filter(r=>r.主体===主体 && r.属性===属性);
      const previous=matches.filter(r=>!r.生效止);
      if(previous.length>1 || matches.some(r=>compareScenes(r.生效起,scene)>0))
        throw new StoreError("这项属性已有冲突或后续版本，请在台账中核对，未覆盖历史。");
      const old=previous[0];
      if(!old)return {source:insertEntry(source,[],next),before:null,after:next};
      if(index<0 || rows[index]!==old)throw new StoreError("已有这项事实，请选修改并填写当前原值。");
      if(old.类型==="恒定" || old.生效起===scene){
        const refs=Array.from(new Set([...sceneRefs(old.出处),...next.出处])).sort(compareScenes);
        source=setField(setField(source,[index],"值",值),[index],"出处",refs);
        return {source,before:old,after:{...old,值,出处:refs}};
      }
      next.取代=old.ID;
      source=setField(source,[index],"生效止",scene);
      return {source:insertEntry(source,[],next),before:old,after:[{...old,生效止:scene},next]};
    }
  }else if(table==="信息差"){
    values=fields("信息","读者得知于","主角得知于");
    if(f.操作==="修改")index=match(r=>r.信息===f.信息);
    else if(f.操作!=="新增")throw new StoreError("信息差操作应为新增或修改。");
  }else if(f.操作==="新增"){
    if(f.ID&&rows.some(r=>r.ID===f.ID))throw new StoreError(f.ID+" 已有账本条目，请使用原编号更新，不要重复新增。");
    const newRow={ID:formalClueId(nextClueNumber(rows)),...fields("内容"),埋设:scene,...(version?{埋设原文:""}:{}),...fields("计划回收"),状态:"已埋",变动历史:[{场景:scene,变动:"埋设"}]};
    return {source:insertEntry(source,[],newRow),before:null,after:newRow};
  }else{
    if(!["推进","回收","改状态"].includes(f.操作))throw new StoreError("伏笔操作不正确。");
    fields("ID","说明");
    if(f.操作==="改状态")fields("新状态");
    index=match(r=>r.ID===f.ID);
    values={状态:f.新状态?.trim() || (f.操作==="回收"?"已回收":"推进")+"（"+scene+" "+f.说明+"）"};
    history={场景:scene,变动:f.操作,说明:f.说明};
    if(rows[index].状态==="计划"){
      if(f.操作!=="改状态" || /^(推进|已回收)/.test(values.状态))throw new StoreError(f.ID+" 仍是计划，不能直接推进或回收。请先核对实际埋设的定稿场景。");
      if(values.状态.startsWith("已埋")){values.状态="已埋";values.埋设=scene;history.变动="埋设";}
    }
  }
  if(index<0)return {source:insertEntry(source,[],values),before:null,after:values};
  const before=rows[index];
  for(const [k,v] of Object.entries(values))source=setField(source,[index],k,v);
  if(history)source=Array.isArray(before.变动历史)?insertEntry(source,[index,"变动历史"],history):setField(source,[index],"变动历史",[history]);
  return {source,before,after:checkedYaml(source).toJS()[index]};
}
