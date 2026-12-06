import { sceneParts } from "../desk/format.ts";
import { planningOutline, type Snapshot } from "../outline/tree.ts";
import { fileModifiedAt, readText } from "../store/index.ts";
import { StoreError } from "../store/paths.mjs";
import { chapterFields } from "./catalog.ts";

export { chapterFields };
export const chapterTemplate="_shared/提示词模板/章摘要.md";
export async function chapterMaterials(book:string,chapter:number,snapshot?:Snapshot){
  const s=snapshot??await planningOutline(book);
  const ch=s.all.find(n=>n.kind==="章"&&n.n===chapter);
  if(!ch?.children.length||ch.children.some(n=>!n.present))throw new StoreError("本章还有场景缺稿，暂不能起草摘要。");
  const index=s.root+"/"+ch.file,guards:Record<string,string>={[index]:s.sources.get(ch.file)!};
  const texts:string[]=[],versions:Record<string,string>={};
  for(const n of ch.children){
    const file=s.root+"/"+n.file,source=await readText(file),{doc,body}=sceneParts(source);
    if(doc.get("状态")!=="已通过"||!body)throw new StoreError("请先通过场景 "+n.sceneId+" 的正文。");
    guards[file]=source;versions[n.sceneId!]=new Date(await fileModifiedAt(file)).toISOString();
    texts.push("场景 "+n.sceneId+" "+doc.get("标题")+"\n"+body);
  }
  return {chapter,title:ch.plan!.章名,guards,versions,text:texts.join("\n\n")};
}
export function chapterSummary(material:Awaited<ReturnType<typeof chapterMaterials>>,draft:Record<string,string>){
  for(const k of chapterFields)if(!draft[k]?.trim())throw new StoreError("请填写章摘要的「"+k+"」。");
  return {章:material.chapter,章名:material.title,...Object.fromEntries(chapterFields.map(k=>[k,draft[k].trim()])),依据版本:material.versions};
}
