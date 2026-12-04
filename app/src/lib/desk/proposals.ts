export interface Replacement { original:string; revised:string; reason:string }
export interface SelectionNote { start:number; text:string; instruction:string }
export type ResultRow = [string,string,string,string];
export const resultHeader=["#","问题","结论","沉淀为规则"];

export function parseReplacements(raw:string) {
  const output=raw.replace(/\r\n/g,"\n");
  const note=/^## 没有改的意见[ \t]*$/m.exec(output);
  const text=output.slice(0,note?.index).trim();
  const untouched=note ? output.slice(note.index+note[0].length).trim() : "";
  const items:Replacement[]=[];
  const pattern=/^<<<原文[ \t]*\n([\s\S]*?)\n===新文[ \t]*\n([\s\S]*?)^>>>[ \t]*\n说明[：:][ \t]*([\s\S]*?)(?=^<<<原文[ \t]*$|(?![\s\S]))/gm;
  let end=0,invalid=false;
  for(const m of text.matchAll(pattern)){
    if(text.slice(end,m.index).trim() || /^(?:<<<原文|===新文|>>>)[ \t]*$/m.test(m[1]+"\n"+m[2]+"\n"+m[3]) || !m[1].trim() || !m[3].trim()) invalid=true;
    items.push({original:m[1],revised:m[2].replace(/\n$/,""),reason:m[3].trim()});
    end=m.index!+m[0].length;
  }
  invalid ||= !!text.slice(end).trim() || (!items.length && !note);
  return {items:invalid?[]:items,untouched,warning:invalid?"替换块格式不完整，未生成可应用的修改。":""};
}
export function locate(body:string,original:string,selection?:SelectionNote) {
  const text=body.replace(/\r\n/g,"\n"), needle=original.replace(/\r\n/g,"\n");
  const start=text.indexOf(needle);
  if(!needle || start<0 || text.indexOf(needle,start+1)!==-1) return -1;
  if(selection && (text.slice(selection.start,selection.start+selection.text.length)!==selection.text ||
    start<selection.start || start+needle.length>selection.start+selection.text.length))return -1;
  return start;
}
export function applyReplacements(body:string,items:Replacement[],selection?:SelectionNote) {
  const normalized=body.replace(/\r\n/g,"\n");
  // DOM 和模型使用 LF 偏移；将位置映回原文件，不改动未选中段落的换行。
  function offset(index:number) {
    let pos=0;
    for(let i=0;i<index;i++,pos++) if(body.startsWith("\r\n",pos))pos++;
    return pos;
  }
  const spans=items.map(item=>{
    const at=locate(normalized,item.original,selection);
    if(at<0)throw new Error("原文对不上，无法自动替换。");
    return {at,end:at+item.original.replace(/\r\n/g,"\n").length,item};
  }).sort((a,b)=>a.at-b.at);
  let out="",cursor=0,last=0;
  for(const span of spans){
    if(span.at<last)throw new Error("已接受的修改范围重叠，请只保留其中一条。");
    const start=offset(span.at);
    out+=body.slice(cursor,start)+span.item.revised.replace(/\r?\n/g,body.includes("\r\n")?"\r\n":"\n");
    cursor=offset(span.end);last=span.end;
  }
  return out+body.slice(cursor);
}

function cells(line:string) {
  const s=line.trim();
  if(!s.startsWith("|")||!s.endsWith("|"))return [];
  const out:string[]=[];let cell="";
  for(let i=1;i<s.length-1;i++){
    if(s[i]==="\\" && (s[i+1]==="|"||s[i+1]==="\\"))cell+=s[++i];
    else if(s[i]==="|"){out.push(cell.trim());cell="";}else cell+=s[i];
  }
  return [...out,cell.trim()];
}
export function parseResult(raw:string):ResultRow[] {
  const lines=raw.trim().split(/\r?\n/);
  if(lines.length<3 || cells(lines[0]).join("|")!==resultHeader.join("|"))return [];
  const rule=cells(lines[1]);if(rule.length!==4||!rule.every(c=>/^:?-{3,}:?$/.test(c)))return [];
  const rows=lines.slice(2).map(cells);
  return rows.every(row=>row.length===4)?rows as ResultRow[]:[];
}
export function resultMarkdown(rows:ResultRow[]) {
  if(!rows.length || !rows.every(r=>Array.isArray(r)&&r.length===4&&r.every(c=>typeof c==="string")&&r[1].trim()&&r[2].trim()))
    throw new Error("请至少填写一行，每行都需要问题和结论。");
  const line=(r:string[])=>"| "+r.map(c=>c.replace(/\\/g,"\\\\").replace(/\|/g,"\\|").replace(/\r?\n/g,"<br>")).join(" | ")+" |";
  return [line(resultHeader),"|---|---|---|---|",...rows.map(line)].join("\n");
}

