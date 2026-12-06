import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse, stringify } from "yaml";
import { summaryLedger, previewSummary, generateSummary, reviewSummary, commitSummary } from "../src/lib/summaries/workflow.ts";
import { summaryFields } from "../src/lib/summaries/catalog.ts";
import { openOutline, previewExpansion } from "../src/lib/outline/planning.ts";
import { assembleRoom } from "../src/lib/ideation/context.ts";
import { assembleContext } from "../src/lib/context/index.ts";
import { front } from "../src/lib/outline/tree.ts";
import { editSceneFields, sceneContent, sceneParts } from "../src/lib/desk/format.ts";
import { applyChanges, reviewBase } from "../src/lib/desk/review.ts";
import { readText, writeText, listHistory, fileModifiedAt } from "../src/lib/store/index.ts";
import { readOptional } from "../src/lib/impact/records.ts";
import { channels } from "../src/lib/model/index.ts";
import { usage, emptyMeta } from "../src/lib/model/types.ts";
import { listLogs } from "../src/lib/model/logs.ts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SummaryWarning } from "../src/components/summary-warning.ts";

const book="harbor",root="books/harbor/",shared=fileURLToPath(new URL("../../studio/_shared/",import.meta.url));
const read=f=>readText(root+f),write=(f,value)=>writeText(root+f,value);
const meta={书名:"测试港",记忆版本:3,当前卷:2,当前揭示层级:"L1",硬规则范围:"R01",写作型号:"writer",
  状态字段:{通用:["位置"]},摘要篇幅:{场景:[8,20],章:42,卷:50,部:80,全书:60},场景摘要替换阈值:500};
const index=n=>"正文/第0"+n+"卷/_章节.yaml";
const scene=n=>"正文/第0"+n+"卷/00"+n+"-1_河岸.md";
const audit={通过:true,总评:"作者确认",问题:[]};
const table=(n,review=audit)=>stringify({卷:n,章节:[{章:n,场景:[n+"-1"],章名:"河岸",按章审校:review,伏笔:{回收:n===2?["F01"]:[]}}]});
const volume="记忆/卷摘要/第01卷.md",part="记忆/部快照/第01部.md",whole="记忆/全书梗概.md";
const target={场景摘要:"记忆/场景摘要.yaml",章摘要:"记忆/章摘要.yaml",卷摘要:volume,部快照:part,全书梗概:whole};
const quote="青砖下压着一枚铜钥匙。";
const textOf=p=>p.blocks.map(b=>b.text).join("\n");
async function fixture(t){
  const tmp=await mkdtemp(path.join(tmpdir(),"novel-m13-")),previous=process.env.NOVEL_STUDIO_ROOT;
  process.env.NOVEL_STUDIO_ROOT=tmp;
  t.after(async()=>{
    if(previous===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=previous;
    assert.equal(path.dirname(path.resolve(tmp)),path.resolve(tmpdir()));
    if(process.platform==="win32")execFileSync("powershell.exe",["-NoProfile","-Command","Remove-Item -LiteralPath $env:NOVEL_M13_TEMP -Recurse -ErrorAction Stop"],{windowsHide:true,env:{...process.env,NOVEL_M13_TEMP:tmp}});
    else await rm(tmp,{recursive:true});
  });
  await cp(shared,path.join(tmp,"studio/_shared"),{recursive:true,filter:f=>path.basename(f)!=="模型设置.yaml"});
  await cp(path.join(shared,"新书模板"),path.join(tmp,"studio",root),{recursive:true});
  await write("book.yaml",stringify(meta));
  await write("大纲/全书.md","---\n卷所属部: {1: 1, 2: 2}\n---\n远航");
  await write("大纲/第02部.md","归航");await write("大纲/第02卷.md","| 卷末 | 2 | 归航 |");
  for(const n of [1,2]){
    await write(index(n),table(n));
    await write(scene(n),sceneContent(stringify({场景:n+"-1",标题:"河岸",状态:n===1?"已通过":"节拍已确认",节拍:"POV: 甲\n必须包含: 回收 F01"}),n===1?"仅在早期定稿出现。"+quote:""));
  }
  await write("记忆/伏笔.yaml",stringify([{ID:"F01",埋设:"1-1",埋设原文:quote,状态:"已埋",计划回收章:2}]));
  t.mock.method(channels.claude,"call",async call=>{
    const kind=call.purpose;
    assert.equal(call.model,kind==="场景摘要"?"sonnet":"writer");
    assert.equal(call.effort,["部快照","全书梗概"].includes(kind)?"high":"medium");
    const text=stringify(Object.fromEntries(summaryFields[kind].map(k=>[k,kind+"专有记号"+k])));
    return {text,usage:usage(call,text),meta:emptyMeta()};
  });
}

async function propose(kind,key=kind==="全书梗概"?"0":kind==="场景摘要"?"1-1":"1"){
  const preview=await previewSummary(book,kind,key);
  const {draft}=await generateSummary(book,preview.id,randomUUID(),undefined,!!preview.advisory);
  return {preview,draft};
}
async function save(kind,key){
  const {preview,draft}=await propose(kind,key),plan=reviewSummary(book,preview.id,draft);
  await commitSummary(book,preview.id,plan.token);return preview;
}
test("五层摘要均经模型、逐字段提案及差异确认，卷末与部末检查、模型设置、依据版本和修改历史",async t=>{
  await fixture(t);
  await write(index(1),table(1,null));
  await assert.rejects(previewSummary(book,"章摘要","1"),/按章审校/);
  await write("记忆/迁移待确认.yaml",stringify([{类别:"章摘要",对象:"1",状态:"待确认"}]));
  await write("大纲/第01卷.md","| 灯下 | 1～3 | 未写完 |");
  await assert.rejects(previewSummary(book,"卷摘要","1"),/尚未写完/);
  await assert.rejects(previewSummary(book,"部快照","1"),/尚未写完/);
  await assert.rejects(previewSummary(book,"全书梗概","0"),/第一卷写完/);
  await write("大纲/第01卷.md","| 灯下 | 1 | 卷末 |");
  const stamp=new Date(await fileModifiedAt(root+scene(1))).toISOString();
  for(const kind of Object.keys(summaryFields)){
    const file=target[kind],before=await readOptional(root+file),{preview,draft}=await propose(kind);
    assert.ok(textOf(preview).includes(({场景摘要:"8～20",章摘要:"42",卷摘要:"50",部快照:"80",全书梗概:"60"})[kind]+" 字"));
    if(kind==="部快照"||kind==="卷摘要")assert.match(preview.advisory,/建议先跑全局巡检/);
    assert.equal(await readOptional(root+file),before);
    const edited={...draft,[summaryFields[kind][0]]:"作者校订。"};
    const first=reviewSummary(book,preview.id,draft),final=reviewSummary(book,preview.id,edited);
    assert.match(final.diffs[0].lines.map(l=>l.text).join(""),/作者校订/);
    assert.equal(await readOptional(root+file),before);
    await assert.rejects(commitSummary(book,preview.id,first.token),/查看差异/);
    await commitSummary(book,preview.id,final.token);
    const raw=await read(file),record=file.endsWith(".md")?front(raw).meta:parse(raw)[0];
    assert.deepEqual(record.依据版本,kind==="场景摘要"?stamp:{"1-1":stamp});
    if(kind==="部快照"){assert.equal(record.已确认,true);for(const k of summaryFields[kind])assert.ok(raw.includes("## "+k));}
    if(kind==="全书梗概")assert.equal(record.截至卷,1);
  }
  assert.equal(parse(await read("记忆/迁移待确认.yaml"))[0].状态,"已确认");
  await write("巡检/第01卷_2026-12-06.md","巡检已完成");
  assert.equal((await previewSummary(book,"部快照","1")).advisory,"");
  assert.equal((await summaryLedger(book)).filter(r=>r.status==="已生成").length,5);
  assert.equal((await listLogs(book)).length,5);
  await save("卷摘要");assert.equal((await listHistory(root+volume)).length,1);
});

test("局部修改和直接保存联动五层，未用到的旧摘要不报警；压缩边界保留埋设原文，刷新不能借旧摘要洗新依据",async t=>{
  await fixture(t);
  for(const kind of Object.keys(summaryFields))await save(kind);
  const base=await read(scene(1));
  await applyChanges(book,"1-1",reviewBase(sceneParts(base)),[{original:"早期定稿",revised:"改过的正文",reason:"作者改稿"}],{reopen:true});
  const rows=await summaryLedger(book);
  assert.deepEqual(rows.filter(r=>r.status==="待更新").map(r=>r.kind).sort(),Object.keys(summaryFields).sort());
  for(const purpose of ["生成正文","起草节拍"]){
    const blocks=await assembleContext(book,{purpose,chapter:2,sceneId:"2-1"});
    const summary=blocks.find(b=>b.staleSummaries),actual=textOf({blocks});
    assert.ok(summary.summaryNotes.some(s=>s.includes("部快照")));
    assert.ok(summary.staleSummaries.includes("第 1 部快照"));
    const render=block=>renderToStaticMarkup(createElement(SummaryWarning,{block}));
    assert.match(render(summary),/<mark class="stale-summary"[^>]*>[^<]*待更新[^<]*第 1 部快照/);
    assert.equal(render({...summary,selected:false}),"");
    assert.ok(!summary.staleSummaries.some(s=>s==="场景 1-1 摘要"||s==="第 1 章摘要"));
    assert.match(actual,/部快照专有记号/);
    assert.doesNotMatch(actual,/场景摘要专有记号|章摘要专有记号|卷摘要专有记号|仅在早期定稿出现/);
    assert.ok(blocks.find(b=>b.name.includes("埋设原文")&&b.required).text.includes(quote));
  }
  await write(scene(1),editSceneFields(await read(scene(1)),{状态:"已通过"}));
  const fresh=await propose("卷摘要");
  assert.match(textOf(fresh.preview),/改过的正文/);
  await commitSummary(book,fresh.preview.id,reviewSummary(book,fresh.preview.id,fresh.draft).token);
  assert.equal((await summaryLedger(book)).find(r=>r.kind==="卷摘要"&&r.key==="1").status,"已生成");
  const pending=await propose("部快照"),plan=reviewSummary(book,pending.preview.id,pending.draft);
  await write(scene(1),(await read(scene(1))).replace("改过的正文","直接保存的新正文"));
  await assert.rejects(commitSummary(book,pending.preview.id,plan.token),/已变化/);
  assert.equal((await summaryLedger(book)).filter(r=>r.status==="待更新").length,5);
});

test("展开章纲、构思室、结构评估在超额时说明场→章→卷→部的替换，没覆盖的场不丢；未超额仍用场摘要",async t=>{
  await fixture(t);
  await save("场景摘要");await save("章摘要");
  const session={节点:"卷1",方向:"灯塔",轮次:[],选中:[],作者记录:[]};
  async function previews(){
    const {id}=await openOutline(book);
    return Promise.all([previewExpansion(book,id,"卷2",{start:3,end:3,count:1}),
      ...["方案生成","结构评估"].map(tool=>assembleRoom(book,session,{tool}))]);
  }
  for(const p of await previews()){assert.match(textOf(p),/场景摘要专有记号/);assert.doesNotMatch(textOf(p),/章摘要专有记号/);}
  await write("book.yaml",stringify({...meta,场景摘要替换阈值:1}));
  for(const kind of ["章摘要","卷摘要","部快照"]){
    if(kind!=="章摘要")await save(kind);
    for(const p of await previews()){
      const block=p.blocks.find(b=>b.summaryNotes);
      assert.match(block.text,new RegExp(kind+"专有记号"));assert.doesNotMatch(block.text,/场景摘要专有记号/);
      assert.ok(block.summaryNotes.some(s=>(s.includes("1-1")||s.includes("第 1 部"))&&s.includes("改用")));
    }
  }
  await write(scene(2),sceneContent(stringify({场景:"2-1",状态:"已通过",节拍:"到岸"}),"第二卷末。"));
  await save("场景摘要","2-1");
  const p=await assembleRoom(book,{...session,节点:"卷2"},{tool:"方案生成"}),b=p.blocks.find(b=>b.summaryNotes);
  assert.match(b.text,/部快照专有记号/);assert.match(b.text,/场景 2-1 摘要/);assert.doesNotMatch(b.text,/场景 1-1 摘要/);
  assert.match(b.summaryNotes.join(""),/保留原摘要/);
});

test("梗概只覆盖已完成卷，下一卷完结才续写；旧卷有改动时从定稿重建，不向后倒退",async t=>{
  await fixture(t);
  await save("全书梗概");
  await write(scene(2),sceneContent(stringify({场景:"2-1",状态:"已通过",节拍:"到岸"}),"第二卷末。"));
  assert.equal((await summaryLedger(book)).find(r=>r.kind==="全书梗概").status,"可续写");
  const preview=await save("全书梗概");
  assert.ok(preview.blocks.some(b=>b.name==="前次已确认的全书梗概"));
  assert.doesNotMatch(textOf(preview),/仅在早期定稿出现/);
  const meta=front(await read(whole)).meta;
  assert.deepEqual(Object.keys(meta.依据版本),["1-1","2-1"]);assert.equal(meta.截至卷,2);
  await write(scene(2),editSceneFields(await read(scene(2)),{状态:"待审"}));
  await assert.rejects(previewSummary(book,"全书梗概","0"),/退回/);
});
