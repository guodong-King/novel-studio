import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {mkdtemp,readFile,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {initialStudio} from "./fixtures/initial-studio.mjs";
import {createBook} from "../src/lib/store/books.ts";
import {readText,writeText,listDir,listHistory,readHistory} from "../src/lib/store/index.ts";
import {findScene,getScene} from "../src/lib/desk/index.ts";
import {parseFeedback,currentFeedback} from "../src/lib/desk/feedback.ts";
import {parseReplacements,locate,applyReplacements,parseResult,resultMarkdown} from "../src/lib/desk/proposals.ts";
import {saveAnswers,applyChanges,approveScene,reviewBase,manualSceneEdit} from "../src/lib/desk/review.ts";
import {assembleContext} from "../src/lib/context/index.ts";
import {prepare,sendPreview,applyAccepted} from "../src/lib/desk/preview.ts";
import {channels} from "../src/lib/model/index.ts";
import {readLog} from "../src/lib/model/logs.ts";
import {emptyMeta,usage} from "../src/lib/model/types.ts";
import {readSettings,resolveModel,validateSettings} from "../src/lib/model/settings.ts";
import {claudeArgs} from "../src/lib/model/claude.ts";
import {codexArgs,verifiedCodexEfforts} from "../src/lib/model/codex.ts";

const book="river-book",id="1-1",file="books/"+book+"/正文/第01卷/001-1_渡口.md";
const fixture=name=>readFile(new URL("./fixtures/"+name,import.meta.url),"utf8");
const changes=await fixture("review-changes.md"),table=await fixture("review-result.md");
const original=["---","# 原注释","标题: 渡口","场景: 1-1","状态: 待审  # 审批状态","节拍: 船进港","---","",
  "灯刚亮。","木门没有锁。","小船靠岸。","","## 自检","","| 核对 | 已写 |","","## 与节拍的偏差","","无。","",
  "## 反馈问题","","1. 灯色呢？","   这是第一问的续行。","2. 是否通过？","","## 反馈结果",""].join("\r\n");
const base=async()=>reviewBase(await findScene(book,id));
const op=(original,revised,reason="依作者意见")=>({original,revised,reason});
const req={chapter:1,sceneId:id};
const prior=process.env.NOVEL_STUDIO_ROOT;let root;
before(async()=>{
  root=await mkdtemp(path.join(tmpdir(),"审稿-"));process.env.NOVEL_STUDIO_ROOT=root;
  await initialStudio(root);await createBook({id:book,title:"清河",genre:"",premise:""});
});
after(async()=>{if(prior===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=prior;
  await rm(root,{recursive:true});});

test("两种订阅的思考深度按用途、作品、本次覆盖，并拒绝越界选项",async()=>{
 const s=await readSettings();
 for(const ch of ["claude","codex"]){
  for(const [purpose,depth] of [["生成正文","high"],["起草节拍","high"],["局部修改","high"],["反馈结果","medium"],["记忆抽取","medium"],["测试调用","low"]])
    assert.equal(resolveModel(s,purpose,{},ch).effort,depth);
  assert.equal(resolveModel(s,"局部修改",{思考深度:"max"},ch).effort,"max");
  assert.equal(resolveModel(s,"局部修改",{思考深度:"max"},ch,{effort:"low"}).effort,"low");
 }
 const args=claudeArgs("指令","sonnet","xhigh");assert.equal(args[args.indexOf("--effort")+1],"xhigh");
 assert.throws(()=>claudeArgs("指令","sonnet","ultra"),/不支持/);
 assert.ok(codexArgs("cwd","指令","gpt-6.2-astra","ultra").includes('model_reasoning_effort="ultra"'));
 assert.throws(()=>codexArgs("cwd","指令","gpt-6-luna","ultra"),/不支持/);
 await assert.rejects(verifiedCodexEfforts("custom",root),/未列出/);
 await writeFile(path.join(root,"models_cache.json"),JSON.stringify({models:[{slug:"custom",supported_reasoning_levels:[{effort:"low"}]}]}));
 const known=await verifiedCodexEfforts("custom",root);
 assert.throws(()=>codexArgs("cwd","指令","custom","xhigh",known),/不支持/);
 assert.throws(()=>resolveModel(s,"生成正文",{},"claude",{effort:"fake"}),/不支持/);
 assert.throws(()=>resolveModel(s,"局部修改",{},"api",{effort:"low"}),/不支持/);
 const altered=structuredClone(s);altered.思考深度.claude.局部修改="ultra";assert.throws(()=>validateSettings(altered),/不受支持/);
});
test("问题原文、续行、空回答、多行追加意见和分轮回读",async()=>{
 await writeText(file,original);const b=await base();
 const answers=["保留。\n\n### 第 10 轮意见\n- 追加意见：",""];
 await saveAnswers(book,id,answers,"灯色\n还要再看。",b);
 const saved=await base(),history=parseFeedback(saved.feedback);
 assert.ok(saved.feedback.startsWith(b.feedback+"\r\n"));
 assert.deepEqual(history.questions,["1. 灯色呢？\n   这是第一问的续行。","2. 是否通过？"]);
 assert.deepEqual(history.rounds[0].answers,answers);assert.equal(history.rounds[0].extra,"灯色\n还要再看。");
 await saveAnswers(book,id,["","通过"],"",saved);const last=await base();
 assert.ok(last.feedback.startsWith(saved.feedback));assert.equal(parseFeedback(last.feedback).rounds.length,2);
 assert.match(currentFeedback(last.feedback),/第 2 轮意见/);assert.doesNotMatch(currentFeedback(last.feedback),/还要再看/);
 await assert.rejects(saveAnswers(book,id,answers,"",b),/发生变化/);
});
test("替换格式、删除、保留意见、坏格式以及空提案",()=>{
 const r=parseReplacements(changes);assert.equal(r.warning,"");assert.equal(r.items.length,2);
 assert.equal(r.items[1].revised,"");assert.equal(r.untouched,"保留木门。");
 for(const bad of [changes.replace("===新文","新文"),"直接返回整篇正文。",changes.replace(/^>>>/m,"")]){
   const p=parseReplacements(bad);assert.match(p.warning,/格式不完整/);assert.deepEqual(p.items,[]);
 }
 const no=parseReplacements("## 没有改的意见\n作者要求全部保留。");assert.equal(no.warning,"");assert.deepEqual(no.items,[]);
});
test("准确定位、重叠命中、选段边界和一次性替换（保留原文换行）",()=>{
 const body="木门。木门。\r\n灯刚亮。\n小船靠岸。";
 assert.equal(locate(body,"木门。"),-1);assert.equal(locate(body,"没有"),-1);assert.equal(locate("哈哈哈","哈哈"),-1);
 const selection={start:body.replace(/\r\n/g,"\n").indexOf("灯刚亮。"),text:"灯刚亮。",instruction:"改灯"};
 assert.equal(locate(body,"靠岸",selection),-1);assert.equal(locate(body,"灯刚亮。",selection),selection.start);
 assert.throws(()=>applyReplacements(body,[op("灯刚亮。","甲"),op("亮。","乙")]),/重叠/);
 assert.throws(()=>applyReplacements(body,[op("木门。","甲")]),/对不上/);
 assert.equal(applyReplacements(body,[op("小船靠岸。","灯刚亮。"),op("灯刚亮。","小船靠岸。")]),"木门。木门。\r\n小船靠岸。\n灯刚亮。");
});
test("简表解析、转义和格式错误；已确认补丁只动选中正文与审改记录",async()=>{
 const rows=parseResult(table);assert.equal(rows[0][2],"保留青|白两色");assert.deepEqual(parseResult(resultMarkdown(rows)),rows);
 assert.deepEqual(parseResult(table.replace("沉淀为规则","规则")),[]);assert.deepEqual(parseResult("|错|\n|---|"),[]);
 await writeText(file,original);await saveAnswers(book,id,["调整语序","稍后"],"保留木门",await base());
 const before=await readText(file),b=await base();
 const [first]=parseReplacements(changes).items;await applyChanges(book,id,b,[first]);
 const after=await readText(file),split="## 反馈问题";
 assert.equal(after.split(split)[0],before.split(split)[0].replace("灯刚亮。","灯亮了。"));
 assert.ok(after.includes("小船靠岸。"));assert.match(after,/已应用 1 处修改/);
 assert.ok(after.endsWith(before.slice(before.indexOf("## 反馈结果"))));assert.ok((await listHistory(file)).length);
 await assert.rejects(applyChanges(book,id,b,[first]),/发生变化/);
});
test("批准写入与状态流转；手写结果与替换旧表必须确认，通过后实际修改才回待审",async()=>{
 await writeText(file,original);const rows=parseResult(table);
 await approveScene(book,id,rows,await base(),false);
 const approved=await base();assert.equal(approved.status,"已通过");assert.equal(approved.body,"灯刚亮。\r\n木门没有锁。\r\n小船靠岸。");
 assert.match(approved.result,/沉淀为规则/);assert.ok((await readText(file)).includes("状态: 已通过  # 审批状态"));
 await assert.rejects(approveScene(book,id,rows,approved,true),/只有待审/);
 await assert.rejects(applyChanges(book,id,approved,[op("灯刚亮。","灯熄了。")]),/继续修改/);
 const note={start:0,text:"灯刚亮。",instruction:"改为熄灯。"};
 const changed=await applyChanges(book,id,approved,[op("灯刚亮。","灯熄了。")],note,true);assert.match(changed,/回到待审/);
 const b=await base();assert.equal(b.result,approved.result);assert.equal(b.status,"待审");
 const old=await readText(file);await assert.rejects(approveScene(book,id,rows,b,false),/对比/);assert.equal(await readText(file),old);
 rows[0][2]="手写结论";await approveScene(book,id,rows,b,true);assert.match((await base()).result,/手写结论/);
 const source=await readText(file),manual=manualSceneEdit(source,source.replace("灯熄了。","灯又亮了。"));assert.match(manual.content,/状态: 待审/);assert.match(manual.notice,/待审/);
});
test("局改复用 2～9 块，末块含当前全文和本轮意见；反馈结果只读六块，双向作品隔离",async()=>{
 await writeText(file,original);await saveAnswers(book,id,["改灯","通过"],"补上雨声",await base());
 const boiler=await assembleContext(book,{...req,purpose:"生成正文"});
 const touched=[];
 const io={readText:p=>{touched.push(p);return readText(p)},listDir:p=>{touched.push(p);return listDir(p)}};
 const edit=await assembleContext(book,{...req,purpose:"局部修改"},io);
 assert.deepEqual(edit.slice(1,9),boiler.slice(1,9));assert.doesNotMatch(edit[0].text,/<!--|\{书名\}/);
 assert.ok(edit[9].text.includes((await base()).body));assert.match(edit[9].text,/船进港/);assert.match(edit[9].text,/补上雨声/);
 assert.ok(touched.every(p=>p.startsWith("_shared/")||p.startsWith("books/"+book+"/")));
 touched.length=0;const result=await assembleContext(book,{...req,purpose:"反馈结果"},io);
 assert.equal(result.length,6);assert.match(result[4].text,/第 1 轮意见/);assert.ok(!result.map(b=>b.text).join("").includes("木门没有锁"));
 assert.ok(touched.every(p=>!/设定|记忆|大纲|归档|构思|范文库|wugang/.test(p)));
 touched.length=0;
 await writeText("books/wugang/正文/第01卷/005-1_样例.md",original);
 await assembleContext("wugang",{purpose:"反馈结果",chapter:5,sceneId:"5-1"},io);
 assert.ok(touched.every(p=>p.startsWith("_shared/")||p.startsWith("books/wugang/")));
});
test("确认发送只返回提案；只接受已定位的指定条目，最终结果可手写改格再批准",async()=>{
 await writeText(file,original);await saveAnswers(book,id,["调整",""],"请保留木门",await base());
 const previous=channels.claude;const originalAfterAnswers=await readText(file);
 const view=await prepare(book,{...req,purpose:"局部修改"},"claude",{effort:"low"});
 channels.claude={...previous,call:async c=>({text:changes,usage:usage(c,changes),meta:emptyMeta()})};
 try {
  const r=await sendPreview(book,view.id,view.blocks.map(b=>b.number),"offline");
  assert.equal(r.changeSet.raw,changes);assert.equal(await readText(file),originalAfterAnswers);
  const log=await readLog(book,r.key);assert.equal(log.effort,"low");assert.equal(log.text,changes);
  await assert.rejects(applyAccepted("wrong-book",id,view.id,[0]),/失效/);
  await applyAccepted(book,id,view.id,[0]);assert.match((await base()).body,/灯亮了/);assert.match((await base()).body,/小船靠岸/);
  await assert.rejects(applyAccepted(book,id,view.id,[1]),/失效/);
  const before=await readText(file);
  channels.claude={...previous,call:async c=>({text:table,usage:usage(c,table),meta:emptyMeta()})};
  const v=await prepare(book,{...req,purpose:"反馈结果"},"claude");
  const t=await sendPreview(book,v.id,v.blocks.map(b=>b.number),"offline");assert.equal(await readText(file),before);
  t.report.rows[0][2]="保留当前版本";await approveScene(book,id,t.report.rows,t.report.base,false);
  assert.equal((await getScene(book,id)).status,"已通过");assert.match((await base()).result,/保留当前版本/);
  const history=await listHistory(file);assert.ok((await readHistory(file,history[0])).includes("状态: 待审"));
 }finally{channels.claude=previous;}
});
test("候选保存实际通道、型号和本次深度，旧式设置按原 Codex 偏好迁移",async()=>{
 await writeText(file,original);
 const s=await readSettings();
 await writeText("_shared/模型设置.yaml","Codex推理档位: xhigh\n");
 const migrated=await readSettings();
 assert.equal(migrated.思考深度.codex.局部修改,"xhigh");assert.equal(migrated.思考深度.codex.测试,"low");
 assert.equal(migrated.思考深度.claude.局部修改,s.思考深度.claude.局部修改);
 const prev=channels.claude;
 channels.claude={...prev,call:async c=>({text:"样例",usage:usage(c,"样例"),meta:{...emptyMeta(),init:{model:"fixture-sonnet",tools:[],mcp_servers:[]}}})};
 try {
   const v=await prepare(book,{...req,purpose:"生成正文"},"claude",{effort:"medium"});
   const r=await sendPreview(book,v.id,v.blocks.map(b=>b.number),"fixture");
   const draft=(await getScene(book,id)).drafts.find(d=>d.name===r.draft);
   assert.deepEqual(draft.origin,{channel:"claude",model:"fixture-sonnet",effort:"medium"});
 }finally{channels.claude=prev;}
});

