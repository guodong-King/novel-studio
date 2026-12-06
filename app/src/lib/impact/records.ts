import { diffLines } from "diff";
import { isScalar } from "yaml";
import { bookRoot,checkedYaml } from "../store/library.ts";
import { readText,writeBatch,type BatchEntry } from "../store/index.ts";
import { hasCode,StoreError } from "../store/paths.mjs";
import { mysteryRows } from "../context/isolation.ts";
import { rank } from "../writing-hints/layers.ts";

export const changeFile="设定/变更记录.md";
export type SyncOffer={book:string;level:string;current:string};
export const compact=(s:string)=>s.trim().replace(/\s+/g," ");
export function settingDiff(before:string,after:string){
  return diffLines(before,after,{stripTrailingCr:true}).filter(c=>c.added||c.removed)
    .flatMap(c=>c.value.replace(/\r?\n$/,"").split(/\r?\n/).map(line=>(c.added?"＋ ":"－ ")+line)).join("\n");
}
export async function readOptional(path:string){
  try{return await readText(path);}catch(e){if(e instanceof Error && hasCode(e.cause,"ENOENT"))return null;throw e;}
}
export async function pendingExplanations(book:string){
  const log=await readOptional(bookRoot(book)+"/"+changeFile)??"";
  return [...log.matchAll(/^- 待后文解释：[^\S\r\n]*(.+)$/gm)].map(m=>m[1].trim());
}
function newlyRevealed(change:BatchEntry){
  let was=new Set<string>();
  try{was=new Set(mysteryRows(change.before??"[]").filter(r=>r.状态==="已揭示").map(r=>r.层级));}
  catch(e){if(!(e instanceof StoreError))throw e;} // 旧稿损坏时仍允许保存修正后的表。
  return mysteryRows(change.after??"[]").filter(r=>r.状态==="已揭示"&&!was.has(r.层级)).map(r=>r.层级).sort((a,b)=>rank(b)-rank(a))[0];
}
export type ChangeNote={reason?:string;affected?:string[];results?:string[];selection?:string;analyzed?:boolean};
// 所有面向作者的设定保存都在同一批写入中完成记录和批注。迁移工具有自己的迁移记录。
export async function prepareSettingBatch(book:string,changes:BatchEntry[],note:ChangeNote={}){
  const root=bookRoot(book)+"/",log=root+changeFile;
  const settings=changes.filter(c=>c.file.startsWith(root+"设定/") && (c.file!==log||note.analyzed) && (c.before!==c.after || note.analyzed));
  let syncOffer:SyncOffer|undefined;
  if(settings.length || note.analyzed){
    if(note.analyzed && !note.reason?.trim())throw new StoreError("请填写这次设定修改或分析的原因。");
    for(const c of settings){
      if(/\.ya?ml$/i.test(c.file) && c.after!==null)checkedYaml(c.after);
      if(c.file===root+"设定/谜团揭示.yaml"){
        const level=newlyRevealed(c);
        if(level){
          const current=checkedYaml(await readText(root+"book.yaml")).get("当前揭示层级");
          if(rank(level)>rank(current))syncOffer={book,current:String(current),level};
        }
      }
    }
    const prior=changes.find(c=>c.file===log),before=prior?prior.before:await readOptional(log);
    const base=prior?.after??before??"# 设定变更记录\n",nl=base.includes("\r\n")?"\r\n":"\n";
    const day=new Intl.DateTimeFormat("sv-SE").format(new Date());
    const lines=["## "+day+" · "+(note.selection?"选段影响分析":note.analyzed?"设定影响分析":"设定修改"),
      "原因："+(note.reason?.trim()||"未填写"),"改动与影响："];
    for(const c of settings){
      const diff=settingDiff(c.before??"",c.after??"");
      lines.push("- "+c.file.slice(root.length));
      // 变更记录也会进入写作上下文，不把谜团表的真相复制到隔离边界之外。
      if(note.analyzed && diff && c.file!==root+"设定/谜团揭示.yaml")lines.push(...diff.split("\n").map(l=>"    "+l));
      else if(diff){
        const added=diff.match(/^＋ /gm)?.length??0,removed=diff.match(/^－ /gm)?.length??0;
        lines.push("  新增 "+added+" 行，删去 "+removed+" 行。原文对照见文件历史。");
      }
    }
    if(note.selection)lines.push("分析选段："+compact(note.selection));
    lines.push(...(note.affected??[]).map(s=>"- "+compact(s)),"处理结果：",...(note.results?.length?note.results.map(s=>"- "+compact(s)):[note.analyzed?"未列出受影响项。":"未运行影响分析。"]));
    changes=[...changes.filter(c=>c.file!==log),{file:log,before,after:base.trimEnd()+nl+nl+lines.join(nl)+nl}];
  }
  return {changes,syncOffer};
}
export async function writeSettingBatch(book:string,changes:BatchEntry[],note:ChangeNote={}){
  const plan=await prepareSettingBatch(book,changes,note);
  await writeBatch(plan.changes);
  return {syncOffer:plan.syncOffer};
}
// 外部编辑器不经过工作室的保存入口。打开作品或回到窗口时也比对当前实际状态。
export async function outstandingReveal(book:string):Promise<SyncOffer|null>{
  const root=bookRoot(book),source=await readOptional(root+"/设定/谜团揭示.yaml");
  if(!source)return null;
  const current=checkedYaml(await readText(root+"/book.yaml")).get("当前揭示层级");
  const level=mysteryRows(source).filter(r=>r.状态==="已揭示" && rank(r.层级)>rank(current)).sort((a,b)=>rank(b.层级)-rank(a.层级))[0]?.层级;
  return level?{book,level,current:String(current)}:null;
}
export async function syncRevealed(book:string,level:string){
  const root=bookRoot(book),table=root+"/设定/谜团揭示.yaml",file=root+"/book.yaml";
  const [source,before]=await Promise.all([readText(table),readText(file)]);
  if(!mysteryRows(source).some(r=>r.层级===level && r.状态==="已揭示"))throw new StoreError("该层已不再标为已揭示，没有同步。");
  const current=checkedYaml(before).get("当前揭示层级",true);
  if(!isScalar(current)||!current.range)throw new StoreError("作品设置缺少当前揭示层级。");
  if(rank(level)<=rank(current.value))throw new StoreError("当前层级已经达到或超过这一层，不需要同步。");
  const [start,end]=current.range,token=before.slice(start,end);
  const after=before.slice(0,start)+token.replace(String(current.value),level)+before.slice(end);
  if(checkedYaml(after).get("当前揭示层级")!==level)throw new StoreError("无法保留原格式同步，请在作品设置中手动修改。");
  await writeBatch([{file:table,before:source,after:source},{file,before,after}]);
}
