import { StoreError } from "../store/paths.mjs";

export const hintPurpose = "写作暗示起草";
export const mysteryPath = "设定/谜团揭示.yaml";
export type HintProposal = {level:string; hint:string; basis:string; suggestion:string};
export type HintEdit = Pick<HintProposal, "level"|"hint">;

const headings = ["可以暗示","不能说","依据","建议新增设定"];
function sections(text:string, names:string[], level:string) {
  const lines=text.replaceAll("\r\n","\n").trim().split("\n");
  const fields:string[]=[];
  for (const line of lines) {
    const m=/^[ \t]*(可以暗示|不能说|依据|建议新增设定)[：:](.*)$/.exec(line);
    if (m && m[1]===names[fields.length]) fields.push(m[2].trim());
    else if (m || !fields.length || /^(?:<<<|>>>)/.test(line)) {
      throw new StoreError(level+" 的提案格式不完整，请按顺序填写："+names.join("、")+"。");
    } else fields[fields.length-1]+="\n"+line;
  }
  const required=names.filter(n=>n!=="建议新增设定");
  const missing=required.find((_,i)=>!fields[i]?.replace(/^[ \t-]+$/gm,"").trim());
  if (missing) throw new StoreError(level+" 缺少“"+missing+"”的内容。");
  return fields.map(f=>f.trim());
}

export function validateHint(level:string, text:string) {
  sections(text,headings.slice(0,2),level);
  return text.trim().replaceAll("\r\n","\n");
}

export function parseHints(raw:string, levels:string[]):HintProposal[] {
  const [outside,...chunks]=raw.replaceAll("\r\n","\n").trim().split(/^<<<写作暗示[ \t]+/m);
  if (outside || !chunks.length) throw new StoreError("没有读到完整的写作暗示提案，请重新生成。");
  const proposals=new Map<string,HintProposal>();
  for (const chunk of chunks) {
    const m=/^(L(?:[1-9]\d*|∞))[ \t]*\n([\s\S]+?)\n>>>$/.exec(chunk.trimEnd());
    if (!m) throw new StoreError("有提案缺少层级或结尾的 >>>，请重新生成。");
    const [,level,body]=m;
    if (!levels.includes(level) || proposals.has(level)) throw new StoreError(level+" 未被勾选或重复出现，请重新生成。");
    const [allowed,forbidden,basis,suggestion=""]=sections(body,headings,level);
    const hint="可以暗示：\n"+allowed+"\n不能说：\n"+forbidden;
    proposals.set(level,{level,hint,basis,suggestion});
  }
  return levels.map(level=>{
    const p=proposals.get(level);
    if (!p) throw new StoreError("缺少 "+level+" 的提案，请重新生成。");
    return p;
  });
}
