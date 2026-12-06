import assert from "node:assert/strict";
import {before, beforeEach, after, test} from "node:test";
import path from "node:path";
import {tmpdir} from "node:os";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {initialStudio} from "./fixtures/initial-studio.mjs";
import {createBook} from "../src/lib/store/books.ts";
import {writeText,readText,listHistory,readHistory} from "../src/lib/store/index.ts";
import {findScene} from "../src/lib/desk/index.ts";
import {applyChanges,reviewBase,saveAnnotation} from "../src/lib/desk/review.ts";
import {parseReplacements} from "../src/lib/desk/proposals.ts";
import {parseFeedback,currentFeedback} from "../src/lib/desk/feedback.ts";
import {locateAnnotations} from "../src/lib/desk/annotations.ts";
import {prepare,sendPreview,applyDecisions} from "../src/lib/desk/preview.ts";
import {assembleContext} from "../src/lib/context/index.ts";
import {channels} from "../src/lib/model/index.ts";
import {emptyMeta,usage} from "../src/lib/model/types.ts";

const book="lamp-book",id="1-1",file="books/"+book+"/正文/第01卷/001-1_灯.md";
const original=["---","场景: 1-1","标题: 灯","状态: 待审","节拍: 船到岸边","---","",
  "灯亮了。","","他把账册推回去。","","木船靠岸。","","## 自检","","无。","","## 与节拍的偏差","","无。","",
  "## 反馈问题","","1. 如何改？","","### 第 1 轮意见","","- 追加意见：","  > 请提出几处修改。","","## 反馈结果",""].join("\r\n");
const raw=await readFile(new URL("./fixtures/rework-proposals.md",import.meta.url),"utf8");
const items=parseReplacements(raw).items;
const req={chapter:1,sceneId:id,purpose:"局部修改"};
const base=async()=>reviewBase(await findScene(book,id));
const prior=process.env.NOVEL_STUDIO_ROOT;
let root;
before(async()=>{
  root=await mkdtemp(path.join(tmpdir(),"提案再改-"));process.env.NOVEL_STUDIO_ROOT=root;
  await initialStudio(root);await createBook({id:book,title:"灯船",genre:"",premise:""});
});
beforeEach(()=>writeText(file,original));
after(async()=>{
  if(prior===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=prior;
  await rm(root,{recursive:true});
});

async function fixtureProposal(){
  const view=await prepare(book,req,"claude");
  const previous=channels.claude;
  channels.claude={...previous,call:async c=>({text:raw,usage:usage(c,raw),meta:emptyMeta()})};
  try {return (await sendPreview(book,view.id,view.blocks.map(b=>b.number),"sample")).changeSet;}
  finally {channels.claude=previous;}
}

test("接受一处、再改两处、不改一处：在新稿上定位，一次提交只存一份完整旧稿",async()=>{
  const proposal=await fixtureProposal(),before=await base(),history=await listHistory(file);
  assert.equal(proposal.items.length,4);assert.equal(proposal.items[2].at,-1);
  const opinion="不要直说。\n\n> 换成一个动作。";
  await applyDecisions(book,id,proposal.id,{accepted:[0],rework:[{index:1,opinion},{index:2,opinion:"换个声音。"}]});
  const updated=await base(),{current,rounds}=parseFeedback(updated.feedback);
  assert.equal(updated.body,before.body.replace(items[0].original,items[0].revised));
  assert.equal(rounds.length,2);assert.equal(current.number,2);
  assert.match(updated.feedback,/- 再改 2 处，转入第 2 轮批注/);
  assert.match(rounds[0].applied[0],/^已应用 1 处修改/);
  const [a,b]=current.annotations;assert.equal(current.annotations.length,2);
  assert.deepEqual(a,{id:1,start:updated.body.replace(/\r\n/g,"\n").indexOf(items[1].original),text:items[1].original,opinion,rejectedProposal:items[1].revised});
  assert.notEqual(a.start,proposal.items[1].at);
  assert.equal(b.start,null);assert.equal(b.rejectedProposal,items[2].revised);
  assert.deepEqual(locateAnnotations(updated.body,current.annotations).map(n=>n.at),[a.start,-1]);
  assert.ok(!updated.feedback.includes(items[3].revised));
  const versions=await listHistory(file);assert.equal(versions.length,history.length+1);
  assert.equal(await readHistory(file,versions[0]),original);
  await assert.rejects(applyDecisions(book,id,proposal.id,{accepted:[0],rework:[]}),/失效/);

  const blocks=await assembleContext(book,req);
  for(const note of current.annotations){
    assert.ok(blocks.at(-1).text.includes("意见：\n"+note.opinion+"\n未采纳的提议（作者已否决这种改法，不要再给出相同或相近的修改）：\n"+note.rejectedProposal));
  }
  await saveAnnotation(book,id,{kind:"edit",id:1,opinion:"再补一点停顿。"},updated);
  assert.equal(parseFeedback((await base()).feedback).current.annotations[0].rejectedProposal,items[1].revised);
});
test("只有再改也能结转；不改正文、换行、原有通过状态",async()=>{
  const approved=original.replace("状态: 待审","状态: 已通过");await writeText(file,approved);
  const before=await base(),history=await listHistory(file);
  const message=await applyChanges(book,id,before,[],{reopen:true,rework:[{item:items[2],opinion:"要改，不是这样改。"}]});
  const updated=await base();assert.match(message,/正文未改/);assert.equal(updated.status,"已通过");
  assert.equal((await readText(file)).split("## 反馈问题")[0],approved.split("## 反馈问题")[0]);
  assert.match(updated.feedback,/- 已应用 0 处修改/);assert.equal(parseFeedback(updated.feedback).current.annotations[0].start,null);
  assert.equal((await listHistory(file)).length,history.length+1);
});
test("被接受的替换覆盖原文、或新稿有多个命中时，再改批注均未定位",async()=>{
  await applyChanges(book,id,await base(),[items[0]],{rework:[
    {item:{...items[0],original:"灯亮",revised:"不应采用"},opinion:"再看灯色"},
    {item:{...items[0],original:"。"},opinion:"调整收尾"},
  ]});
  const b=await base(),annotations=parseFeedback(b.feedback).current.annotations;
  assert.deepEqual(annotations.map(n=>n.start),[null,null]);
  assert.ok(annotations.every(n=>locateAnnotations(b.body,[n])[0].at===-1));
});
test("否决的提议可以有空行、引用、伪标题、末尾空行或为空（原建议删除）",async()=>{
  const rejected='第一行\n\n  > “意见：”\n### 第 9 轮意见\n- 已应用 8 处修改：示例\n';
  await applyChanges(book,id,await base(),[],{rework:[
    {item:{...items[1],revised:rejected},opinion:"保留空行。\n\n改语气。"},
    {item:{...items[2],revised:""},opinion:"不要删除。"},
  ]});
  let b=await base();const {rounds,current}=parseFeedback(b.feedback);assert.equal(rounds.length,2);
  assert.equal(current.annotations[0].rejectedProposal,rejected);assert.equal(current.annotations[1].rejectedProposal,"");
  assert.match(currentFeedback(b.feedback),/（删除这段原文）/);
  await saveAnnotation(book,id,{kind:"add",start:0,text:"灯",opinion:"普通批注"},b);
  b=await base();const notes=parseFeedback(b.feedback).current.annotations;
  assert.equal(notes[0].rejectedProposal,rejected);assert.equal(notes[1].rejectedProposal,"");assert.ok(!("rejectedProposal" in notes[2]));
  await saveAnnotation(book,id,{kind:"delete",id:2},b);
  assert.doesNotMatch(currentFeedback((await base()).feedback),/不要删除/);
});
test("无事可做、空意见、无效或重复序号、未定位的接受：均不消费提案或写入历史",async()=>{
  const p=await fixtureProposal(),history=await listHistory(file);
  for(const [accepted,rework] of [[[],[]],[[],[{index:1,opinion:" \n "}]],[[],[{index:99,opinion:"错"}]],
    [[0],[{index:0,opinion:"重复"}]],[[2],[{index:1,opinion:"不能部分写入"}]]]){
    await assert.rejects(applyDecisions(book,id,p.id,{accepted,rework}));
  }
  assert.equal(await readText(file),original);assert.deepEqual(await listHistory(file),history);
  await applyDecisions(book,id,p.id,{accepted:[0],rework:[]});
  assert.doesNotMatch((await base()).feedback,/- 再改/);
});
test("过期或重叠的批次整批拒绝，不留下下一轮或中间正文",async()=>{
  const p=await fixtureProposal(),stale=await base();
  await writeText(file,original.replace("请提出几处修改。","作者在别处补了一句。"));
  const disk=await readText(file),history=await listHistory(file);
  await assert.rejects(applyDecisions(book,id,p.id,{accepted:[0],rework:[{index:2,opinion:"再看"}]}),/发生变化/);
  await assert.rejects(applyChanges(book,id,stale,[],{rework:[{item:items[1],opinion:"换种方式"}]}),/发生变化/);
  await assert.rejects(applyChanges(book,id,await base(),[items[1],{...items[1],original:"账册"}],
    {rework:[{item:items[2],opinion:"另提"}]}),/重叠/);
  assert.equal(await readText(file),disk);assert.deepEqual(await listHistory(file),history);
});
