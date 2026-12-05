import type { Annotation } from "./annotations.ts";

export interface FeedbackRound {
  number:number; answers:string[]; extra:string; annotations:Annotation[]; applied:string[];
}

function quotedLines(lines:string[],start:number) {
  let end=start;
  const value:string[]=[];
  while (lines[end]?.startsWith("  > ") || lines[end]==="  >") value.push(lines[end++].slice(4));
  return {value:value.join("\n"),end};
}
function emptyRound(number:number,questions:string[]):FeedbackRound {
  return {number,answers:questions.map(()=>""),extra:"",annotations:[],applied:[]};
}

export function parseFeedback(source:string) {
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
      } else if(lines[n].startsWith("- 已应用 ")) round.applied.push(lines[n].slice(2));
    }
    return round;
  });
  const last=rounds.at(-1);
  const open=last && !last.applied.length;
  const current=open ? last : emptyRound((last?.number??0)+1,questions);
  return {original,questions,rounds,current,openStart:open?headings.at(-1)!.index:undefined};
}

export function hasOpinions(r:FeedbackRound) {
  return r.answers.some(a=>a.trim()) || !!r.extra.trim() || r.annotations.length>0;
}
const quote=(s:string)=>s.replace(/\r\n/g,"\n").split("\n").map(line=>"  > "+line).join("\n");

export function formatRound(r:FeedbackRound) {
  const parts=["### 第 "+r.number+" 轮意见"];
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
export function currentFeedback(source:string) {
  const {questions,current,rounds}=parseFeedback(source);
  if(!hasOpinions(current))return "";
  const parts=["第 "+current.number+" 轮意见",...questions.map((q,i)=>q+"\n回答："+(current.answers[i]||"（未回答）"))];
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

