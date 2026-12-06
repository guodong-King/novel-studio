import { DatabaseSync } from "node:sqlite";
import { mkdir } from "node:fs/promises";
import { namesOf, type Entity } from "./facts.ts";
import { checkedPath,getPaths } from "../store/paths.mjs";
import { bigrams } from "./bigrams.ts";

export function indexableSetting(file:string){
  return file.startsWith("设定/") && /\.(?:md|ya?ml|txt)$/i.test(file) && file!=="设定/谜团揭示.yaml";
}
export function sections(raw:string,file:string){
  const rows:{title:string;path:string[];text:string}[]=[],parents:string[]=[];
  let title=file.split("/").at(-1)!,lines:string[]=[],ancestors:string[]=[];
  function flush(){const text=lines.join("\n").trim();if(text)rows.push({title,path:ancestors,text});}
  let fence="";
  for(const line of raw.split(/\r?\n/)){
    const delimiter=/^ {0,3}(\x60{3,}|~{3,})/.exec(line)?.[1];
    if(fence){
      lines.push(line);
      if(delimiter?.startsWith(fence)&&line.trim()===delimiter)fence="";
      continue;
    }
    if(delimiter)fence=delimiter;
    const h=/^(#{1,6})[ \t]+(.+?)\s*$/.exec(line);
    if(h){flush();lines=[];title=h[2];parents.length=h[1].length-1;parents.push(title);ancestors=parents.filter(Boolean);}
    lines.push(line);
  }
  flush();return rows;
}
const segmenter=new Intl.Segmenter("zh",{granularity:"word"});
export function keywords(text:string){
  return [...new Set([...Array.from(segmenter.segment(text)).filter(s=>s.isWordLike).map(s=>s.segment),
    ...Array.from(text.matchAll(/[“「《]([^”」》\n]{2,16})[”」》]/g),m=>m[1])])].filter(t=>t.length>=2&&!/^(?:本章|本场|场景|人物|地点|时间|视角|目标|必须|包含|风格|侧重|一个|不是|什么|没有|自己|已经|这个|那里|他们|时候|出现|最后|不能|之后|POV|scene|\d+)$/.test(t));
}
export function indexSections(db:DatabaseSync,book:string,files:Map<string,string>,entities:Entity[]){
  db.exec(`CREATE TABLE IF NOT EXISTS setting_sources(book TEXT,file TEXT,raw TEXT,names TEXT,PRIMARY KEY(book,file));
    CREATE TABLE IF NOT EXISTS setting_sections(id INTEGER PRIMARY KEY,book TEXT,file TEXT,title TEXT,path TEXT,body TEXT,entities TEXT);
    CREATE INDEX IF NOT EXISTS section_book ON setting_sections(book,file);
    CREATE VIRTUAL TABLE IF NOT EXISTS setting_terms USING fts5(tokens);`);
  const old=db.prepare("SELECT file,raw,names FROM setting_sources WHERE book=?").all(book);
  const names=JSON.stringify(entities.map(e=>[e.名称,namesOf(e)]));
  const previous=new Map(old.map(r=>[String(r.file),r]));
  for(const file of new Set([...previous.keys(),...files.keys()])){
    const raw=files.get(file),saved=previous.get(file);
    if(saved?.raw===raw && saved?.names===names)continue;
    db.prepare("DELETE FROM setting_terms WHERE rowid IN (SELECT id FROM setting_sections WHERE book=? AND file=?)").run(book,file);
    db.prepare("DELETE FROM setting_sections WHERE book=? AND file=?").run(book,file);
    db.prepare("DELETE FROM setting_sources WHERE book=? AND file=?").run(book,file);
    if(raw===undefined)continue;
    db.prepare("INSERT INTO setting_sources VALUES(?,?,?,?)").run(book,file,raw,names);
    for(const s of sections(raw,file)){
      const hits=entities.filter(e=>namesOf(e).some(n=>s.text.includes(n))).map(e=>e.名称);
      const id=db.prepare("INSERT INTO setting_sections(book,file,title,path,body,entities) VALUES(?,?,?,?,?,?)")
        .run(book,file,s.title,JSON.stringify(s.path),s.text,JSON.stringify(hits)).lastInsertRowid;
      db.prepare("INSERT INTO setting_terms(rowid,tokens) VALUES(?,?)").run(id,bigrams(s.text));
    }
  }
}
export type SettingSection={file:string;title:string;path:string[];text:string;entities:string[];term:string};
export async function settingSections(book:string,files:Map<string,string>,entities:Entity[],query:string):Promise<SettingSection[]>{
  const dir=getPaths().data;
  await mkdir(dir,{recursive:true});
  const db=new DatabaseSync(await checkedPath(dir,"index.db"));
  try{
    db.exec("BEGIN IMMEDIATE");
    indexSections(db,book,files,entities);
    const terms=new Map<number,string>();
    const find=db.prepare("SELECT id FROM setting_sections WHERE book=? AND id IN (SELECT rowid FROM setting_terms WHERE setting_terms MATCH ?)");
    for(const term of keywords(query).sort((a,b)=>b.length-a.length)){
      for(const r of find.all(book,'"'+bigrams(term)+'"'))if(!terms.has(Number(r.id)))terms.set(Number(r.id),term);
    }
    const rows=db.prepare("SELECT * FROM setting_sections WHERE book=? ORDER BY file,id").all(book);
    db.exec("COMMIT");
    return rows.map(r=>({file:String(r.file),title:String(r.title),path:JSON.parse(String(r.path)),text:String(r.body),entities:JSON.parse(String(r.entities)),term:terms.get(Number(r.id))??""}));
  }finally{db.close();}
}
