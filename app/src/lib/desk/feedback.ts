/** 原始问题保留在段首。作者的多行输入用缩进引用，避免其内容与轮次标题混淆。 */
export interface FeedbackRound { number:number; answers:string[]; extra:string; applied:string[] }
export function parseFeedback(source:string) {
  const text=source.replace(/\r\n/g,"\n");
  const rounds:FeedbackRound[]=[];
  const headings=[...text.matchAll(/^### 第 (\d+) 轮意见[ \t]*$/gm)];
  const original=text.slice(0,headings[0]?.index).trim();
  const markers=[...original.matchAll(/^(?:\*\*)?\d+[.、)）]/gm)];
  const questions=markers.length ? markers.map((m,i)=>original.slice(m.index,markers[i+1]?.index).trim()) :
    original.split(/\n(?=[-*] )|\n\s*\n/).map(q=>q.trim()).filter(Boolean);
  for(const [i,h] of headings.entries()) {
    const part=text.slice(h.index!+h[0].length,headings[i+1]?.index);
    const round:FeedbackRound={number:Number(h[1]),answers:questions.map(()=>""),extra:"",applied:[]};
    const lines=part.split("\n");
    for(let n=0;n<lines.length;n++) {
      const answer=/^- 问题 (\d+) 回答：$/.exec(lines[n]);
      if(answer || lines[n]==="- 追加意见：") {
        const value:string[]=[];
        while(lines[n+1]?.startsWith("  > ")) value.push(lines[++n].slice(4));
        if(answer) round.answers[Number(answer[1])-1]=value.join("\n"); else round.extra=value.join("\n");
      } else if(lines[n].startsWith("- 已应用 ")) round.applied.push(lines[n].slice(2));
    }
    rounds.push(round);
  }
  return {original,questions,rounds};
}
export function formatRound(number:number,answers:string[],extra:string) {
  const parts=["### 第 "+number+" 轮意见"];
  const quote=(s:string)=>s.replace(/\r\n/g,"\n").split("\n").map(line=>"  > "+line).join("\n");
  answers.forEach((a,i)=>{if(a.trim())parts.push("- 问题 "+(i+1)+" 回答：\n"+quote(a));});
  if(extra.trim()) parts.push("- 追加意见：\n"+quote(extra));
  return parts.join("\n\n");
}
export function currentFeedback(source:string) {
  const {questions,rounds}=parseFeedback(source);
  const r=rounds.at(-1);
  if(!r)return "";
  return ["第 "+r.number+" 轮意见",...questions.map((q,i)=>q+"\n回答："+(r.answers[i]||"（未回答）")),
    ...(r.extra?["追加意见："+r.extra]:[]),...r.applied].join("\n\n");
}

