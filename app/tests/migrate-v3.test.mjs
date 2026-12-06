import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtemp,mkdir,readFile,rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { parse,stringify } from "yaml";
import { initialStudio } from "./fixtures/initial-studio.mjs";
import { migrateFacts } from "../src/lib/migrate-v3/facts.ts";
import { writingOrigin } from "../src/lib/migrate-v3/provenance.ts";
import { migrateWugangV3 } from "../src/lib/migrate-v3/index.ts";
import { previewMigration,generateMigration,reviewMigration,commitMigration,migrationTasks } from "../src/lib/migrate-v3/workflow.ts";
import { taskFile } from "../src/lib/migrate-v3/tasks.ts";
import { memoryChange } from "../src/lib/postwrite/memory.ts";
import { originScenes } from "../src/lib/postwrite/library.ts";
import { readText,writeText,listHistory,fileModifiedAt } from "../src/lib/store/index.ts";
import { splitFrontMatter,storyBody } from "../src/lib/word-count.ts";
import { channels } from "../src/lib/model/index.ts";
import { emptyMeta,usage } from "../src/lib/model/types.ts";
import { listLogs } from "../src/lib/model/logs.ts";

test("版本号取原序，取代取数值场序；多场出处不拆条，同场异值不得被零长度区间遮掉",()=>{
  const f=(值,出处)=>({主体:"甲",属性:"持有物",值,出处});
  const input=[f("新","10-1"),f("旧","2-2、2-1"),f("有争议","2-1"),
    {主体:"故事时间",属性:"当前",值:"清晨 → 正午",出处:"2-1"},
    {主体:"故事时间",属性:"下一场",值:"三点",出处:"2-1"}];
  const r=migrateFacts(input,["2-1","2-2","10-1"]);
  assert.equal(r.total,r.facts.length+r.moved);
  assert.deepEqual(r.facts.map(f=>f.ID),["E0001","E0002","E0003"]);
  assert.deepEqual(r.facts[1].出处,["2-1","2-2"]);assert.equal(r.facts[1].生效起,"2-1");
  assert.equal(r.facts[1].生效止,"10-1");assert.equal(r.facts[0].生效止,null);
  assert.match(r.conflicts[0],/旧.*有争议/);
  assert.deepEqual(r.story.map(t=>[t.场景,t.开始,t.结束]),[["2-1","清晨","正午"],["2-2",null,null]]);
  assert.match(r.story[1].备注,/预告.*三点/);
  assert.equal(migrateFacts([input[0],input[1]],[]).facts[0].取代,"E0002");
});

test("写作来源用所选稿而不是最后一个模型；未采用、无证据、旧对话三者区分",()=>{
  const file="books/wugang/正文/第01卷/005-1_入册.md";
  const log=(text,model)=>({key:model,log:{purpose:"生成正文",channel:"claude",model,blocks:[{name:"本场节拍",sources:[file]}],text}});
  const scene={number:"5-1",file,body:"采用的稿子。"},logs=[log("未采用的稿子。","opus"),log(scene.body,"sonnet")];
  assert.match(writingOrigin(scene,logs).channel,/Claude.*sonnet/);
  assert.equal(writingOrigin({...scene,body:""},logs).channel,"尚未定稿");
  assert.equal(writingOrigin(scene,[]).channel,"来源待核对");
  assert.equal(writingOrigin({...scene,number:"4-2"},[]).channel,"对话（v1 之前）");
});

test("旧抽取提案在 v3 台账写成版本，保留旧值和数组出处；旧格式仍按原方式读取",()=>{
  const first={主体:"甲",属性:"持有物",值:"伞",出处:"1-1"};
  const raw=stringify(migrateFacts([first],[]).facts);
  const changed=memoryChange(raw,{table:"事实",fields:{...first,操作:"修改",原值:"伞",值:"书",出处:"2-1"}},"2-1");
  const [old,next]=parse(changed.source);assert.equal(old.值,"伞");assert.equal(old.生效止,"2-1");
  assert.equal(next.取代,old.ID);assert.deepEqual(next.出处,["2-1"]);assert.equal(next.锁定,false);
  assert.deepEqual(originScenes("事实",{出处:"2-1、2-2"}),originScenes("事实",{出处:["2-1","2-2"]}));
});

async function fixture(t){
  const dir=await mkdtemp(path.join(tmpdir(),"novel-m11-")),previous=process.env.NOVEL_STUDIO_ROOT;
  process.env.NOVEL_STUDIO_ROOT=dir;
  t.after(async()=>{
    if(previous===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=previous;
    assert.equal(path.dirname(path.resolve(dir)),path.resolve(tmpdir()));
    if(process.platform==="win32")execFileSync("powershell.exe",["-NoProfile","-Command","Remove-Item -LiteralPath $env:NOVEL_MIGRATION_TEST -Recurse -ErrorAction Stop"],{env:{...process.env,NOVEL_MIGRATION_TEST:dir},windowsHide:true});
    else await rm(dir,{recursive:true});
  });
  await initialStudio(dir);await mkdir(path.join(dir,"docs"));
  await writeText("books/wugang/设定/人物/其他.md","| **老周** | 校对 |\n| **老钱** | 领班 |\n");
  await writeText("books/wugang/设定/人物/许砚.md","许砚，曾被称作红笔。");
  return dir;
}
const root="books/wugang/",read=f=>readText(root+f),scene="正文/第01卷/001-1_补白.md";

test("迁移演练：47 条对账、原件/正文/注释、模板隔离、重复运行不触碰书稿和历史",async t=>{
  const dir=await fixture(t);
  t.mock.method(channels.claude,"call",()=>assert.fail("迁移不应调用模型"));
  const old=await read(scene),facts=await read("记忆/事实.yaml"),oldVersion=new Date(await fileModifiedAt(root+scene)).toISOString();
  const result=await migrateWugangV3();
  assert.deepEqual([result.total,result.facts,result.moved],[47,41,6]);
  assert.equal(await read("归档/v3迁移前/"+scene),old);
  assert.equal(await read("归档/v3迁移前/记忆/事实.yaml"),facts);
  assert.equal(splitFrontMatter(await read(scene)).rest,splitFrontMatter(old).rest);
  assert.equal(parse(await read("记忆/场景摘要.yaml"))[0].依据版本,oldVersion);
  assert.equal(new Date(await fileModifiedAt(root+scene)).toISOString(),oldVersion);
  const entities=parse(await read("记忆/实体.yaml"));
  assert.equal(entities.find(e=>e.名称==="老钱").设定文件,"设定/人物/其他.md");
  assert.ok(!entities.some(e=>e.名称==="故事时间"));
  assert.ok(parse(await read("记忆/伏笔.yaml")).every(r=>r.埋设原文===""));
  const tasks=await migrationTasks("wugang");
  assert.ok(tasks.some(t=>t.类别==="故事时间" && t.对象==="4-1"));
  assert.equal(tasks.filter(t=>t.类别==="章摘要").length,4);
  assert.deepEqual(Object.keys(parse((await readText("_shared/新书模板/book.yaml")).replace(/\{(?:id|书名|一句话|类型)\}/g,'""')).状态字段),["通用"]);
  assert.match(await readFile(path.join(dir,"docs/v3迁移核对报告.md"),"utf8"),/47 条 = 版本化事实 41 条/);
  const history=await listHistory(root+scene);
  assert.ok((await migrateWugangV3()).already);
  assert.deepEqual(await listHistory(root+scene),history);assert.deepEqual(await listLogs("wugang"),[]);
});

test("迁移章摘要用正文模型、其他补录用抽取模型；编辑、拒绝、原句校验、来源变更及版本留存",async t=>{
  await fixture(t);await migrateWugangV3();
  let answer="";
  t.mock.method(channels.claude,"call",async c=>{
    assert.equal(c.model,c.purpose==="章摘要"?"opus":"sonnet");assert.equal(c.effort,"medium");
    return {text:answer,usage:usage(c,answer),meta:emptyMeta()};
  });
  async function draft(kind,key,modelFields){
    const p=await previewMigration("wugang",kind,key);
    assert.ok(p.blocks.every(b=>b.sources.every(f=>f.startsWith(root)||f.startsWith("_shared/"))));
    answer=stringify({...modelFields,依据:"来自定稿"});
    const r=await generateMigration("wugang",p.id,randomUUID());
    return {id:p.id,fields:r.draft};
  }
  async function decide(item,fields=item.fields,reject=false){
    const p=reviewMigration("wugang",item.id,fields,reject);assert.ok(p.diffs.length);
    await commitMigration("wugang",item.id,p.token);
  }
  const alias=await draft("实体别名","许砚",{别名:["红笔"]});
  assert.deepEqual(parse(await read("记忆/实体.yaml")).find(e=>e.名称==="许砚").别名,[]);
  await decide(alias,{别名:"红笔、砚子"});
  assert.deepEqual(parse(await read("记忆/实体.yaml")).find(e=>e.名称==="许砚").别名,["红笔","砚子"]);
  const time=await draft("故事时间","4-1",{开始:"正午",结束:"",备注:"紧接上一场"});await decide(time);
  assert.equal(parse(await read("记忆/故事时间.yaml")).find(t=>t.场景==="4-1").开始,"正午");
  const clue=await draft("伏笔埋设原文","F01",{埋设原文:"不是正文"});
  assert.throws(()=>reviewMigration("wugang",clue.id,clue.fields),/找不到/);
  const quote=storyBody(await read(scene)).split(/\r?\n/)[0];await decide(clue,{埋设原文:quote});
  assert.equal(parse(await read("记忆/伏笔.yaml"))[0].埋设原文,quote);
  const rejected=await draft("伏笔埋设原文","F02",{埋设原文:"找不到"});
  const before=await read("记忆/伏笔.yaml");await decide(rejected,rejected.fields,true);
  assert.equal(await read("记忆/伏笔.yaml"),before);
  assert.equal(parse(await read(taskFile)).find(t=>t.对象==="F02").状态,"不采纳");
  const chapter={情节推进:"送来讣告。",人物变化:"主角开始追查。",章末钩子:"落笔之前。"};
  const summary=await draft("章摘要","1",chapter);await decide(summary);
  const record=parse(await read("记忆/章摘要.yaml"))[0];
  assert.deepEqual(Object.keys(record.依据版本),["1-1","1-2"]);assert.equal(record.章末钩子,chapter.章末钩子);
  const stale=await draft("故事时间","1-2",{开始:"一点",结束:"",备注:""}),proposal=reviewMigration("wugang",stale.id,stale.fields);
  const changed="正文/第01卷/001-2_缺格.md";await writeText(root+changed,(await read(changed))+"\n");
  await assert.rejects(commitMigration("wugang",stale.id,proposal.token),/已变化/);
  assert.equal(parse(await read(taskFile)).find(t=>t.对象==="1-2").状态,"待确认");
  assert.equal((await listLogs("wugang")).length,6);
});
