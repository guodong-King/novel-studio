import assert from "node:assert/strict";
import { before,after,test } from "node:test";
import path from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp,readFile,rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { stringify } from "yaml";
import { writeText,readText } from "../src/lib/store/index.ts";
import { saveDocument } from "../src/lib/store/library.ts";
import { truthPolicy,omission,truthPhrases,findLeaks } from "../src/lib/context/isolation.ts";
import { assemblePackage } from "../src/lib/context/index.ts";
import { payload } from "../src/lib/context/payload.ts";
import { prepare,sendPreview } from "../src/lib/desk/preview.ts";
import { sceneContent,sceneParts } from "../src/lib/desk/format.ts";
import { appendSettingAnnotation } from "../src/lib/desk/review.ts";
import { parseFeedback } from "../src/lib/desk/feedback.ts";
import { channels } from "../src/lib/model/index.ts";
import { readLog } from "../src/lib/model/logs.ts";
import { emptyMeta,usage } from "../src/lib/model/types.ts";
import { postContext } from "../src/lib/postwrite/context.ts";
import { preparePost,sendPost,checkPost,commitPost,parsePost } from "../src/lib/postwrite/workflow.ts";
import { hintContext } from "../src/lib/writing-hints/context.ts";
import { assembleRoom } from "../src/lib/ideation/context.ts";
import { openOutline,previewExpansion } from "../src/lib/outline/planning.ts";
import { outstandingReveal,pendingExplanations,syncRevealed,writeSettingBatch } from "../src/lib/impact/records.ts";
import { startImpact,impactContext,previewImpact,generateImpact,commitImpact } from "../src/lib/impact/workflow.ts";
import { parseImpact } from "../src/lib/impact/formats.ts";

let root;
const prior=process.env.NOVEL_STUDIO_ROOT;
const secret="城底埋着一面倒置的月亮",supplement="看守人的影子属于另一人",other="终章水底没有倒影";
const story="窗棂上映出两排灯火。",rule="R07 规定“蓝灯”只能映出一排灯火。";
const index="正文/第01卷/_章节.yaml",scene="正文/第01卷/001-1_蓝灯.md",rules="设定/硬规则.md",mystery="设定/谜团揭示.yaml",logFile="设定/变更记录.md";
const meta="# 注释\r\n书名: 校样\r\n当前卷: 1\r\n当前揭示层级:  'L1'   # 保留引号与空格\r\n";
const rows=[
  {层级:"L1",状态:"已揭示",真相:"河上有灯",写作暗示:null},
  {层级:"L2",状态:"已暗示",真相:secret,真相补充:[{原出处:"旧稿",原文:supplement}],写作暗示:"水面可写两重反光",关联伏笔:["F01"],变动历史:[{场景:"1-1",说明:"此意象直接指向秘密结局"}]},
  {层级:"L∞",状态:"未揭示",真相:other,写作暗示:null},
];
const file=(book,rel)=>"books/"+book+"/"+rel;
const read=(book,rel)=>readText(file(book,rel));
const save=(book,rel,value)=>writeText(file(book,rel),value);
const wire=p=>payload(p.blocks).system+"\n"+payload(p.blocks).input;
const req=(purpose,options)=>({purpose,chapter:1,sceneId:"1-1",options});
const resultTable="| # | 问题 | 结论 | 沉淀为规则 |\n|---|---|---|---|\n| 1 | 辨色 | 留下 | 不直接说明 |";
const sceneText=(status,body=story)=>sceneContent(stringify({场景:"1-1",标题:"蓝灯",状态:status,节拍:"POV: 老许"}),body,{"反馈结果":resultTable});
function mockModel(t,text){
  return t.mock.method(channels.claude,"call",async c=>({text,meta:emptyMeta(),usage:usage(c,text)}));
}
before(async()=>{
  root=await mkdtemp(path.join(tmpdir(),"novel-m9-"));process.env.NOVEL_STUDIO_ROOT=root;
  const names=["写作助手",...Object.keys(truthPolicy).filter(n=>n!=="生成正文")];
  for(const n of names){
    const rel="_shared/提示词模板/"+n+".md";
    await writeText(rel,await readFile(new URL("../../studio/"+rel,import.meta.url),"utf8"));
  }
  await writeText("_shared/通用写作规则.md","不要解释灯色。");
});
after(async()=>{
  if(prior===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=prior;
  assert.equal(path.dirname(path.resolve(root)),path.resolve(tmpdir()));
  if(process.platform==="win32")execFileSync("powershell.exe",["-NoProfile","-Command","Remove-Item -LiteralPath $env:NOVEL_M9_FIXTURE -Recurse -ErrorAction Stop"],{env:{...process.env,NOVEL_M9_FIXTURE:root},windowsHide:true});
  else await rm(root,{recursive:true});
});
async function fixture(book,status="已通过"){
  const files={
    "book.yaml":meta,[scene]:sceneText(status),
    [index]:stringify({卷:1,章节:[{章:1,章名:"来客",场景:["1-1"],揭示:"L1",伏笔:{新埋:["F01"],推进:["F02"],回收:[]}}]}),
    [mystery]:stringify(rows),[rules]:rule,"设定/人物/老许.md":"身份：守灯人",
    "大纲/全书.md":"---\n卷所属部: {1: 1}\n---\n## 定位\n保留定位\n## 6. 核心谜团\n### 候选\n全书不外传的真相\n## 结局\n保留结局",
    "大纲/第01部.md":"一部资料","大纲/第01卷-水岸.md":"| 段 | 章 | 内容 |\n| 开篇 | 1～4 | 夜行 |",
    "风格/风格画像.md":"画像","风格/范文库.md":"范文","记忆/事实.yaml":stringify([{主体:"老许",属性:"持有",值:"蓝灯",出处:"1-1"}]),
    "记忆/伏笔.yaml":stringify([{ID:"F01",内容:"蓝灯",计划埋设章:1,状态:"已埋"},{ID:"F02",内容:"看守人",计划推进章:[1]},
      {ID:"F03",内容:"门锁",计划回收章:1},{ID:"F04",内容:"来客",计划埋设章:1,状态:"已埋"}]),"记忆/信息差.yaml":"[]","记忆/场景摘要.yaml":"[]",
  };
  for(const [rel,source] of Object.entries(files))await save(book,rel,source);
}
test("逐个组装所有真实用途，写正文和批注修改隔离，规划、检查及提案知道真相",async()=>{
  const b="mystery-policy";await fixture(b);
  const expected={"生成正文":"暗示","局部修改":"暗示","反馈结果":"不注入"};
  const actual={};
  const full=async(n,p)=>{assert.ok(wire(await p).includes(secret),n);actual[n]="全文";};
  for(const n of ["按章审校","规则回写","记忆抽取"])await full(n,postContext(b,req(n)));
  for(const n of ["起草节拍","写作暗示起草"])await full(n,n==="起草节拍"?assemblePackage(b,req(n)):hintContext(b,["L2"]));
  const outline=await openOutline(b),scope={start:2,end:2,count:1,confirmed:false};
  for(const [key,n] of [["全书0","展开部卷"],["部1","展开部卷"],["卷1","展开章纲"]])await full(n,previewExpansion(b,outline.id,key,scope,"claude"));
  const session={节点:"卷1",类别:"构思",选中:["1-1"],组合说明:"一种",方向:"查灯",约束:"保留线索",作者记录:[],轮次:[]};
  for(const n of ["方案生成","人物推演","反套路检查","结构评估","收敛"])
    await full(n,assembleRoom(b,session,{tool:n,people:["老许"],target:{位置:rules}}));
  await full("影响分析",impactContext(b,{file:rules,before:rule,after:rule,selection:"蓝灯"},["蓝灯"]));
  await save(b,scene,appendSettingAnnotation(sceneText("待审"),story,"从另一角度写。"));
  const feedback=await assemblePackage(b,req("反馈结果"));assert.ok(!wire(feedback).includes(secret));actual.反馈结果=expected.反馈结果;
  for(const n of ["生成正文","局部修改"]){
    const p=await assemblePackage(b,req(n)),s=wire(p);
    for(const kept of ["河上有灯","水面可写两重反光","已暗示","关联伏笔","F01",omission,"保留定位","保留结局"])assert.ok(s.includes(kept),kept);
    for(const forbidden of [secret,supplement,other,"此意象直接指向秘密结局","全书不外传的真相"])assert.ok(!s.includes(forbidden),forbidden);
    assert.deepEqual(p.isolation.empty,["L∞"]);assert.ok(!p.blocks.find(v=>v.number===p.isolation.settingsBlock).text.includes("L∞"));
    actual[n]=expected[n];
  }
  assert.deepEqual(actual,truthPolicy);
});
test("短谜底名只有与所属层级同句靠近才标红，不把卷名或邻行的层号当作泄露",()=>{
  const rules=truthPhrases([{层级:"L4",真相:"历史上发生过“勘误”"}]);
  const scan=s=>findLeaks(s,rules,"伏笔.yaml",3).map(h=>h.phrase);
  assert.deepEqual(scan("卷名：勘误。另见 L4。\nL4\n勘误"),[]);
  assert.deepEqual(scan("计划回收：L4 勘误"),["L4 勘误"]);
  assert.deepEqual(scan("勘误对应 L4"),["勘误对应 L4"]);
});
test("最终上下文逐文件查出夹带片段，空层或未授权命中不调用；选择、原文与例外记入实际调用日志",async t=>{
  const b="leak-check";await fixture(b,"节拍已确认");const fake=mockModel(t,"一盏灯。");
  await save(b,"设定/人物/老许.md","身份：守灯人\n"+supplement);
  const v=await prepare(b,req("生成正文"),"claude"),selected=v.blocks.map(b=>b.number);
  assert.deepEqual(v.isolation.hits.map(h=>[h.level,h.phrase,h.source]),[["L2",supplement,file(b,"设定/人物/老许.md")]]);
  const send=consent=>sendPreview(b,v.id,selected,"离线测试",undefined,consent);
  await assert.rejects(send(),/补写 L∞/);
  await assert.rejects(send({skipEmpty:true}),/泄底|真相片段/);assert.equal(fake.mock.callCount(),0);
  const log=await readLog(b,(await send({skipEmpty:true,allowLeaks:true})).key);
  assert.equal(log.input,payload(v.blocks).input);assert.match(log.isolationNotes.join("\n"),/作者手动.*L∞/);
  assert.match(log.isolationNotes.join("\n"),/人物\/老许/);assert.ok(!log.input.includes(secret)&&!log.input.includes(other));
  const restored=await prepare(b,req("生成正文",{restored:["L2"]}),"claude");
  assert.ok(wire(restored).includes(secret));assert.ok(!wire(restored).includes(other));assert.ok(wire(restored).includes(omission));
  const r=await sendPreview(b,restored.id,selected,"离线测试",undefined,{skipEmpty:true,allowLeaks:true});
  assert.match((await readLog(b,r.key)).isolationNotes.join("\n"),/作者手动恢复谜团表全文：L2/);
  const next=await prepare(b,req("生成正文"),"claude");assert.ok(!wire(next).includes(secret));
  const all=await prepare(b,req("生成正文",{restored:["L2","L∞"],whole:true}),"claude");
  assert.match(wire(all),/全书不外传的真相/);
  const override=await sendPreview(b,all.id,selected,"离线测试",undefined,{allowLeaks:true});
  assert.match((await readLog(b,override.key)).isolationNotes.join("\n"),/作者手动恢复全书大纲核心谜团全文：L2、L∞/);
});
test("谜团状态与正文界限独立，确认同步才改变层级，保留原注释、引号和换行；旧预览失效",async t=>{
  const b="reveal-status";await fixture(b,"节拍已确认");const fake=mockModel(t,"测试");
  const v=await prepare(b,req("生成正文"),"claude");
  const change={file:file(b,mystery),before:stringify(rows),after:stringify(rows.map(r=>r.层级==="L2"?{...r,状态:"已揭示"}:r))};
  const offer={book:b,current:"L1",level:"L2"};
  assert.deepEqual((await writeSettingBatch(b,[change])).syncOffer,offer);
  assert.deepEqual(await outstandingReveal(b),offer);
  assert.equal(await read(b,"book.yaml"),meta);
  assert.ok(!wire(await assemblePackage(b,req("生成正文"))).includes(secret));
  await syncRevealed(b,"L2");
  assert.equal(await read(b,"book.yaml"),meta.replace("'L1'","'L2'"));assert.equal(await outstandingReveal(b),null);
  const fresh=await assemblePackage(b,req("生成正文"));assert.ok(wire(fresh).includes(secret));assert.ok(!wire(fresh).includes(other));
  await assert.rejects(sendPreview(b,v.id,v.blocks.map(x=>x.number),"离线",undefined,{skipEmpty:true}),/重新预览/);
  assert.equal(fake.mock.callCount(),0);
  assert.equal((await read(b,logFile)).match(/^## /gm).length,1);
  const already=await writeSettingBatch(b,[{...change,before:change.after,after:change.after+"\n"}]);
  assert.equal(already.syncOffer,undefined);
});
test("文档库和已确认的规则回写都记录一次，回写同步也需作者另行确认",async t=>{
  const b="rule-writeback";await fixture(b);
  await saveDocument(file(b,"设定/人物/老许.md"),"身份：巡灯人",{content:"身份：守灯人"},"确定职责");
  assert.match(await read(b,logFile),/确定职责[\s\S]*人物\/老许/);
  const output=["<<<规则提案","来源：反馈结果第 1 条","建议范围：只限本书","写入位置：本书设定稿：谜团揭示.yaml","理由：本章已揭示","<<<原文","状态: 已暗示","===新文","状态: 已揭示",">>>","","## 不建议写入的条目","无"].join("\n");
  mockModel(t,output);
  const p=await preparePost(b,req("规则回写"),"claude");const r=await sendPost(b,p.id,p.blocks.map(x=>x.number),"离线");
  const plan=checkPost(b,r.id,{accepted:[0]});assert.ok(plan.token);
  assert.equal((await commitPost(b,r.id,plan.token)).syncOffer.level,"L2");
  assert.equal(await read(b,"book.yaml"),meta);
  const log=await read(b,logFile);assert.equal(log.match(/^## /gm).length,2);assert.match(log,/作者确认规则回写提案/);
});
test("按章上限独立于全书，代码原文命中不依赖模型；两处计划合并去重，缺项或无引文不能写入",async()=>{
  const b="audit-items";await fixture(b);
  await save(b,"book.yaml",meta.replace("'L1'","'L2'"));
  await save(b,scene,sceneText("已通过",story+"\n"+secret));
  const base=await postContext(b,req("按章审校"));
  assert.deepEqual(base.auditHits.map(h=>[h.source,h.level,h.phrase]),[["1-1","L2",secret]]);
  assert.deepEqual(base.planned,["F01 新埋","F04 新埋","F02 推进","F03 回收"]);
  const lines=["| # | 检查项 | 位置 | 问题 | 依据 | 程度 | 修改方向 |","|---|---|---|---|---|---|---|",
    "| 1 | 揭示层级 | 本章 | 有一处超限 | 上限 L1 | 重 | 检查灯影 |",
    ...base.planned.map((p,i)=>"| "+(i+2)+" | 伏笔落实 | "+(i===3?"本章未找到":"1-1「"+story+"」")+" | "+p+"："+["已落实","部分","部分","未落实"][i]+" | 计划 | — | — |")];
  const parse=lines=>parsePost(base,lines.join("\n")+"\n\n## 总评\n\n有待核对。");
  const report=parse(lines);assert.equal(report.warning,undefined);assert.equal(report.audit.rows.length,6);
  assert.equal(report.audit.rows.at(-1).位置,"1-1「"+secret+"」");
  assert.match(parse(lines.slice(0,-1)).warning,/F03/);
  assert.match(parse(lines.map(l=>l.replace(story,"并不存在"))).warning,/准确引文/);
});
test("修改与选段两种分析、可编辑搜索词、假模型五类结果、四种处理与原子保存",async t=>{
  const b="impact-actions";await fixture(b);
  const input={file:rules,before:rule,after:"R07 规定“蓝灯”映出两排灯火。"};
  const start=startImpact(input);assert.ok(start.terms.includes("R07")&&start.terms.includes("蓝灯"));assert.match(start.description,/－ R07[\s\S]*＋ R07/);
  const selected={...input,after:rule,selection:"蓝灯"};assert.equal(startImpact(selected).description,"蓝灯");
  assert.equal(startImpact({file:rules,before:"甲\r\n乙",after:"甲\r\n乙",selection:"甲\n乙"}).description,"甲\n乙");
  const terms=["两排灯火","蓝灯"],base=await impactContext(b,input,terms);
  assert.ok(base.hits.some(h=>h.scene==="1-1" && h.section==="正文" && (h.left+h.term+h.right).includes(story)));
  assert.match(wire(base),/相关事实条目[\s\S]*事实-1/);assert.ok(wire(base).includes(secret));
  const row=(编号,引文,影响)=>({编号,引文,影响});
  const raw=JSON.stringify({正文场景:[row("1-1",story,"改为单灯的反应")],事实条目:[row("事实-1","","核对老许的持有物")],
    伏笔:[row("F01","","解释灯的来源")],硬规则冲突:[row("R07","","规则已改")],揭示层级:[row("L2","","判断可能提前揭示")]});
  const model=mockModel(t,raw);assert.throws(()=>parseImpact("{}"),/缺少/);
  const v=await previewImpact(b,input,terms);assert.equal(v.effort,"medium");
  const res=await generateImpact(b,v.id,"离线分析");assert.equal(res.items.length,5);assert.equal(model.mock.callCount(),1);
  const choices=[{action:"改正文"},{action:"改台账",ledger:"事实/事实-1"},{action:"后文解释"},{action:"不处理"},{action:"不处理"}];
  await assert.rejects(commitImpact(b,v.id,"",choices),/填写原因/);
  await assert.rejects(commitImpact(b,v.id,"测试",[{action:"改正文",quote:"伪造引文"},...choices.slice(1)]),/引文/);
  assert.equal(await read(b,rules),rule);const old=await read(b,scene);
  const result=await commitImpact(b,v.id,"改为双影",choices);
  assert.deepEqual(result.editTargets.map(t=>[t.ref,t.index]),[["事实-1",0]]);assert.deepEqual(result.sceneIds,["1-1"]);
  const draft=sceneParts(await read(b,scene));assert.equal(draft.body,sceneParts(old).body);assert.equal(draft.doc.get("状态"),"已通过");
  const round=parseFeedback(draft.notes.反馈问题,{status:"已通过",result:resultTable}).current;
  assert.equal(round.annotations[0].text,story);assert.match(round.annotations[0].opinion,/改为双影[\s\S]*R07/);
  const next=await assemblePackage(b,req("局部修改",{reopen:true}));assert.match(wire(next),/改为双影/);assert.ok(!wire(next).includes(secret));
  const record=await read(b,logFile);for(const word of ["改为双影","改正文","改台账","待后文解释","不处理","－ R07","＋ R07"])assert.ok(record.includes(word),word);
  assert.deepEqual(await pendingExplanations(b),["伏笔 F01 · 解释灯的来源"]);
  assert.equal(await read(b,rules),input.after);
  const manual=await previewImpact(b,{...selected,before:input.after,after:input.after},["蓝灯"]);
  await generateImpact(b,manual.id,"手动选段");
  await commitImpact(b,manual.id,"只记录选段",choices.map(()=>({action:"不处理"})));
  assert.equal(await read(b,rules),input.after);
  assert.match(await read(b,logFile),/选段影响分析[\s\S]*分析选段：蓝灯/);
});
