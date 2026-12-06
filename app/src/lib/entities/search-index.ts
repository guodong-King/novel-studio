import { DatabaseSync } from "node:sqlite";
import { mkdir,unlink } from "node:fs/promises";
import { isScalar } from "yaml";
import { bookRoot,checkedYaml,visibleName } from "../store/library.ts";
import { listDir,readText } from "../store/index.ts";
import { checkedPath,getPaths } from "../store/paths.mjs";
import { sceneParts } from "../desk/format.ts";
import { splitFrontMatter,reviewSections } from "../word-count.ts";
import { namesOf,type Entity } from "./facts.ts";

function searchRegions(file:string,raw:string){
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
    return {scene,regions};
}

// 以码点表示相邻两字，标点和引号也可作为普通字检索。
function bigrams(text:string){
  const chars=Array.from(text),tokens:string[]=[];
  for(let i=1;i<chars.length;i++)tokens.push("u"+chars[i-1].codePointAt(0)!.toString(16)+"x"+chars[i].codePointAt(0)!.toString(16));
  return tokens.join(" ");
}
const folders=["正文","设定","大纲","风格","构思","记忆"];
async function searchableFiles(book:string){
  const root=bookRoot(book),files=new Map<string,string>();
  async function walk(folder:string){
    for(const entry of await listDir(folder?root+"/"+folder:root)){
      if(!visibleName(entry.name)||entry.name==="归档")continue;
      const file=folder?folder+"/"+entry.name:entry.name;
      if(entry.isDirectory() && (folder || folders.includes(file)))await walk(file);
      else if(entry.isFile() && (folder?/\.(md|ya?ml|txt)$/i.test(file):file==="book.yaml"))
        files.set(file,await readText(root+"/"+file));
    }
  }
  await walk("");return files;
}

function updateIndex(db:DatabaseSync,book:string,files:Map<string,string>){
  db.exec(`CREATE TABLE IF NOT EXISTS documents (id INTEGER PRIMARY KEY,book TEXT NOT NULL,file TEXT NOT NULL,raw TEXT NOT NULL,UNIQUE(book,file));
    CREATE VIRTUAL TABLE IF NOT EXISTS bigram_text USING fts5(tokens);
    CREATE TABLE IF NOT EXISTS appearances (doc INTEGER NOT NULL,name TEXT NOT NULL,term TEXT NOT NULL,at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS appearance_names ON appearances(name,doc);
    CREATE INDEX IF NOT EXISTS appearance_docs ON appearances(doc);`);
  db.exec("BEGIN IMMEDIATE");
  try{
    const previous=db.prepare("SELECT id,file,raw FROM documents WHERE book=?").all(book);
    const byFile=new Map(previous.map(r=>[String(r.file),r]));
    const entitySource=files.get("记忆/实体.yaml");
    const entities:Entity[]=entitySource?checkedYaml(entitySource).toJS():[];
    const newNames=(entitySource??"")!==(byFile.get("记忆/实体.yaml")?.raw??"");
    const clearNames=db.prepare("DELETE FROM appearances WHERE doc=?");
    const clearText=db.prepare("DELETE FROM bigram_text WHERE rowid=?");
    const hit=db.prepare("INSERT INTO appearances VALUES(?,?,?,?)");
    for(const row of previous)if(!files.has(String(row.file))){
      clearNames.run(row.id);clearText.run(row.id);db.prepare("DELETE FROM documents WHERE id=?").run(row.id);
    }
    for(const [file,raw] of files){
      const old=byFile.get(file),changed=raw!==old?.raw;
      let id=old?.id;
      if(changed){
        if(old){clearText.run(old.id);db.prepare("UPDATE documents SET raw=? WHERE id=?").run(raw,old.id);}
        else id=db.prepare("INSERT INTO documents(book,file,raw) VALUES(?,?,?)").run(book,file,raw).lastInsertRowid;
        db.prepare("INSERT INTO bigram_text(rowid,tokens) VALUES(?,?)").run(id!,bigrams(raw));
      }
      if(!(changed||newNames) || !/^正文\/[^/]+\/\d+-\d+_.+\.md$/.test(file))continue;
      clearNames.run(id!);
      const region=searchRegions(file,raw).regions.find(r=>r.name==="正文")!;
      const body=raw.slice(region.at,region.end);
      for(const e of entities)for(const term of new Set(namesOf(e))){
        for(let at=body.indexOf(term);at>=0;at=body.indexOf(term,at+1))hit.run(id!,e.名称,term,region.at+at);
      }
    }
    db.exec("COMMIT");
  }catch(e){db.exec("ROLLBACK");throw e;}
}
async function withIndex<T>(book:string,query:(db:DatabaseSync,files:Map<string,string>)=>T):Promise<T>{
  const files=await searchableFiles(book),dir=getPaths().data,file=await checkedPath(dir,"index.db");
  await mkdir(dir,{recursive:true});
  function run(){
    const db=new DatabaseSync(file);
    try{updateIndex(db,book,files);return query(db,files);}finally{db.close();}
  }
  try{return run();}catch(e){
    if(![11,26].includes((e as {errcode:number}).errcode))throw e;
    await unlink(file);return run();
  }
}
export interface SearchHit {file:string;scene:string;section:string;line:number;left:string;right:string;at:number;term:string}
export async function searchSnapshot(book:string,terms:string[]){
  const queries=[...new Set(terms.filter(t=>t.trim()))];
  return withIndex(book,(db,files)=>{
    const hits:SearchHit[]=[];
    for(const term of queries){
      const tokens=bigrams(Array.from(term).slice(0,12).join(""));
      const docs=tokens?db.prepare("SELECT file,raw FROM documents WHERE book=? AND id IN (SELECT rowid FROM bigram_text WHERE bigram_text MATCH ?) ORDER BY file").all(book,'"'+tokens+'"'):
        db.prepare("SELECT file,raw FROM documents WHERE book=? AND instr(raw,?)>0 ORDER BY file").all(book,term);
      for(const row of docs){
        const file=String(row.file),raw=String(row.raw),{scene,regions}=searchRegions(file,raw);
        for(const r of regions){
          let start=r.at,line=raw.slice(0,start).split("\n").length;
          for(let at=raw.indexOf(term,start);at>=0 && at+term.length<=r.end;at=raw.indexOf(term,start)){
            line+=raw.slice(start,at).split("\n").length-1;
            hits.push({file,scene,section:r.name,line,term,at,left:raw.slice(Math.max(r.at,at-32),at),right:raw.slice(at+term.length,Math.min(r.end,at+term.length+32))});
            start=at+1;if(raw[at]==="\n")line++;
          }
        }
      }
    }
    return {hits,files};
  });
}
export async function indexedSearch(book:string,terms:string[]):Promise<SearchHit[]>{
  if(!terms.some(t=>t.trim()))return [];
  return (await searchSnapshot(book,terms)).hits;
}
export async function entityAppearances(book:string,name:string){
  return withIndex(book,db=>db.prepare("SELECT d.file,a.term,a.at FROM documents d JOIN appearances a ON a.doc=d.id WHERE d.book=? AND a.name=? ORDER BY d.file,a.at").all(book,name)
    .map(r=>({file:String(r.file),term:String(r.term),at:Number(r.at)})));
}
