import { CST, isMap, isScalar, Scalar, stringify } from "yaml";
import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { headings, splitFrontMatter } from "../word-count.ts";
import { readSections } from "./sections.ts";
export { splitCandidate } from "./sections.ts";
export function sceneParts(source: string, keepSourceTokens = false) {
  const { header, rest } = splitFrontMatter(source);
  if (!header) throw new StoreError("场景缺少开头的场景资料。");
  const doc = checkedYaml(header.replace(/^\uFEFF?---[^\n]*\n/, "").replace(/^(?:---|\.\.\.)[ \t]*\r?$(?:\n)?$/m, ""),keepSourceTokens);
  if (!isMap(doc.contents)) throw new StoreError("场景资料的格式不正确。");
  return { doc, rest, ...readSections(rest, true) };
}

// 只拼接被编辑的 YAML 值，不重新序列化文件头。其它字段、正文及审读小节均沿用原始字符串。
export function editBeatSource(source:string, beat:string, confirm:boolean, reopen:boolean) {
  const {doc}=sceneParts(source);
  if(doc.get("大纲状态")==="已锁定")throw new StoreError("本场节拍已锁定，请先在大纲页手动解锁。");
  const status=doc.get("状态");
  if (status==="已通过" && !reopen) throw new StoreError("已通过的场景只读，请先点“继续修改”。");
  if (!beat.trim()) throw new StoreError("节拍不能为空。");
  const fields:Record<string,string>={节拍:beat.replace(/\r\n/g,"\n").trimEnd()+"\n"};
  if(status!=="待审" && status!=="已通过")fields.状态=confirm?"节拍已确认":"节拍草案";
  if(fields.状态 && doc.has("大纲状态"))fields.大纲状态=confirm?"已确认":"草案";
  return editSceneFields(source,fields);
}
export function editSceneFields(source:string,fields:Record<string,string>){
  const map=sceneParts(source,true).doc.contents;
  if (!isMap(map) || !map.srcToken) throw new StoreError("无法定位场景资料。");
  const offset=source.indexOf("\n")+1;
  const nl=source[offset-2]==="\r" ? "\r\n" : "\n";
  const {srcToken:root,items,flow}=map;
  const edits:{at:number;length:number;text:string}[]=[];
  function field(name:string, value:string) {
    const pair=items.find(p=>isScalar(p.key) && p.key.value===name);
    if (isScalar(pair?.value) && pair.value.value===value) return;
    const token=pair?.srcToken?.value;
    if (CST.isScalar(token)) {
      const length=CST.stringify(token).length;
      token.indent=root.indent;
      CST.setScalarValue(token,value,{afterKey:true,inFlow:!!flow,
        type:name==="节拍" ? (flow ? Scalar.QUOTE_DOUBLE : Scalar.BLOCK_LITERAL) : undefined});
      edits.push({at:offset+token.offset,length,text:CST.stringify(token).replace(/\r?\n/g,nl)});
    } else if (!pair) {
      const fieldText=flow ? name+": "+JSON.stringify(value)+", " : name!=="节拍" ? name+": "+JSON.stringify(value)+nl+" ".repeat(root.indent) :
        name+": "+CST.stringify(CST.createScalarToken(value,{indent:root.indent+2,type:Scalar.BLOCK_LITERAL})).replace(/\n/g,nl)+" ".repeat(root.indent);
      edits.push({at:offset+root.offset+(flow?1:0),length:0,text:fieldText});
    } else {
      const colon=pair.srcToken?.sep?.find(t=>t.type==="map-value-ind");
      if (token || !colon) throw new StoreError("场景中的“"+name+"”应为文本。");
      edits.push({at:offset+colon.offset+1,length:0,text:" "+JSON.stringify(value)});
    }
  }
  for(const [name,value] of Object.entries(fields))field(name,value);
  for (const e of edits.sort((a,b)=>b.at-a.at)) source=source.slice(0,e.at)+e.text+source.slice(e.at+e.length);
  return source;
}
export function sceneContent(header: string, body = "", notes: Record<string, string> = {}) {
  return "---\n" + header.trimEnd() + "\n---\n\n" + (body ? body + "\n\n" : "") +
    headings.map(h => "## " + h + (notes[h] ? "\n\n" + notes[h] : "")).join("\n\n") + "\n";
}
export interface BeatDraft { chapter: number; title: string; hook: string; beats: string[]; required?:string[] }
export function positive(value: unknown) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new StoreError("请填写大于零的有效编号。");
  return n;
}
export function sceneNumber(id: string) {
  if (typeof id !== "string" || !/^[1-9]\d*-[1-9]\d*$/.test(id)) throw new StoreError("场景号应为“章-场”，例如 5-1。");
  return id.split("-").map(positive);
}
export function beatInfo(raw: string, chapter: number) {
  const fields = checkedYaml(raw).toJS();
  if (!fields || typeof fields.scene !== "string" || sceneNumber(fields.scene)[0] !== chapter)
    throw new StoreError("节拍里的场景号与所选章节不符。");
  if (typeof fields.标题 !== "string" || !fields.标题.trim() || /[\\/<>:"|?*\x00-\x1f]/.test(fields.标题))
    throw new StoreError("请为场景填写不含路径符号的标题。");
  return { id: fields.scene as string, title: fields.标题.trim() as string };
}
export function parseBeats(raw: string, expected: number): BeatDraft {
  const blocks = [...raw.matchAll(/^```ya?ml[ \t]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gim)].map(m => m[1].trimEnd());
  if (blocks.length < 2) throw new StoreError("未找到本章信息和场景节拍，请查看模型原文。");
  const chapter = checkedYaml(blocks[0]).toJS();
  if (Number(chapter?.章) !== expected || typeof chapter.章名 !== "string" || !chapter.章名.trim())
    throw new StoreError("模型返回的章号或章名不正确，请查看原文。");
  const beats = blocks.slice(1);
  beats.forEach(b => beatInfo(b, expected));
  return { chapter: expected, title: chapter.章名, hook: String(chapter.章末钩子 ?? ""), beats };
}
export function emptyScene(raw: string, chapter: number) {
  const info = beatInfo(raw, chapter);
  return sceneContent(stringify({ 场景: info.id, 标题: info.title, 状态: "节拍草案", 写作通道:"尚未定稿", 节拍: raw.trimEnd() + "\n" }));
}

