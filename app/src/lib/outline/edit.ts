import { isMap, isSeq, stringify } from "yaml";
import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { insertEntry, setField } from "../postwrite/yaml.ts";
import { editSceneFields } from "../desk/format.ts";
import { readHistory } from "../store/index.ts";
import { planLabels,type LedgerRow } from "../foreshadow.ts";
import { actions, chapterPlan, roles, states, volumeRules, type ChapterPlan, type OutlineNode, type State, type UpperPlan } from "./fields.ts";
import { blankIndex, editable, front, indexFile, ledgerFile, logFile, lookup, numbered, publish, wholeFile, type Snapshot } from "./tree.ts";

export function fail(reason:string):never {throw new StoreError(reason);}
export const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export class Draft {
  snapshot:Snapshot;
  changes=new Map<string,string|null>();
  removeEmptyFolders:string[]=[];
  constructor(snapshot:Snapshot){this.snapshot=snapshot;}
  get(file:string){return this.changes.has(file)?this.changes.get(file)!:this.snapshot.sources.get(file)??null;}
  set(file:string,content:string|null){this.changes.set(file,content);}
  index(v:number){return this.get(indexFile(v))??blankIndex(v,"");}
  save(){return publish(this.snapshot,this.changes,this.removeEmptyFolders);}
}
export function headerField(source:string,key:string,value:unknown) {
  const {yaml,rest}=front(source);
  const next=yaml.trim()?setField(yaml,[],key,value):stringify({[key]:value});
  return "---\n"+next.trimEnd()+"\n---\n"+rest;
}
export function validPlan(input:ChapterPlan,n:number,limit="") {
  if(!input || !Number.isSafeInteger(n)||n<1 || Number(input.章)!==n || typeof input.章名!=="string"||!input.章名.trim())
    fail("请填写有效的章号和章名。");
  const p=chapterPlan(input,n);
  if(p.功能.some(r=>!roles.includes(r)))fail("请从列出的章功能中选择。");
  if(p.轻重 && !["轻","中","重"].includes(p.轻重))fail("轻重请选择轻、中或重。");
  if(p.揭示 && !/^L(?:\d+|∞)$/.test(p.揭示))fail("请填写有效的揭示层级。");
  const rank=(v:string)=>v==="L∞"?Infinity:Number(v.slice(1));
  if(limit && rank(p.揭示)>rank(limit))fail("第 "+n+" 章超过卷纲规定的揭示层级 "+limit+"。");
  return p;
}
export function changeFields(source:string,i:number,fields:Record<string,unknown>) {
  const row=checkedYaml(source).toJS().章节[i];
  for(const [key,val] of Object.entries(fields)){
    if(same(row[key],val))continue;
    if(key==="伏笔" && row.伏笔 && typeof row.伏笔==="object" && !Array.isArray(row.伏笔)){
      for(const action of actions){
        const ids=(val as ChapterPlan["伏笔"])[action];
        if(!same(row.伏笔[action],ids))source=setField(source,["章节",i,"伏笔"],action,ids);
      }
    }else source=setField(source,["章节",i],key,val);
  }
  return source;
}
export function putChapter(d:Draft,volume:number,fields:ChapterPlan,state?:State) {
  const file=indexFile(volume),source=d.index(volume),rows=checkedYaml(source).toJS().章节;
  const i=rows.findIndex((r:{章:number})=>Number(r.章)===fields.章);
  if(i<0){
    const at=rows.findIndex((r:{章:number})=>Number(r.章)>fields.章);
    const row={...fields,状态:state??"草案",场景:[],按章审校:null,备注:null};
    d.set(file,rows.length?insertEntry(source,["章节"],row,at<0?rows.length:at):setField(source,[],"章节",[row]));
  }else d.set(file,changeFields(source,i,{...fields,...(state?{状态:state}:{})}));
}
export function modifyLedger(d:Draft,transform:(r:Snapshot["ledger"][number])=>Record<string,unknown>) {
  let source=d.get(ledgerFile)??"[]\n";
  const rows=checkedYaml(source).toJS()??[];
  for(const [i,row] of rows.entries()){
    for(const [field,value] of Object.entries(transform(row)))if(!same(value,row[field]))source=setField(source,[i],field,value);
  }
  if(source!==(d.get(ledgerFile)??"[]\n"))d.set(ledgerFile,source);
}
export type LedgerDiff={id:string;field:string;before:string;after:string};
export function applyPlans(d:Draft,plans:ChapterPlan[]):LedgerDiff[] {
  const diff:LedgerDiff[]=[];
  const touched=new Set(plans.map(p=>p.章));
  const recovery=new Map<string,number>();
  for(const p of plans){
    for(const a of actions)for(const id of p.伏笔[a]){
      if(a==="回收"){
        if(recovery.has(id))fail(id+" 只能安排一个计划回收章。");
        recovery.set(id,p.章);
      }
    }
  }
  modifyLedger(d,row=>{
    const updates:Partial<LedgerRow>={};
    const separate="计划埋设章" in row;
    if(separate && row.状态==="计划"){
      const planting=plans.filter(p=>p.伏笔.新埋.includes(row.ID));
      if(planting.length>1)fail(row.ID+" 只能安排一个计划埋设章。");
      const was=row.计划埋设章??null;
      const removed=was!==null && touched.has(was) && d.snapshot.all.some(n=>n.plan?.章===was&&n.plan.伏笔.新埋.includes(row.ID));
      const now=planting[0]?.章??(removed?null:was);
      if(now!==was)updates.计划埋设章=now;
    }
    const previous=row.计划推进章??[];
    const next=[...new Set([...previous.filter(n=>!touched.has(n)),...plans.filter(p=>(!separate&&p.伏笔.新埋.includes(row.ID))||p.伏笔.推进.includes(row.ID)).map(p=>p.章)])].sort((a,b)=>a-b);
    if(next.length!==previous.length || next.some(n=>!previous.includes(n)))updates.计划推进章=next;
    const was=row.计划回收章??null,now=recovery.get(row.ID)??(was!==null&&touched.has(was)?null:was);
    if(was!==now)updates.计划回收章=now;
    for(const [field,value] of Object.entries(updates))diff.push({id:row.ID,field,before:String(row[field as keyof typeof row]??"")||"无",after:String(value??"")||"无"});
    return {...updates,...planLabels(row,updates)};
  });
  return diff;
}
// 重排时沿用原有章行的原文，包括未知字段。只有新章才生成完整条目。
export function arrangeRows(src:string,order:(number|ChapterPlan)[]) {
  const seq=checkedYaml(src,true).getIn(["章节"],true);
  if(!isSeq(seq)||!seq.range||!seq.srcToken)throw new StoreError("找不到可调整的章节清单。");
  const token=seq.srcToken,nl=src.includes("\r\n")?"\r\n":"\n";
  const old=new Map<number,string>();
  if(token.type==="flow-collection"){
    if(!seq.items.length)return setField(src,[],"章节",order);
    for(const row of seq.items){
      if(!isMap(row)||!row.range)fail("章表条目不完整。");
      old.set(Number(row.get("章")),src.slice(row.range[0],row.range[1]));
    }
    return src.slice(0,seq.range[0])+"["+order.map(o=>typeof o==="number"?old.get(o):JSON.stringify(o)).join(", ")+"]"+src.slice(seq.range[1]);
  }
  if(token.type!=="block-seq")throw new StoreError("无法安全调整章表。");
  const starts=token.items.map(i=>i.start.find(t=>t.type==="seq-item-ind")!.offset-token.indent);
  const end=seq.range[1];
  seq.items.forEach((row,i)=>{if(isMap(row))old.set(Number(row.get("章")),src.slice(starts[i],starts[i+1]??end));});
  const pieces=order.map(o=>typeof o==="number"?old.get(o)!:stringify([o],{lineWidth:0}).trimEnd().split("\n").map(l=>" ".repeat(token.indent)+l).join(nl)+nl);
  return src.slice(0,starts[0])+(pieces.length?pieces.map(p=>p.endsWith("\n")?p:p+nl).join(""):" ".repeat(token.indent)+"[]"+nl)+src.slice(end);
}
// 先核对整组归属，再写映射，两个部交换卷时不依赖提案行的先后。
export function assignParts(d:Draft,parts:UpperPlan[]){
  const s=d.snapshot,owners=new Set(parts.map(p=>p.编号)),assigned=new Set<number>();
  const full=d.get(wholeFile)??"---\n状态: 草案\n---\n";
  const old:Record<string,number>=front(full).meta.卷所属部??{},mapping={...old};
  for(const [v,owner] of Object.entries(old))if(owners.has(owner))delete mapping[v];
  for(const p of parts){
    if(!Array.isArray(p.包含卷))fail("请列出本部包含的卷号。");
    for(const v of p.包含卷){
      if(!Number.isSafeInteger(v)||v<1||assigned.has(v))fail("每个卷号应为正整数，且只能归入一个部。");
      if(old[v] && !owners.has(old[v]))fail("第 "+v+" 卷已归入第 "+old[v]+" 部，请同时接受原所属部的调整。");
      assigned.add(v);mapping[v]=p.编号;
    }
  }
  for(const v of s.all.filter(n=>n.kind==="卷"))if(old[v.n] && !mapping[v.n])fail("已有的第 "+v.n+" 卷不能失去归属，请同时指定接收它的部。");
  if(!same(old,mapping)){editable(s.tree);d.set(wholeFile,headerField(full,"卷所属部",mapping));}
}
export function saveUpper(d:Draft,parent:OutlineNode,upper:UpperPlan,state:State="草案",collectParts=false) {
  const s=d.snapshot,part=parent.kind==="全书",kind=part?"部":"卷";
  const n=Number(upper.编号);
  if(!Number.isSafeInteger(n)||n<1 || !upper.名称?.trim()||/[\\/:*?"<>|\r\n]/.test(upper.名称)||!upper.大纲?.trim())
    fail("请填写编号、名称和大纲，名称不能含路径符号。");
  if(!part && parent.kind!=="部")fail("请从全书或部展开。");
  const existing=s.all.find(r=>r.kind===kind && r.n===n);
  if(existing){editable(existing);if(!part && existing.part!==parent.n)fail("这个卷号已属于别部。");}
  const newFile="大纲/"+numbered(n,kind)+(part?"":"-"+upper.名称.trim())+".md";
  const file=part?existing?.file??newFile:newFile;
  if(existing?.file!==file && d.get(file)!==null)fail("同名大纲已存在。");
  const original=existing?d.get(existing.file)??"":"";
  const {rest}=front(original);
  if(/^\s*---\s*\r?\n/.test(upper.大纲))fail("只填写大纲正文，状态和归属请用单独的控件修改。");
  const prefix=original.slice(0,original.length-rest.length);
  if(existing && existing.file!==file)d.set(existing.file,null);
  const next=(prefix||"---\n状态: "+state+"\n---\n\n")+upper.大纲;
  d.set(file,prefix && front(original).meta.状态!==state?headerField(next,"状态",state):next);
  if(part){
    if(!collectParts)assignParts(d,[upper]);
    return;
  }
  const full=d.get(wholeFile)??"---\n状态: 草案\n---\n",mapping={...(front(full).meta.卷所属部??{})};
  if(mapping[n] && mapping[n]!==parent.n)fail("这个卷号已留给别部。");
  mapping[n]=parent.n;
  const idx=d.get(indexFile(n));
  if(idx===null)d.set(indexFile(n),blankIndex(n,upper.名称));
  else if(checkedYaml(idx).get("卷名")!==upper.名称)d.set(indexFile(n),setField(idx,[],"卷名",upper.名称));
  if(!same(mapping,front(full).meta.卷所属部??{})){editable(s.tree);d.set(wholeFile,headerField(full,"卷所属部",mapping));}
}
export async function editNode(s:Snapshot,key:string,cmd:{op:string;state?:State;reason?:string;body?:string;plan?:ChapterPlan;remarks?:string;version?:string}) {
  const n=lookup(s,key),d=new Draft(s);
  if(cmd.op==="state"){
    const next=cmd.state!;
    if(!states.includes(next))fail("请选择草案、已确认或已锁定。");
    if(n.state==="已锁定" && next!=="已锁定" && ["全书","部"].includes(n.kind)){
      if(!cmd.reason?.trim())fail("请写一句解锁原因。");
      d.set(logFile,(d.get(logFile)??"# 变更记录\n").trimEnd()+"\n\n- "+new Date().toISOString().slice(0,10)+"　解锁"+n.title+"："+cmd.reason.trim()+"\n");
    }
    if(n.kind==="章"){
      const src=d.index(n.volume),i=checkedYaml(src).toJS().章节.findIndex((r:ChapterPlan)=>Number(r.章)===n.n);
      if(i<0)putChapter(d,n.volume,n.plan!,next);
      else d.set(indexFile(n.volume),changeFields(src,i,{状态:next}));
    }
    else if(n.kind==="场"){
      if(!n.present)fail("场景文件不存在。");
      d.set(n.file,editSceneFields(d.get(n.file)!,{大纲状态:next,
        ...(["节拍草案","节拍已确认"].includes(n.sceneStatus!)?{状态:next==="草案"?"节拍草案":"节拍已确认"}:{})}));
    }else d.set(n.file,headerField(d.get(n.file)??"","状态",next));
  }else{
    editable(n);
    if(n.kind==="章" && cmd.plan){
      putChapter(d,n.volume,validPlan(cmd.plan,n.n,volumeRules(lookup(s,"卷"+n.volume).body).limit));
      if(typeof cmd.remarks==="string" && cmd.remarks!==n.remarks){
        const src=d.index(n.volume),i=checkedYaml(src).toJS().章节.findIndex((r:ChapterPlan)=>Number(r.章)===n.n);
        d.set(n.file,changeFields(src,i,{备注:cmd.remarks}));
      }
    }
    else if(n.kind==="场" && typeof cmd.body==="string" && n.present)d.set(n.file,editSceneFields(d.get(n.file)!,{节拍:cmd.body}));
    else if(["全书","部","卷"].includes(n.kind)){
      const source=d.get(n.file)??"",{rest}=front(source);
      const body=cmd.version?front(await readHistory(s.root+"/"+n.file,cmd.version)).rest:cmd.body;
      if(typeof body!=="string" || /^\s*---\s*\r?\n/.test(body))fail("请编辑大纲正文，状态与归属请在节点操作中修改。");
      d.set(n.file,(source.slice(0,source.length-rest.length)||"---\n状态: "+n.state+"\n---\n")+body);
    }else fail("请选择要编辑的节点。");
  }
  await d.save();
}
