import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { cp,mkdir,readFile,writeFile,realpath,rm,lstat } from "node:fs/promises";
import { parseArgs } from "node:util";
import { bookRoot,checkedYaml } from "../src/lib/store/library.ts";
import { studioPath } from "../src/lib/store/paths.mjs";
import { findScene } from "../src/lib/desk/index.ts";
import { sceneNumber,sceneContent } from "../src/lib/desk/format.ts";
import { factsAtScene } from "../src/lib/entities/facts.ts";
import { compareScenes } from "../src/lib/migrate-v3/facts.ts";
import { insertEntry,setField } from "../src/lib/postwrite/yaml.ts";

const marker=".巡检测试副本";
async function removeCopy(target,books,id){
  const resolved=await realpath(target),parent=await realpath(books);
  if(path.dirname(resolved)!==parent || path.basename(resolved)!==id || await readFile(path.join(resolved,marker),"utf8")!==id)
    throw Error("不是本工具生成的测试副本，未删除。");
  if(process.platform==="win32")execFileSync("powershell.exe",["-NoProfile","-NonInteractive","-Command","Remove-Item -LiteralPath $env:NOVEL_PATROL_COPY -Recurse -ErrorAction Stop"],
    {windowsHide:true,env:{...process.env,NOVEL_PATROL_COPY:resolved}});
  else await rm(resolved,{recursive:true});
}
export async function testBook(args){
  const {values:v}=parseArgs({args,options:{id:{type:"string",default:"wugang-test"},clean:{type:"boolean"},fact:{type:"string",default:"2-1"},alias:{type:"string",default:"3-1"},time:{type:"string",default:"4-1"}}});
  const id=v.id;
  if(id==="wugang")throw Error("不能使用原书编号。");
  const books=await studioPath("books"),target=await studioPath(bookRoot(id),true);
  if(v.clean){await removeCopy(target,books,id);return ["已删除测试副本 "+id+"，原书未改动。"];}
  const spots=[v.fact,v.alias,v.time],chapters=spots.map(s=>sceneNumber(s)[0]);
  if(new Set(chapters).size!==3)throw Error("三处埋雷请选择不同章节。");
  const original=await studioPath("books/wugang");
  const scenes=await Promise.all(spots.map(s=>findScene("wugang",s)));
  if(scenes.some(s=>!s.body))throw Error("埋雷场景须已有正文。");
  try{await mkdir(target);}catch(e){if(e.code==="EEXIST")throw Error("此作品编号已存在，不会覆盖。");throw e;}
  await writeFile(path.join(target,marker),id,{flag:"wx"});
  try{
    await cp(original,target,{recursive:true,preserveTimestamps:true,filter:async f=>{
      if((await lstat(f)).isSymbolicLink())throw Error("原书中含链接，不能安全复制。");
      return path.basename(f)!==marker;
    }});
    const change=async(rel,transform)=>{
      const file=await studioPath(bookRoot(id)+"/"+rel,true);
      await writeFile(file,transform(await readFile(file,"utf8")));
    };
    await change("book.yaml",src=>setField(setField(src,[],"id",id),[],"书名","雾港（巡检测试副本）"));
    let fact;
    await change("记忆/事实.yaml",src=>{
      const rows=checkedYaml(src).toJS(),old=factsAtScene(rows,v.fact,"许砚").find(r=>compareScenes(r.生效起,v.fact)<0);
      if(!old)throw Error("此场之前没有许砚的有效事实，请选择稍后的章节。");
      fact={...old,ID:"E"+String(1+Math.max(...rows.map(r=>Number(r.ID.slice(1))))).padStart(4,"0"),值:"测试异说：与旧记载完全相反",生效起:v.fact,取代:null,出处:[v.fact]};
      return insertEntry(src,[],fact);
    });
    const alias="白塔守钟人";
    await change(scenes[1].file.slice("books/wugang/".length),()=>sceneContent(scenes[1].doc.toString(),scenes[1].body+"\n\n许砚被称作“"+alias+"”。",scenes[1].notes));
    const start="开埠六十七年冬月初七，清晨六点";
    await change("记忆/故事时间.yaml",src=>{
      const rows=checkedYaml(src).toJS(),i=rows.findIndex(r=>r.场景===v.time);
      if(!rows.some(r=>compareScenes(r.场景,v.time)<0 && !r.备注?.includes("回忆")))throw Error("此场之前没有故事时间可供对照。");
      const fields={开始:start,结束:null,备注:"当下发生"};
      return i<0?insertEntry(src,[],{场景:v.time,...fields}):Object.entries(fields).reduce((s,[k,val])=>setField(s,[i],k,val),src);
    });
    return ["已建立 "+id+"，可从书架打开。",v.fact+" 事实冲突："+fact.ID+" 与许砚原有的「"+fact.属性+"」重叠。",v.alias+" 称呼：许砚被称作未登记的“"+alias+"”。",v.time+" 故事时间：倒退至"+start+"。"];
  }catch(e){await removeCopy(target,books,id);throw e;}
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)
  testBook(process.argv.slice(2)).then(lines=>console.log(lines.join("\n"))).catch(e=>{console.error("测试副本操作未完成："+e.message);process.exitCode=1;});
