import { stringify } from "yaml";
import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { rank } from "../writing-hints/layers.ts";

export const truthPolicy = {
  生成正文:"暗示", 局部修改:"暗示", 起草节拍:"全文", 展开章纲:"全文", 展开部卷:"全文",
  方案生成:"全文", 人物推演:"全文", 反套路检查:"全文", 收敛:"全文", 结构评估:"全文",
  写作暗示起草:"全文", 按章审校:"全文", 影响分析:"全文", 记忆抽取:"全文", 规则回写:"全文", 反馈结果:"不注入",
} as const;

type Layer = {层级:string; 状态?:string; 写作暗示?:string|null; 关联伏笔?:string[]; 真相?:string; 真相补充?:unknown};
export type Leak = {level:string;phrase:string;source:string;number:number};
export type Isolation = {current:string;hidden:string[];restored:string[];empty:string[];hits:Leak[];settingsBlock:number;outlineBlock?:number;whole:boolean};
export type Consent = {skipEmpty?:boolean;allowLeaks?:boolean};
export function mysteryRows(source:string):Layer[] {
  const rows=checkedYaml(source).toJS();
  if(!Array.isArray(rows))throw new StoreError("谜团揭示表应逐层列出。");
  const seen=new Set<string>();
  for(const row of rows){
    rank(row?.层级);
    if(seen.has(row.层级))throw new StoreError("谜团揭示表层级重复："+row.层级);
    seen.add(row.层级);
  }
  return rows;
}
export function hiddenLayers(rows:Layer[],current:unknown){
  const limit=rank(current);
  return rows.filter(row=>rank(row.层级)>limit);
}
function originalText(value:unknown):string[] {
  if(typeof value==="string")return [value];
  if(Array.isArray(value))return value.flatMap(originalText);
  if(value && typeof value==="object" && "原文" in value)return originalText(value.原文);
  return [];
}
export function truthPhrases(rows:Layer[]){
  return rows.flatMap(row=>{
    const originals=[...originalText(row.真相),...originalText(row.真相补充)];
    const fragments=originals.flatMap(s=>s.split(/[，,。！？!?；;：:\n（）()、]/u)
      .map(p=>p.trim()).filter(p=>Array.from(p.replace(/[^\p{L}\p{N}]/gu,"")).length>=6));
    const names=originals.flatMap(s=>[...s.matchAll(/[“「]([\p{L}\p{N}]{2,12})[”」]/gu)].map(m=>m[1]));
    return [...new Set(fragments)].map(phrase=>({level:row.层级,phrase,nearLevel:false}))
      .concat([...new Set(names)].map(phrase=>({level:row.层级,phrase,nearLevel:true})));
  });
}
export function findLeaks(text:string,phrases:ReturnType<typeof truthPhrases>,source:string,number:number):Leak[]{
  return phrases.flatMap(({level,phrase,nearLevel})=>{
    if(!text.includes(phrase))return [];
    if(!nearLevel)return [{level,phrase,source,number}];
    // 名称本身（例如卷名）不是泄底。只提示同一短句里与本层编号直接相连的写法。
    const gap="[^\\r\\n。；;|，,！？!?]{0,12}?";
    const pattern=new RegExp(level+"(?!\\d)"+gap+phrase+"|"+phrase+gap+level+"(?!\\d)","gu");
    return [...new Set(text.match(pattern))].map(match=>({level,phrase:match,source,number}));
  });
}
export function isolateTable(rows:Layer[],hidden:Layer[],restored:string[]){
  return stringify(rows.flatMap(row=>{
    if(!hidden.includes(row)||restored.includes(row.层级))return [row];
    if(!row.写作暗示?.trim())return [];
    return [{层级:row.层级,状态:row.状态,写作暗示:row.写作暗示,关联伏笔:row.关联伏笔??[]}];
  }),{lineWidth:0});
}
export const omission="核心谜团已按真相隔离省略，写作只依据各层写作暗示";
export function isolateOutline(source:string){
  const lines=source.split(/(?<=\n)/);
  let depth=0,fence="";
  return lines.flatMap(line=>{
    const delimiter=/^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if(fence){
      if(delimiter?.startsWith(fence) && line.trim()===delimiter)fence="";
      return depth?[]:[line];
    }
    if(delimiter)fence=delimiter;
    const h=/^ {0,3}(#{1,6})[ \t]+(.*)/.exec(line);
    if(h && h[1].length<=depth)depth=0;
    if(depth)return [];
    if(h && /^(?:[\d.、．]+\s*)?核心谜团/.test(h[2].trim())){
      depth=h[1].length;
      return [omission+"\n\n"];
    }
    return [line];
  }).join("");
}
export function authorizeIsolation(info:Isolation|undefined,selected:number[],consent:Consent={}){
  if(!info)return [];
  const messages:string[]=[];
  if(info.empty.length){
    if(consent.skipEmpty!==true)throw new StoreError("请先补写 "+info.empty.join("、")+" 的写作暗示，或明确选择本次跳过这些层。");
    messages.push("作者手动选择仍然生成，以下空暗示层不发送："+info.empty.join("、"));
  }
  const hits=info.hits.filter(h=>selected.includes(h.number));
  if(hits.length){
    if(consent.allowLeaks!==true)throw new StoreError("发送资料检出了未揭示真相片段，请返回预览核对出处，或明确选择仍然生成。");
    messages.push("作者手动选择忽略泄底提示仍然生成："+hits.map(h=>h.level+"「"+h.phrase+"」 "+h.source).join("；"));
  }
  if(info.restored.length && selected.includes(info.settingsBlock))
    messages.push("作者手动恢复谜团表全文："+info.restored.join("、"));
  if(info.whole && selected.includes(info.outlineBlock??-1))
    messages.push("作者手动恢复全书大纲核心谜团全文："+info.hidden.join("、"));
  return messages;
}
