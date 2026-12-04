import { isScalar } from "yaml";
import { findScene, edit } from "./index.ts";
import { parseFeedback, formatRound } from "./feedback.ts";
import { applyReplacements, resultMarkdown, type SelectionNote, type Replacement, type ResultRow } from "./proposals.ts";
import { reviewSections, splitFrontMatter } from "../word-count.ts";
import { sceneParts } from "./format.ts";
import { writeText } from "../store/index.ts";
import { StoreError } from "../store/paths.mjs";

export interface ReviewBase {body:string;feedback:string;result:string;status:string}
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
  const previous=old.doc.get("状态");
  if(previous==="已通过" && old.body.replace(/\r\n/g,"\n")!==next.body.replace(/\r\n/g,"\n"))
    return {content:statusIn(after,"待审"),notice:"正文已修改，状态已回到待审。"};
  if(next.doc.get("状态")==="已通过" && previous!=="已通过" && previous!=="待审")
    throw new StoreError("只有待审场景可以标记通过。");
  return {content:after,notice:""};
}
function appendNote(src:string,previous:string,addition:string) {
  const nl=src.includes("\r\n")?"\r\n":"\n";
  return region(src,"反馈问题",(previous?previous+nl+nl:"")+addition.replace(/\r?\n/g,nl));
}

export function saveAnswers(book:string,id:string,answers:string[],extra:string,expected:ReviewBase,reopen=false) {
  return edit(async()=>{
    const scene=await findScene(book,id),base=reviewBase(scene);
    requireReview(base.status,reopen);checkBase(base,expected);
    const feedback=parseFeedback(base.feedback);
    if(answers.length!==feedback.questions.length || (!answers.some(a=>a.trim())&&!extra.trim()))throw new StoreError("请填写本轮回答或追加意见。");
    const number=(feedback.rounds.at(-1)?.number??0)+1;
    await writeText(scene.file,appendNote(scene.source,base.feedback,formatRound(number,answers,extra)),{content:scene.source});
    return number;
  });
}
export function applyChanges(book:string,id:string,expected:ReviewBase,items:Replacement[],selection?:SelectionNote,reopen=false) {
  return edit(async()=>{
    const scene=await findScene(book,id),base=reviewBase(scene);
    requireReview(base.status,reopen);checkBase(base,expected);
    if(!items.length)throw new StoreError("请先接受至少一处修改。");
    let body:string;
    try { body=applyReplacements(base.body,items,selection); } catch(e){throw new StoreError((e as Error).message);}
    if(body===base.body)throw new StoreError("所选提案没有改变正文，未写入。");
    const excerpt=(s:string)=>{const line=Array.from(s.replace(/\s+/g," ").trim());return line.length>48?line.slice(0,48).join("")+"…":line.join("");};
    const summary=items.map(p=>"“"+excerpt(p.original)+"” → "+(p.revised?"“"+excerpt(p.revised)+"”":"删除")+"（"+p.reason.replace(/\s+/g," ").trim()+"）").join("；");
    let record="- 已应用 "+items.length+" 处修改："+summary;
    const rounds=parseFeedback(base.feedback).rounds;
    if(selection || !rounds.length) record=formatRound((rounds.at(-1)?.number??0)+1,[],selection?"选段修改："+selection.instruction:"")+"\n\n"+record;
    let src=appendNote(scene.source,base.feedback,record);
    src=region(src,"正文",body);
    if(base.status==="已通过")src=statusIn(src,"待审");
    await writeText(scene.file,src,{content:scene.source});
    return base.status==="已通过"?"正文已修改，状态已回到待审。":"已应用 "+items.length+" 处修改。";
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
    await writeText(scene.file,statusIn(region(scene.source,"反馈结果",table.replace(/\n/g,nl)),"已通过"),{content:scene.source});
  });
}

