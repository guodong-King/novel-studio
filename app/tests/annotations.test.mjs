import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import {mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";
import {createBook} from "../src/lib/store/books.ts";
import {readText,writeText,listHistory} from "../src/lib/store/index.ts";
import {findScene} from "../src/lib/desk/index.ts";
import {parseFeedback,currentFeedback} from "../src/lib/desk/feedback.ts";
import {locateAnnotations,annotationSegments} from "../src/lib/desk/annotations.ts";
import {saveAnswers,saveAnnotation,reviewBase,applyChanges} from "../src/lib/desk/review.ts";
import {assembleContext} from "../src/lib/context/index.ts";
import {applyDecisions,prepare,sendPreview} from "../src/lib/desk/preview.ts";
import {channels} from "../src/lib/model/index.ts";
import {emptyMeta,usage} from "../src/lib/model/types.ts";
import {initialStudio} from "./fixtures/initial-studio.mjs";

const book="review-book", id="1-1",file="books/"+book+"/正文/第01卷/001-1_灯.md";
const body="窗台有𠮷字。\n\n“> 老板说，”她点头。\n> 灯亮了。\n\n木船靠岸。";
const questions="1. 天色如何？\r\n2. 是否通过？";
const original=["---","场景: 1-1","标题: 灯","状态: 待审","节拍: 点一盏灯","---","",body.replace(/\n/g,"\r\n"),"",
  "## 自检","","自检原文","","## 与节拍的偏差","","无。","","## 反馈问题","",questions,"","## 反馈结果",""].join("\r\n");
const base=async()=>reviewBase(await findScene(book,id));
const annotate=async(change,expected)=>saveAnnotation(book,id,change,expected??await base());
const add=(text,opinion)=>annotate({kind:"add",start:body.indexOf(text),text,opinion});
const prior=process.env.NOVEL_STUDIO_ROOT;let root;
before(async()=>{
  root=await mkdtemp(path.join(tmpdir(),"批注-"));process.env.NOVEL_STUDIO_ROOT=root;
  await initialStudio(root);await createBook({id:book,title:"渡船",genre:"",premise:""});
});
after(async()=>{
  if(prior===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=prior;
  await rm(root,{recursive:true});
});

test("批注按位置核对，否则仅回落到唯一原文；重复、部分重叠命中和找不到均不猜",()=>{
  const notes=(start,text)=>[{id:1,start,text,opinion:"待定"}];
  const manuscript="𠮷。\r\n甲。乙。甲。",normalized=manuscript.replace(/\r\n/g,"\n");
  const at=(start,text)=>locateAnnotations(manuscript,notes(start,text))[0].at;
  assert.equal(at(normalized.lastIndexOf("甲。"),"甲。"),normalized.lastIndexOf("甲。"));
  assert.equal(at(0,"乙。"),normalized.indexOf("乙。"));assert.equal(at(null,"。\r\n甲"),2);
  assert.equal(at(0,"甲。"),-1);assert.equal(at(null,"雾起"),-1);
  assert.equal(locateAnnotations("哈哈哈",notes(null,"哈哈"))[0].at,-1);
});
test("跨段、交叉和嵌套只渲染一份正文，每个区间列出所有覆盖编号和结束角标",()=>{
  const text="𠮷门\n\n青色灯笼。";
  const notes=["门\n\n青色","青色灯笼","色"].map((t,i)=>({text:t,id:i+1,start:text.indexOf(t),opinion:"说明"}));
  const runs=annotationSegments(text,locateAnnotations(text,notes));
  assert.equal(runs.map(r=>r.text).join(""),text);
  assert.deepEqual(runs.find(r=>r.text==="色").ids,[1,2,3]);assert.deepEqual(runs.find(r=>r.text==="色").ends,[1,3]);
  assert.deepEqual(runs.flatMap(r=>r.ends).sort(),[1,2,3]);
});
test("批注多行、中英文引号、大于号、空行和伪标题往返；更新本轮不改其他小节",async()=>{
  await writeText(file,original);
  const t1="窗台有𠮷字。\n\n“> 老板说，”",t2="“> 老板说，”她点头。";
  const opinion='原文：“再慢点”\n\n  > "意见：" \n### 第 8 轮意见\n- 已应用 9 处修改：不是记录';
  await add(t1,opinion);await add(t2,"也看这里");
  const saved=await base(),round=parseFeedback(saved.feedback).current;
  assert.equal(round.number,1);assert.equal(round.applied.length,0);
  assert.deepEqual(round.annotations,[{id:1,start:0,text:t1,opinion},{id:2,start:body.indexOf(t2),text:t2,opinion:"也看这里"}]);
  await saveAnswers(book,id,["先保留",""],"另有一问",saved);
  await annotate({kind:"edit",id:1,opinion:"换一句\n> 保留引号"});
  await annotate({kind:"delete",id:2});
  let r=parseFeedback((await base()).feedback);
  assert.equal(r.rounds.length,1);assert.deepEqual(r.current.answers,["先保留",""]);assert.equal(r.current.extra,"另有一问");
  await saveAnswers(book,id,["修改回答","通过"],"修改追加意见",await base());
  r=parseFeedback((await base()).feedback);
  assert.equal(r.rounds.length,1);assert.equal(r.current.annotations[0].opinion,"换一句\n> 保留引号");
  const after=await readText(file);
  assert.equal(after.split(questions)[0],original.split(questions)[0]);
  assert.equal(after.slice(after.indexOf("## 反馈结果")),original.slice(original.indexOf("## 反馈结果")));
  assert.ok((await listHistory(file)).length>=5);
});
test("仅有批注也能预览及确认：末块含所有本轮批注，替换可落在批注之外",async()=>{
  await writeText(file,original);await add("窗台有𠮷字。","批注甲");await add("灯亮了。","批注乙");
  const req={purpose:"局部修改",chapter:1,sceneId:id};
  const blocks=await assembleContext(book,req);
  assert.equal(blocks.at(-1).name,"本场节拍、当前正文与修改要求");
  for(const [n,q,o] of [[1,"窗台有𠮷字。","批注甲"],[2,"灯亮了。","批注乙"]]){
    assert.ok(blocks.at(-1).text.includes("批注 "+n+"：\n原文：\n"+q+"\n意见：\n"+o));
  }
  const previous=channels.claude;
  const raw="<<<原文\n木船靠岸。\n===新文\n木船停稳了。\n>>>\n说明：回应本轮衔接意见。\n\n## 没有改的意见\n无";
  channels.claude={...previous,call:async c=>({text:raw,usage:usage(c,raw),meta:emptyMeta()})};
  try {
    const v=await prepare(book,req,"claude");
    const result=await sendPreview(book,v.id,v.blocks.map(b=>b.number),"fixed");
    assert.ok(result.changeSet.items[0].at>=0);assert.ok((await base()).body.includes("木船靠岸。"));
    await applyDecisions(book,id,v.id,{accepted:[0],rework:[]});
  }finally{channels.claude=previous;}
  const applied=await base();assert.equal(parseFeedback(applied.feedback).current.number,2);
  assert.deepEqual(parseFeedback(applied.feedback).current.annotations,[]);
  await assert.rejects(annotate({kind:"delete",id:1}),/本轮没有/);
  await saveAnswers(book,id,["","通过"],"",applied);
  const later=await base();assert.ok(later.feedback.startsWith(applied.feedback));assert.equal(parseFeedback(later.feedback).rounds.length,2);
  const next=currentFeedback(later.feedback);assert.match(next,/已应用 1 处修改/);assert.doesNotMatch(next,/批注甲|批注乙/);
  const report=await assembleContext(book,{...req,purpose:"反馈结果"});assert.ok(report[4].text.includes(later.feedback));
});
test("失效定位仍可编辑、删除；最后一条删空后不发送空轮",async()=>{
  await writeText(file,original);await add("灯亮了。","看看灯");
  await writeText(file,(await readText(file)).replace("> 灯亮了。","> 灯已熄。"));
  const b=await base(),note=parseFeedback(b.feedback).current.annotations[0];
  assert.equal(locateAnnotations(b.body,[note])[0].at,-1);
  await annotate({kind:"edit",id:1,opinion:"已经找不到原句"});
  assert.match((await base()).feedback,/已经找不到原句/);
  await annotate({kind:"delete",id:1});assert.equal((await base()).feedback,questions);
  assert.equal(currentFeedback((await base()).feedback),"");
  assert.equal(await readText(file),original.replace("> 灯亮了。","> 灯已熄。"));
});
test("过期的增、改、删均不落盘；位置不符拒绝添加，通过场景默认只读",async()=>{
  await writeText(file,original);const stale=await base();
  await add("灯亮了。","第一条");const saved=await readText(file);
  for(const change of [{kind:"add",text:"窗",start:0,opinion:"迟到"},{kind:"edit",id:1,opinion:"迟到"},{kind:"delete",id:1}])
    await assert.rejects(annotate(change,stale),/发生变化/);
  await assert.rejects(annotate({kind:"add",start:0,text:"灯亮了。",opinion:"错位"}),/重新选择/);
  assert.equal(await readText(file),saved);
  await writeText(file,saved.replace("状态: 待审","状态: 已通过"));
  await assert.rejects(annotate({kind:"delete",id:1}),/继续修改/);
  await assert.rejects(saveAnnotation(book,id,{kind:"edit",id:1,opinion:"旧轮不可改"},await base(),true),/本轮没有/);
  await saveAnnotation(book,id,{kind:"add",start:0,text:"窗台",opinion:"重开后新增"},await base(),true);
  assert.equal((await base()).status,"已通过");
});
test("旧版选段修改作为追加意见保留，已应用的旧轮不被本轮重写",async()=>{
  const legacy=questions+"\r\n\r\n### 第 1 轮意见\r\n\r\n- 追加意见：\r\n  > 选段修改：这里换个动作。\r\n\r\n- 已应用 1 处修改：更换动作";
  await writeText(file,original.replace(questions,legacy));await add("灯亮了。","新批注");
  const b=await base(),parsed=parseFeedback(b.feedback);
  assert.ok(b.feedback.startsWith(legacy));assert.equal(parsed.rounds[0].extra,"选段修改：这里换个动作。");
  assert.equal(parsed.current.number,2);assert.equal(parsed.current.annotations.length,1);
});
