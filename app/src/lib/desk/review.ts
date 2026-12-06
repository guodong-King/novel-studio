import type { AnnotationChange } from "./annotations.ts";
import { isScalar } from "yaml";
import { findScene, edit } from "./index.ts";
import { approvalEnd, formatRound, parseFeedback, hasOpinions, writeCurrentRound, type FeedbackRound } from "./feedback.ts";
import { applyReplacements, locate, resultMarkdown, type Replacement, type ResultRow } from "./proposals.ts";
import { reviewSections, splitFrontMatter } from "../word-count.ts";
import { sceneParts } from "./format.ts";
import { writeText } from "../store/index.ts";
import { StoreError } from "../store/paths.mjs";

export interface ReviewBase {body:string;feedback:string;result:string;status:string;source?:string}
export function reviewBase(s:ReturnType<typeof sceneParts>):ReviewBase {
  return {body:s.body,feedback:s.notes["反馈问题"]??"",result:s.notes["反馈结果"]??"",status:String(s.doc.get("状态"))};
}
export function requireReview(status:string,reopen=false) {
  if(status!=="待审" && !(status==="已通过" && reopen))throw new StoreError("只有待审场景可以审改。已通过的场景请先点“继续修改”。");
}
function checkBase(actual:ReviewBase,expected:ReviewBase){
  if(!expected || actual.body!==expected.body || actual.feedback!==expected.feedback || actual.result!==expected.result || actual.status!==expected.status)
    throw new StoreError("场景已发生变化，请刷新后重新核对，未写入。");
}
function region(source:string,section:"正文"|"反馈问题"|"反馈结果",value:string) {
  const {header,rest}=splitFrontMatter(source),marks=reviewSections(rest,true);
  let start=0,end=marks[0]?.index??rest.length;
  if(section!=="正文"){
    const i=marks.findIndex(m=>m[1]===section);
    if(i<0)throw new StoreError("场景缺少“"+section+"”小节，未写入。");
    start=marks[i].index!+marks[i][0].length; end=marks[i+1]?.index??rest.length;
  }
  const old=rest.slice(start,end),nl=source.includes("\r\n")?"\r\n":"\n";
  const content=old.trim() ? old.slice(0,old.length-old.trimStart().length)+value+old.slice(old.trimEnd().length)
    : (section==="正文"?"":(rest[start-1]==="\r"?"\n":nl)+nl)+value+nl+nl;
  return header+rest.slice(0,start)+content+rest.slice(end);
}
function statusIn(source:string,value:string) {
  const node=sceneParts(source).doc.get("状态",true);
  if(!isScalar(node)||!node.range)throw new StoreError("场景状态格式不正确。");
  const offset=source.indexOf("\n")+1;
  return source.slice(0,offset+node.range[0])+value+source.slice(offset+node.range[1]);
}
// 文档库中手动改正文也不能沿用旧的“已通过”。损坏的旧文件仍可由作者修复。
export function manualSceneEdit(before:string,after:string) {
  let old;
  try { old=sceneParts(before); } catch { return {content:after,notice:""}; }
  const next=sceneParts(after);
  const previous=reviewBase(old),updated=reviewBase(next);
  const demote=previous.status==="已通过" && old.body.replace(/\r\n/g,"\n")!==next.body.replace(/\r\n/g,"\n");
  if(updated.status==="已通过" && previous.status!=="已通过" && previous.status!=="待审")
    throw new StoreError("只有待审场景可以标记通过。");
  let content=demote?statusIn(after,"待审"):after;
  if(previous.status==="待审" && updated.status==="已通过"){
    content=closeOnApproval(content,updated.feedback,previous);
  } else if((demote || updated.status!=="已通过") && !updated.result && parseFeedback(updated.feedback,previous).legacyClosed){
    // 手动改稿可能同时消除旧文件唯一的通过凭据；先把已知边界留在文件里。
    content=appendNote(content,updated.feedback,approvalEnd);
  }
  return {content,notice:demote?"正文已修改，状态已回到待审。":""};
}
function appendNote(src:string,previous:string,addition:string) {
  const nl=src.includes("\r\n")?"\r\n":"\n";
  return region(src,"反馈问题",(previous?previous+nl+nl:"")+addition.replace(/\r?\n/g,nl));
}

function closeOnApproval(source:string,feedback:string,previous:ReviewBase) {
  return parseFeedback(feedback,previous).openStart===undefined ? source : appendNote(source,feedback,approvalEnd);
}

function feedbackForEdit(base:ReviewBase,nl:string) {
  const {current,openStart,legacyClosed}=parseFeedback(base.feedback,base);
  const text=legacyClosed ? base.feedback+nl+nl+approvalEnd : base.feedback;
  return {text,current,openStart};
}

function updateOpenRound(book:string,id:string,expected:ReviewBase,reopen:boolean,update:(round:FeedbackRound,body:string)=>void) {
  return edit(async()=>{
    const scene=await findScene(book,id),base=reviewBase(scene);
    requireReview(base.status,reopen);
    checkBase(base,expected);
    const nl=scene.source.includes("\r\n")?"\r\n":"\n";
    const {text,current,openStart}=feedbackForEdit(base,nl);
    update(current,base.body.replace(/\r\n/g,"\n"));
    if(!hasOpinions(current) && openStart===undefined)throw new StoreError("请填写回答、追加意见或批注。");
    const feedback=writeCurrentRound(text,current,openStart,nl);
    const source=region(scene.source,"反馈问题",feedback);
    await writeText(scene.file,source,{content:expected.source ?? scene.source});
    return {round:current.number,feedback:feedback.trim(),source};
  });
}

export function saveAnswers(book:string,id:string,answers:string[],extra:string,expected:ReviewBase,reopen=false) {
  return updateOpenRound(book,id,expected,reopen,round=>{
    if(answers.length!==round.answers.length)throw new StoreError("问题已变化，请刷新后再保存。");
    round.answers=answers;
    round.extra=extra;
  });
}

// 影响分析一次可提到同场多处，合入一个开放轮，保留作者原有回答和批注。
export function appendSettingAnnotation(source:string,excerpt:string,opinion:string,position?:number){
  const base=reviewBase(sceneParts(source));requireReview(base.status,true);
  const at=position===undefined?locate(base.body,excerpt):base.body.replace(/\r\n/g,"\n").startsWith(excerpt,position)?position:-1;
  if(!excerpt.trim() || at<0)throw new StoreError("引文在所选场景里找不到或不唯一，请补全原文。");
  const nl=source.includes("\r\n")?"\r\n":"\n";
  const {text,current,openStart}=feedbackForEdit(base,nl);
  current.annotations.push({id:Math.max(0,...current.annotations.map(a=>a.id))+1,text:excerpt,opinion,start:at});
  return region(source,"反馈问题",writeCurrentRound(text,current,openStart,nl));
}
export function chapterAnnotation(source:string,excerpt:string,opinion:string){
  const base=reviewBase(sceneParts(source));
  requireReview(base.status,true);
  const at=locate(base.body,excerpt);
  if(at<0)throw new StoreError("引用的原文找不到或不唯一，请到场景中手动批注。");
  const nl=source.includes("\r\n")?"\r\n":"\n";
  const {text,current,openStart}=feedbackForEdit(base,nl);
  const number=current.number+(openStart===undefined?0:1);
  const round=formatRound({number,answers:[],extra:"",applied:[],startedAfterApproval:base.status==="已通过",
    annotations:[{id:1,start:at,text:excerpt,opinion}]});
  return {source:appendNote(source,text,round),number};
}
export function saveAnnotation(book:string,id:string,change:AnnotationChange,expected:ReviewBase,reopen=false) {
  return updateOpenRound(book,id,expected,reopen,(round,body)=>{
    if(change.kind!=="delete" && !change.opinion.trim())throw new StoreError("请填写批注意见。");
    if(change.kind==="add"){
      const text=change.text.replace(/\r\n/g,"\n");
      if(!text.trim() || !Number.isSafeInteger(change.start) || change.start<0 || !body.startsWith(text,change.start))
        throw new StoreError("选中的原文已变化，请重新选择。");
      round.annotations.push({id:Math.max(0,...round.annotations.map(a=>a.id))+1,start:change.start,text,opinion:change.opinion});
    } else {
      const index=round.annotations.findIndex(a=>a.id===change.id);
      if(index<0)throw new StoreError("本轮没有这条批注，请刷新后再试。");
      if(change.kind==="delete")round.annotations.splice(index,1);
      else round.annotations[index].opinion=change.opinion;
    }
  });
}
type ReviewOptions = {reopen?:boolean; rework?:{item:Replacement; opinion:string}[]};
export function applyChanges(book:string,id:string,expected:ReviewBase,items:Replacement[],{reopen=false,rework=[]}:ReviewOptions={}) {
  return edit(async()=>{
    const scene=await findScene(book,id),base=reviewBase(scene);
    requireReview(base.status,reopen);checkBase(base,expected);
    if(!items.length && !rework.length)throw new StoreError("没有需要应用的决定，请选择“接受”或“再改”。");
    if(rework.some(r=>!r.opinion.trim()))throw new StoreError("请为每一处“再改”填写意见。");
    let body:string;
    try { body=applyReplacements(base.body,items); } catch(e){throw new StoreError((e as Error).message);}
    const changed=body!==base.body;
    if(!changed && !rework.length)throw new StoreError("所选提案没有改变正文，未写入。");
    const excerpt=(s:string)=>{const line=Array.from(s.replace(/\s+/g," ").trim());return line.length>48?line.slice(0,48).join("")+"…":line.join("");};
    const summary=items.map(p=>"“"+excerpt(p.original)+"” → "+(p.revised?"“"+excerpt(p.revised)+"”":"删除")+"（"+p.reason.replace(/\s+/g," ").trim()+"）").join("；");
    let record=changed ? "- 已应用 "+items.length+" 处修改："+summary : "- 已应用 0 处修改";
    const {text,current,openStart}=feedbackForEdit(base,scene.source.includes("\r\n")?"\r\n":"\n");
    if(openStart===undefined) record=formatRound(current)+"\n\n"+record;
    const nextRound=current.number+1;
    if(rework.length){
      // 正文读取时会去掉首尾空白。以读回后的正文定位，不能沿用修改前的偏移。
      const manuscript=body.trim();
      const annotations=rework.map(({item,opinion},i)=>{
        const at=locate(manuscript,item.original);
        return {id:i+1,start:at<0?null:at,text:item.original,opinion,rejectedProposal:item.revised};
      });
      record+="\n\n- 再改 "+annotations.length+" 处，转入第 "+nextRound+" 轮批注\n\n"+
        formatRound({number:nextRound,answers:[],extra:"",annotations,applied:[]});
    }
    let src=appendNote(scene.source,text,record);
    if(changed){
      src=region(src,"正文",body);
      if(base.status==="已通过")src=statusIn(src,"待审");
    }
    await writeText(scene.file,src,{content:scene.source});
    const message=changed ? (base.status==="已通过"?"正文已修改，状态已回到待审。":"已应用 "+items.length+" 处修改。") : "正文未改。";
    return message+(rework.length ? rework.length+" 处再改已转入第 "+nextRound+" 轮批注。" : "");
  });
}
export function approveScene(book:string,id:string,rows:ResultRow[],expected:ReviewBase,replace:boolean) {
  return edit(async()=>{
    const scene=await findScene(book,id),base=reviewBase(scene);
    if(base.status!=="待审")throw new StoreError("只有待审场景可以标记通过。");
    checkBase(base,expected);
    if(base.result && !replace)throw new StoreError("请先对比并确认替换已有反馈结果。");
    let table:string;
    try{table=resultMarkdown(rows);}catch(e){throw new StoreError((e as Error).message);}
    const nl=scene.source.includes("\r\n")?"\r\n":"\n";
    const closed=closeOnApproval(scene.source,base.feedback,base);
    await writeText(scene.file,statusIn(region(closed,"反馈结果",table.replace(/\n/g,nl)),"已通过"),{content:scene.source});
  });
}

