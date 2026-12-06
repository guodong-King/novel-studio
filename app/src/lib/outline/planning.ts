import { randomUUID } from "node:crypto";
import { stringify } from "yaml";
import { temporaryClueId,type PlannedClue } from "../foreshadow.ts";
import { insertEntry } from "../postwrite/yaml.ts";
import { checkClueBasis,checkClueRefs,parseNewClues,resolveNewClues } from "./new-clues.ts";
import { checkedYaml } from "../store/library.ts";
import { readText } from "../store/index.ts";
import { StoreError } from "../store/paths.mjs";
import { openSession } from "../ideation/sessions.ts";
import { materialFiles } from "../context/materials.ts";
import { summaryContext,summaryAllowance } from "../summaries/context.ts";
import { scopedReader, fillTemplate } from "../context/index.ts";
import { scopedBlock,inBookContext } from "../context/scope.ts";
import type { block } from "../context/payload.ts";
import { loggedCall, exclusive } from "../model/index.ts";
import { readSettings, resolveModel } from "../model/settings.ts";
import { writingAccount } from "../model/codex-account.ts";
import type { ChannelId } from "../model/types.ts";
import { chapterPlan, volumeRules, type OutlineNode, type Proposal, type Scope, type State, type UpperPlan } from "./fields.ts";
import { Draft, applyPlans, assignParts, fail, putChapter, saveUpper, validPlan } from "./edit.ts";
import { editable, front, ledgerFile, loadOutline, lookup, wholeFile, type Snapshot } from "./tree.ts";

function cache<T>(name:string){
  const global=globalThis as typeof globalThis & {novelOutlineCache?:Record<string,Map<string,{value:T;at:number}>>};
  const all=global.novelOutlineCache??={};
  const entries=all[name]??=new Map();
  return {
    add(value:T){for(const [k,row] of entries)if(Date.now()-row.at>3600000)entries.delete(k);
      if(entries.size>=64)entries.delete(entries.keys().next().value!);
      const key=randomUUID();entries.set(key,{at:Date.now(),value});return key;},
    get(key:string){const row=entries.get(key);if(!row || Date.now()-row.at>3600000)throw new StoreError("这次预览已过期，请刷新大纲并重新预览。");return row.value;},
    remove(key:string){entries.delete(key);}
  };
}
const snapshots=cache<Snapshot>("大纲页面");
export const openOutline=inBookContext(async function(book:string){
  const s=await loadOutline(book);
  return {id:snapshots.add(s),tree:s.tree,ledger:s.ledger,ownership:s.ownership};
});
export function snapshotFor(book:string,id:string){
  const s=snapshots.get(id);if(s.book!==book)fail("请选择本作品的大纲。");return s;
}
export function chapterTargets(s:Snapshot,n:OutlineNode,scope:Scope) {
  if(!scope || ![scope.start,scope.end,scope.count].every(i=>Number.isSafeInteger(i)&&i>0)||scope.end<scope.start||scope.end-scope.start>499)
    fail("请填写起止章号和章数，一次最多规划 500 章。");
  const ids=[];
  const before=s.all.filter(r=>r.kind==="章" && r.volume<n.n).map(c=>c.n);
  const after=s.all.filter(r=>r.kind==="章" && r.volume>n.n).map(c=>c.n);
  if(scope.start<=Math.max(0,...before)||scope.end>=Math.min(Infinity,...after))fail("章号范围跨入了其他卷，请重新选择。");
  for(let i=scope.start;i<=scope.end;i++){
    const old=n.children.find(c=>c.n===i);
    if(!old?.started && (!old || old.state!=="已确认" || scope.confirmed))ids.push(i);
  }
  if(!ids.length||scope.count>ids.length)fail("可规划的未动笔章不足，请减少章数或调整范围。");
  return ids;
}
export function parseTable(raw:string,kind:OutlineNode["kind"],limit="",existing?:Set<string>,prior:PlannedClue[]=[],reserved:string[]=[]) {
  const fences=[...raw.matchAll(/^\x60{3}ya?ml[ \t]*\r?\n([\s\S]*?)^\x60{3}[ \t]*\r?$/gmi)];
  if(fences.length!==1)fail("没有读到一张完整的提案表，请查看模型原文或整表重来。");
  const rows=checkedYaml(fences[0][1]).toJS();
  if(!rows || !Array.isArray(rows.提案)||!rows.提案.length)fail("提案表为空，请查看模型原文。");
  const seen=new Set<number>();
  const proposals:Proposal[]=rows.提案.map((r:Record<string,unknown>)=>{
    if(!r||typeof r.依据!=="string"||!r.依据.trim())fail("每条提案必须标明依据的设定和伏笔。");
    const n=Number(r[kind==="卷"?"章":"编号"]);
    if(!Number.isSafeInteger(n)||n<1||seen.has(n))fail("提案编号无效或重复。");seen.add(n);
    const base={n,basis:String(r.依据),suggestion:String(r.建议新增设定??"")};
    if(kind==="卷"){
      const required=Object.keys(chapterPlan({},n));
      if(required.some(k=>!(k in r)) || !r.伏笔 || ["新埋","推进","回收"].some(k=>!Array.isArray((r.伏笔 as Record<string,unknown>)[k])))fail("章纲字段不完整，请查看模型原文。");
      return {...base,plan:validPlan(r as never,n,limit)};
    }
    if(!r.名称||!r.大纲||(kind==="全书"&&!Array.isArray(r.包含卷)))fail("部卷提案缺少名称、大纲或包含卷。");
    return {...base,upper:{编号:n,名称:String(r.名称),大纲:String(r.大纲),包含卷:(r.包含卷??[]) as number[]}};
  });
  const note=String(rows.整卷检查??rows.说明??"");
  if(kind==="卷" && !note.trim())fail("提案缺少模型的整卷检查说明，请查看原文并整表重来。");
  const clues=parseNewClues(rows.计划新伏笔===undefined?[]:rows.计划新伏笔);
  if(clues.length&&kind!=="卷")fail("计划新伏笔请在展开章纲时提出。");
  const previous=new Map(prior.map(c=>[c.临时编号,c]));
  for(const c of clues){
    const old=previous.get(c.临时编号);
    if(old && JSON.stringify(old)!==JSON.stringify(c))fail(c.临时编号+" 已用于另一条计划。再改时请保留原计划，新增伏笔使用新的临时编号。");
    if(!old && reserved.includes(c.临时编号))fail(c.临时编号+" 已被本方案使用过，请换一个新的临时编号。");
  }
  const available=new Set([...previous.keys(),...clues.map(c=>c.临时编号)]);
  checkClueRefs(proposals.flatMap(p=>p.plan?[p.plan]:[]),available,existing,new Set([...available,...reserved]));
  if(kind==="卷"&&existing)checkClueBasis([...proposals.map(p=>p.basis),...clues.map(c=>c.依据)],existing);
  return {proposals,note,clues:clues.filter(c=>!previous.has(c.临时编号))};
}
type Revision={id:string;items:{proposal:Proposal;opinion:string}[];clues?:PlannedClue[];reserved?:string[]};
type Setup={s:Snapshot;parent:OutlineNode;scope:Scope;allowed:number[];model:ReturnType<typeof resolveModel>;versioned:boolean;
  blocks:ReturnType<typeof block>[];purpose:string;home:string;reviseNumbers?:number[];generated?:Proposal[];priorClues:PlannedClue[];reserved:string[];original?:string;sent:boolean};
const sessions=cache<Setup>("展开提案");
async function prepare(s:Snapshot,key:string,scope:Scope,channel?:ChannelId,choices:{model?:string;effort?:string}={},revision?:Revision){
  const block=scopedBlock(s.book);
  const parent=lookup(s,key),chapter=parent.kind==="卷";
  if(!["全书","部","卷"].includes(parent.kind))fail("请从全书、部或卷展开。");
  const purpose=chapter?"展开章纲":"展开部卷",io=scopedReader(s.book);
  const settings=await readSettings(),bookFile=s.root+"/book.yaml",meta=checkedYaml(await readText(bookFile)).toJS();
  const model=resolveModel(settings,purpose,meta,channel,choices);
  const template="_shared/提示词模板/"+purpose+".md",system=fillTemplate(await io.read(template),meta);
  const blocks=[block(1,"规划指令",[template,bookFile],system.text,system.missing)];
  async function append(name:string,files:string[]){
    const texts=await Promise.all(files.map(async f=>"### "+f.slice(s.root.length+1)+"\n"+(s.sources.get(f.slice(s.root.length+1))??await io.read(f))));
    blocks.push(block(blocks.length+1,name,files,texts.join("\n\n")));
  }
  const plans=[...new Set([s.tree,...(parent.part?s.all.filter(n=>n.kind==="部"&&n.n===parent.part):[]),parent,...(chapter?[]:parent.children)])]
    .filter(n=>n.present && ["全书","部","卷"].includes(n.kind)).map(n=>s.root+"/"+n.file);
  await append("全书、部与卷大纲",plans);
  await append("设定全文（含谜团各层真相）",await materialFiles(io,s.root+"/设定",true,true));
  if(s.sources.get(ledgerFile)!=null)await append("伏笔账本与计划",[s.root+"/"+ledgerFile]);
  if(Number(meta.记忆版本)===3)blocks.push((await summaryContext(s,meta,{part:parent.part,planning:true,allowance:summaryAllowance(settings.检索设置,model.window)},blocks.length+1)).block);
  else await append("全部场景摘要（不含正文）",[s.root+"/记忆/场景摘要.yaml"]);
  const written=s.all.filter(n=>n.kind==="章"&&n.started);
  blocks.push(block(blocks.length+1,"已动笔的章纲（只作前文参照）",[...new Set(written.map(n=>s.root+"/"+n.file))],stringify(written.map(n=>n.plan))));
  const existing=parent.children.filter(n=>!n.started && n.plan);
  if(chapter && existing.length)blocks.push(block(blocks.length+1,"已有的未动笔章纲",[s.root+"/"+existing[0].file],stringify(existing.map(n=>({...n.plan,状态:n.state})))));
  const allowed=chapter?chapterTargets(s,parent,scope):[];
  let request=chapter?"为第 "+parent.n+" 卷规划 "+scope.count+" 章。可用章号："+allowed.join("、")+"；不得改写其他章。":
    "从"+parent.title+"展开为"+(parent.kind==="全书"?"部，并明确每部包含的卷号":"卷，列出各卷名称、揭示上限与分段章号表")+"。";
  let reviseNumbers:number[]|undefined;
  const priorClues=parseNewClues(revision?.clues??[]);
  const reserved=revision?.reserved??[];
  if(!Array.isArray(reserved)||reserved.some(id=>typeof id!=="string"||!temporaryClueId.test(id)))fail("再改的临时编号无效，请重新预览。");
  if(revision){
    const prior=sessions.get(revision.id);
    if(prior.s!==s||prior.parent.key!==key||!prior.generated||!revision.items?.length)fail("请从这次提案里选择要再改的行。");
    for(const item of revision.items)if(!item.opinion?.trim()||!Number.isSafeInteger(item.proposal.n)||item.proposal.n<1||
      (chapter&&!allowed.includes(item.proposal.n)))fail("请在本次范围内选行并填写再改意见。");
    reviseNumbers=revision.items.map(i=>i.proposal.n);
    request+="\n本轮只返回以下编号，每个编号一行，不重做其他行：\n"+stringify(revision.items.map(i=>({编号:i.proposal.n,当前稿:i.proposal.plan??i.proposal.upper,意见:i.opinion})));
    if(chapter)request+="\n本方案保留的计划新伏笔（可按临时编号引用，不必重复输出，不改作者的编辑）：\n"+stringify(priorClues)+
      "\n新增条目不得复用已使用过的临时编号："+reserved.join("、")+"。";
  }
  blocks.push(block(blocks.length+1,"本次规划范围和要求",[],request));
  return {s,parent,scope,allowed,model,blocks,purpose,versioned:Number(meta.记忆版本)===3,home:settings.Codex专用目录,reviseNumbers,priorClues,reserved,original:revision?.id,generated:undefined as Proposal[]|undefined,sent:false};
}
export const previewExpansion=inBookContext(async function (book:string,snapshot:string,key:string,scope:Scope,channel?:ChannelId,choices:{model?:string;effort?:string}={},revision?:Revision,workshop?:string){
  const setup=await prepare(snapshotFor(book,snapshot),key,scope,channel,choices,revision);
  if(workshop){
    const {path,session}=await openSession(book,workshop);
    if(session.工坊?.步骤!==9)fail("请从第九步会话进入大纲树。");
    if(session.工坊.结论)setup.blocks.push(scopedBlock(book)(setup.blocks.length+1,"设定工坊已确认的展开要点",[path],session.工坊.结论));
  }
  const notice=setup.model.channel==="codex"?(await writingAccount(setup.home)).notice:"";
  return {id:sessions.add(setup),blocks:setup.blocks,...setup.model,notice};
});
function session(book:string,id:string){const v=sessions.get(id);if(v.s.book!==book)fail("这不是本作品的提案。");return v;}
export function generateExpansion(book:string,id:string,job:string,signal?:AbortSignal) {
  return exclusive(job,async signal=>{
    const p=session(book,id);if(p.sent)fail("这份预览已发送，请重新预览。");
    if(p.model.channel==="codex" && p.home!==(await readSettings()).Codex专用目录)fail("写作专用目录已变化，请重新预览。");
    p.sent=true;
    const {text,model}=await loggedCall({book,purpose:p.purpose,...p.model,blocks:p.blocks},signal);
    try{
      const {proposals,note,clues}=parseTable(text,p.parent.kind,volumeRules(p.parent.body).limit,new Set(p.s.ledger.map(r=>r.ID)),p.priorClues,p.reserved);
      if(p.reviseNumbers && (proposals.length!==p.reviseNumbers.length||proposals.some(r=>!p.reviseNumbers!.includes(r.n))))fail("再改的编号不符。");
      if(p.parent.kind==="卷" && (proposals.some(r=>!p.allowed.includes(r.n))||(!p.reviseNumbers && proposals.length!==p.scope.count)))fail("返回的章数或章号与规划范围不符。");
      const owner=p.original?session(book,p.original):p;
      owner.reserved=[...new Set([...owner.reserved,...clues.map(c=>c.临时编号)])];
      p.generated=proposals;return {proposals,note,clues,raw:text,model,warning:""};
    }catch(e){return {proposals:[],note:"",raw:text,model,warning:e instanceof StoreError?e.message:"未能读出提案，请查看原文。"};}
  },signal);
}
const confirmations=cache<{book:string;draft:Draft}>("写入确认");
export function reviewExpansion(book:string,id:string,rows:Proposal[],state:State,acceptedClues:unknown=[]){
  const p=session(book,id),{s,parent}=p,d=new Draft(s);
  const clues=parseNewClues(acceptedClues);
  if(clues.length&&parent.kind!=="卷")fail("只有章纲提案可以写入新伏笔。");
  if(!p.generated||!Array.isArray(rows)||(!rows.length&&!clues.length)||new Set(rows.map(r=>r.n)).size!==rows.length||!["草案","已确认"].includes(state))fail("请勾选要接受的提案，并选择写入状态。");
  const plans=[];
  for(const row of rows){
    if(parent.kind==="卷"){
      if(!row.plan||!p.allowed.includes(row.n))fail("只能写入本次范围内的未动笔章。");
      const existing=parent.children.find(r=>r.n===row.n);
      if(existing){editable(existing);if(existing.started)fail("已动笔章只作参照。");}
      const plan=validPlan(row.plan!,row.n,volumeRules(parent.body).limit);
      plans.push(plan);
    }else{
      if(!row.upper||row.upper.编号!==row.n)fail("请核对部卷编号。");
      saveUpper(d,parent,row.upper as UpperPlan,state,true);
    }
  }
  if(parent.kind==="全书")assignParts(d,rows.map(r=>r.upper!));
  if(parent.kind==="卷")checkClueBasis([...rows.map(r=>r.basis??""),...clues.map(c=>c.依据)],new Set(s.ledger.map(r=>r.ID)));
  const {resolved,additions}=resolveNewClues(plans,clues,s.ledger,p.reserved,p.versioned);
  for(const plan of resolved)putChapter(d,parent.n,plan,state);
  const ledger=resolved.length?applyPlans(d,resolved):[],mapping=front(d.get(wholeFile)??"").meta.卷所属部??{};
  for(const {row} of additions)d.set(ledgerFile,insertEntry(d.get(ledgerFile)??"[]\n",[],row));
  return {token:confirmations.add({book,draft:d}),ledger,additions,mapping,files:[...d.changes.keys()],count:rows.length};
}
export async function commitExpansion(book:string,token:string){
  const entry=confirmations.get(token);if(entry.book!==book)fail("这不是本作品的确认单。");
  await entry.draft.save();confirmations.remove(token);
}
