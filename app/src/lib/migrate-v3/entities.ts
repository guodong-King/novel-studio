import { sceneRefs,compareScenes,type LegacyFact } from "./facts.ts";

type Type="人物"|"地点"|"物品"|"组织"|"超凡物"|"其他";
type Name={名称:string;类型:Type;设定文件:string|null;别名:string[];首次出现:string|null};
// 人工核读《雾港》的词表，只在旧资料实际命中时登记。括号里的说法只用来定位出处，不自动写作别名。
const vocabulary:[string,Type,string?,string[]?][]=[
  ["阿福","人物"],["老冯","人物"],["义庄看守","人物",undefined,["看守"]],
  ["东码头","地点","设定/世界观.md"],["校对室","地点"],["排字房","地点"],["义庄","地点"],
  ["《雾港晨报》","组织","设定/势力.md"],["当日晨报","物品"],["生僻字抽屉第一层","物品",undefined,["许砚拉开第一层"]],
  ["书蠹","超凡物","设定/力量体系.md",["长着一排很细的脚"]],["异文","超凡物","设定/力量体系.md"],["铅坯","物品"],
  ["讣告样张","物品",undefined,["样张"]],["沈知微的自证簿","物品","设定/人物/沈知微.md",["沈知微自证簿"]],
  ["自证簿","物品","设定/力量体系.md"],["残页","物品"],["《十二年前今日》","其他",undefined,["《本报十二年前今日》"]],
  ["讣告里的那个字","超凡物",undefined,["那个字"]],["陈莺时的煤油灯","物品",undefined,["灯焰","煤油灯罩"]],
  ["校书局","组织","设定/势力.md"],["惜字会","组织","设定/势力.md",["烧纸的"]],
  ["抄书人","其他","设定/力量体系.md"],["《问灯》","超凡物","设定/力量体系.md"],
];
export function collectEntities(cards:Map<string,string>,facts:LegacyFact[],clues:Record<string,unknown>[],gaps:Record<string,unknown>[],scenes:{number:string;body:string}[]) {
  const entries=new Map<string,Name>(),sources=new Map<string,Set<string>>();
  const phrases=new Map<string,string[]>([["孙小顺",["小顺"]]]);
  function add(name:string,type:Type,file:string|null,source:string){
    if(!name || name==="故事时间")return;
    const row=entries.get(name)??{名称:name,类型:type,设定文件:file,别名:[],首次出现:null};
    if(row.类型==="其他")row.类型=type;
    row.设定文件??=file;entries.set(name,row);
    const refs=sources.get(name)??new Set();refs.add(source);sources.set(name,refs);
  }
  for(const [file,body] of cards){
    const base=file.split("/").at(-1)!.slice(0,-3);
    const names=base==="其他"?[...body.matchAll(/^\|\s*\*\*([^*]+)\*\*/gm)].map(m=>m[1]):[base];
    for(const name of names)add(name,"人物",file,"人物卡");
  }
  for(const [i,f] of facts.entries())add(f.主体,"其他",null,"事实原序 "+(i+1));
  function mentioned(name:string,text:string){
    if(name==="先生")return /续书会.{0,5}先生|[“「]先生[”」]/.test(text);
    return [name,...phrases.get(name)??[]].some(w=>text.includes(w));
  }
  for(const [name,type,file,variants] of vocabulary){
    if(variants)phrases.set(name,variants);
    if(entries.has(name))add(name,type,file??null,"事实主体");
  }
  for(const [rows,label] of [[clues,"伏笔"],[gaps,"信息差"]] as const){
    rows.forEach((row,i)=>{
      const content=Object.entries(row).filter(([k])=>["内容","状态","计划回收","信息","读者得知于","主角得知于"].includes(k)).map(([,v])=>v).join(" ");
      const source=label+" "+(row.ID??(i+1));
      for(const [name,type,file] of vocabulary)if(mentioned(name,content))add(name,type,file??null,source);
      for(const n of entries.values())if(mentioned(n.名称,content))add(n.名称,n.类型,n.设定文件,source);
    });
  }
  for(const row of entries.values()){
    const refs=scenes.filter(s=>mentioned(row.名称,s.body)).map(s=>s.number);
    for(const f of facts)if(f.主体===row.名称 || mentioned(row.名称,f.值))refs.push(...sceneRefs(f.出处));
    row.首次出现=refs.sort(compareScenes)[0]??null;
  }
  return {rows:[...entries.values()],sources};
}
