import { stringify } from "yaml";
import { countStoryWords, splitFrontMatter } from "../word-count.ts";
import { sceneParts } from "../desk/format.ts";
import { readText, readSceneHeader, listDir, writeBatch } from "../store/index.ts";
import { bookRoot, checkedYaml, visibleName } from "../store/library.ts";
import { hasCode, StoreError } from "../store/paths.mjs";
import { chapterPlan, chapterThreads, flatten, states, type Kind, type LedgerRow, type OutlineNode, type State } from "./fields.ts";

export const wholeFile="大纲/全书.md",ledgerFile="记忆/伏笔.yaml",logFile="设定/变更记录.md";
export const numbered=(n:number,unit:string)=>"第"+String(n).padStart(2,"0")+unit;
export const indexFile=(v:number)=>"正文/"+numbered(v,"卷")+"/_章节.yaml";
export const blankIndex=(v:number,title:string)=>"卷: "+v+"\n卷名: "+JSON.stringify(title)+"\n章节: []\n";
export function front(source:string) {
  const {header,rest}=splitFrontMatter(source);
  const yaml=header.replace(/^\uFEFF?---[^\n]*\n/,"").replace(/^(?:---|\.\.\.)[ \t]*\r?$\n?/m,"");
  return {yaml,rest,meta:yaml?checkedYaml(yaml).toJS()??{}:{}};
}
const stateOf=(value:unknown):State=>states.includes(value as State)?value as State:"草案";
function node(kind:Kind,n:number,title:string,file:string):OutlineNode {
  return {kind,n,key:kind+n,title,file,body:"",children:[],state:"草案",display:"草案",started:false,
    due:[],words:0,passed:0,total:0,volume:0,part:0,chapter:0,present:true};
}
async function names(root:string,dir:string) {
  try{return (await listDir(root+"/"+dir)).filter(e=>visibleName(e.name)).map(e=>e.name+(e.isDirectory()?"/":"")).sort();}
  catch(e){if(e instanceof Error && hasCode(e.cause,"ENOENT"))return [];throw e;}
}
export function loadOutline(book:string) { return outlineTree(book,false); }
export function planningOutline(book:string) { return outlineTree(book,true); }
async function outlineTree(book:string,headersOnly:boolean) {
  const root=bookRoot(book),sources=new Map<string,string|null>(),directories=new Map<string,string[]>();
  async function scan(dir:string){
    const entries=await names(root,dir);
    directories.set(dir,entries);
    return entries;
  }
  async function read(file:string){
    let source:string|null;
    try{source=await readText(root+"/"+file);}
    catch(e){if(!(e instanceof Error && hasCode(e.cause,"ENOENT")))throw e;source=null;}
    sources.set(file,source);
    return source;
  }
  const [outlines,dirs,ledgerText,wholeText]=await Promise.all([scan("大纲"),scan("正文"),read(ledgerFile),read(wholeFile),read(logFile)]);
  const ledger:LedgerRow[]=checkedYaml(ledgerText??"[]").toJS()??[];
  if(!Array.isArray(ledger))throw new StoreError("伏笔账本应为逐项清单。");
  function document(kind:Kind,n:number,title:string,file:string,source:string|null) {
    const item=node(kind,n,title,file),{meta,rest}=front(source??"");
    Object.assign(item,{body:rest,state:stateOf(meta.状态),present:source!==null});
    return item;
  }
  const tree=document("全书",0,"全书",wholeFile,wholeText);
  const ownership:Record<string,number>=front(wholeText??"").meta.卷所属部??{};
  const parts=new Map<number,OutlineNode>(),volumes=new Map<number,OutlineNode>();
  for(const name of outlines){
    const m=/^第(\d+)(部|卷)(?:-([^/]+))?\.md$/.exec(name);
    if(!m)continue;
    const n=Number(m[1]),kind=m[2] as "部"|"卷",file="大纲/"+name;
    const group=kind==="部"?parts:volumes;
    if(group.has(n))throw new StoreError("大纲中有两个第 "+n+" "+kind+"，请先在文档库区分编号。");
    const d=document(kind,n,"第 "+n+" "+kind+(m[3]?" · "+m[3]:""),file,await read(file));
    if(kind==="部")d.part=n;else d.volume=n;
    group.set(n,d);
  }
  for(const dir of dirs){
    const m=/^第(\d+)卷\/$/.exec(dir);
    if(m && !volumes.has(+m[1]) && (await scan("正文/"+dir.slice(0,-1))).some(f=>f==="_章节.yaml"||/^\d+-\d+.*\.md$/i.test(f))){
      const n=+m[1],f="大纲/"+numbered(n,"卷")+".md";
      const v=document("卷",n,"第 "+n+" 卷",f,null);v.volume=n;volumes.set(n,v);
    }
  }
  for(const [n,v] of [...volumes].sort((a,b)=>a[0]-b[0])){
    v.part=Number(ownership[n]??0);
    const dir="正文/"+numbered(n,"卷"),file=indexFile(n);
    const [entries,src]=await Promise.all([scan(dir),read(file)]);
    const rows=checkedYaml(src??blankIndex(n,"")).toJS()?.章节??[];
    if(!Array.isArray(rows))throw new StoreError("章节目录应当逐章列出。");
    const scenes=new Map<string,OutlineNode>();
    for(const name of entries){
      const m=/^(\d+)-(\d+)(?:_(.*))?\.md$/i.exec(name);if(!m)continue;
      const path=dir+"/"+name,source=headersOnly?await readSceneHeader(root+"/"+path):(await read(path))!,{doc,body}=sceneParts(source);
      const id=Number(m[1])+"-"+Number(m[2]),s=node("场",+m[2],id+" · "+(doc.get("标题")??m[3]??""),path);
      if(scenes.has(id)||String(doc.get("场景")??id)!==id)throw new StoreError("场景编号重复或与文件名不一致："+name);
      s.key="场"+id;s.sceneId=id;s.chapter=+m[1];s.volume=n;s.part=v.part;
      s.sceneStatus=String(doc.get("状态")??"节拍草案");s.body=String(doc.get("节拍")??"");
      s.state=stateOf(doc.get("大纲状态")??(s.sceneStatus==="节拍已确认"?"已确认":"草案"));
      s.words=countStoryWords(source);s.started=!!body;s.total=1;s.passed=Number(s.sceneStatus==="已通过");
      s.display=s.passed?"已完成":s.sceneStatus==="待审"?"写作中":s.state;scenes.set(id,s);
    }
    const numbers=new Set<number>([...rows.map(r=>Number(r.章)),...[...scenes.values()].map(s=>s.chapter)]);
    if(new Set(rows.map(r=>Number(r.章))).size!==rows.length)throw new StoreError("章表中出现重复章号。");
    for(const num of [...numbers].sort((a,b)=>a-b)){
      const row=rows.find(r=>Number(r.章)===num);
      const c=node("章",num,"第 "+num+" 章"+(row?.章名?" · "+row.章名:""),file);
      c.present=!!row;c.chapter=num;c.volume=n;c.part=v.part;c.plan=chapterPlan(row??{},num);c.state=stateOf(row?.状态);
      c.remarks=String(row?.备注??"");
      c.audit=row?.按章审校?(typeof row.按章审校==="string"?row.按章审校:stringify(row.按章审校)):"";
      c.auditPassed=row?.按章审校==="已通过" || row?.按章审校?.通过===true || row?.按章审校?.状态==="已通过";
      c.threads=chapterThreads(c.plan,ledger);
      const ids=new Set<string>([...(row?.场景??[]).map(String),...[...scenes.values()].filter(s=>s.chapter===num).map(s=>s.sceneId!)]);
      for(const id of ids){
        if(!new RegExp("^"+num+"-[1-9]\\d*$").test(id))throw new StoreError("章表的场景编号与章号不一致："+id);
        const s=scenes.get(id)??node("场",Number(id.split("-")[1]),id+" · 尚无场景文件","");
        if(!s.file)Object.assign(s,{key:"场"+id,total:1,present:false,volume:n,chapter:num,part:v.part,sceneId:id});
        c.children.push(s);
      }
      v.children.push(c);
    }
    if(parts.has(v.part))parts.get(v.part)!.children.push(v);
    else tree.children.push(v);
  }
  tree.children.unshift(...[...parts.values()].sort((a,b)=>a.n-b.n));
  const all=flatten(tree);
  if(new Set(all.map(n=>n.key)).size!==all.length)throw new StoreError("全书的章号和场号不能跨卷重复。");
  for(const item of [...all].reverse()){
    if(item.kind==="场")continue;
    for(const c of item.children){item.total+=c.total;item.passed+=c.passed;item.words+=c.words;item.started ||= c.started;item.due.push(...c.due);}
    item.display=item.children.length && item.children.every(c=>c.display==="已完成")?"已完成":
      item.children.some(c=>["已完成","写作中"].includes(c.display))?"写作中":item.state;
    if(item.kind==="章" && item.children.some(c=>c.started && c.passed))item.due=ledger.filter(r=>r.状态==="已埋" && Number(r.计划回收章)===item.n).map(r=>r.ID);
  }
  return {book,root,tree,all,sources,directories,ledger,ownership};
}
export type Snapshot=Awaited<ReturnType<typeof loadOutline>>;
export function lookup(s:Snapshot,key:string) {
  const n=s.all.find(n=>n.key===key);
  if(!n)throw new StoreError("这个节点已不存在，请刷新大纲。");return n;
}
export function editable(n:OutlineNode) {
  if(n.state==="已锁定")throw new StoreError(n.title+"已锁定，请先手动解锁。");
}
export function publish(s:Snapshot,updates:Map<string,string|null>,removeEmptyFolders:string[]=[]) {
  const files=new Map([...s.sources,...updates]);
  return writeBatch([...files].map(([file])=>({file:s.root+"/"+file,before:s.sources.get(file)??null,
    after:updates.has(file)?updates.get(file)!:s.sources.get(file)??null})),async()=>{
    for(const [dir,entries] of s.directories)if(JSON.stringify(await names(s.root,dir))!==JSON.stringify(entries))
      throw new StoreError("文件目录已变化，请刷新并重新预览；本批未写入。");
  },removeEmptyFolders.map(dir=>s.root+"/"+dir));
}
