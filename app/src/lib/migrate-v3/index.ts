import { stringify } from "yaml";
import { stat } from "node:fs/promises";
import { studioPath } from "../store/paths.mjs";
import { manuscript } from "../manuscript.ts";
import { editSceneFields } from "../desk/format.ts";
import { listDir,readText,writeBatch,type BatchEntry } from "../store/index.ts";
import { archiveMigrationInputs } from "../store/migration-archive.ts";
import { checkedYaml } from "../store/library.ts";
import { readOptional } from "../impact/records.ts";
import { writeImportDoc } from "../import/write-doc.ts";
import { listLogs,readLog } from "../model/logs.ts";
import { compareScenes,migrateFacts,type LegacyFact } from "./facts.ts";
import { collectEntities } from "./entities.ts";
import { writingOrigin } from "./provenance.ts";
import { migrationReport } from "./report.ts";
import { taskFile,type MigrationTask,type TaskKind } from "./tasks.ts";

const root="books/wugang/",template="_shared/新书模板/",archive="v3迁移前",report="v3迁移核对报告.md";
const config=(wugang:boolean)=>`
# 记忆台账采用版本化事实。状态按书定义，未记载不等于没有。
记忆版本: 3
状态字段:
  通用: [位置, 伤势, 持有物]
${wugang?"  抄书人: [品级, 已誊抄的篇, 失控阶段]\n  许砚: [忘记他的人, 仍记得他的人]\n":""}# 可填「设定文件 / 小节标题」，每次生成均带入。
常驻设定: []
# 盲评通过前用全量；份额和预算比例均为百分数。
检索设置:
  模式: 全量
  预算比例: 50
  召回助手: false
  份额: {人物: 15, 范文: 5, 设定节选: 15, 事实与信息差: 10, 伏笔: 10, 前情: 30, 摘要层: 10, 近期反馈: 5}
# 摘要目标篇幅，单位为字；场景摘要给出范围。
摘要篇幅: {场景: [100, 200], 章: 300, 卷: 1500, 部: 3000, 全书: 2000}
# 规划资料中，场景摘要超过这个字数时优先使用上层摘要。
场景摘要替换阈值: 12000
`;
export async function migrateWugangV3(){
  const read=(f:string)=>readText(root+f);
  if(await readOptional(root+taskFile)!==null){
    if(Number(checkedYaml(await read("book.yaml")).get("记忆版本"))!==3)throw Error("迁移清单已存在，但作品版本不符，请核对原件。");
    return {already:true} as const;
  }
  const changes:BatchEntry[]=[];
  function put(file:string,before:string|null,after:string){changes.push({file,before,after});}
  const originals=new Map<string,string>();
  for(const f of ["事实","伏笔","信息差","场景摘要"])originals.set(f,await read("记忆/"+f+".yaml"));
  const rows=(k:string)=>checkedYaml(originals.get(k)!).toJS();
  const output=(k:string,value:unknown)=>{
    const old=originals.get(k)??null,comment=old?.match(/^(?:#[^\n]*\n)+/)?.[0]??"";
    put(root+"记忆/"+k+".yaml",old,comment+stringify(value,{lineWidth:0}));
  };
  const chapters=(await manuscript("wugang")).flatMap(v=>v.chapters);
  const scenes=chapters.flatMap(c=>c.scenes).sort((a,b)=>compareScenes(a.number,b.number));
  const data=migrateFacts(rows("事实") as LegacyFact[],scenes.map(s=>s.number));
  const cards=new Map<string,string>();
  for(const e of await listDir(root+"设定/人物"))if(e.isFile()&&e.name.endsWith(".md")){
    const file="设定/人物/"+e.name;cards.set(file,await read(file));
  }
  const clues:Record<string,unknown>[]=rows("伏笔");
  const entities=collectEntities(cards,rows("事实"),clues,rows("信息差"),scenes);
  output("事实",data.facts);output("故事时间",data.story);output("实体",entities.rows);
  output("伏笔",clues.map(r=>({...r,埋设原文:""})));output("章摘要",[]);
  const logs=await Promise.all((await listLogs("wugang")).filter(l=>l.purpose==="生成正文"&&!l.error).map(async l=>({key:l.key,log:await readLog("wugang",l.key)})));
  const origins=[],dates=new Map<string,string>();
  for(const scene of scenes){
    const file=root+scene.file,source=await readText(file);
    const {atimeMs,mtimeMs}=await stat(await studioPath(file));
    dates.set(scene.number,new Date(mtimeMs).toISOString());
    const origin=writingOrigin({...scene,file},logs);
    origins.push({id:scene.number,...origin});
    changes.push({file,before:source,after:editSceneFields(source,{写作通道:origin.channel}),preserveTimes:{atime:atimeMs/1000,mtime:mtimeMs/1000}});
  }
  const summaryDates=new Map<string,string>();
  output("场景摘要",rows("场景摘要").map((r:{场景:string})=>{
    const version=dates.get(r.场景);if(!version)throw Error("场景摘要没有对应场景："+r.场景);
    summaryDates.set(r.场景,version);return {...r,依据版本:version};
  }));
  const tasks:MigrationTask[]=[];
  function pending(kind:TaskKind,ids:string[]){for(const id of ids)tasks.push({类别:kind,对象:id,状态:"待确认"});}
  pending("故事时间",scenes.filter(s=>!data.story.some(t=>t.场景===s.number && t.开始)).map(s=>s.number));
  pending("伏笔埋设原文",clues.filter(r=>r.状态!=="计划").map(r=>String(r.ID)));
  pending("实体别名",entities.rows.map(r=>r.名称));
  pending("章摘要",chapters.filter(c=>c.scenes.length && c.scenes.every(s=>s.status==="已通过" && s.body) &&
    c.declared?.every(id=>c.scenes.some(s=>s.number===id))!==false).map(c=>String(c.number)));
  const placeholders=["记忆/卷摘要/.gitkeep","记忆/部快照/.gitkeep","巡检/.gitkeep"];
  for(const f of placeholders)put(root+f,null,"");
  for(const prefix of [root,template]){
    const file=prefix+"book.yaml",before=await readText(file);
    if(!/^记忆版本: 3\s*$/m.test(before))put(file,before,before.trimEnd()+"\n"+config(prefix===root));
  }
  for(const file of [...placeholders,"记忆/章摘要.yaml","记忆/实体.yaml","记忆/故事时间.yaml"]){
    if(await readOptional(template+file)===null)put(template+file,null,file.endsWith(".yaml")?"[]\n":"");
  }
  put(root+taskFile,null,stringify(tasks));
  const reportText=migrationReport(data,entities,origins,tasks,summaryDates);
  await archiveMigrationInputs("wugang",archive,changes.filter(c=>c.before!==null).map(c=>c.file));
  // 核对报告先落盘；所有作品变更（含完成清单）再由同一个带回滚的批次发布。
  await writeImportDoc(report,reportText);
  await writeBatch(changes);
  return {already:false,total:data.total,facts:data.facts.length,moved:data.moved,conflicts:data.conflicts,pending:tasks.length} as const;
}
