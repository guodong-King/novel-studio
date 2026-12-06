import { StoreError } from "../store/paths.mjs";

export function compareScenes(a:string,b:string) {
  const [ac,as]=a.split("-").map(Number),[bc,bs]=b.split("-").map(Number);
  return ac-bc || as-bs;
}
export function sceneRefs(value:unknown) {
  return [...new Set(String(value??"").match(/\b[1-9]\d*-[1-9]\d*\b/g)??[])].sort(compareScenes);
}

export const constantAttributes=["来历","体征","生日习惯","惯例","死讯","墨痕","《问灯》用法"];
export function factType(attribute:string) {
  if(constantAttributes.includes(attribute))return "恒定";
  if(/(?:^|\/\s*)对.+(?:的口供|隐瞒)$|(?:^|\/\s*)对[^的]+$|关系|态度/.test(attribute))return "关系";
  return "状态";
}
export type LegacyFact={主体:string;属性:string;值:string;出处:string|string[]};
export function factVersion(old:LegacyFact,number:number) {
  const refs=sceneRefs(old.出处);
  if(!refs.length)throw new StoreError(old.主体+"的「"+old.属性+"」没有可辨认的出处场景，未迁移。");
  return {ID:"E"+String(number).padStart(4,"0"),...old,类型:factType(old.属性),
    生效起:refs[0],生效止:null as string|null,取代:null as string|null,出处:refs,锁定:false};
}
type Version=ReturnType<typeof factVersion>;
type Origin={原序:number;主体:string;属性:string;值:string;出处:string|string[]};
type TimeRow={场景:string;开始:string|null;结束:string|null;备注:string;原事实:Origin[]};
export function migrateFacts(input:LegacyFact[],sceneIds:string[]) {
  const facts:Version[]=[], times=new Map<string,TimeRow>(), groups=new Map<string,Version[]>();
  const order=[...sceneIds].sort(compareScenes),conflicts:string[]=[];
  for(const [i,old] of input.entries()){
    if(old.主体==="故事时间"){
      const source=sceneRefs(old.出处)[0],next=old.属性==="下一场";
      const id=next?order.find(s=>compareScenes(s,source)>0):source;
      if(!id || !order.includes(id))throw new StoreError("第 "+(i+1)+" 条故事时间没有对应的场景。");
      const row=times.get(id)??{场景:id,开始:null,结束:null,备注:"",原事实:[]};
      if(next)row.备注+=[row.备注?"；":"",source," 预告下一场：",old.值].join("");
      else {
        const [start,end]=old.值.split(/\s*→\s*/);
        if(row.开始 && row.开始!==start)conflicts.push(id+" 故事时间："+row.开始+" ／ "+start);
        else {row.开始=start;row.结束=end??null;}
      }
      row.原事实.push({原序:i+1,...old});times.set(id,row);
    }else{
      const row=factVersion(old,facts.length+1);
      facts.push(row);
      const key=JSON.stringify([row.主体,row.属性]),group=groups.get(key)??[];
      group.push(row);groups.set(key,group);
    }
  }
  const chains:Version[][]=[];
  for(const group of groups.values()){
    if(group.length<2)continue;
    group.sort((a,b)=>compareScenes(a.生效起,b.生效起));
    chains.push(group);
    for(const [i,r] of group.entries()){
      // 同场的不同说法并存到下次变化，绝不用文件顺序制造零长度区间来掩盖冲突。
      const previous=group.slice(0,i).filter(p=>p.生效起!==r.生效起).at(-1);
      r.取代=previous?.ID??null;
      if(r.类型!=="恒定")r.生效止=group.slice(i+1).find(p=>p.生效起!==r.生效起)?.生效起??null;
      for(const p of group.slice(0,i)){
        if((!p.生效止 || compareScenes(r.生效起,p.生效止)<0) && r.值!==p.值)
          conflicts.push(r.主体+" · "+r.属性+"（"+r.生效起+" 起）："+p.ID+"「"+p.值+"」／"+r.ID+"「"+r.值+"」");
      }
    }
  }
  const story=[...times.values()].sort((a,b)=>compareScenes(a.场景,b.场景));
  const moved=story.reduce((n,row)=>n+row.原事实.length,0);
  if(facts.length+moved!==input.length)throw new StoreError("事实条数没有对上，未迁移。");
  return {facts,story,moved,chains,conflicts,total:input.length};
}
