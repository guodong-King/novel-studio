import assert from "node:assert/strict";
import {test,before,after} from "node:test";
import {mkdtemp,readFile,rm,mkdir,writeFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import path from "node:path";
import {tmpdir} from "node:os";
import {parse,stringify} from "yaml";
import {readText,writeText,writeBatch,listHistory,readHistory} from "../src/lib/store/index.ts";
import {sceneContent,sceneParts} from "../src/lib/desk/format.ts";
import {chapterPlan,volumeChecks,volumeRules} from "../src/lib/outline/fields.ts";
import {loadOutline,lookup,front} from "../src/lib/outline/tree.ts";
import {editNode} from "../src/lib/outline/edit.ts";
import {structure} from "../src/lib/outline/structure.ts";
import {openOutline,previewExpansion,generateExpansion,reviewExpansion,commitExpansion,parseTable} from "../src/lib/outline/planning.ts";
import {assemblePackage} from "../src/lib/context/index.ts";
import {missingInBeats} from "../src/lib/outline/beat-check.ts";
import {channels} from "../src/lib/model/index.ts";
import {usage,emptyMeta} from "../src/lib/model/types.ts";
import {listLogs} from "../src/lib/model/logs.ts";
import {guardPlanningDocument} from "../src/lib/outline/document-lock.ts";
import {memoryChange} from "../src/lib/postwrite/memory.ts";
import {parseMemory} from "../src/lib/postwrite/formats.ts";
import {hookState,originScenes} from "../src/lib/postwrite/library.ts";
import {adoptBeats,saveBeat} from "../src/lib/desk/index.ts";

const previous=process.env.NOVEL_STUDIO_ROOT;
let temp;
const ix="正文/第01卷/_章节.yaml",ledger="记忆/伏笔.yaml",whole="大纲/全书.md",part="大纲/第01部.md",vol="大纲/第01卷-校样.md";
const volume="揭示层级：只揭示 L1。L2 只暗示。\n| 段 | 章 | 内容 |\n|---|---|---|\n| 起 | 1～5 | 相遇 |\n| 承 | 6～7 | 起疑 |\n| 合 | 8～10 | 解开 |\n";
const file=(book,f)=>"books/"+book+"/"+f;
const scope={start:6,end:10,count:2,confirmed:false};
const plan=n=>chapterPlan({章名:"章名"+n,段:n<6?"起":n<=7?"承":"合",功能:["铺垫"],梗概:"旧梗概"+n,风格侧重:"悬疑",轻重:"中",出场:["甲"],揭示:"L1",章末钩子:"谜面",计划字数:3100},n);
const scene=(n,number=1)=>"正文/第01卷/"+String(n).padStart(3,"0")+"-"+number+"_校对.md";
const fence=obj=>"\x60\x60\x60yaml\n"+stringify(obj)+"\x60\x60\x60\n";
const newClue=(id,plant,recover=null)=>({临时编号:id,内容:"潮线下多了一行字",重要度:"高",关联谜团:"L2",计划埋设章:plant,
  计划推进章:[],计划回收章:recover,依据:"海图设定中的潮线，呼应 F01"});
test("新伏笔表校验临时编号、必填字段与章号；不接受伪造 F 号或未定义的引用",()=>{
  const clue=newClue("新1",7,10),row={...plan(7),伏笔:{新埋:["新1"],推进:["F01"],回收:[]},依据:"潮线"};
  const table=(clues=[clue],r=row)=>parseTable(fence({提案:[r],计划新伏笔:clues,整卷检查:"需核对回收"}),"卷","L1",new Set(["F01"]));
  assert.deepEqual(table().clues,[clue]);
  assert.equal(table([{...clue,关联谜团:null}]).clues[0].关联谜团,"");
  assert.throws(()=>table([clue,clue]),/重复/);
  assert.throws(()=>table([{...clue,临时编号:"F02"}]),/临时编号/);
  assert.throws(()=>table([{...clue,依据:""}]),/依据/);
  assert.throws(()=>table([{...clue,依据:"未经登记的 F99"}]),/依据.*F99/);
  assert.throws(()=>table([{...clue,计划推进章:[-1]}]),/推进章/);
  assert.throws(()=>table([]),/第 7 章.*新1/);
  assert.throws(()=>table([clue],{...row,伏笔:{...row.伏笔,推进:["F02"]}}),/F02.*不是本书已有/);
});
before(async()=>{
  temp=await mkdtemp(path.join(tmpdir(),"novel-outline-"));process.env.NOVEL_STUDIO_ROOT=temp;
  for(const t of ["展开章纲","展开部卷","起草节拍"]){
    const f="_shared/提示词模板/"+t+".md";await writeText(f,await readFile(new URL("../../studio/"+f,import.meta.url),"utf8"));
  }
  await writeText("_shared/通用写作规则.md","通用规则");
});
after(async()=>{
  if(previous===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=previous;
  assert.equal(path.dirname(temp),path.resolve(tmpdir()));
  if(process.platform==="win32")execFileSync("powershell.exe",["-NoProfile","-Command","Remove-Item -LiteralPath $env:NOVEL_OUTLINE_TEST_DIR -Recurse -ErrorAction Stop"],{env:{...process.env,NOVEL_OUTLINE_TEST_DIR:temp},windowsHide:true});
  else await rm(temp,{recursive:true});
});
async function fixture(book){
  const rows=Array.from({length:8},(_,i)=>{
    const n=i+1;return {...plan(n),状态:n<=6?"已确认":"草案",场景:[n+"-1"],按章审校:null,备注:"保留作者备注 "+n};
  });
  rows[5].伏笔.推进=["F01"];
  const files={ "book.yaml":"书名: 校样\n当前卷: 1\n当前揭示层级: L1\n默认写作模型: claude\n",
    [whole]:"---\n状态: 草案\n卷所属部: {1: 1}\n---\n全书线索\n",
    [part]:"---\n状态: 已确认\n---\n第一部方向\n",[vol]:"---\n状态: 已确认\n---\n"+volume,
    [ix]:stringify({卷:1,卷名:"校样",章节:rows}).replace("章名: 章名1","章名: 章名1 # 行内批注").replaceAll("\n","\r\n"),
    [ledger]:stringify([{ID:"F01",内容:"红笔",状态:"已埋",计划推进章:[6,7],计划回收章:3},{ID:"F02",内容:"旧纸",状态:"已埋",计划推进章:[8],计划回收章:8},
      {ID:"F03",状态:"已回收",计划回收章:2},{ID:"F04",状态:"已埋",计划推进章:[6],计划回收章:6}]),
    "记忆/场景摘要.yaml":"- 场景: 1-1\n  摘要: 摘要专用线索\n","设定/谜团揭示.yaml":"- 层级: L4\n  真相: 仅规划知道的答案\n",
    "设定/人物/甲.md":"人物条目","记忆/信息差.yaml":"[]","记忆/事实.yaml":"[]","风格/风格画像.md":"画像","风格/范文库.md":"范文"};
  for(const n of rows.map(r=>r.章)){
    const id=n+"-1",beat=stringify({scene:id,标题:"校对",必须包含:"红笔"});
    files[scene(n)]=sceneContent(stringify({场景:id,标题:"校对",状态:n<6?"已通过":"节拍已确认",节拍:beat}),n<6?"机密正文专用句。":"");
  }
  for(const [f,src] of Object.entries(files))await writeText(file(book,f),src);
  return files;
}
const tree=book=>loadOutline(book);
const mutate=async(book,key,command)=>structure(await tree(book),key,command);
const read=(book,f)=>readText(file(book,f));

test("五层树、字数、自动状态与独立锁定；到期必须有已通过的正文",async()=>{
  const b="outline-tree";await fixture(b);
  let s=await tree(b);
  assert.equal(s.tree.children[0].children[0].children.length,8);
  for(let i=1;i<=5;i++){const c=lookup(s,"章"+i);assert.equal(c.display,"已完成");assert.equal(c.words,8);assert.equal(c.passed,1);assert.ok(c.started);}
  assert.deepEqual(lookup(s,"章3").due,["F01"]);assert.deepEqual(lookup(s,"章2").due,[]);
  const six=lookup(s,"章6");assert.equal(six.display,"已确认");assert.equal(six.words,0);assert.deepEqual(six.due,[]);assert.equal(s.tree.display,"写作中");
  assert.deepEqual(six.threads.map(r=>[r.id,r.action,r.source]),[["F01","推进","章纲与账本"],["F04","推进","仅账本"],["F04","回收","仅账本"]]);
  await editNode(s,"章3",{op:"state",state:"已锁定"});s=await tree(b);
  assert.equal(lookup(s,"章3").state,"已锁定");assert.equal(lookup(s,"章3").display,"已完成");
  await assert.rejects(editNode(s,"章3",{op:"edit",plan:plan(3)}),/锁定/);
  const src=await read(b,scene(6));await writeText(file(b,scene(6)),src.replace("状态: 节拍已确认","状态: 待审").replace("## 自检","初稿\n\n## 自检"));
  const pending=lookup(await tree(b),"章6");assert.equal(pending.display,"写作中");assert.ok(pending.started);assert.deepEqual(pending.due,[]);
});
test("编辑章纲只替换改动字段，冲突整批拒绝；方向解锁必须留原因",async()=>{
  const b="outline-edit",files=await fixture(b);
  const s=await tree(b);await editNode(s,"章6",{op:"edit",plan:{...plan(6),伏笔:lookup(s,"章6").plan.伏笔,梗概:"全新梗概"}});
  assert.equal(await read(b,ix),files[ix].replace("旧梗概6","全新梗概"));
  await assert.rejects(editNode(s,"章7",{op:"edit",plan:plan(7)}),/文件已变化/);
  for(const [k,f] of [["全书0",whole],["部1",part]]){
    await editNode(await tree(b),k,{op:"state",state:"已锁定"});
    const locked=await tree(b);await assert.rejects(editNode(locked,k,{op:"edit",body:"绕过锁定"}),/锁定/);
    await assert.rejects(editNode(locked,k,{op:"state",state:"已确认"}),/解锁原因/);
    await editNode(locked,k,{op:"state",state:"已确认",reason:"人物结尾调整"});assert.equal(front(await read(b,f)).meta.状态,"已确认");
  }
  assert.equal((await read(b,"设定/变更记录.md")).match(/人物结尾调整/g).length,2);
});
test("插入、调换、删除未动笔章同步计划、场号、文件名和节拍头，不改已写章",async()=>{
  const b="outline-order",files=await fixture(b);
  await mutate(b,"章7",{op:"insert",name:"插入章"});
  let s=await tree(b);assert.equal(lookup(s,"章7").plan.章名,"插入章");assert.equal(lookup(s,"章8").plan.章名,"章名7");
  assert.deepEqual(s.ledger[0].计划推进章,[6,8]);assert.equal(s.ledger[1].计划回收章,9);
  assert.equal(sceneParts(await read(b,scene(8))).doc.get("场景"),"8-1");assert.equal(parse(sceneParts(await read(b,scene(8))).doc.get("节拍")).scene,"8-1");
  assert.deepEqual(parse(await read(b,ix)).章节.at(-1).场景,["9-1"]);
  await mutate(b,"章8",{op:"up"});s=await tree(b);
  assert.equal(lookup(s,"章7").plan.章名,"章名7");assert.deepEqual(s.ledger[0].计划推进章,[6,7]);
  await mutate(b,"章8",{op:"delete"});s=await tree(b);assert.equal(s.ledger[1].计划回收章,8);
  assert.deepEqual(s.ledger[1].计划推进章,[8]);assert.equal(await read(b,scene(3)),files[scene(3)]);
  for(const op of ["insert","delete","down","split","merge"])await assert.rejects(mutate(b,"章5",{op,name:"不能写",first:"前",second:"后"}),/已有正文/);
  await mutate(b,"章8",{op:"delete"});s=await tree(b);assert.equal(s.ledger[1].计划回收章,null);assert.deepEqual(s.ledger[1].计划推进章,[]);
  assert.ok((await read(b,ix)).includes("章名: 章名1 # 行内批注\r\n"));
});
test("拆分、合并含场景的未写章，跨章场号与账本同步；新增场和场内顺序",async()=>{
  const b="outline-split";await fixture(b);
  await mutate(b,"章6",{op:"split",name:"分章",first:"前半",second:"后半"});
  assert.equal(lookup(await tree(b),"章7").plan.梗概,"后半");
  await mutate(b,"章7",{op:"add",name:"尾声"});await mutate(b,"章6",{op:"merge"});
  let c=lookup(await tree(b),"章6");assert.equal(c.plan.梗概,"前半\n\n后半");assert.deepEqual(c.children.map(r=>r.sceneId),["6-1","6-2"]);
  await mutate(b,"场6-2",{op:"up"});c=lookup(await tree(b),"章6");assert.match(c.children[0].title,/尾声/);
  await mutate(b,"场6-1",{op:"delete"});assert.equal(lookup(await tree(b),"章6").total,1);
});
test("整卷三项检查随草稿变动；节拍上下文和必须包含字段逐个精确匹配",async()=>{
  const b="outline-check";await fixture(b);const s=await tree(b);
  const rows=lookup(s,"卷1").children.map(c=>c.plan);
  const report=volumeChecks(rows,s.ledger,volume,1,10);
  assert.equal(volumeRules(volume).limit,"L1");assert.deepEqual(report.coverage.map(c=>c.chapters.length),[5,2,1]);assert.ok(report.rhythm[0].includes("1～8"));
  rows[7]={...rows[7],伏笔:{新埋:[],推进:[],回收:["F02"]},段:"承",轻重:"轻"};
  const next=volumeChecks(rows,s.ledger,volume,1,10);
  assert.equal(next.recovery.find(r=>r.id==="F02").placed,true);assert.equal(next.coverage.at(-1).chapters.length,0);assert.ok(next.rhythm[0].includes("1～7"));
  const p=await assemblePackage(b,{chapter:6,purpose:"起草节拍"});assert.deepEqual(p.required,["F01","F04"]);
  assert.match(p.blocks.find(b=>b.name==="本章章纲").text,/旧梗概6[\s\S]*必须包含[\s\S]*推进 F01[\s\S]*回收 F04/);
  assert.deepEqual(missingInBeats(["备注: F04\n必须包含: [F019, F01]"],p.required),["F04"]);
  assert.deepEqual(missingInBeats(["必须包含: 回收 F04 与推进 F01"],p.required),[]);
});

test("假的规划通道：解析、重写一行、逐项写入、伏笔差异、改锁定节点与过期稿不接受",async t=>{
  const b="outline-expand",files=await fixture(b);
  await editNode(await tree(b),"章8",{op:"state",state:"已锁定"});
  const base=await openOutline(b),preview=()=>previewExpansion(b,base.id,"卷1",scope,"claude");
  const mk=n=>({...plan(n),梗概:"新提案"+n,伏笔:{新埋:["F01"],推进:["F02"],回收:n===7?["F02"]:[]},依据:"人物甲 / F01、F02",建议新增设定:"另议"});
  let output=fence({提案:[mk(7),mk(8)],整卷检查:"注意卷尾节奏"}),calls=0;
  t.mock.method(channels.claude,"call",async call=>{calls++;return {text:output,usage:usage(call,output),meta:emptyMeta()};});
  const p=await preview();assert.equal(calls,0);assert.equal(p.effort,"high");
  const wire=p.blocks.map(b=>b.text).join("\n");
  for(const word of ["全书线索","第一部方向","各层真相","仅规划知道的答案","计划回收章","摘要专用线索","旧梗概5"])assert.ok(wire.includes(word),word);
  assert.doesNotMatch(wire,/机密正文专用句/);
  const r=await generateExpansion(b,p.id,"假模型");assert.equal(r.proposals.length,2);assert.equal(await read(b,ledger),files[ledger]);
  assert.throws(()=>reviewExpansion(b,p.id,r.proposals,"已确认"),/锁定/);
  const revision=await previewExpansion(b,base.id,"卷1",scope,"claude",{}, {id:p.id,items:[{proposal:r.proposals[0],opinion:"钩子改为旧船"}]});
  assert.match(revision.blocks.at(-1).text,/钩子改为旧船/);output=fence({提案:[{...mk(7),章末钩子:"旧船"}],整卷检查:"保留"});
  const revised=await generateExpansion(b,revision.id,"假再改");assert.equal(revised.proposals.length,1);
  const chosen=revised.proposals[0];chosen.plan.梗概="作者改稿";
  const check=reviewExpansion(b,p.id,[chosen],"已确认");assert.ok(check.ledger.some(v=>v.id==="F02"&&v.field==="计划回收章"&&v.after==="7"));
  const before=await read(b,ix);await commitExpansion(b,check.token);
  const updated=await tree(b);
  assert.equal(lookup(updated,"章7").plan.梗概,"作者改稿");assert.equal(lookup(updated,"章7").state,"已确认");
  assert.equal(updated.ledger[1].计划回收章,7);assert.deepEqual(updated.ledger[1].计划推进章,[7,8]);
  assert.ok((await read(b,ix)).startsWith(before.slice(0,before.indexOf("  - 章: 7"))));
  assert.equal(await readHistory(file(b,ix),(await listHistory(file(b,ix)))[0]),before);
  await assert.rejects(commitExpansion(b,reviewExpansion(b,p.id,[chosen],"草案").token),/文件已变化/);
  const stale=await preview();output="半张表，无法辨认";const broken=await generateExpansion(b,stale.id,"假坏表");
  assert.ok(broken.warning);assert.equal(broken.raw,output);assert.equal((await listLogs(b)).length,3);
  assert.throws(()=>parseTable(fence({提案:[{...mk(7),揭示:"L3"}]}),"卷","L1"),/超过卷纲/);
});
test("假模型整卷：逐条选用，临时编号精确替换；章纲与新账同批确认、冲突不占号",async t=>{
  const b="outline-new-clues";await fixture(b);
  const original=parse(await read(b,ledger));original.unshift({ID:"F23",状态:"已回收",内容:"旧伏笔"});
  const source=stringify(original);await writeText(file(b,ledger),source);const initialIndex=await read(b,ix);
  const view=await openOutline(b),preview=await previewExpansion(b,view.id,"卷1",scope,"claude");
  const first={...newClue("新1",7,8),计划推进章:[8]},second=newClue("新10",8,10),discard=newClue("新2",9);
  const rows=[{...plan(7),梗概:"埋下新1",伏笔:{新埋:["新1"],推进:[],回收:[]},依据:"F23"},
    {...plan(8),章末钩子:"新10 与新1",伏笔:{新埋:["新10"],推进:["新1"],回收:["新1"]},依据:"F23"}];
  let raw=fence({提案:rows,计划新伏笔:[first,discard,second],整卷检查:"新10缺回收落点"});
  t.mock.method(channels.claude,"call",async c=>({text:raw,usage:usage(c,raw),meta:emptyMeta()}));
  const result=await generateExpansion(b,preview.id,"假模型新伏笔");
  assert.equal(result.warning,"");assert.deepEqual(result.clues.map(c=>c.临时编号),["新1","新2","新10"]);
  const active=[{...first,内容:"作者改定的潮线"},second];
  const checks=volumeChecks(rows,original,volume,1,10,active);
  assert.deepEqual(checks.recovery.slice(-2),[{id:"新1",chapter:8,placed:true},{id:"新10",chapter:10,placed:false}]);
  const revise=await previewExpansion(b,view.id,"卷1",scope,"claude",{},{id:preview.id,items:[{proposal:result.proposals[1],opinion:"只改钩子"}],clues:active,reserved:["新1","新2","新10"]});
  assert.match(revise.blocks.at(-1).text,/作者改定的潮线/);
  raw=fence({提案:[{...rows[1],章末钩子:"新10 与新1 重逢"}],计划新伏笔:[],整卷检查:"沿用新1和新10"});
  const changed=await generateExpansion(b,revise.id,"假模型再改伏笔");assert.equal(changed.warning,"");assert.deepEqual(changed.clues,[]);
  const chosen=[result.proposals[0],changed.proposals[0]];
  assert.throws(()=>reviewExpansion(b,preview.id,chosen,"草案",[first]),/第 8 章.*新10/);
  const stray={...chosen[0],plan:{...chosen[0].plan,章末钩子:"点出新2"}};
  assert.throws(()=>reviewExpansion(b,preview.id,[stray],"草案",[first]),/章末钩子.*新2/);
  const forged={...chosen[0],plan:{...chosen[0].plan,伏笔:{新埋:["F24"],推进:[],回收:[]}}};
  assert.throws(()=>reviewExpansion(b,preview.id,[forged],"草案",active),/F24.*不是本书已有/);
  const review=reviewExpansion(b,preview.id,chosen,"已确认",active);
  assert.deepEqual(review.additions.map(c=>[c.temp,c.row.ID]),[["新1","F24"],["新10","F25"]]);
  assert.equal(await read(b,ix),initialIndex);assert.equal(await read(b,ledger),source);
  await writeText(file(b,ledger),source+"# 外部修改\n");
  await assert.rejects(commitExpansion(b,review.token),/变化/);assert.equal(await read(b,ix),initialIndex);assert.equal(parse(await read(b,ledger)).length,original.length);
  await writeText(file(b,ledger),source);
  await commitExpansion(b,reviewExpansion(b,preview.id,chosen,"已确认",active).token);
  const after=await tree(b),r=after.ledger.find(r=>r.ID==="F24");
  assert.equal(after.ledger.length,original.length+2);
  assert.deepEqual(r,{ID:"F24",内容:"作者改定的潮线",埋设:"计划在第 7 章埋设（尚未埋设）",计划回收:"计划在第 8 章回收",
    状态:"计划",变动历史:[],重要度:"高",关联谜团:"L2",计划埋设章:7,计划推进章:[8],计划回收章:8,依据:first.依据});
  assert.deepEqual(lookup(after,"章8").plan.伏笔,{新埋:["F25"],推进:["F24"],回收:["F24"]});
  assert.equal(lookup(after,"章8").plan.章末钩子,"F25 与F24 重逢");assert.equal(lookup(after,"章7").plan.梗概,"埋下F24");
  await mutate(b,"章7",{op:"insert",name:"中转"});const moved=(await tree(b)).ledger.find(r=>r.ID==="F24");
  assert.equal(moved.计划埋设章,8);assert.deepEqual(moved.计划推进章,[9]);assert.equal(moved.计划回收章,9);
  assert.match(moved.埋设,/第 8 章/);assert.match(moved.计划回收,/第 9 章/);
});
test("只接受伏笔也可写入：节拍从账本补入首次埋设；计划不到期，定稿确认后原编号转已埋",async t=>{
  const b="outline-clue-life";await fixture(b);
  const base=await openOutline(b),preview=await previewExpansion(b,base.id,"卷1",{...scope,count:1},"claude");
  const clue=newClue("新1",2,3),raw=fence({提案:[{...plan(7),依据:"海图"}],计划新伏笔:[clue],整卷检查:"检查"});
  t.mock.method(channels.claude,"call",async c=>({text:raw,usage:usage(c,raw),meta:emptyMeta()}));
  const result=await generateExpansion(b,preview.id,"假独立伏笔");assert.equal(result.warning,"");
  const oldIndex=await read(b,ix);
  await commitExpansion(b,reviewExpansion(b,preview.id,[],"草案",result.clues).token);
  assert.equal(await read(b,ix),oldIndex);
  const pending=await tree(b),row=pending.ledger.at(-1);
  assert.equal(hookState(row),"计划");assert.deepEqual(originScenes("伏笔",row),[]);
  assert.equal(lookup(pending,"章3").due.includes(row.ID),false);
  assert.ok(lookup(pending,"章2").threads.some(t=>t.id===row.ID&&t.action==="新埋"&&t.source==="仅账本"&&t.pending));
  const beats=await assemblePackage(b,{chapter:2,purpose:"起草节拍"});assert.ok(beats.required.includes(row.ID));
  assert.match(beats.blocks.find(x=>x.name==="本章章纲").text,/新埋 F05.*尚未在正文埋设/);
  assert.deepEqual(missingInBeats(["必须包含: 潮线"],[row.ID]),["F05"]);
  const src=await read(b,ledger),delta=fence({场景摘要:{场景:"2-1",标题:"潮线",摘要:"海图有字"},事实:[],信息差:[],
    伏笔:[{操作:"改状态",ID:row.ID,新状态:"已埋",说明:"定稿写明潮线下的字"}]})+"\n## 需要你确认\n无";
  const item=parseMemory(delta).items.find(r=>r.table==="伏笔");
  assert.throws(()=>memoryChange(src,{...item,fields:{...item.fields,操作:"推进"}},"2-1"),/仍是计划/);
  const actual=memoryChange(src,item,"2-1");await writeText(file(b,ledger),actual.source);
  assert.equal(actual.after.ID,row.ID);assert.equal(hookState(actual.after),"已埋");assert.equal(actual.after.埋设,"2-1");
  assert.deepEqual(actual.after.变动历史,[{场景:"2-1",变动:"埋设",说明:"定稿写明潮线下的字"}]);assert.equal(actual.after.计划埋设章,2);
  assert.equal(parse(actual.source).length,parse(src).length);assert.ok(lookup(await tree(b),"章3").due.includes(row.ID));
});
test("部卷展开同样先提案再写入，卷归属、文件和空章表一起创建",async t=>{
  const b="outline-upper";await fixture(b);
  let output="";t.mock.method(channels.claude,"call",async c=>({text:output,usage:usage(c,output),meta:emptyMeta()}));
  async function expand(key,row){
    const s=await openOutline(b),p=await previewExpansion(b,s.id,key,scope);
    output=fence({提案:[{...row,依据:"设定人物甲，伏笔无"}],说明:"上承前卷"});
    const {proposals}=await generateExpansion(b,p.id,"假模型");const checked=reviewExpansion(b,p.id,proposals,"已确认");
    await commitExpansion(b,checked.token);
  }
  await expand("全书0",{编号:1,名称:"校样",大纲:"第一部共两卷",包含卷:[1,2]});
  assert.deepEqual(front(await read(b,whole)).meta.卷所属部,{1:1,2:1});
  await expand("部1",{编号:2,名称:"回航",大纲:"第二卷方向",包含卷:[]});
  const s=await tree(b);assert.equal(lookup(s,"卷2").part,1);assert.deepEqual(parse(await read(b,"正文/第02卷/_章节.yaml")).章节,[]);
});
test("批量写到中途失败，已经发布的新增、修改、删除全部撤回",async()=>{
  const a="books/batch-test/正常.md",gone="books/batch-test/删除.md",bad="books/batch-test/占用.md",created="books/batch-test/新建.md";
  for(const f of [a,gone,bad])await writeText(f,"旧稿");
  const blocked=path.join(temp,"data","history",bad);await mkdir(path.dirname(blocked),{recursive:true});await writeFile(blocked,"占用历史目录");
  await assert.rejects(writeBatch([{file:a,before:"旧稿",after:"修改"},{file:created,before:null,after:"新稿"},{file:gone,before:"旧稿",after:null},{file:bad,before:"旧稿",after:"新稿"}]));
  assert.equal(await readText(a),"旧稿");assert.equal(await readText(gone),"旧稿");await assert.rejects(readText(created));assert.deepEqual(await listHistory(a),[]);
});

test("后卷有正文也固定章号；预览后新增场景时整批拒绝",async()=>{
  const b="outline-cross",files=await fixture(b);
  await writeText(file(b,"正文/第02卷/_章节.yaml"),stringify({章节:[{...plan(9),场景:["9-1"]}]}));
  await writeText(file(b,"大纲/第02卷-后卷.md"),"后卷方向");
  await writeText(file(b,"正文/第02卷/009-1_已写.md"),sceneContent(stringify({场景:"9-1",状态:"待审",节拍:"已写"}),"有正文"));
  await assert.rejects(mutate(b,"章7",{op:"insert",name:"挪不动"}),/已有正文/);
  assert.equal(await read(b,ix),files[ix]);assert.equal(await read(b,ledger),files[ledger]);
  const stale=await tree(b);
  await writeText(file(b,scene(7,2)),sceneContent(stringify({场景:"7-2",状态:"待审"}),"新写的正文"));
  await assert.rejects(editNode(stale,"章7",{op:"edit",plan:plan(7)}),/目录已变化/);
});
test("锁定保护也适用于文档回退和写作台，已锁定的章可按原钩子加场",async()=>{
  const b="outline-lock";await fixture(b);
  await editNode(await tree(b),"全书0",{op:"state",state:"已锁定"});
  const source=await read(b,whole);assert.throws(()=>guardPlanningDocument(file(b,whole),source,source.replace("已锁定","草案")),/手动解锁/);
  await editNode(await tree(b),"章6",{op:"state",state:"已锁定"});
  const index=await read(b,ix);assert.throws(()=>guardPlanningDocument(file(b,ix),index,index.replace("旧梗概6","绕过")),/第 6 章已锁定/);
  const beats={chapter:6,title:"章名6",hook:"不一致",beats:["scene: 6-2\n标题: 新场"]};
  await assert.rejects(adoptBeats(b,beats),/章纲已锁定/);
  assert.deepEqual(await adoptBeats(b,{...beats,hook:"谜面"}),["6-2"]);
  await editNode(await tree(b),"场6-1",{op:"state",state:"已锁定"});
  await assert.rejects(saveBeat(b,"6-1","改节拍",true,await read(b,scene(6))),/本场节拍已锁定/);
});
test("整表采用 7～38 章，默认保留已确认第六章，并可逐章锁定",async t=>{
  const b="outline-full";await fixture(b);
  await mutate(b,"章8",{op:"delete"});await mutate(b,"章7",{op:"delete"});
  const before=await read(b,ix),view=await openOutline(b),range={start:6,end:38,count:32,confirmed:false};
  const p=await previewExpansion(b,view.id,"卷1",range);
  const rows=Array.from({length:32},(_,i)=>({...plan(i+7),依据:"设定人物甲，伏笔无"}));
  rows.at(-1).伏笔.回收=["F02"];
  const raw=fence({提案:rows,整卷检查:"有意减轻尾声"});
  t.mock.method(channels.claude,"call",async c=>({text:raw,usage:usage(c,raw),meta:emptyMeta()}));
  const r=await generateExpansion(b,p.id,"假整卷");
  const accept=reviewExpansion(b,p.id,r.proposals,"已确认");
  assert.ok(accept.ledger.some(v=>v.id==="F02"&&v.after==="38"));await commitExpansion(b,accept.token);
  assert.ok((await read(b,ix)).startsWith(before));const s=await tree(b);
  assert.equal(lookup(s,"卷1").children.length,38);assert.equal(lookup(s,"章38").state,"已确认");
  await editNode(s,"章38",{op:"state",state:"已锁定"});assert.equal(lookup(await tree(b),"章38").state,"已锁定");
});
test("新增和删除空部卷不会留下幽灵节点；可调换两卷而不丢场景",async()=>{
  const b="outline-nodes";await fixture(b);await mutate(b,"全书0",{op:"add",name:"新方向"});
  await mutate(b,"部2",{op:"add",name:"新卷一"});await mutate(b,"部2",{op:"add",name:"新卷二"});
  await mutate(b,"卷2",{op:"add",name:"第二卷首章"});await mutate(b,"章9",{op:"add",name:"等待"});
  await mutate(b,"卷3",{op:"add",name:"第三卷首章"});await mutate(b,"章10",{op:"add",name:"回航"});
  await mutate(b,"卷3",{op:"up"});
  let s=await tree(b);assert.match(lookup(s,"章9").title,/第三卷首章/);assert.match(lookup(s,"场9-1").file,/第02卷\/009-1_回航/);
  await mutate(b,"章10",{op:"delete"});await mutate(b,"卷3",{op:"delete"});
  await mutate(b,"章9",{op:"delete"});await mutate(b,"卷2",{op:"delete"});await mutate(b,"部2",{op:"delete"});
  s=await tree(b);assert.deepEqual(s.all.filter(n=>n.kind==="卷").map(n=>n.n),[1]);assert.equal(s.tree.children.length,1);
  assert.deepEqual(s.directories.get("正文"),["第01卷/"]);
});
