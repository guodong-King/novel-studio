import { scopedBlock,inBookContext } from "../context/scope.ts";
import { allocate,resolveBudget,type Mode } from "../context/budget.ts";
import { payload } from "../context/payload.ts";
import { contextMode,type Settings } from "../model/settings.ts";
import { namesOf,type Entity,type Fact } from "../entities/facts.ts";
import { settingSections,indexableSetting } from "../entities/setting-sections.ts";
import { resident } from "../context/retrieval.ts";
import { checkedYaml } from "../store/library.ts";
import { compareScenes } from "../migrate-v3/facts.ts";
import { stringify } from "yaml";
import type { PostBase } from "./context.ts";

export const auditPackage=inBookContext(async function(book:string,base:PostBase,settings:Settings,window:number,override?:Mode){
  const mode=contextMode(settings,base.meta,override),budget=resolveBudget(settings.检索设置,window,payload(base.blocks),mode);
  if(budget.effective==="全量")return {budget,blocks:base.blocks.map(b=>({...b,reason:"全量按章审校资料"}))};
  const root=base.root+"/",versioned=Number(base.meta.记忆版本)===3;
  const entities:Entity[]=versioned?checkedYaml(base.sources[root+"记忆/实体.yaml"]).toJS():[];
  const chapter=base.req.chapter;
  const query=base.blocks.find(b=>b.name==="本章各场节拍与定稿正文")!.text+
    stringify(checkedYaml(base.sources[base.index]).toJS().章节.find((r:{章:number})=>Number(r.章)===chapter));
  const related=entities.filter(e=>namesOf(e).some(n=>query.includes(n)));
  const files=new Map(base.settingsFiles.filter(f=>indexableSetting(f.slice(root.length))).map(f=>[f.slice(root.length),base.sources[f]]));
  const sections=await settingSections(book,files,entities,query),block=scopedBlock(book);
  const blocks=base.blocks.flatMap(b=>{
    if(b.name==="本书设定稿"){
      return [...sections.filter(s=>resident(s,base.meta.常驻设定)||s.file==="设定/硬规则.md"||s.entities.some(e=>related.some(r=>r.名称===e)))
        .map(s=>({name:s.title,files:[root+s.file],text:s.text,reason:"本章实体、术语或常驻设定",group:"设定节选" as const,protected:resident(s,base.meta.常驻设定)||s.file==="设定/硬规则.md",trimRank:s.entities.some(e=>related.some(r=>r.名称===e))?undefined:2})),
        ...base.settingsFiles.filter(f=>f.endsWith("/谜团揭示.yaml")).map(f=>({name:"审校用谜团全文",files:[f],text:base.sources[f],reason:"核对本章揭示上限"}))];
    }
    if(b.sources.includes(root+"记忆/事实.yaml")){
      return b.sources.map(file=>{
        let text=base.sources[file];
        if(file.endsWith("事实.yaml")){
          const rows:Fact[]=checkedYaml(text).toJS();
          text=stringify(rows.filter(r=>related.some(e=>namesOf(e).some(n=>(r.主体+" "+r.值).includes(n))) &&
            (!versioned || Number(r.生效起.split("-")[0])<=chapter && (!r.生效止||compareScenes(r.生效止,chapter+"-1")>0))));
        }
        if(file.endsWith("实体.yaml"))text=stringify(related);
        return {name:file.split("/").at(-1)!,files:[file],text,reason:file.endsWith("事实.yaml")?"本章实体在章内有效的事实":"审校所需台账"};
      });
    }
    return [{name:b.name,files:b.sources,text:b.number===1?b.text:b.text.slice(b.text.indexOf("\n")+1),reason:b.name.includes("正文")||b.name.includes("上一章")?"按章连读，保留全文":"按章审校所需资料",missing:b.missing,staleSummaries:b.staleSummaries}];
  }).map((row,i)=>{
    const {name,files,text,...details}=row;
    return {...details,...block(i+1,name,files,text,"missing" in row?row.missing as string[]:[])};
  });
  return {budget,blocks:allocate(blocks,budget)};
});
