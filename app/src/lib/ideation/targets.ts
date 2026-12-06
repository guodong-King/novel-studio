import { stringify } from "yaml";
import { checkedYaml,documentPath } from "../store/library.ts";
import { readText,type BatchEntry } from "../store/index.ts";
import { StoreError } from "../store/paths.mjs";
import { lookup,front,ledgerFile,type Snapshot } from "../outline/tree.ts";
import { chapterFields,type ChapterField,type Replacement,type Proposal,type Target } from "./types.ts";
import { validPlan,putChapter,changeFields,applyPlans,Draft } from "../outline/edit.ts";
import { volumeRules,type ChapterPlan } from "../outline/fields.ts";
import { checkClueRefs } from "../outline/new-clues.ts";

export async function targetText(s:Snapshot,t:Target){
  if(!t||typeof t.位置!=="string")throw new StoreError("请选择收敛要写入的位置。");
  if(t.位置.startsWith("设定/")){
    if(!/\.(?:md|ya?ml)$/i.test(t.位置))throw new StoreError("请选择设定中的文字文件。");
    const source=await readText(documentPath(s.book,t.位置));
    const md=/\.md$/i.test(t.位置),doc=md?front(source):null;
    return {file:t.位置,base:source,editable:doc?.rest??source,locked:doc?.meta.状态==="已锁定",source};
  }
  const node=lookup(s,t.位置),source=s.sources.get(node.file)??null;
  if(node.kind==="场")throw new StoreError("场景可用来构思，请将结果写成章纲、大纲或设定提案。");
  if(node.kind==="章"){
    if(!chapterFields.includes(t.字段 as ChapterField))throw new StoreError("请选择要修改的章纲字段。");
    const plan=node.plan!,value=plan[t.字段 as ChapterField];
    const row=checkedYaml(source??"").toJS()?.章节?.find((r:ChapterPlan)=>r.章===node.n);
    return {file:node.file,base:stringify(row??plan,{lineWidth:0}),editable:typeof value==="string"?value:stringify(value,{lineWidth:0}).trimEnd(),locked:node.state==="已锁定",source};
  }
  return {file:node.file,base:source??"",editable:node.body,locked:node.state==="已锁定",source};
}
function replaceOnce(source:string,r:Replacement){
  const nl=source.includes("\r\n")?"\r\n":"\n";
  const before=r.原文.replace(/\r?\n/g,nl),after=r.新文.replace(/\r?\n/g,nl);
  if(before===after)throw new StoreError("原文与新文没有差异。");
  if(!before && !source.trim())return after;
  const at=source.indexOf(before);
  if(!before || at<0 || source.indexOf(before,at+1)>=0)throw new StoreError("原文在目标中找不到唯一位置，请重新收敛并引用完整上下文。");
  return source.slice(0,at)+after+source.slice(at+before.length);
}
export async function stageTarget(s:Snapshot,target:Proposal,replacement:Replacement){
  const current=await targetText(s,target);
  if(current.locked)throw new StoreError("目标已锁定，不能接受。请先到大纲或设定中手动解锁，再重新收敛。");
  if(target.锁定)throw new StoreError("这是锁定时生成的提案，请先解锁再重新收敛。");
  if(current.file!==target.文件 || current.base!==target.底稿)throw new StoreError("目标原文已变化，请重新收敛；没有写入。");
  const next=replaceOnce(current.editable,replacement);
  const changes:BatchEntry[]=[];
  if(target.位置.startsWith("设定/") || !target.字段){
    if(/\.ya?ml$/i.test(current.file))checkedYaml(next);
    else if(/^\s*---[ \t]*\r?\n/.test(next))throw new StoreError("请只改正文，不改文件开头的状态和归属。");
    const prefix=(current.source??"").slice(0,(current.source??"").length-current.editable.length);
    changes.push({file:s.root+"/"+current.file,before:current.source,after:prefix+next});
  }else{
    const node=lookup(s,target.位置),volume=lookup(s,"卷"+node.volume),field=target.字段 as ChapterField;
    const plan={...node.plan!};
    if(field==="伏笔"||field==="出场"||field==="功能"){
      const val=checkedYaml(next).toJS();
      const strings=(x:unknown)=>Array.isArray(x)&&x.every(v=>typeof v==="string");
      if(field==="伏笔"?(!val||!["新埋","推进","回收"].every(a=>strings(val[a]))):!strings(val))throw new StoreError("新文的章纲清单不完整，请重新收敛。");
      Object.assign(plan,{[field]:val});
    }else Object.assign(plan,{[field]:next});
    const d=new Draft(s),p=validPlan(plan,node.n,volumeRules(volume.body).limit);
    if(node.present && current.source!==null){
      const row=checkedYaml(current.source).toJS().章节.findIndex((c:ChapterPlan)=>Number(c.章)===node.n);
      d.set(node.file,changeFields(current.source,row,{[field]:p[field]}));
    }else putChapter(d,node.volume,p);
    if(field==="伏笔"){
      checkClueRefs([p],new Set(),new Set(s.ledger.map(c=>c.ID)));
      applyPlans(d,[p]);
      if(!d.changes.has(ledgerFile))d.set(ledgerFile,d.get(ledgerFile));
    }
    d.set(volume.file,d.get(volume.file)); // 写入时卷的揭示上限仍须成立
    for(const [file,after] of d.changes)changes.push({file:s.root+"/"+file,before:s.sources.get(file)??null,after});
  }
  return changes;
}
