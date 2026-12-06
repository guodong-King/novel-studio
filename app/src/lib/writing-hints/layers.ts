import { isMap, isScalar, isSeq } from "yaml";
import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { validateHint, type HintEdit } from "./formats.ts";

export function rank(level:unknown) {
  if (level==="L∞") return Infinity;
  if (typeof level!=="string" || !/^L[1-9]\d*$/.test(level)) throw new StoreError("揭示层级应写成 L1、L2 或 L∞ 这样的形式。");
  return Number(level.slice(1));
}
export function hintLayers(source:string,current:unknown) {
  const limit=rank(current);
  const rows=checkedYaml(source).toJS();
  if (!Array.isArray(rows)) throw new StoreError("谜团揭示表应逐层列出。");
  const seen=new Set<string>();
  return rows.map(row=>{
    const level=String(row?.层级??""), n=rank(level);
    if (seen.has(level)) throw new StoreError("谜团揭示表中有重复的 "+level+"。");
    seen.add(level);
    if (!("写作暗示" in row) || (row.写作暗示!==null && typeof row.写作暗示!=="string"))
      throw new StoreError(level+" 的写作暗示应为文字，或留空。");
    const hint=String(row.写作暗示??"");
    return {level,status:String(row.状态??"未填写"),hint,selected:n>limit && !hint.trim()};
  });
}
export type HintLayer = ReturnType<typeof hintLayers>[number];

// 只替换值的标记和正文。保留冒号前后、行末注释、相邻空行及原换行风格。
export function replaceHints(source:string, edits:HintEdit[]) {
  const rows=checkedYaml(source,true).contents;
  if (!isSeq(rows)) throw new StoreError("谜团揭示表应逐层列出。");
  const changes=edits.map(({level,hint})=>{
    const map=rows.items.find(row=>{
      const id=isMap(row)?row.get("层级",true):null;
      return isScalar(id) && String(id.value)===level;
    });
    if (!isMap(map) || map.flow) throw new StoreError("无法定位 "+level+" 的写作暗示，请检查这一层是否逐行列出。");
    const pair=map.items.find(p=>isScalar(p.key) && p.key.value==="写作暗示");
    const token=pair?.srcToken, key=token?.key, value=token?.value;
    if (!isScalar(pair?.value) || !pair.value.range || !key || !("indent" in key)) throw new StoreError(level+" 缺少可替换的写作暗示。");
    const nl=source.includes("\r\n")?"\r\n":"\n";
    const indent=" ".repeat(Math.max(key.indent,value && "indent" in value?value.indent:0)+2);
    const body=validateHint(level,hint).split("\n").map(l=>l?indent+l:"").join(nl);
    if (value?.type==="block-scalar") {
      const [header]=value.props;
      if (header.type!=="block-scalar-header") throw new StoreError("无法定位 "+level+" 原有的暗示文字。");
      const headerTail=source.slice(header.offset+header.source.length,pair.value.range[1]-value.source.length);
      const suffix=value.source.match(/(?:\r?\n[ \t]*)+$/)?.[0]??(!value.source && headerTail.endsWith("\n")?nl:"");
      return {start:header.offset,end:pair.value.range[1],text:"|-"+headerTail+(headerTail.endsWith("\n")?"":nl)+body+suffix};
    }
    const colon=token.sep?.find(t=>t.type==="map-value-ind");
    if (!colon) throw new StoreError("无法定位 "+level+" 写作暗示的开头。");
    const [start,end]=value?pair.value.range:[colon.offset+1,colon.offset+1];
    const tail=source.slice(end).match(/^[^\r\n]*/)![0];
    return {start,end:end+tail.length,text:(value?"|-":" |-")+tail+nl+body};
  });
  for (const {start,end,text} of changes.sort((a,b)=>b.start-a.start)) source=source.slice(0,start)+text+source.slice(end);
  checkedYaml(source);
  return source;
}
