import assert from "node:assert/strict";
import { before,after,test } from "node:test";
import { mkdtemp,readFile,rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { tmpdir } from "node:os";
import { parse,stringify } from "yaml";
import { channels } from "../src/lib/model/index.ts";
import { emptyMeta,usage } from "../src/lib/model/types.ts";
import { listLogs } from "../src/lib/model/logs.ts";
import { readText,writeText,listHistory } from "../src/lib/store/index.ts";
import { sceneContent } from "../src/lib/desk/format.ts";
import { chapterPlan } from "../src/lib/outline/fields.ts";
import { parseResult } from "../src/lib/ideation/formats.ts";
import { tools } from "../src/lib/ideation/types.ts";
import { openSession,sessionList,decide,archiveFile } from "../src/lib/ideation/sessions.ts";
import { assembleRoom,roomCatalog } from "../src/lib/ideation/context.ts";
import { createRoom,previewRoom,generateRoom,reviewRoom,commitRoom } from "../src/lib/ideation/workflow.ts";
const original=process.env.NOVEL_STUDIO_ROOT;
let root;
const volume="大纲/第01卷-书页.md",index="正文/第01卷/_章节.yaml",setting="设定/硬规则.md";
const contents="| 段 | 章 | 内容 |\n|---|---|---|\n| 开篇 | 1～4 | 灯下 |\n| 收束 | 5～9 | 卷末高潮 |\n";
const bfile=(b,f)=>"books/"+b+"/"+f;
const opts={标题:"勘误之夜",节点:"卷1",方向:"谁先忘记名字？",约束:"保留谜底",参考存档:false,类别:"构思"};
const basis={设定依据:"硬规则的灯影条目",伏笔依据:["F01"],建议新增设定:"无"};
const card={标题:"先忘他人",走向:"改用灯影",好在哪:"留下疑问",代价:"迟归",后续影响:"会合推迟",伏笔关系:"推进旧线索",硬规则:"不熄灯",揭示层级:"L1",套路程度:"容易猜到",...basis};
const person={人物:"甲",欲望:"回家",恐惧:"失约",行动:"留下记号",...basis};
const turn={标题:"空船",事件:"船未靠岸",合理性:"有水印",硬规则核对:"未违背",揭示层级核对:"不超 L1",...basis};
const weakness={问题:"第六章视角过于单一",追问:"换谁掌灯而不泄底？",...basis};
const outputs={
  方案生成:{方案:[card,{...card,标题:"先忘自己"}]},人物推演:{人物反应:[person],冲突:"两人都要掌灯",意外而合理:"甲竟松开缆绳"},
  反套路检查:{读者预期:["闭门","离开","求援"],走向:[turn,{...turn,标题:"岸灯"},{...turn,标题:"重逢"}]},
  结构评估:{节奏分析:"第六章未写重",戏份分析:"视角单一",伏笔分析:"旧线索待回收",揭示分析:"第一层已暗示",
    薄弱环节:[weakness,{...weakness,问题:"高潮段偏轻"},{...weakness,问题:"旧灯无着落"}]},
  收敛:{原文:"卷末高潮",新文:"卷末高潮由守灯人抉择",...basis},
};
const fence=o=>"```yaml\n"+stringify(o)+"```\n";
before(async()=>{
  root=await mkdtemp(path.join(tmpdir(),"novel-ideation-"));
  process.env.NOVEL_STUDIO_ROOT=root;
  for(const n of tools){const f="_shared/提示词模板/"+n+".md";await writeText(f,await readFile(new URL("../../studio/"+f,import.meta.url),"utf8"));}
  await writeText("_shared/模型设置.yaml",stringify({Codex专用目录:path.join(root,"隔离测试目录")}));
});
after(async()=>{
  if(original===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=original;
  assert.equal(path.dirname(root),path.resolve(tmpdir()));
  if(process.platform==="win32")execFileSync("powershell.exe",["-NoProfile","-Command","Remove-Item -LiteralPath $env:NOVEL_IDEATION_TEST_DIR -Recurse -ErrorAction Stop"],{env:{...process.env,NOVEL_IDEATION_TEST_DIR:root},windowsHide:true});
  else await rm(root,{recursive:true});
});
async function fixture(b){
  const rows=Array.from({length:6},(_,i)=>({...chapterPlan({章名:"灯"+i,梗概:"旧梗概"+i,出场:i===0?["甲","乙"]:["甲"],轻重:i===4?"重":"中",伏笔:{新埋:i===0?["F01"]:[],推进:[],回收:[]}},i+1),
    状态:i===0?"已锁定":"已确认",备注:"作者原注"+i}));
  const files={"book.yaml":"书名: 临时作品\n默认写作模型: claude\n","大纲/全书.md":"---\n卷所属部: {1: 1, 2: 2}\n---\n全书资料","大纲/第01部.md":"第一部资料",
    "大纲/第02部.md":"第二部资料","大纲/第02卷.md":"别卷的卷纲",[volume]:"---\n状态: 已确认\n---\n"+contents,
    [index]:stringify({章节:rows}),[setting]:"不许熄灯\n","设定/人物/甲.md":"身份: 船夫\n甲秘密：曾改名","设定/人物/乙.md":"身份: 守门人\n乙秘密：不识字",
    "设定/谜团揭示.yaml":stringify([{层级:"L1",读者计划:"卷一末",主角计划:"卷二初",状态:"已暗示",变动历史:[{场景:"2-2",说明:"有倒影"}]}]),
    "记忆/事实.yaml":stringify([{主体:"甲",值:"住在东岸"},{主体:"乙",值:"单独一人"}]),"记忆/信息差.yaml":"[]",
    "记忆/场景摘要.yaml":stringify([{场景:"6-1",摘要:"本卷归船"},{场景:"10-1",摘要:"另一卷摘要"}]),
    "记忆/伏笔.yaml":stringify([{ID:"F01",状态:"已埋",埋设:"1-1",计划回收章:3,变动历史:[{场景:"1-1",变动:"埋设"}]},
      {ID:"F02",状态:"已回收（5-1）",埋设:"2-1",计划回收章:5,变动历史:[{场景:"3-1",变动:"推进"}]}]),
    [archiveFile]:"# 方案存档\n","正文/第01卷/002-1_归来.md":sceneContent(stringify({场景:"2-1",节拍:"POV: 甲",状态:"已通过"}),"绝不可发送的正文。"),
    "正文/第01卷/002-2_重逢.md":sceneContent(stringify({场景:"2-2",节拍:"POV: 甲",状态:"已通过"}),"绝不可发送的正文。")};
  for(const [f,src] of Object.entries(files))await writeText(bfile(b,f),src);
}
function fake(t){
  const record={calls:[],output:""};
  for(const adapter of [channels.claude,channels.codex])t.mock.method(adapter,"call",async call=>{
    record.calls.push(call);const text=record.output||fence(outputs[call.purpose]);return {text,usage:usage(call,text),meta:emptyMeta()};
  });
  return record;
}
async function run(b,v,input){
  const p=await previewRoom(b,v.file,v.session.版本,input,{channel:"claude"});
  return generateRoom(b,p.id,"模拟生成");
}
const textOf=p=>p.blocks.map(b=>b.text).join("\n");
test("五种结果均逐项核对，残缺、错误引用和错误人数有中文提示",()=>{
  for(const tool of tools){
    assert.ok(parseResult(tool,fence(outputs[tool]),["甲"],new Set(["F01"])));
    assert.throws(()=>parseResult(tool,fence(outputs[tool]).slice(0,-5)),/完整/);
  }
  assert.throws(()=>parseResult("人物推演",fence(outputs.人物推演),["乙"]),/逐一/);
  assert.throws(()=>parseResult("方案生成",fence(outputs.方案生成),[],new Set()),/伏笔/);
  assert.throws(()=>parseResult("反套路检查",fence({...outputs.反套路检查,走向:[turn]})),/三种/);
  assert.throws(()=>parseResult("结构评估",fence({...outputs.结构评估,薄弱环节:[weakness]})),/三至五/);
  assert.throws(()=>parseResult("收敛",fence({原文:"旧",...basis})),/原文与新文/);
});
test("会话读回续写、双通道分组、跨轮选择、否决存档、追问、原文及结束",async t=>{
  const b="room-life";await fixture(b);const model=fake(t);
  let v=await createRoom(b,opts);
  const open=()=>openSession(b,v.file),dec=d=>decide(b,v.file,v.session.版本,d);
  const p=await previewRoom(b,v.file,v.session.版本,{tool:"方案生成",dual:true});
  assert.equal(p.effort,"high");assert.equal(model.calls.length,0);assert.equal(p.models.length,2);
  assert.match(textOf(p),/不许熄灯/);assert.match(textOf(p),/有倒影/);assert.doesNotMatch(textOf(p),/绝不可发送|另一卷的卷纲/);
  v=await generateRoom(b,p.id,"模拟两组");assert.deepEqual(v.session.轮次.map(r=>r.通道),["Claude 订阅","Codex 订阅"]);
  assert.deepEqual((await open()).session.轮次.map(r=>r.原文),[fence(outputs.方案生成),fence(outputs.方案生成)]);
  assert.match((await open()).source,/## 第 2 轮 · 方案生成 · Codex 订阅/);
  await assert.rejects(dec({op:"选择",keys:["1-1","2-2"]}),/组合/);
  v=await dec({op:"选择",keys:["1-1","2-2"],note:"先忘人再忘己"});
  await assert.rejects(dec({op:"否决",keys:["2-1"]}),/理由/);
  v=await dec({op:"否决",keys:["2-1"],note:"不想重复掉包"});
  const archive=await readText(bfile(b,archiveFile));for(const value of [v.file,opts.标题,"不想重复掉包","先忘他人","第 1 卷"])assert.ok(archive.includes(value));
  assert.doesNotMatch(textOf(await assembleRoom(b,v.session,{tool:"方案生成"})),/参考存档 · 已否决/);
  v=await dec({op:"保存方向",方向:"到港后谁会认出她",约束:"保留谜底",参考存档:true});
  const follow={tool:"反套路检查",question:"不走旧路行不行",about:"1-1"};
  const preview=await assembleRoom(b,v.session,follow);
  assert.match(textOf(preview),/参考存档 · 已否决/);assert.match(textOf(preview),/不想重复掉包/);assert.match(textOf(preview),/不走旧路行不行/);
  model.output="缺少结尾\n~~~\n## 会话";
  v=await run(b,v,follow);assert.equal((await open()).session.轮次.at(-1).原文,model.output);assert.match(v.session.轮次.at(-1).提示,/完整/);
  assert.equal((await listLogs(b)).length,3);
  v=await dec({op:"结束"});assert.equal((await sessionList(b))[0].状态,"已结束");await assert.rejects(dec({op:"保存方向",方向:"新方向"}),/已结束/);
});
test("人物只送所选卡全文，其他人物只给身份，相关事实按人物筛选",async t=>{
  const b="room-people";await fixture(b);fake(t);
  const v=await createRoom(b,opts),p=await assembleRoom(b,v.session,{tool:"人物推演",people:["甲"]});
  assert.match(textOf(p),/甲秘密/);assert.match(textOf(p),/乙：守门人/);assert.match(textOf(p),/住在东岸/);
  assert.doesNotMatch(textOf(p),/乙秘密|单独一人|绝不可发送/);
  const result=await run(b,v,{tool:"人物推演",people:["甲"]});assert.equal(result.session.轮次[0].结果.说明.冲突,"两人都要掌灯");
  await writeText(bfile(b,"设定/人物/其他.md"),"| 人物 | 身份 | 恐惧 |\n|---|---|---|\n| **老周** | 校对 | 怕失约 |\n| **老钱** | 领班 | 怕旧账重提 |");
  assert.ok((await roomCatalog(b)).people.includes("老周"));
  const cast=textOf(await assembleRoom(b,v.session,{tool:"人物推演",people:["老周"]}));
  assert.match(cast,/怕失约/);assert.match(cast,/老钱：领班/);assert.doesNotMatch(cast,/怕旧账重提/);
});
test("整部评估按全书章号合计，连续节奏与人物缺席可以跨过卷界",async()=>{
  const b="room-parts";await fixture(b);
  await writeText(bfile(b,"大纲/全书.md"),"---\n卷所属部: {1: 1, 2: 1}\n---\n全书");
  await writeText(bfile(b,volume),"| 开端 | 1～6 | 起航 |");
  await writeText(bfile(b,"大纲/第02卷.md"),"| 新岸 | 7～8 | 进港 |");
  const rows=[7,8].map(n=>chapterPlan({章名:"岸",梗概:"港口",轻重:"中",出场:["甲"]},n));
  await writeText(bfile(b,"正文/第02卷/_章节.yaml"),stringify({章节:rows}));
  const v=await createRoom(b,{...opts,节点:"部1",类别:"结构评估"});
  const p=await assembleRoom(b,v.session,{tool:"结构评估"});
  assert.match(p.report,/第 6～8 章连续为中/);assert.match(p.report,/长期缺席：第 2～8 章/);
});
test("卷与部评估仅含本范围、缺纲不中断、按章去重 POV、区分伏笔计划实绩和揭示进度",async t=>{
  const b="room-report";await fixture(b);const model=fake(t);
  const v=await createRoom(b,{...opts,节点:"部1",类别:"结构评估"});
  const p=await previewRoom(b,v.file,v.session.版本,{tool:"结构评估"});
  assert.equal(model.calls.length,0);assert.match(textOf(p),/本卷归船/);assert.doesNotMatch(textOf(p),/绝不可发送|另一卷摘要|别卷的卷纲/);
  for(const expected of ["第 7 章起无章纲","第 1～4 章连续为中","高潮必须写重。未标重的已知章：6","POV 1 章（2）","长期缺席：第 2～6 章",
    "本卷到期未回收：F01","只埋不推：F01","悬置至少 5 章未动：F01","| 1 | 1 / 0 / 0 | 1 / 0 / 0 |","| 3 | 0 / 0 / 0 | 0 / 1 / 0 |","| 5 | 0 / 0 / 0 | 0 / 0 / 1 |",
    "读者计划 卷一末","主角计划 卷二初","实际 已暗示","2-2 有倒影"])assert.ok(p.report.includes(expected),expected);
  const r=await generateRoom(b,p.id,"模拟分析");assert.equal(r.session.轮次[0].计算报告,p.report);assert.equal(r.session.轮次[0].结果.薄弱环节.length,3);
  await assert.rejects(previewRoom(b,r.file,r.session.版本,{tool:"收敛"}),/只出报告/);
  const next=await createRoom(b,{...opts,节点:r.session.节点,方向:r.session.轮次[0].结果.薄弱环节[0].追问});assert.equal(next.session.方向,weakness.追问);
});
test("收敛只提案，重开后可编辑比较；锁定、原文与确认冲突整批拒绝；章纲、卷和设定写入均留历史",async t=>{
  const b="room-write";await fixture(b);const model=fake(t);
  let v=await run(b,await createRoom(b,opts),{tool:"方案生成"});
  v=await decide(b,v.file,v.session.版本,{op:"选择",keys:["1-1","1-2"],note:"以船先到港为线索"});
  const original=await readText(bfile(b,volume));
  async function proposal(target,old,next){
    model.output=fence({...basis,原文:old,新文:next});
    v=await run(b,v,{tool:"收敛",target});
    return v.session.轮次.length-1;
  }
  const inspect=(i,newText)=>reviewRoom(b,v.file,v.session.版本,i,newText);
  const plan=await assembleRoom(b,v.session,{tool:"收敛",target:{位置:"卷1"}});
  assert.match(textOf(plan),/以船先到港为线索/);assert.match(textOf(plan),/不许熄灯/);
  let i=await proposal({位置:"卷1"},"卷末高潮","卷末抉择");
  assert.equal(await readText(bfile(b,volume)),original);
  v=await openSession(b,v.file);let rev=await inspect(i,"作者调整后的高潮");
  assert.match(rev.diffs[0].after,/作者调整后的高潮/);
  await writeText(bfile(b,volume),original+"外部新行\n");await assert.rejects(commitRoom(b,rev.id),/变化/);
  assert.ok(!(await openSession(b,v.file)).session.轮次[i].目标.已写入);
  await assert.rejects(inspect(i,"再次调整"),/已变化/);
  i=await proposal({位置:"卷1"},"卷末高潮","卷末调整");rev=await inspect(i,"卷末定稿");v=await commitRoom(b,rev.id);
  assert.match(await readText(bfile(b,volume)),/卷末定稿/);assert.equal(v.session.轮次[i].结果.替换.新文,"卷末定稿");
  i=await proposal({位置:"章1",字段:"梗概"},"旧梗概0","锁定不可写");assert.ok(v.session.轮次[i].目标.锁定);await assert.rejects(inspect(i,"试改"),/锁定/);
  i=await proposal({位置:"章2",字段:"梗概"},"旧梗概1","新梗概");rev=await inspect(i,"新梗概");v=await commitRoom(b,rev.id);
  const row=parse(await readText(bfile(b,index))).章节[1];assert.equal(row.梗概,"新梗概");assert.equal(row.备注,"作者原注1");
  i=await proposal({位置:setting},"不许熄灯","改为留灯");rev=await inspect(i,"改为留灯");v=await commitRoom(b,rev.id);
  assert.equal(await readText(bfile(b,setting)),"改为留灯\n");assert.match(v.session.作者记录.at(-1),/硬规则/);
  for(const f of [setting,index,volume])assert.ok((await listHistory(bfile(b,f))).length);
});
