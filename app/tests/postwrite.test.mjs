import assert from "node:assert/strict";
import {after,before,test} from "node:test";
import path from "node:path";
import {tmpdir} from "node:os";
import {mkdtemp,mkdir,writeFile,rm} from "node:fs/promises";
import {checkedYaml} from "../src/lib/store/library.ts";
import {listDir,listHistory,readText,writeBatch,writeText} from "../src/lib/store/index.ts";
import {postContext,sharedRules} from "../src/lib/postwrite/context.ts";
import {parseMemory,parseRules,parseAudit,ledgers} from "../src/lib/postwrite/formats.ts";
import {setField} from "../src/lib/postwrite/yaml.ts";
import {memoryChange} from "../src/lib/postwrite/memory.ts";
import {buildPlan,ruleFile} from "../src/lib/postwrite/plan.ts";
import {parsePost,preparePost,sendPost,checkPost,commitPost,previewAnnotation,savedAudit} from "../src/lib/postwrite/workflow.ts";
import {readLedgers,searchBook,ledgerMarkdown,originScenes,hookState} from "../src/lib/postwrite/library.ts";
import {sceneParts} from "../src/lib/desk/format.ts";
import {parseFeedback} from "../src/lib/desk/feedback.ts";
import {chapterAnnotation} from "../src/lib/desk/review.ts";
import {channels} from "../src/lib/model/index.ts";
import {emptyMeta,usage} from "../src/lib/model/types.ts";
import {defaults,resolveModel} from "../src/lib/model/settings.ts";
import {payload} from "../src/lib/context/payload.ts";
import {randomUUID} from "node:crypto";

const book="sample",prefix="books/"+book,home=process.env.NOVEL_STUDIO_ROOT;
let root;
const fm=(id,status="已通过")=>"---\n场景: "+id+"\n状态: "+status+"\n标题: 雨夜\n节拍: |\n  唱歌\n---\n\n独有的唱歌，唱歌。\n\n## 自检\n唱歌自检\n\n## 与节拍的偏差\n偏差\n\n## 反馈问题\n唱歌问题\n\n## 反馈结果\n\n| # | 问题 | 结论 | 沉淀为规则 |\n|---|---|---|---|\n| 1 | 甲 | 留 | 不直说 |\n| 2 | 乙 | 好 | — |\n| 3 | 丙 | 准 | 有停顿 |\n";
const dir=prefix+"/正文/第01卷",file=dir+"/002-1_雨夜.md",index=dir+"/_章节.yaml";
const chapterSource="# 章表\n卷: 1\n章节:\n  - 章: 1\n    场景: [\"1-1\"]\n    按章审校: ~\n  - 章: 2\n    场景: [\"2-1\", \"2-2\"]\n    按章审校: ~ # 保留说明\n    备注: '  不动  ' # 备注\n  - 章: 3\n    场景: []\n    按章审校: ~\n";
const req=purpose=>({purpose,chapter:2,sceneId:"2-1"});
async function seed(rel,source){const dest=path.join(root,"studio",rel);await mkdir(path.dirname(dest),{recursive:true});await writeFile(dest,source);}
before(async()=>{
  root=await mkdtemp(path.join(tmpdir(),"定稿测试-"));process.env.NOVEL_STUDIO_ROOT=root;
  for(const k of ["记忆抽取","规则回写","按章审校"])await seed("_shared/提示词模板/"+k+".md","<!--注释-->任务 {书名} "+k);
  await seed(sharedRules,"通用原句。\n另一个锚点。\n");await seed("books/wugang/设定/不可读.md","邻书秘密");
  await seed(prefix+"/book.yaml","书名: 试书\n");
  await seed(prefix+"/风格/风格画像.md","书中原句。\n第二处。\n");await seed(prefix+"/设定/人物.md","人物设定。\n");
  await seed(prefix+"/大纲/第01卷-起点.md","## 第 1 章\n不应在审校中\n## 第 2 章\n本章卷纲\n");
  for(const k of ledgers)await seed(prefix+"/记忆/"+k+".yaml","# 表头\n[]\n");
  await seed(index,chapterSource);await seed(file,fm("2-1"));await seed(dir+"/002-2_曲终.md",fm("2-2"));await seed(dir+"/001-1_起.md",fm("1-1"));
  await seed(prefix+"/构思/线索.md","有唱歌\n又唱歌\n");await seed(prefix+"/归档/忽略.md","唱歌");
});
after(async()=>{if(home===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=home;await rm(root,{recursive:true});});
const memRaw="\u0060\u0060\u0060yaml\n场景摘要: {场景: '2-1', 标题: 雨夜, 摘要: 半夜唱歌}\n事实: []\n伏笔: []\n信息差: []\n\u0060\u0060\u0060\n\n## 需要你确认\n\n是否入账？";
const ruleString=(source,scope,target,a,b)=>["<<<规则提案","来源：反馈结果第 "+source+" 条","建议范围："+scope,"写入位置："+target,"理由：补充旧规则","<<<原文",a,"===新文",b,">>>"].join("\n");
const note="\n\n## 不建议写入的条目\n无";
const local=ruleString(1,"只限本书","本书风格画像","书中原句。","书中原句。慢一些。");
const globalRule=ruleString(1,"所有作品","通用写作规则","通用原句。","所有故事都不要直说。");
const auditRaw="| # | 检查项 | 位置 | 问题 | 依据 | 程度 | 修改方向 |\n|---|---|---|---|---|---|---|\n| 1 | 反应 | 2-1「独有的唱歌」 | 太快 | 设定 | 中 | 慢一些 |\n\n## 总评\n\n衔接尚可。";
const yaml=s=>checkedYaml(s).toJS();
const memory=(table,fields,s)=>memoryChange(s,{table,fields},"2-1");

test("台账抽取解析保留确认说明，坏格式保留整段原文",async()=>{
  assert.deepEqual(parseMemory(memRaw),{items:[{table:"场景摘要",fields:{场景:"2-1",标题:"雨夜",摘要:"半夜唱歌"}}],note:"是否入账？"});
  const broken="损坏\n"+memRaw;assert.throws(()=>parseMemory(broken));const r=parsePost(await postContext(book,req("记忆抽取")),broken);assert.equal(r.raw,broken);assert.ok(r.warning);
});
test("摘要按数字插入而不重排，更新仅改命中行，保留引号与注释",()=>{
  const a="# 表头\r\n- 场景: '1-9'\r\n  摘要:  旧\r\n",b="- 场景: \"10-1\" # 最后\r\n  摘要:  留\r\n";
  const fields={场景:"2-1",摘要:"新增",标题:"雨夜"},s=memory("场景摘要",fields,a+b).source;
  assert.ok(s.startsWith(a)&&s.endsWith(b));assert.match(s,/- 场景: "2-1"\r\n/);
  assert.equal(memory("场景摘要",{...fields,摘要:"替换"},s).source,s.replace("摘要: 新增","摘要: 替换"));
});
test("事实修改需要主体、属性和原值唯一匹配，失败可作为新增",()=>{
  const f={操作:"修改",主体:"人",属性:"所在",原值:"港",值:"城",出处:"2-1"};
  const row="- 主体: 人\n  属性: 所在\n  值: 港 # 原值\n  出处: \"1-1\"\n";
  const res=memory("事实",f,row);assert.equal(res.after.值,"城");assert.ok(res.source.includes("值: 城 # 原值"));
  for(const s of [row+row,"[]"])assert.throws(()=>memory("事实",f,s),/唯一/);
  assert.equal(yaml(memory("事实",{...f,操作:"新增"},row).source).length,2);
});
test("伏笔 F23 自动续为 F24，推进、回收、指定新状态保留原变动历史",()=>{
  let s="# 注释\n- ID: F23\n  内容: 原\n  状态: 已埋\n  变动历史:\n    - 场景: '1-1' # 不动\n      变动: 埋设\n";
  const created=memory("伏笔",{操作:"新增",内容:"线索",计划回收:"L2"},s);s=created.source;
  assert.deepEqual(created.after,{ID:"F24",内容:"线索",埋设:"2-1",计划回收:"L2",状态:"已埋",变动历史:[{场景:"2-1",变动:"埋设"}]});
  for(const [op,expected] of [["推进","推进（2-1 新证据）"],["回收","已回收（2-1 新证据）"],["改状态","暂停"]]){
    const r=memory("伏笔",{操作:op,ID:"F23",说明:"新证据",...(op==="改状态"?{新状态:"暂停"}:{})},s);
    assert.equal(r.after.状态,expected);assert.deepEqual(r.after.变动历史.at(-1),{场景:"2-1",变动:op,说明:"新证据"});assert.ok(r.source.includes("场景: '1-1' # 不动"));s=r.source;
  }
  assert.throws(()=>memory("伏笔",{操作:"推进",ID:"F99",说明:"新证据"},s),/唯一/);
});
test("信息差逐字匹配，含混或缺失时不写",()=>{
  const row="- 信息: 钥匙\n  读者得知于: 先前\n  主角得知于: 未知\n",f={操作:"修改",信息:"钥匙",读者得知于:"2-1",主角得知于:"2-1"};
  assert.equal(memory("信息差",f,row).after.主角得知于,"2-1");
  for(const bad of [row+row,row.replace("钥匙","那把钥匙")])assert.throws(()=>memory("信息差",f,bad),/唯一/);
});
test("三种上下文只访问本书与共享资料；审校含上下章衔接，规则只含合格反馈",async()=>{
  const io={readText:f=>{assert.ok(f.startsWith(prefix+"/")||f.startsWith("_shared/"));assert.doesNotMatch(f,/归档|构思/);return readText(f);},listDir};
  for(const purpose of ["记忆抽取","规则回写","按章审校"]){
    const b=await postContext(book,req(purpose),io),names=b.blocks.map(x=>x.name),wire=payload(b.blocks);
    assert.match(wire.system,/试书/);assert.doesNotMatch(wire.system,/注释/);assert.doesNotMatch(wire.input,/邻书秘密/);
    if(purpose==="记忆抽取")assert.deepEqual(names.slice(1),["本书设定稿","卷大纲","四张记忆台账","本场节拍","本场定稿正文","本场反馈结果","本次指令"]);
    if(purpose==="规则回写"){assert.match(wire.input,/不直说/);assert.doesNotMatch(wire.input,/\| 乙 \||独有的唱歌/);}
    if(purpose==="按章审校"){assert.ok(names.includes("上一章全文"));assert.match(wire.input,/### 2-1[\s\S]*### 2-2/);assert.doesNotMatch(wire.input,/不应在审校中/);}
  }
});
test("规则块及不建议段解析，设定目标白名单、唯一锚点及同文件分组",async()=>{
  const b=await postContext(book,req("规则回写"));
  const {rules,note:n}=parseRules(local+"\n\n"+ruleString(3,"只限本书","本书风格画像","第二处。","停顿。")+note);
  assert.equal(n,"无");assert.throws(()=>parseRules("坏"+local+note));
  assert.equal(ruleFile(b,"只限本书","本书设定稿：人物.md"),prefix+"/设定/人物.md");
  for(const target of ["本书设定稿：../book.yaml","通用写作规则"])assert.throws(()=>ruleFile(b,"只限本书",target));
  const p=buildPlan(b,"claude",rules,{accepted:[0,1]});assert.equal(p.files.length,2);assert.equal(p.files[0].after,"书中原句。慢一些。\n停顿。\n");
  for(const original of ["不存在","。"])assert.equal(buildPlan(b,"claude",[{...rules[0],original}],{accepted:[0]}).ready,false);
});
test("章审校解析与替换仅改目标字段，兼容已有审校映射与行尾注释",async()=>{
  const b=await postContext(book,req("按章审校")),audit=parseAudit(auditRaw),p=buildPlan(b,"claude / opus / high",[],{accepted:[],audit},"2026-12-05");
  const change=p.files.find(f=>f.file===index),split=chapterSource.indexOf("    按章审校: ~ #");
  assert.ok(change.after.startsWith(chapterSource.slice(0,split)));assert.ok(change.after.endsWith(chapterSource.slice(chapterSource.indexOf("    备注: '"))));
  assert.match(change.after,/按章审校: # 保留说明/);
  const next=setField(change.after,["章节",1],"按章审校",{总评:"新的"});assert.deepEqual(yaml(next).章节[1].按章审校,{总评:"新的"});
  assert.equal(audit.rows[0].位置,"2-1「独有的唱歌」");assert.throws(()=>parseAudit("坏表"));assert.equal(yaml(change.after).章节[1].按章审校.模型,"claude / opus / high");
});
test("未全通过、不存在的章表场景均拒绝按章审校",async()=>{
  for(const bad of [f=>f===file?fm("2-1","待审"):undefined,f=>f===index?chapterSource.replace('"2-2"','"2-3"'):undefined]){
    await assert.rejects(postContext(book,req("按章审校"),{listDir,readText:f=>bad(f)??readText(f)}),/尚未通过或缺少定稿/);
  }
});
test("转为批注每次新开一轮，原文不唯一或场景不符拒绝，不改定稿和状态",async()=>{
  const audit=parseAudit(auditRaw),a=await previewAnnotation(book,2,audit.rows[0]),b=chapterAnnotation(a.after,"独有的唱歌","再核对");
  const old=sceneParts(a.before),next=sceneParts(b.source);assert.equal(old.body,next.body);assert.equal(next.doc.get("状态"),"已通过");
  const rounds=parseFeedback(next.notes.反馈问题,{status:"已通过",result:next.notes.反馈结果});assert.equal(rounds.current.number,2);assert.equal(rounds.rounds[0].annotations[0].opinion,"按章审校：太快\n修改方向：慢一些");
  await assert.rejects(previewAnnotation(book,2,{...audit.rows[0],位置:"2-1「唱歌」"}),/手动/);
  await assert.rejects(previewAnnotation(book,1,audit.rows[0]),/本章/);
});
test("搜索按正文、节拍、小节和行号标注；包含构思、重复命中，不读归档及他书",async()=>{
  const hits=await searchBook(book,"唱歌"),here=hits.filter(h=>h.scene==="2-1");assert.equal(here.filter(h=>h.section==="正文").length,2);
  for(const k of ["自检","反馈问题","节拍"])assert.ok(here.some(h=>h.section===k));assert.deepEqual(hits.filter(h=>h.file.startsWith("构思")).map(h=>h.line),[1,2]);
  assert.ok(hits.every(h=>!h.file.includes("归档")));assert.deepEqual(await searchBook(book,"邻书秘密"),[]);
});
test("写入前核对整批原文，后一个文件冲突时连首个文件的历史也不增加",async()=>{
  const a=prefix+"/设定/人物.md",old=await readText(a),history=await listHistory(a);
  await assert.rejects(writeBatch([{file:a,before:old,after:"改"},{file,before:"旧版本",after:"改"}]),/文件已变化/);
  assert.equal(await readText(a),old);assert.deepEqual(await listHistory(a),history);
});
test("台账 Markdown 有四节，转义竖线，出处含伏笔多次变动",async()=>{
  const tables=await readLedgers(book);tables.伏笔.push({ID:"F24",内容:"甲|乙",状态:"推进（2-1）",埋设:"1-1",变动历史:[{场景:"2-1"}]});
  assert.deepEqual(originScenes("伏笔",tables.伏笔[0]),["1-1","2-1"]);assert.equal(hookState(tables.伏笔[0]),"推进");
  const md=ledgerMarkdown("试书",tables);assert.equal(md.match(/^## /gm).length,4);assert.match(md,/甲\\\|乙/);
});
test("抽取与回写用抽取型号和中档，审校用正文型号和高档，支持本次覆盖",()=>{
  for(const ch of ["claude","codex"]){
    const light=ch==="claude"?defaults.抽取模型:defaults.Codex抽取型号,heavy=ch==="claude"?defaults.正文模型:defaults.Codex型号;
    for(const purpose of ["记忆抽取","规则回写"]){const m=resolveModel(defaults,purpose,{},ch);assert.equal(m.model,light);assert.equal(m.effort,"medium");}
    const m=resolveModel(defaults,"按章审校",{},ch);assert.equal(m.model,heavy);assert.equal(m.effort,"high");
    const custom=structuredClone(defaults);custom.用途型号[ch].规则回写="custom-light";
    assert.equal(resolveModel(custom,"规则回写",{},ch).model,"custom-light");
    assert.equal(resolveModel(custom,"记忆抽取",{},ch).model,light);
    assert.equal(resolveModel(defaults,"按章审校",{},ch,{effort:"low",model:"custom"}).model,"custom");
  }
});
test("规则改范围单条重新预览与发送；确认前不写，确认后统一写入并记日期",async(t)=>{
  let raw=local+note,wire;
  t.mock.method(channels.claude,"call",async c=>{wire=c.input;return {text:raw,usage:usage(c,raw),meta:emptyMeta()};});
  const p=await preparePost(book,req("规则回写"),"claude"),send=p=>sendPost(book,p.id,p.blocks.map(b=>b.number),randomUUID());
  const original=await send(p);assert.equal(original.result.rules[0].scope,"只限本书");assert.equal(await readText(sharedRules),"通用原句。\n另一个锚点。\n");
  const revised=await preparePost(book,req("规则回写"),"claude",{},{id:p.id,index:0,scope:"所有作品",target:"通用写作规则"});
  assert.doesNotMatch(payload(revised.blocks).input,/有停顿/);assert.match(payload(revised.blocks).input,/必须为「通用写作规则」/);
  raw=globalRule+note;const r=await send(revised);assert.equal(wire,payload(revised.blocks).input);assert.equal(r.id,p.id);assert.equal(r.result.rules[0].scope,"所有作品");
  const checked=checkPost(book,p.id,{accepted:[0]});assert.ok(checked.token);
  assert.doesNotMatch(await readText(file),/规则回写:/);
  await commitPost(book,p.id,checked.token);assert.match(await readText(sharedRules),/所有故事/);assert.match(await readText(file),/规则回写: "\d{4}-/);
  assert.equal((await listHistory(sharedRules)).length,1);assert.equal((await readText(prefix+"/风格/风格画像.md")).split("\n")[0],"书中原句。");
});
test("抽取与章审校确认流程使用固定输出，不自动入账；先前定稿变化时整章不写",async(t)=>{
  t.mock.method(channels.codex,"status",async()=>({loggedIn:false,label:"未登录"}));
  let raw=memRaw;t.mock.method(channels.claude,"call",async c=>({text:raw,usage:usage(c,raw),meta:emptyMeta()}));
  const p=await preparePost(book,req("记忆抽取"),"claude");const sent=await sendPost(book,p.id,p.blocks.map(b=>b.number),randomUUID());
  const d=checkPost(book,p.id,{items:sent.result.items,accepted:[0]});assert.deepEqual((await readLedgers(book)).场景摘要,[]);await commitPost(book,p.id,d.token);
  assert.equal((await readLedgers(book)).场景摘要[0].场景,"2-1");assert.match(await readText(file),/记忆抽取: "/);
  raw=auditRaw;const a=await preparePost(book,req("按章审校"),"claude");const r=await sendPost(book,a.id,a.blocks.map(b=>b.number),randomUUID());
  const confirmation=checkPost(book,a.id,{accepted:[],audit:r.result.audit});await writeText(file,(await readText(file))+"\n");
  await assert.rejects(commitPost(book,a.id,confirmation.token),/文件已变化/);assert.equal(await savedAudit(book,"2-1"),null);
});
