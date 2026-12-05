import assert from "node:assert/strict";
import {before,after,test} from "node:test";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {initialStudio} from "./fixtures/initial-studio.mjs";
import {writeText,readText,listHistory} from "../src/lib/store/index.ts";
import {findScene} from "../src/lib/desk/index.ts";
import {approvalEnd,parseFeedback,currentFeedback} from "../src/lib/desk/feedback.ts";
import {approveScene,saveAnswers,saveAnnotation,manualSceneEdit,reviewBase} from "../src/lib/desk/review.ts";
import {assembleContext} from "../src/lib/context/index.ts";

const book="wugang",id="5-1",file="books/wugang/正文/第01卷/005-1_渡口.md";
const questions="1. 旧事是否重复？\r\n2. 要留下哪盏灯？";
const oldRound=questions+"\r\n\r\n### 第 1 轮意见\r\n\r\n- 问题 1 回答：\r\n  > 显得重复了";
const applied=oldRound+"\r\n\r\n- 已应用 1 处修改：换了句末动词";
const rows=[["1","是否通过","通过","—"]];
const base=async()=>reviewBase(await findScene(book,id));
async function sample(feedback,status="待审",result="") {
  await writeText(file,["---","场景: 5-1","标题: 渡口","状态: "+status,"节拍: 行船","---","",
    "灯亮了。","","## 自检","","## 与节拍的偏差","","## 反馈问题","",feedback,"","## 反馈结果","",result,""].join("\r\n"));
  return base();
}
const parsed=b=>parseFeedback(b.feedback,b);
const annotate=async(opinion)=>saveAnnotation(book,id,{kind:"add",start:0,text:"灯",opinion},await base(),true);
let root;
const previous=process.env.NOVEL_STUDIO_ROOT;
before(async()=>{
  root=await mkdtemp(path.join(tmpdir(),"轮次边界-"));process.env.NOVEL_STUDIO_ROOT=root;
  await initialStudio(root);
});
after(async()=>{
  if(previous===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=previous;
  await rm(root,{recursive:true});
});

test("通过即关闭开放的意见轮：同一次历史写入保存状态、结果和结束记录",async()=>{
  const b=await sample(oldRound),count=(await listHistory(file)).length;
  await approveScene(book,id,rows,b,false);
  const done=await base();
  assert.equal(done.status,"已通过");assert.match(done.result,/是否通过/);
  assert.equal(done.feedback,oldRound+"\r\n\r\n"+approvalEnd);
  assert.equal((await listHistory(file)).length,count+1);
  assert.equal(parsed(done).rounds[0].endedByApproval,true);
  assert.equal(parsed(done).openStart,undefined);assert.equal(currentFeedback(done.feedback,done),"");
});

test("通过时没有开放轮次不加记录；首次重开仍可反复保存，不凭空补一轮",async()=>{
  for(const feedback of [questions,applied,oldRound+"\r\n\r\n"+approvalEnd]){
    const b=await sample(feedback);
    await approveScene(book,id,rows,b,false);
    assert.equal((await base()).feedback,feedback);
    const number=feedback===questions?1:2;
    await annotate("只改灯色");
    await saveAnnotation(book,id,{kind:"edit",id:1,opinion:"灯改成青色"},await base(),true);
    await saveAnswers(book,id,["","青色"],"",await base(),true);
    const opened=await base(),r=parsed(opened);
    assert.equal(opened.status,"已通过");
    assert.equal(r.rounds.length,number);assert.equal(r.current,r.rounds.at(-1));
    assert.equal(r.current.number,number);assert.equal(r.current.annotations[0].opinion,"灯改成青色");
    assert.deepEqual(r.current.answers,["","青色"]);
  }
});

test("兼容旧档：已通过或反馈结果非空均封存旧答，只在首次新写入时补边界",async()=>{
  // 旧稿更早已有“已应用”不是本次通过的边界，未关闭的末轮仍须封存。
  const legacy=applied+"\r\n\r\n### 第 2 轮意见\r\n\r\n- 问题 1 回答：\r\n  > 老意见";
  for(const [status,result] of [["已通过",""],["待审","已有结果"]]){
    const b=await sample(legacy,status,result);
    assert.equal(parsed(b).current.number,3);assert.equal(parsed(b).legacyClosed,true);
    assert.equal(currentFeedback(b.feedback,b),"");assert.equal((await base()).feedback,legacy);
    await annotate("只改这一字");await saveAnswers(book,id,["","留灯"],"",await base(),true);
    const opened=await base(),r=parsed(opened);
    assert.ok(opened.feedback.startsWith(legacy+"\r\n\r\n"+approvalEnd+"\r\n\r\n### 第 3 轮意见"));
    assert.equal(r.current.number,3);assert.equal(r.current.annotations.length,1);assert.equal(r.legacyClosed,false);
    assert.ok(!currentFeedback(opened.feedback,opened).includes("老意见"));
  }
});

test("第十块只含非空作答；只有批注时没有问题清单，反馈结果仍用反馈全文",async()=>{
  const b=await sample(oldRound);await approveScene(book,id,rows,b,false);
  await annotate("只改灯，不改桥。");
  const req={purpose:"局部修改",chapter:5,sceneId:id,options:{reopen:true}};
  let task=(await assembleContext(book,req))[9].text;
  assert.match(task,/第 2 轮意见/);assert.match(task,/只改灯，不改桥/);
  assert.doesNotMatch(task,/旧事是否重复|要留下哪盏灯|显得重复了|未回答|回答：/);
  await saveAnswers(book,id,[" \t","青灯"],"留在岸上",await base(),true);
  task=(await assembleContext(book,req))[9].text;
  assert.match(task,/2\. 要留下哪盏灯？\n回答：青灯/);assert.match(task,/追加意见：留在岸上/);
  assert.doesNotMatch(task,/旧事是否重复|显得重复了|未回答/);
  const src=await readText(file);
  await writeText(file,manualSceneEdit(src,src.replace("灯亮了。","灯熄了。")).content);
  const after=await base(),report=await assembleContext(book,{purpose:"反馈结果",chapter:5,sceneId:id});
  assert.equal(after.status,"待审");assert.ok(report[4].text.includes(after.feedback));assert.match(report[4].text,/显得重复了/);
  await approveScene(book,id,rows,after,true);
  const twice=await base();
  assert.deepEqual(parsed(twice).rounds.map(r=>r.endedByApproval),[true,true]);
  await annotate("再改灯座");assert.equal(parsed(await base()).current.number,3);
});

test("文档库手动通过也封存意见；引用中的结束语不是标记，手改正文不会复活无结果的旧轮",async()=>{
  const quoted=oldRound+"\r\n\r\n- 追加意见：\r\n  > "+approvalEnd;
  await sample(quoted);
  const before=await readText(file);
  const approved=manualSceneEdit(before,before.replace("状态: 待审","状态: 已通过")).content;
  assert.ok(approved.includes(quoted+"\r\n\r\n"+approvalEnd));
  const legacy=before.replace("状态: 待审","状态: 已通过");
  const edit=manualSceneEdit(legacy,legacy.replace("灯亮了。","灯灭了。"));
  assert.ok(edit.content.includes(quoted+"\r\n\r\n"+approvalEnd));assert.match(edit.content,/状态: 待审/);
});
