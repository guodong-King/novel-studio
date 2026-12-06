import { manuscript } from "../manuscript.ts";
import { sceneParts } from "../desk/format.ts";
import { bookRoot } from "../store/library.ts";
import { fileModifiedAt,readText } from "../store/index.ts";
import { StoreError } from "../store/paths.mjs";

export const chapterFields=["情节推进","人物变化","章末钩子"] as const;
export const chapterTemplate="_shared/提示词模板/章摘要.md";
// M11 补写与以后按章审校后的摘要共用同一份定稿材料和逐场版本。
export async function chapterMaterials(book:string,chapter:number){
  const root=bookRoot(book)+"/",volumes=await manuscript(book);
  for(const v of volumes){
    const ch=v.chapters.find(c=>c.number===chapter);if(!ch)continue;
    if(!ch.scenes.length || ch.declared?.some(id=>!ch.scenes.some(s=>s.number===id)))
      throw new StoreError("本章还有场景缺稿，暂不能起草摘要。");
    const guards:Record<string,string>={},versions:Record<string,string>={},texts:string[]=[];
    const folder=ch.scenes[0].file.slice(0,ch.scenes[0].file.lastIndexOf("/"));
    const index=root+folder+"/_章节.yaml";
    guards[index]=await readText(index);
    for(const s of ch.scenes){
      const file=root+s.file,source=await readText(file),parsed=sceneParts(source);
      if(parsed.doc.get("状态")!=="已通过"||!parsed.body)throw new StoreError("请先通过场景 "+s.number+" 的正文。");
      guards[file]=source;versions[s.number]=new Date(await fileModifiedAt(file)).toISOString();
      texts.push("场景 "+s.number+" "+s.title+"\n"+parsed.body);
    }
    return {chapter,title:ch.title,guards,versions,text:texts.join("\n\n")};
  }
  throw new StoreError("没有找到要生成摘要的章。");
}
export function chapterSummary(material:Awaited<ReturnType<typeof chapterMaterials>>,draft:Record<string,string>){
  for(const k of chapterFields)if(!draft[k]?.trim())throw new StoreError("请填写章摘要的「"+k+"」。");
  return {章:material.chapter,章名:material.title,...Object.fromEntries(chapterFields.map(k=>[k,draft[k].trim()])),依据版本:material.versions};
}
