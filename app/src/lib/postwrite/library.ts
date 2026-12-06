import { bookRoot,checkedYaml,visibleName } from "../store/library.ts";
import { readText,listDir } from "../store/index.ts";
import { StoreError } from "../store/paths.mjs";
import { ledgers,type Ledger } from "./formats.ts";
import { sceneParts } from "../desk/format.ts";
import { splitFrontMatter,reviewSections } from "../word-count.ts";
import { isScalar } from "yaml";

export type Entry=Record<string,unknown>;
export const extraLedgers=["故事时间","实体","章摘要"] as const;
export type LedgerName=Ledger|typeof extraLedgers[number];
export type Tables=Record<Ledger,Entry[]>&Partial<Record<typeof extraLedgers[number],Entry[]>>;
export async function readLedgers(book:string,versioned=false):Promise<Tables>{
  const pairs=await Promise.all([...ledgers,...(versioned?extraLedgers:[])].map(async k=>{
    const rows=checkedYaml(await readText(bookRoot(book)+"/记忆/"+k+".yaml")).toJS();
    if(!Array.isArray(rows))throw new StoreError(k+"不是台账清单。");
    return [k,rows];
  }));
  return Object.fromEntries(pairs);
}
export const columns:Record<LedgerName,string[]>={
  场景摘要:["场景","标题","摘要","依据版本"],事实:["ID","主体","属性","值","类型","生效起","生效止","取代","出处","锁定"],
  伏笔:["ID","内容","埋设","埋设原文","计划回收","状态"],信息差:["信息","读者得知于","主角得知于"],
  故事时间:["场景","开始","结束","备注"],实体:["名称","类型","别名","设定文件","首次出现"],章摘要:["章","章名","情节推进","人物变化","章末钩子","依据版本"]
};
export function cellText(v:unknown):string{
  if(Array.isArray(v))return v.join("、");
  if(v && typeof v==="object")return Object.entries(v).map(([k,s])=>k+"："+s).join("；");
  return v===false?"否":v===true?"是":String(v??"");
}
export function originScenes(k:LedgerName,row:Entry){
  if(k==="章摘要")return Object.keys(row.依据版本??{});
  const keys={故事时间:["场景"],实体:["首次出现"],场景摘要:["场景"],事实:["出处"],伏笔:["埋设","变动历史"],信息差:["读者得知于","主角得知于"]}[k];
  return [...new Set(keys.flatMap(key=>key==="变动历史" && Array.isArray(row[key])?row[key].flatMap(r=>String(r.场景).match(/\d+-\d+/g)??[]):cellText(row[key]).match(/\d+-\d+/g)??[]))];
}
export function hookState(row:Entry){
  const state=String(row.状态);
  if(state==="计划")return "计划";
  return ["已埋","推进","已回收"].find(k=>state.startsWith(k))??"其它";
}
export function ledgerMarkdown(title:string,tables:Tables,hero="主角"){
  const line=(values:unknown[])=>"| "+values.map(v=>cellText(v).replace(/\\/g,"\\\\").replace(/\|/g,"\\|").replace(/\r?\n/g,"<br>")).join(" | ")+" |";
  const sections=[...ledgers,...extraLedgers.filter(k=>tables[k])].map((k,i)=>{
    const keys=columns[k];
    const header=k==="场景摘要"?["场景","摘要","依据版本"]:k==="信息差"?["信息","读者",hero]:keys;
    const rows=tables[k]!.map(r=>line(k==="场景摘要"?[r.场景+" "+(r.标题??"")+(r.原编号?"（"+r.原编号+"）":""),r.摘要,r.依据版本]:keys.map(key=>r[key])));
    return ["## "+(i+1)+". "+(k==="事实"?"事实库":k==="伏笔"?"伏笔账本":k),"",line(header),"|"+header.map(()=>"---").join("|")+"|",...rows].join("\n");
  });
  return "# "+title+" · 记忆台账\n\n"+sections.join("\n\n---\n\n")+"\n";
}
export interface Hit{file:string;scene:string;section:string;line:number;left:string;right:string}
export async function searchBook(book:string,query:string){
  return (await searchTerms(book,[query])).map(({term:_term,...hit})=>hit);
}
export async function searchTerms(book:string,terms:string[]){
  const hits:(Hit&{term:string})[]=[],root=bookRoot(book),queries=[...new Set(terms.filter(t=>t.trim()))];
  if(!queries.length)return hits;
  function scan(file:string,raw:string){
    const m=/^正文\/[^/]+\/(\d+)-(\d+)_/.exec(file);
    const scene=m?+m[1]+"-"+ +m[2]:"";
    const regions:{name:string;at:number;end:number}[]=[];
    if(scene){
      const {header,rest}=splitFrontMatter(raw),beat=sceneParts(raw).doc.get("节拍",true);
      if(isScalar(beat)&&beat.range){
        const off=header.indexOf("\n")+1;
        regions.push({name:"场景资料",at:0,end:off+beat.range[0]});
        regions.push({name:"节拍",at:off+beat.range[0],end:off+beat.range[1]});
        regions.push({name:"场景资料",at:off+beat.range[1],end:header.length});
      }else regions.push({name:"场景资料",at:0,end:header.length});
      const marks=reviewSections(rest,true);
      regions.push({name:"正文",at:header.length,end:header.length+(marks[0]?.index??rest.length)});
      marks.forEach((h,i)=>regions.push({name:h[1],at:header.length+h.index!,end:header.length+(marks[i+1]?.index??rest.length)}));
    }else regions.push({name:file.split("/")[0],at:0,end:raw.length});
    for(const r of regions)for(const query of queries){
      let start=r.at,at=raw.indexOf(query,start),line=raw.slice(0,start).split("\n").length;
      while(at>=0 && at+query.length<=r.end){
        line+=raw.slice(start,at).split("\n").length-1;
        hits.push({term:query,file,scene,section:r.name,line,left:raw.slice(Math.max(r.at,at-32),at),right:raw.slice(at+query.length,Math.min(r.end,at+query.length+32))});
        start=at+1;if(raw[at]==="\n")line++;at=raw.indexOf(query,start);
      }
    }
  }
  async function walk(folder:string){
    for(const entry of await listDir(root+"/"+folder)){
      if(!visibleName(entry.name)||entry.name==="归档")continue;
      const file=folder+"/"+entry.name;
      if(entry.isDirectory())await walk(file);
      else if(entry.isFile() && (folder.startsWith("正文/")?/^\d+-\d+_.+\.md$/.test(entry.name):/\.(md|ya?ml|txt)$/i.test(entry.name)) && !(folder==="正文"))scan(file,await readText(root+"/"+file));
    }
  }
  const folders=["正文","设定","大纲","风格","构思","记忆"];
  for(const entry of await listDir(root))if(entry.isDirectory()&&folders.includes(entry.name))await walk(entry.name);
  return hits;
}
