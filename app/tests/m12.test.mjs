import assert from "node:assert/strict";
import { test } from "node:test";
import path from "node:path";
import { tmpdir } from "node:os";
import { cp,mkdtemp,readFile,rm,stat,writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { parse,stringify } from "yaml";
import { factsAtScene } from "../src/lib/entities/facts.ts";
import { entityAppearances,indexedSearch } from "../src/lib/entities/search-index.ts";
import { entityTimeline } from "../src/lib/entities/timeline.ts";
import { proposeRename,reviewRename,commitRename } from "../src/lib/entities/rename.ts";
import { versionedChange } from "../src/lib/postwrite/versioned.ts";
import { preparePost,sendPost,checkPost,commitPost } from "../src/lib/postwrite/workflow.ts";
import { getScene } from "../src/lib/desk/index.ts";
import { prepare,sendPreview } from "../src/lib/desk/preview.ts";
import { assembleContext } from "../src/lib/context/index.ts";
import { channels } from "../src/lib/model/index.ts";
import { emptyMeta,usage } from "../src/lib/model/types.ts";
import { readText,writeText,listHistory } from "../src/lib/store/index.ts";
import { sceneContent,sceneParts } from "../src/lib/desk/format.ts";
import { summaryLedger } from "../src/lib/summaries/workflow.ts";
import { parseFeedback } from "../src/lib/desk/feedback.ts";

const studio=fileURLToPath(new URL("../../studio/",import.meta.url)),book="harbor",root="books/"+book+"/";
const folder="正文/第01卷/",chapterFile=folder+"_章节.yaml",sceneFile=folder+"002-1_渡口.md";
const card="设定/人物/许砚.md",reg="记忆/实体.yaml",factFile="记忆/事实.yaml";
const read=file=>readText(root+file),write=(file,s)=>writeText(root+file,s);
const oldFact=(ID,属性,值)=>({ID,主体:"许砚",类型:"状态",属性,值,生效起:"1-1",生效止:null,取代:null,出处:["1-1"],锁定:false});
const baseFacts=[oldFact("E0001","持有物","伞"),oldFact("E0002","位置","北岸"),oldFact("E0003","伤势","手伤")];
const body="许砚合上伞。许砚将伞交给船家，拿起灯。\n\n红笔沿北岸走，并未渡河。他解下绷带。";
const entities=[{名称:"许砚",别名:["红笔"],类型:"人物",设定文件:card,首次出现:"1-1"},
  {名称:"小乙",别名:[],类型:"人物",设定文件:null}];
const rawScene=(status="已通过")=>sceneContent(stringify({场景:"2-1",标题:"渡口",状态:status,节拍摘要:"许砚登岸",节拍:"POV: 红笔\n出场: 小乙\n"}),body);
async function removeOwn(target,directory=false){
  if(process.platform!=="win32")return rm(target,{recursive:directory});
  execFileSync("powershell.exe",["-NoProfile","-Command","Remove-Item -LiteralPath $env:NOVEL_M12_TEST_PATH "+(directory?"-Recurse ":"")+"-ErrorAction Stop"],
    {windowsHide:true,env:{...process.env,NOVEL_M12_TEST_PATH:target}});
}
async function fixture(t){
  const dir=await mkdtemp(path.join(tmpdir(),"novel-m12-")),previous=process.env.NOVEL_STUDIO_ROOT;
  process.env.NOVEL_STUDIO_ROOT=dir;
  t.after(async()=>{
    if(previous===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=previous;
    assert.equal(path.dirname(path.resolve(dir)),path.resolve(tmpdir()));
    await removeOwn(dir,true);
  });
  await cp(path.join(studio,"_shared"),path.join(dir,"studio/_shared"),{recursive:true,filter:f=>path.basename(f)!=="模型设置.yaml"});
  await cp(path.join(dir,"studio/_shared/新书模板"),path.join(dir,"studio",root),{recursive:true});
  await write("book.yaml",stringify({id:book,书名:"试港",当前卷:1,当前揭示层级:"L1",记忆版本:3,状态字段:{通用:["持有物","位置","伤势"],抄书人:["品级"],许砚:["记得的人"]}}));
  await write(reg,stringify(entities));await write(factFile,stringify(baseFacts));
  await write("记忆/伏笔.yaml",stringify([{ID:"F01",内容:"许砚的灯",埋设:"1-1",埋设原文:"许砚合上伞。",状态:"已埋"}]));
  await write("记忆/信息差.yaml",stringify([{信息:"许砚知道渡口",读者得知于:"1-1",主角得知于:"2-1"}]));
  await write(card,"许砚是抄书人。许砚台不是他的名字。\n");
  await write("设定/谜团揭示.yaml",stringify([{层级:"L1",真相:"许砚认识船家",状态:"未揭示",写作暗示:"先看鞋。"}]));
  await write("大纲/第01卷.md","# 卷纲\n许砚过河。\n");
  await write(chapterFile,stringify({卷:1,章节:[{章:2,章名:"渡口",场景:["2-1"],出场:["红笔","小乙"],梗概:"许砚见到了灯"}]}));
  await write(sceneFile,rawScene());
  return dir;
}

test("《雾港》原台账按数字场序和半开区间查询，时间线保留两场出处和收缴取代链",async t=>{
  const dir=await fixture(t);
  await cp(path.join(studio,"books/wugang"),path.join(dir,"studio/books/wugang"),{recursive:true,filter:f=>path.basename(f)!=="归档"});
  const readReal=async name=>parse(await readFile(path.join(dir,"studio/books/wugang/记忆",name+".yaml"),"utf8"));
  const [facts,entities,clues,gaps]=await Promise.all(["事实","实体","伏笔","信息差"].map(readReal));
  const person=entities.find(e=>e.名称==="许砚");
  const holding=id=>factsAtScene(facts,id,person).filter(f=>f.属性==="持有物").map(f=>f.ID);
  for(const id of ["2-1","2-2","3-1"])assert.deepEqual(holding(id),["E0005"]);
  for(const id of ["4-1","4-2","10-1"])assert.deepEqual(holding(id),["E0030"]);
  assert.deepEqual(factsAtScene(facts,"4-1",person,"before").filter(f=>f.属性==="持有物").map(f=>f.ID),["E0005"]);
  assert.ok(factsAtScene(facts,"3-1").some(f=>f.主体!=="许砚"));
  const events=await entityTimeline("wugang",person,facts,clues,gaps);
  for(const id of ["2-1","2-2","4-1"])assert.ok(events.some(e=>e.scene===id && e.detail.startsWith("持有物：")));
  assert.match(events.find(e=>e.scene==="4-1" && e.kind==="状态变化").detail,/讣告样张.* → .*只剩当日晨报和红笔/);
  for(const kind of ["正文出场","伏笔","信息差"])assert.ok(events.some(e=>e.kind===kind));
  const cast=(await getScene("wugang","4-1")).cast.find(s=>s.name==="许砚");
  assert.deepEqual(cast.groups,["通用","抄书人","许砚"]);
  assert.match(cast.fields.find(f=>f.name==="持有物").value,/无字铅坯一枚/);
  assert.equal(cast.fields.find(f=>f.name==="伤势").value,"未记录");
});

test("抽取替身经预览、逐条选择、差异确认才写四种操作、故事时间和新实体；别名归一且引文逐字核对",async t=>{
  await fixture(t);
  const f=(操作,属性,正文原句,extra)=>({操作,主体:"红笔",属性,正文原句,理由:"定稿明确交代。",...extra});
  const result={场景摘要:{场景:"2-1",标题:"渡口",摘要:"许砚收起伞。"},故事时间:{场景:"2-1",开始:"黄昏",结束:null,备注:""},
    建议登记的新实体:[{名称:"铜灯",类型:"物品",别名:["灯"]}],状态核对:[
      {人物:"许砚",字段:["持有物","位置","伤势","品级","记得的人"],结论:"交伞取灯，伤势结束。"},
      {人物:"小乙",字段:["持有物","位置","伤势"],结论:"无正文变化。"}],
    事实:[f("新增","所在","拿起灯。",{主体:"灯",类型:"状态",值:"手里"}),
      f("状态变化","持有物","拿起灯。",{原事实:"E0001",值:"灯"}),
      f("更正","位置","并未渡河。",{原事实:"E0002",值:"北岸渡口"}),
      f("失效","伤势","他解下绷带。",{原事实:"E0003"})],伏笔:[],信息差:[]};
  let answer="\u0060\u0060\u0060yaml\n"+stringify(result)+"\u0060\u0060\u0060\n## 需要你确认\n无";
  t.mock.method(channels.claude,"call",async c=>({text:answer,usage:usage(c,answer),meta:emptyMeta()}));
  const p=await preparePost(book,{purpose:"记忆抽取",chapter:2,sceneId:"2-1"},"claude");
  assert.match(p.blocks.find(b=>b.name==="逐人核对状态字段").text,/小乙[\s\S]*伤势：未记录/);
  const sent=await sendPost(book,p.id,p.blocks.map(b=>b.number),randomUUID());
  assert.equal(sent.result.warning,undefined);
  const items=sent.result.items,accepted=items.map((_,i)=>i),choose=(rows,ids)=>checkPost(book,p.id,{items:rows,accepted:ids});
  assert.ok(choose(items,accepted.filter(i=>items[i].table!=="实体")).errors.some(s=>s.includes("登记")));
  const bad=structuredClone(items);bad.find(r=>r.table==="事实").fields.正文原句="POV: 红笔";
  assert.match(choose(bad,accepted).errors.join(),/正文中找不到/);
  const review=choose(items,accepted);assert.ok(review.token);assert.equal(parse(await read(reg)).length,2);
  await commitPost(book,p.id,review.token);
  assert.equal((await summaryLedger(book)).find(r=>r.kind==="场景摘要"&&r.key==="2-1").status,"已生成","记抽取日期不能使刚确认的场景摘要立即过期");
  const rows=parse(await read(factFile)),[old,corrected,expired,added,next]=rows;
  assert.equal(old.生效止,"2-1");assert.equal(next.取代,old.ID);assert.equal(next.主体,"许砚");
  assert.equal(added.主体,"铜灯");assert.equal(added.生效起,"2-1");assert.deepEqual(added.出处,["2-1"]);
  assert.equal(corrected.生效起,"1-1");assert.equal(corrected.生效止,null);assert.equal(corrected.值,"北岸渡口");
  assert.deepEqual(corrected.变动历史.map(h=>[h.场景,h.原值,h.新值,h.正文原句]),[["2-1","北岸","北岸渡口","并未渡河。"]]);
  assert.equal(expired.生效止,"2-1");assert.ok(!factsAtScene(rows,"2-1").includes(expired));
  assert.equal(parse(await read("记忆/故事时间.yaml"))[0].开始,"黄昏");assert.equal(parse(await read(reg))[2].名称,"铜灯");
  assert.ok((await listHistory(root+factFile)).length);
});

test("回填早先状态不覆盖未来取代链；更正、失效均不能猜旧事实",()=>{
  const old={...baseFacts[0],生效止:"10-1"},later={...old,ID:"E0099",值:"灯",生效起:"10-1",生效止:null,取代:old.ID};
  const change=fields=>versionedChange(stringify([old,later]),{table:"事实",fields:{主体:"红笔",属性:"持有物",正文原句:"书",理由:"收到书",值:"书",...fields}},"2-2",stringify(entities),"收到书");
  const rows=parse(change({操作:"状态变化",原事实:old.ID}).source);
  assert.equal(rows[2].生效止,"10-1");assert.equal(rows[1].取代,rows[2].ID);
  assert.throws(()=>change({操作:"更正",原事实:"E0099"}),/场次/);
  assert.throws(()=>change({操作:"失效"}),/原事实/);
});

test("节拍别名与章纲合并，写作台显示上一场状态；正文预览与实际发送不能漏掉状态块",async t=>{
  await fixture(t);
  const later={...baseFacts[0],ID:"E0004",值:"新灯",生效起:"2-1",取代:"E0001"};
  await write(factFile,stringify([{...baseFacts[0],生效止:"2-1"},...baseFacts.slice(1),later]));
  await write(sceneFile,rawScene("节拍已确认"));
  const cast=(await getScene(book,"2-1")).cast;
  assert.deepEqual(cast.map(s=>s.name),["许砚","小乙"]);
  const req={purpose:"生成正文",chapter:2,sceneId:"2-1"};
  const block=(await assembleContext(book,req)).find(b=>b.name==="出场人物状态");
  assert.match(block.text,/持有物：伞/);assert.doesNotMatch(block.text,/新灯/);assert.equal(block.required,true);
  const p=await prepare(book,req,"claude"),selected=p.blocks.map(b=>b.number);
  t.mock.method(channels.claude,"call",async c=>{assert.match(c.input,/出场人物状态[\s\S]*持有物：伞/);return {text:"候选。",usage:usage(c,"候选。"),meta:emptyMeta()};});
  await assert.rejects(sendPreview(book,p.id,selected.filter(n=>n!==block.number),randomUUID()),/必须带上/);
  await sendPreview(book,p.id,selected,randomUUID(),undefined,{skipEmpty:true,allowLeaks:true});
});

test("全书双字检索、单字、别名出现位置可重建；外部改稿及改别名只影响当前书",async t=>{
  const dir=await fixture(t);
  await writeText("books/neighbor/设定/独有.md","许砚去了邻书。");
  let hits=await indexedSearch(book,["许砚","灯","邻书"]);
  assert.ok(hits.some(h=>h.file===chapterFile));assert.ok(!hits.some(h=>h.term==="邻书"));assert.ok(hits.some(h=>h.term==="灯"));
  const before=await entityAppearances(book,"许砚");assert.deepEqual(before.map(h=>h.term),["许砚","许砚","红笔"]);
  const database=path.join(dir,"data/index.db");assert.ok((await stat(database)).size>0);
  await removeOwn(database);
  assert.deepEqual(await entityAppearances(book,"许砚"),before);assert.ok((await stat(database)).size>0);
  await write(sceneFile,(await read(sceneFile)).replace("红笔沿北岸走","砚子沿北岸走"));
  assert.equal((await entityAppearances(book,"许砚")).length,2);
  await write(reg,stringify([{...entities[0],别名:["砚子"]},entities[1]]));
  assert.equal((await entityAppearances(book,"许砚")).at(-1).term,"砚子");
  await writeFile(database,"损坏的缓存");
  hits=await indexedSearch(book,["砚子"]);assert.ok(hits.some(h=>h.section==="正文"));
});

test("改名覆盖登记表、事实、伏笔、信息差、卡片、章纲、卷纲及谜团；长词逐处选择，改正文仅转批注",async t=>{
  await fixture(t);
  for(const ch of Object.values(channels))t.mock.method(ch,"call",()=>assert.fail("改名不应调用模型"));
  const before=await read(sceneFile),p=await proposeRename(book,"许砚","许舟");
  for(const file of [factFile,"记忆/伏笔.yaml","记忆/信息差.yaml",card,chapterFile,"大纲/第01卷.md","设定/谜团揭示.yaml","book.yaml"])
    assert.ok(p.hits.some(h=>h.file===file),file);
  assert.equal(p.hits.filter(h=>h.file==="记忆/伏笔.yaml").length,1,"埋设原文保持原样");
  assert.ok(p.hits.some(h=>h.section==="场景资料" && h.right.startsWith("登岸")));
  const bodyHits=p.hits.filter(h=>h.section==="正文");
  const selected=p.hits.flatMap((h,i)=>h.right.startsWith("台") || h===bodyHits[0]?[]:[i]);
  const plan=reviewRename(book,p.id,selected,false);
  assert.ok(plan.diffs.some(f=>f.file===reg && /＋\s+- 许砚/.test(f.diff)));
  assert.deepEqual(parse(await read(reg)),entities);
  await commitRename(book,p.id,plan.token);
  const e=parse(await read(reg))[0];
  assert.equal(e.名称,"许舟");assert.deepEqual(e.别名,["红笔","许砚"]);assert.equal(e.设定文件,card);
  assert.match(await read(card),/许舟是抄书人。许砚台/);
  for(const file of [factFile,"记忆/信息差.yaml",chapterFile,"大纲/第01卷.md","设定/谜团揭示.yaml"])
    assert.ok((await read(file)).includes("许舟"),file);
  const source=sceneParts(await read(sceneFile));assert.equal(source.body,sceneParts(before).body);
  const note=parseFeedback(source.notes.反馈问题,{status:"已通过",result:source.notes.反馈结果}).current.annotations[0];
  assert.equal(note.start,body.indexOf("许砚",1));assert.match(note.opinion,/许舟/);
  assert.match(await read("设定/变更记录.md"),/转为批注/);
  assert.equal((await entityAppearances(book,"许舟")).length,3);
  const move=await proposeRename(book,"许舟","沈舟"),preview=reviewRename(book,move.id,[],true);
  await commitRename(book,move.id,preview.token);
  assert.equal(parse(await read(reg))[0].设定文件,"设定/人物/沈舟.md");
  assert.match(await read("设定/人物/沈舟.md"),/许舟是抄书人/);await assert.rejects(read(card));
});

test("改名提案过期或人物卡文件名被占用时整批不写",async t=>{
  await fixture(t);
  const old=await read(reg),p=await proposeRename(book,"许砚","新名");
  const plan=reviewRename(book,p.id,p.hits.map((_,i)=>i),true);
  await write("设定/人物/新名.md","不能覆盖");
  await assert.rejects(commitRename(book,p.id,plan.token),/文件已变化/);
  assert.equal(await read(reg),old);assert.equal(await read("设定/人物/新名.md"),"不能覆盖");
  await write(card,"作者临时改了卡片。");
  const next=reviewRename(book,p.id,p.hits.map((_,i)=>i),false);
  await assert.rejects(commitRename(book,p.id,next.token),/已变化/);
  assert.equal(await read(reg),old);
});
