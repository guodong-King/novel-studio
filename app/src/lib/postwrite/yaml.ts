import { Document, Scalar, isMap, isScalar, isSeq, visit } from "yaml";
import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";

type Path = (string|number)[];
const nlOf=(s:string)=>s.includes("\r\n")?"\r\n":"\n";
function fragment(value:unknown) {
  const doc=new Document(value);
  visit(doc,(key,node,parent)=>{
    if(isScalar(node) && typeof node.value==="string" && /^(?:\d+-\d+|\d{4}-\d\d-\d\d)$/.test(node.value))node.type=Scalar.QUOTE_DOUBLE;
    const pair=parent.at(-1);
    if(key==="value" && pair && "key" in pair && isScalar(pair.key) && pair.key.value==="总评" && isScalar(node))node.type=Scalar.BLOCK_LITERAL;
  });
  return doc.toString({lineWidth:0}).trimEnd();
}
function indent(s:string,n:number,nl:string){return s.split("\n").map(line=>" ".repeat(n)+line).join(nl);}
function insertLine(s:string,at:number,lines:string){
  const nl=nlOf(s);
  return s.slice(0,at)+(at && s[at-1]!=="\n"?nl:"")+lines+nl+s.slice(at);
}
// 节点只用于定位。序列化新增的片段，原文件其余部分直接沿用原字节。
export function insertEntry(s:string,path:Path,value:unknown,index?:number){
  const seq=checkedYaml(s,true).getIn(path,true);
  if(!isSeq(seq)||!seq.range||!seq.srcToken)throw new StoreError("目标台账不是清单。");
  const token=seq.srcToken, nl=nlOf(s), i=index??seq.items.length;
  if(token.type==="flow-collection"){
    if(!seq.items.length && !path.length)return s.slice(0,seq.range[0])+fragment([value]).replace(/\n/g,nl)+s.slice(seq.range[1]);
    const at=i<seq.items.length?(seq.items[i] as {range:number[]}).range[0]:seq.items.length?(seq.items[i-1] as {range:number[]}).range[1]:seq.range[1]-1;
    return s.slice(0,at)+(i && i===seq.items.length?", ":"")+JSON.stringify(value)+(i<seq.items.length?", ":"")+s.slice(at);
  }
  if(token.type!=="block-seq")throw new StoreError("无法定位台账行。");
  const at=i===seq.items.length?seq.range[1]:i>0?(seq.items[i-1] as {range:number[]}).range[1]:token.items[i].start.find(t=>t.type==="seq-item-ind")!.offset-token.indent;
  return insertLine(s,at,indent(fragment([value]),token.indent,nl));
}
export function setField(s:string,path:Path,key:string,value:unknown){
  const map=checkedYaml(s,true).getIn(path,true);
  if(!isMap(map)||!map.srcToken||!map.range)throw new StoreError("目标条目不是字段表。");
  const pair=map.items.find(p=>isScalar(p.key)&&p.key.value===key);
  const token=map.srcToken, node=pair?.value;
  if(token.type!=="block-map" && token.type!=="flow-collection")throw new StoreError("无法定位字段。");
  if(!pair){
    if(map.flow){
      const at=map.range[1]-1;
      return s.slice(0,at)+(map.items.length?", ":"")+key+": "+JSON.stringify(value)+s.slice(at);
    }
    return insertLine(s,map.range[1],indent(fragment({[key]:value}),token.indent,nlOf(s)));
  }
  if(!(isMap(node)||isSeq(node)||isScalar(node))||!node.range)throw new StoreError("无法定位字段："+key);
  const [start,end,tail]=node.range,nl=nlOf(s);
  if(isScalar(node)&&node.value===value)return s;
  if(map.flow || typeof value==="string" && !value.includes("\n") && isScalar(node) && !node.type?.startsWith("BLOCK")){
    const rendered=map.flow?JSON.stringify(value):fragment(value);
    const space=start===end && s[start-1]===":"?" ":"";
    return s.slice(0,start)+space+rendered+s.slice(end);
  }
  const sep=pair.srcToken?.sep?.find(t=>t.type==="map-value-ind");
  if(!sep)throw new StoreError("无法定位字段："+key);
  const colon=sep.offset+1;
  const lineEnd=s.indexOf("\n",colon);
  const endOfLine=lineEnd<0?s.length:lineEnd;
  const valueToken=pair.srcToken?.value;
  const commentToken=[...pair.srcToken?.sep??[],...(valueToken && "end" in valueToken?valueToken.end??[]:[])]
    .find(t=>t.type==="comment" && t.offset<endOfLine);
  const comment=commentToken?" "+s.slice(commentToken.offset,endOfLine).trimEnd():"";
  const resume=(isMap(node)||isSeq(node))&&!node.flow?end:tail;
  return s.slice(0,colon)+comment+nl+indent(fragment(value),token.indent+2,nl)+nl+s.slice(resume);
}
