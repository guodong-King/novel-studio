import { randomUUID } from "node:crypto";
import { stringify } from "yaml";
import { listDir,readText,writeBatch,type BatchEntry } from "../store/index.ts";
import { bookRoot,checkedYaml } from "../store/library.ts";
import { StoreError,hasCode } from "../store/paths.mjs";
import { chapterAnnotation } from "../desk/review.ts";
import { findScene } from "../desk/index.ts";
import { citations,mergeRule } from "../postwrite/review-method.ts";
import { differences,dateToday } from "../postwrite/plan.ts";
import type { AuditRow } from "../postwrite/formats.ts";
import { prepareSettingBatch } from "../impact/records.ts";
import { setField } from "../postwrite/yaml.ts";
import { namesOf,type Entity } from "../entities/facts.ts";
import { versionedChange } from "../postwrite/versioned.ts";
import { front } from "../outline/tree.ts";

export type PatrolIssue=AuditRow&{处理:string};
export type PatrolReport={范围:string;日期:string;审校方式:string;通道:string[];说明:string;总评:string;问题:PatrolIssue[]};
const marker="## 问题与处理\n\n";
function render(r:PatrolReport){
  const {问题,总评,...head}=r;
  return "---\n"+stringify(head,{lineWidth:0})+"---\n\n# 全局巡检 · "+r.范围+"\n\n"+mergeRule+"\n\n"+marker+
    "```yaml\n"+stringify(问题,{lineWidth:0})+"```\n\n## 总评\n\n"+总评+"\n";
}
function issueSection(raw:string){
  const m=/^## 问题与处理\r?\n\s*\x60{3}yaml\r?\n([\s\S]*?)^\x60{3}\r?\n\s*## 总评\r?\n([\s\S]*)$/m.exec(raw);
  if(!m)throw new StoreError("这是手工报告，可在文档库阅读；逐项处理需要工作室生成的清单。");
  return m;
}
function parseReport(raw:string):PatrolReport {
  const {meta}=front(raw),m=issueSection(raw);
  return {...meta,问题:checkedYaml(m[1]).toJS(),总评:m[2].trim()} as PatrolReport;
}
const filePattern=/^(?:第\d+卷|范围_第\d+至\d+章)_\d{4}-\d\d-\d\d(?:_\d+)?\.md$/;
function pathFor(book:string,name:string){
  if(!filePattern.test(name))throw new StoreError("请选择本书的一份巡检报告。");
  return bookRoot(book)+"/巡检/"+name;
}
export async function reportNames(book:string){
  const files=await listDir(bookRoot(book)+"/巡检").catch(e=>{if(e instanceof Error && hasCode(e.cause,"ENOENT"))return [];throw e;});
  return files.filter(f=>f.isFile()&&filePattern.test(f.name)).map(f=>f.name).sort((a,b)=>b.localeCompare(a,"zh-CN",{numeric:true}));
}
export async function loadReport(book:string,name:string){return parseReport(await readText(pathFor(book,name)));}
export async function saveReport(book:string,prefix:string,report:PatrolReport,guards:BatchEntry[]=[]){
  const stem=prefix+"_"+report.日期;
  let name=stem+".md",n=1;
  const names=await reportNames(book);
  while(names.includes(name))name=stem+"_"+(++n)+".md";
  await writeBatch([...guards,{file:pathFor(book,name),before:null,after:render(report)}]);return name;
}
export const ledgerFields={事实:["值","生效止"],实体:["别名"],故事时间:["开始","结束","备注"],伏笔:["埋设原文","计划回收章","内容"],信息差:["信息","读者得知于","主角得知于"]} as const;
type Table=keyof typeof ledgerFields;
export type Handling={action:"转为批注"|"改台账"|"后文解释"|"不处理";note?:string;quote?:string;table?:Table;row?:number;key?:string;field?:string;value?:string};
export async function ledgerOptions(book:string,table:Table){
  if(!Object.hasOwn(ledgerFields,table))throw new StoreError("请选择要更正的台账。");
  const rows=checkedYaml(await readText(bookRoot(book)+"/记忆/"+table+".yaml")).toJS();
  return rows.map((r:Record<string,unknown>)=>({key:String(r.ID??r.名称??r.场景??r.信息),label:[r.ID,r.主体,r.属性,r.名称,r.场景,r.信息,r.内容].filter(Boolean).join(" · "),
    fields:Object.fromEntries(ledgerFields[table].map(k=>[k,Array.isArray(r[k])?r[k].join("、"):String(r[k]??"")]))}));
}
const runtime=globalThis as typeof globalThis & {patrolChanges?:Map<string,{book:string;files:BatchEntry[];time:number}>};
const plans=runtime.patrolChanges??=new Map();
export async function reviewHandling(book:string,name:string,index:number,h:Handling){
  const file=pathFor(book,name),before=await readText(file),report=parseReport(before),row=report.问题[index];
  if(!row || row.处理!=="待处理")throw new StoreError("此问题不存在或已经处理，请刷新报告。");
  let files:BatchEntry[]=[];
  const cite=citations(row.位置)[0];
  let result:string=h.action,explanation="";
  if(h.action==="转为批注"||h.action==="改台账"){
    if(!cite)throw new StoreError("问题没有可用的场景引文。");
    const scene=await findScene(book,cite.scene);
    if(!scene.body.includes(cite.quote))throw new StoreError("原句已变化，请重新巡检。");
    if(h.action==="转为批注"){
      const quote=h.quote?.trim()||cite.quote;
      if(!quote.includes(cite.quote))throw new StoreError("补充定位时，请保留问题中的原句。");
      const a=chapterAnnotation(scene.source,quote,"全局巡检："+row.问题+"\n修改方向："+row.修改方向);
      files.push({file:scene.file,before:scene.source,after:a.source});result+=" · "+cite.scene+" 第 "+a.number+" 轮";
    }else{
      const {table,field,value}=h;
      if(!table||!Object.hasOwn(ledgerFields,table)||!(ledgerFields[table] as readonly string[]).includes(field??"")||typeof value!=="string")throw new StoreError("请选定台账、条目与字段。");
      const target=bookRoot(book)+"/记忆/"+table+".yaml",raw=await readText(target),i=h.row!,old=checkedYaml(raw).toJS()[i];
      if(!Number.isInteger(i)||!old||h.key!==String(old.ID??old.名称??old.场景??old.信息))throw new StoreError("没有找到要更正的条目。");
      let after:string;
      if(table==="事实" && field==="值"){
        const registry=bookRoot(book)+"/记忆/实体.yaml",entities=await readText(registry);
        after=versionedChange(raw,{table,fields:{原事实:old.ID,主体:old.主体,属性:old.属性,操作:"更正",值:value,理由:row.问题,正文原句:cite.quote}},cite.scene,entities,scene.body).source;
        files.push({file:registry,before:entities,after:entities});
      }else{
        if(field==="生效止" && value && old.类型==="恒定")throw new StoreError("恒定事实没有生效止，请更正错误的值。");
        if(field==="生效止" && value && (!/^[1-9]\d*-[1-9]\d*$/.test(value)||value.localeCompare(old.生效起,"en",{numeric:true})<=0))throw new StoreError("生效止须晚于生效起，也可留空。");
        if(field==="计划回收章" && value && !/^[1-9]\d*$/.test(value))throw new StoreError("计划回收章请填正整章号，或留空。");
        let updated:string|string[]|number|null=value||null;
        if(field==="别名"){
          updated=[...new Set(value.split(/[、，,]/).map(v=>v.trim()).filter(v=>v && v!==old.名称))];
          const otherNames=(checkedYaml(raw).toJS() as Entity[]).filter((_,n)=>n!==i).flatMap(namesOf);
          if(updated.some(v=>otherNames.includes(v)))throw new StoreError("这个称呼已登记在另一个实体名下，请核对。");
        }
        if(field==="计划回收章"&&value)updated=Number(value);
        if(field==="埋设原文"&&value){
          const plant=await findScene(book,old.埋设);
          if(!plant.body.includes(value))throw new StoreError("埋设场景中找不到这句原文，请逐字核对。");
          if(plant.file!==scene.file)files.push({file:plant.file,before:plant.source,after:plant.source});
        }
        after=setField(raw,[i],field!,updated);
        checkedYaml(after);
      }
      if(after===raw)throw new StoreError("新旧值相同，无需修改。");
      files.push({file:target,before:raw,after},{file:scene.file,before:scene.source,after:scene.source});result+=" · "+table+" · "+field;
    }
  }else if(h.action==="后文解释"){
    if(!h.note?.trim())throw new StoreError("请填写给后文写作使用的说明。");
    // 变更记录进入写作上下文，不自动复制审校专用的真相或模型分析。
    explanation=h.note.trim();result+=" · "+explanation;
  }else if(h.action!=="不处理")throw new StoreError("请选择处理方式。");
  const section=issueSection(before),offset=section.index+section[0].indexOf(section[1]);
  const changed=setField(section[1],[index],"处理",dateToday()+" · "+result);
  files.push({file,before,after:before.slice(0,offset)+changed+before.slice(offset+section[1].length)});
  if(explanation)files=(await prepareSettingBatch(book,files,{analyzed:true,reason:"全局巡检 · 后文解释",affected:[name+" 第 "+(index+1)+" 项 · 场景 "+(cite?.scene??"未注明")],results:["待后文解释："+explanation]})).changes;
  const token=randomUUID();
  for(const [id,p] of plans)if(Date.now()-p.time>3600000)plans.delete(id);
  plans.set(token,{book,files,time:Date.now()});
  return {token,diffs:differences(files.map(f=>({file:f.file,before:f.before??"",after:f.after??""}))),explanation};
}
export async function commitHandling(book:string,token:string){
  const p=plans.get(token);
  if(!p||p.book!==book||Date.now()-p.time>3600000)throw new StoreError("请重新预览处理差异。");
  await writeBatch(p.files);
  plans.delete(token);
}
