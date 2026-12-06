import { compareScenes } from "../migrate-v3/facts.ts";
import { sceneNumber } from "../desk/format.ts";
import { StoreError } from "../store/paths.mjs";

export interface Fact {
  ID:string; 主体:string; 属性:string; 值:string; 类型:string; 生效起:string; 生效止:string|null;
  取代:string|null; 出处:string[]; 锁定?:boolean; 变动历史?:Correction[];
}
export interface Correction { 场景:string; 原值:string; 新值:string; 理由:string; 正文原句:string }
export interface Entity {
  名称:string; 类型:string; 别名:string[]; 设定文件?:string|null; 备注?:string; 状态组?:string[]; 首次出现?:string|null;
}
export const namesOf=(e:Entity)=>[e.名称,...e.别名??[]].filter(Boolean);
export function resolveEntity(entities:Entity[],name:string) {
  const exact=entities.find(e=>e.名称===name);
  if(exact)return exact;
  const matches=entities.filter(e=>e.别名?.includes(name));
  if(matches.length>1)throw new StoreError("这个别名对应多个实体，请填写登记名称："+name);
  return matches[0];
}

// end 是本场结束（含起不含止），before 是本场开始前一刻，不必猜测上一章有几场。
export function factsAtScene(facts:Fact[],scene:string,subject?:string|Entity,boundary:"end"|"before"="end") {
  sceneNumber(scene);
  const names=subject===undefined?null:typeof subject==="string"?[subject]:namesOf(subject);
  return facts.filter(f=>{
    if(names && !names.includes(f.主体))return false;
    const start=compareScenes(f.生效起,scene),end=f.生效止?compareScenes(f.生效止,scene):Infinity;
    return boundary==="before"?start<0 && end>=0:start<=0 && end>0;
  });
}
