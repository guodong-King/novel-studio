import type { Annotation } from "./annotations.ts";

export interface FeedbackRound {
  number:number; answers:string[]; extra:string; annotations:Annotation[]; applied:string[];
  endedByApproval?:boolean; startedAfterApproval?:boolean;
}
type ApprovalContext = {status:string; result:string};
export const approvalEnd = "- 本轮结束：已标记通过";
const resumedStart = "- 本轮开始：通过后继续修改";

function quotedLines(lines:string[],start:number) {
  let end=start;
  const value:string[]=[];
  while (lines[end]?.startsWith("  > ") || lines[end]==="  >") value.push(lines[end++].slice(4));
  return {value:value.join("\n"),end};
}
function emptyRound(number:number,questions:string[]):FeedbackRound {
  return {number,answers:questions.map(()=>""),extra:"",annotations:[],applied:[]};
}

export function parseFeedback(source:string,scene?:ApprovalContext) {
  // 轮次边界取原文件的偏移：改写末轮时，之前的手稿和记录可逐字保留。
  const headings=[...source.matchAll(/^### 第 (\d+) 轮意见[ \t]*\r?$/gm)];
  const original=source.slice(0,headings[0]?.index).replace(/\r\n/g,"\n").trim();
  const markers=[...original.matchAll(/^(?:\*\*)?\d+[.、)）]/gm)];
  const questions=markers.length ? markers.map((m,i)=>original.slice(m.index,markers[i+1]?.index).trim()) :
    original.split(/\n(?=[-*] )|\n\s*\n/).map(q=>q.trim()).filter(Boolean);
  const rounds=headings.map((heading,index)=>{
    const round=emptyRound(Number(heading[1]),questions);
    const lines=source.slice(heading.index!+heading[0].length,headings[index+1]?.index).split(/\r?\n/);
    for(let n=0;n<lines.length;n++){
      const answer=/^- 问题 (\d+) 回答：$/.exec(lines[n]);
      const annotation=/^- 批注 (\d+)：$/.exec(lines[n]);
      if(answer || lines[n]==="- 追加意见："){
        const block=quotedLines(lines,n+1);
        if(answer) round.answers[Number(answer[1])-1]=block.value;
        else round.extra=block.value;
        n=block.end-1;
      } else if(annotation && lines[n+1]==="  原文："){
        const original=quotedLines(lines,n+2);
        if(lines[original.end]!=="  意见：")continue;
        const opinion=quotedLines(lines,original.end+1);
        const rejected=lines[opinion.end]==="  未采纳的提议：" ? quotedLines(lines,opinion.end+1) : undefined;
        const end=rejected?.end??opinion.end;
        const position=/^  位置：(\d+|未记录)$/.exec(lines[end]??"");
        const start=position && position[1]!=="未记录" ? Number(position[1]) : null;
        round.annotations.push({id:Number(annotation[1]),text:original.value,opinion:opinion.value,start,
          ...(rejected ? {rejectedProposal:rejected.value} : {})});
        n=position?end:end-1;
      } else if(lines[n]===approvalEnd) round.endedByApproval=true;
      else if(lines[n]===resumedStart) round.startedAfterApproval=true;
      else if(lines[n].startsWith("- 已应用 ")) round.applied.push(lines[n].slice(2));
    }
    return round;
  });
  const last=rounds.at(-1);
  // 状态与旧结果只用于尚无显式通过边界的文件，不能每次读取都据此关闭末轮。
  const hasApproval=scene?.status==="已通过" || !!scene?.result.trim();
  const missingBoundary=hasApproval && !rounds.some(r=>r.endedByApproval || r.startedAfterApproval);
  const legacyClosed=!!last && !last.applied.length && missingBoundary;
  if(legacyClosed) last.endedByApproval=true;
  const open=last && !last.applied.length && !last.endedByApproval;
  const current=open ? last : emptyRound((last?.number??0)+1,questions);
  // 通过时可能一轮意见也没有，或末轮早已应用。没有旧开放轮可补记时，标识新轮的来历。
  if(missingBoundary && !legacyClosed) current.startedAfterApproval=true;
  return {original,questions,rounds,current,legacyClosed,openStart:open?headings.at(-1)!.index:undefined};
}

export function hasOpinions(r:FeedbackRound) {
  return r.answers.some(a=>a.trim()) || !!r.extra.trim() || r.annotations.length>0;
}
const quote=(s:string)=>s.replace(/\r\n/g,"\n").split("\n").map(line=>"  > "+line).join("\n");

export function formatRound(r:FeedbackRound) {
  const parts=["### 第 "+r.number+" 轮意见"];
  if(r.startedAfterApproval)parts.push(resumedStart);
  r.answers.forEach((a,i)=>{if(a.trim())parts.push("- 问题 "+(i+1)+" 回答：\n"+quote(a));});
  if(r.extra.trim())parts.push("- 追加意见：\n"+quote(r.extra));
  for(const a of r.annotations){
    const position="\n  位置："+(a.start??"未记录");
    const rejected=a.rejectedProposal===undefined?"":"\n  未采纳的提议：\n"+quote(a.rejectedProposal);
    parts.push("- 批注 "+a.id+"：\n  原文：\n"+quote(a.text)+"\n  意见：\n"+quote(a.opinion)+rejected+position);
  }
  return parts.join("\n\n");
}

export function writeCurrentRound(source:string,r:FeedbackRound,openStart:number|undefined,nl:string) {
  const prefix=source.slice(0,openStart);
  if(!hasOpinions(r))return prefix.trimEnd();
  const separator=openStart===undefined && prefix ? nl+nl : "";
  return prefix+separator+formatRound(r).replace(/\n/g,nl);
}
export function currentFeedback(source:string,scene?:ApprovalContext) {
  const {questions,current,rounds}=parseFeedback(source,scene);
  if(!hasOpinions(current))return "";
  const parts=["第 "+current.number+" 轮意见"];
  questions.forEach((q,i)=>{
    const answer=current.answers[i];
    if(answer?.trim())parts.push(q+"\n回答："+answer);
  });
  if(current.extra)parts.push("追加意见："+current.extra);
  for(const a of current.annotations){
    let note="批注 "+a.id+"：\n原文：\n"+a.text+"\n意见：\n"+a.opinion;
    if(a.rejectedProposal!==undefined) note+="\n未采纳的提议（作者已否决这种改法，不要再给出相同或相近的修改）：\n"+(a.rejectedProposal||"（删除这段原文）");
    parts.push(note);
  }
  const applied=rounds.flatMap(r=>r.applied.map(line=>"第 "+r.number+" 轮："+line));
  if(applied.length)parts.push("此前已应用的修改（仅供参考）：\n"+applied.join("\n"));
  return parts.join("\n\n");
}

