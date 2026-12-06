import { hiddenLayers, truthPhrases, findLeaks, mysteryRows, type Leak } from "../context/isolation.ts";
import { chapterPlan, actions, type LedgerRow } from "../outline/fields.ts";
import { scopedReader,fillTemplate } from "../context/index.ts";
import { scopedBlock,inBookContext } from "../context/scope.ts";
import { type Block } from "../context/payload.ts";
import { bookRoot,checkedYaml } from "../store/library.ts";
import { materialFiles,outlineFiles } from "../context/materials.ts";
import { StoreError } from "../store/paths.mjs";
import { fileModifiedAt } from "../store/index.ts";
import { writingSummaries } from "../summaries/context.ts";
import { targetLength } from "../summaries/catalog.ts";
import { sceneParts,sceneNumber,positive } from "../desk/format.ts";
import { resultMarkdown } from "../desk/proposals.ts";
import { ledgers,eligibleRows,type Scope,type PostPurpose } from "./formats.ts";

import { sceneStatus,statusText,type CastState } from "../entities/status.ts";

export const sharedRules="_shared/通用写作规则.md";
export type Redraft={rows:string[];scope:Scope;target:string};
export type PostRequest={method?:import("../model/channel-info.ts").ReviewMethod;mode?:import("../context/budget.ts").Mode;purpose:PostPurpose;chapter:number;sceneId?:string;redraft?:Redraft};
export const postContext=inBookContext(async function (book:string,req:PostRequest,storage?:Parameters<typeof scopedReader>[1]){
  const block=scopedBlock(book);
  const io=scopedReader(book,storage);
  const chapter=positive(req.chapter),root=bookRoot(book),sources:Record<string,string>={};
  const read=async(file:string)=>sources[file]??(sources[file]=await io.read(file));
  const metaFile=root+"/book.yaml",meta=checkedYaml(await read(metaFile)).toJS();
  const v3Memory=req.purpose==="记忆抽取" && Number(meta.记忆版本)===3;
  const tpl="_shared/提示词模板/"+(v3Memory?"记忆抽取（版本化）":req.purpose)+".md",system=fillTemplate(await read(tpl),meta);
  let cast:CastState[]|undefined;
  const blocks:Block[]=[block(1,req.purpose+"指令",[tpl,metaFile],system.text,system.missing)];
  function add(name:string,files:string[],text:string){blocks.push(block(blocks.length+1,name,files,text));}
  async function addFiles(name:string,files:string[]){
    const texts=await Promise.all(files.map(async f=>(files.length>1?"### "+f+"\n":"")+await read(f)));
    add(name,files,texts.join("\n\n"));
  }
  const audit=req.purpose==="按章审校",rules=req.purpose==="规则回写";
  if(!audit && sceneNumber(req.sceneId??"")[0]!==chapter)throw new StoreError("场景与章号不符。");
  const all:{id:string;ch:number;file:string;dir:string}[]=[];
  for(const d of await io.list(root+"/正文")){
    if(!d.isDirectory()||!/^第\d+卷$/.test(d.name))continue;
    const folder=root+"/正文/"+d.name;
    for(const e of await io.list(folder)){
      const m=/^(\d+)-(\d+)_.*\.md$/.exec(e.name);
      if(e.isFile()&&m)all.push({id:+m[1]+"-"+ +m[2],ch:+m[1],file:folder+"/"+e.name,dir:d.name});
    }
  }
  all.sort((a,b)=>a.id.localeCompare(b.id,"en",{numeric:true}));
  const current=all.filter(s=>audit?s.ch===chapter:s.id===req.sceneId);
  if(!current.length || !audit && current.length!==1)throw new StoreError("没有找到对应的定稿场景。");
  const folder=root+"/正文/"+current[0].dir, index=folder+"/_章节.yaml";
  const ch=checkedYaml(await read(index)).toJS().章节?.find((r:{章:number})=>Number(r.章)===chapter);
  if(!ch)throw new StoreError("章表中没有这一章。");
  const missing=audit?(ch.场景??[]).filter((id:string)=>!current.some(s=>s.id===id)):[];
  const scenes=await Promise.all(current.map(async s=>({...s,...sceneParts(await read(s.file))})));
  const pending=[...missing,...scenes.filter(s=>s.doc.get("状态")!=="已通过").map(s=>s.id)];
  if(pending.length)throw new StoreError("以下场景尚未通过或缺少定稿："+pending.join("、"));
  const first=scenes[0], sceneFile=first.file;
  const style=root+"/风格/风格画像.md", settingsFiles=await materialFiles(io,root+"/设定",true,true);
  const auditHits:Leak[]=[], planned:string[]=[];
  if(rules||audit){await addFiles("通用写作规则",[sharedRules]);await addFiles("本书风格画像",[style]);}
  await addFiles("本书设定稿",settingsFiles);
  const plans=await outlineFiles({...io,read},root+"/大纲",current[0].dir);
  if(plans.upper.length)await addFiles("全书与部大纲",plans.upper);
  if(rules){
    let rows=eligibleRows(first.notes["反馈结果"]??"");
    if(req.redraft)rows=rows.filter(r=>req.redraft!.rows.includes(r[0]));
    if(!rows.length)throw new StoreError("没有可回写的反馈条目。");
    add("本场可沉淀的反馈结果",[sceneFile],resultMarkdown(rows));
    add("本次指令",[],req.redraft?"只为以上来源重新起草一条规则。作用范围必须为「"+req.redraft.scope+"」，写入位置必须为「"+req.redraft.target+"」。从该文件逐字复制原文，不处理其他条目。":"请整理场景 "+req.sceneId+" 的规则回写提案。");
  }else{
    const outlines=plans.volumes.filter(f=>f.split("/").at(-1)!.startsWith(current[0].dir));
    const texts=await Promise.all(outlines.map(async f=>{
      const full=await read(f);
      if(!audit)return full;
      const sections=full.split(/(?=^#{2,6} )/m).filter(s=>new RegExp("^#{2,6}\\s+(?:第\\s*"+chapter+"\\s*章|"+chapter+"-\\d+)").test(s));
      return sections.length?sections.join("\n"):full;
    }));
    add("卷大纲"+(audit?"与本章章末钩子":""),[...outlines,...(audit?[index]:[])],texts.join("\n\n")+(audit?"\n本章章末钩子："+(ch.章末钩子??"未填写"):""));
    const versioned=Number(meta.记忆版本)===3;
    await addFiles(versioned?"本书记忆台账":"四张记忆台账",(versioned?["事实","伏笔","信息差","故事时间","实体"]:ledgers).map(k=>root+"/记忆/"+k+".yaml"));
    if(versioned){
      blocks.push((await writingSummaries(book,meta,Number(current[0].dir.slice(1,-1)),chapter,blocks.length+1)).block);
      if(v3Memory){
        // 写入提案需要原表作底稿，不把整表绕过压缩边界发给模型。
        await read(root+"/记忆/场景摘要.yaml");
        add("场景摘要篇幅",[metaFile],"本场摘要目标 "+targetLength(meta,"场景摘要")+"。");
      }
    }
    if(audit){
      const clues=root+"/记忆/伏笔.yaml",table=root+"/设定/谜团揭示.yaml",plan=chapterPlan(ch,chapter);
      const ledger:LedgerRow[]=checkedYaml(sources[clues]).toJS();
      const fields={新埋:"计划埋设章",推进:"计划推进章",回收:"计划回收章"} as const;
      for(const action of actions){
        const ids=new Set(plan.伏笔[action]);
        for(const row of ledger){
          const value=row[fields[action]];
          if((Array.isArray(value)?value:[value]).some(n=>Number(n)===chapter))ids.add(row.ID);
        }
        for(const id of ids)planned.push(id+" "+action);
      }
      if(plan.揭示 && sources[table]){
        const phrases=truthPhrases(hiddenLayers(mysteryRows(sources[table]),plan.揭示));
        for(const scene of scenes)auditHits.push(...findLeaks(scene.body,phrases,scene.id,0));
      }
      add("本章揭示上限与计划伏笔",[index,clues,...(sources[table]?[table]:[])],"本章揭示上限："+(plan.揭示||"未填写")+"\n本章计划（章纲与账本合并）：\n"+(planned.join("\n")||"无")+"\n定稿中的高层真相片段（逐项判断）：\n"+(auditHits.map(h=>h.level+" "+h.source+"「"+h.phrase+"」").join("\n")||"无命中；仍须判断换说法的泄底。"));
      const prev=all.filter(s=>s.ch===chapter-1);
      if(prev.length)add("上一章全文",prev.map(s=>s.file),(await Promise.all(prev.map(async s=>"### "+s.id+"\n"+sceneParts(await read(s.file)).body))).join("\n\n"));
      add("本章各场节拍与定稿正文",current.map(s=>s.file),scenes.map(s=>"### "+s.id+" "+s.doc.get("标题")+"\n节拍：\n"+s.doc.get("节拍")+"\n正文：\n"+s.body).join("\n\n"));
      add("本章各场反馈结果",current.map(s=>s.file),scenes.map(s=>"### "+s.id+"\n"+(s.notes["反馈结果"]??"")).join("\n\n"));
    }else{
      const beat=String(first.doc.get("节拍")??"");
      if(v3Memory){
        const state=await sceneStatus({book,scene:req.sceneId!,sceneFile,beat,body:first.body,meta,read});
        cast=state.states;
        add("逐人核对状态字段",state.sources,statusText(cast));
      }
      add("本场节拍",[sceneFile],beat);
      add("本场定稿正文",[sceneFile],first.body);
      add("本场反馈结果",[sceneFile],first.notes["反馈结果"]??"");
    }
    add("本次指令",[],audit?"请连读并审校第 "+chapter+" 章。":"请抽取场景 "+req.sceneId+" 带来的台账增量。");
  }
  const modified=Number(meta.记忆版本)===3 && !audit?await fileModifiedAt(sceneFile):undefined;
  const sceneVersion=v3Memory?new Date(modified!).toISOString():undefined;
  return {cast,auditHits,planned,blocks,sources,root,meta,index,sceneFile,modified,sceneVersion,sceneFiles:current.map(s=>s.file),style,settingsFiles,req};
});
export type PostBase=Awaited<ReturnType<typeof postContext>>;
