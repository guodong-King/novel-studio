import assert from "node:assert/strict";
import { test } from "node:test";
import { cp,readFile } from "node:fs/promises";
import path from "node:path";
import { parse } from "yaml";
import { fixture,book,base,scenePath,secret } from "./fixtures/m14-studio.mjs";
import { programChecks } from "../src/lib/patrol/checks.ts";
import { timeConflicts } from "../src/lib/patrol/story-time.ts";
import { patrolBatches,patrolMaterials,crossSegmentBlocks } from "../src/lib/patrol/context.ts";
import { previewPatrol,runPatrol } from "../src/lib/patrol/workflow.ts";
import { reportNames,loadReport,reviewHandling,commitHandling,ledgerOptions } from "../src/lib/patrol/reports.ts";
import { citations,mergeAudits,reviewPlan } from "../src/lib/postwrite/review-method.ts";
import { preparePost,sendPost,checkPost,commitPost,savedAudit } from "../src/lib/postwrite/workflow.ts";
import { approveScene,reviewBase } from "../src/lib/desk/review.ts";
import { findScene,addDraft,chooseDraft } from "../src/lib/desk/index.ts";
import { sceneParts } from "../src/lib/desk/format.ts";
import { previewSummary,generateSummary,reviewSummary,commitSummary,dueVolumePatrol } from "../src/lib/summaries/workflow.ts";
import { channels } from "../src/lib/model/index.ts";
import { defaults } from "../src/lib/model/settings.ts";
import { emptyMeta,usage } from "../src/lib/model/types.ts";
import { listLogs,readLog } from "../src/lib/model/logs.ts";
import { block,payload } from "../src/lib/context/payload.ts";
import { readText,listHistory } from "../src/lib/store/index.ts";
import { pendingExplanations } from "../src/lib/impact/records.ts";
import { scanBookshelf } from "../src/lib/bookshelf.ts";
import { testBook } from "../scripts/patrol-test-book.mjs";

const template=n=>new URL("../../studio/_shared/提示词模板/"+n+".md",import.meta.url);
async function setup(t){
  const f=await fixture();t.after(()=>f.close());
  for(const name of ["全局巡检","卷摘要","部快照"])await f.put("_shared/提示词模板/"+name+".md",await readFile(template(name),"utf8"));
  return f;
}
function mockChannels(t,answer){
  const calls=[];
  for(const ch of ["claude","codex"]){
    t.mock.method(channels[ch],"status",async()=>({loggedIn:true,label:"已登录"}));
    t.mock.method(channels[ch],"call",async c=>{
      calls.push([ch,c]);const text=answer(ch,c);
      return {text,meta:emptyMeta(),usage:usage(c,text)};
    });
  }
  return calls;
}
const row=(kind,where,problem)=>({检查项:kind,位置:where,问题:problem,依据:"台账",程度:"待核对",修改方向:"对照原句"});
const raw=rows=>"| # | 检查项 | 位置 | 问题 | 依据 | 程度 | 修改方向 |\n|---|---|---|---|---|---|---|\n"+
  (rows.length?rows.map((r,i)=>"| "+[i+1,...Object.values(r)].join(" | ")+" |").join("\n"):"| — | — | — | 未发现问题 | — | — | — |")+"\n\n## 总评\n\n已连读。";
const scene=(id,body,segment="甲")=>({id,chapter:Number(id.split("-")[0]),volume:1,file:base+"正文/"+id+".md",origin:"Claude 订阅 · opus",segment,body});
test("半开事实区间与范围交集、按书内取值跳级、到期/只埋不推/回收核原文、跨章频率与明确别名",()=>{
  const scenes=[scene("2-1","钟声入雾。钟声入雾。灯芯亮了。甲被称作“白鹭”。"),scene("3-1","钟声入雾。甲被称作“青灯”。")];
  const facts=[["E01","白","1-1","2-1"],["E02","红","2-1",null],["E03","黑","2-2",null]].map(([ID,值,生效起,生效止])=>({ID,主体:"甲",属性:"印色",值,生效起,生效止}));
  const steps=["青","黄","黑"].map((v,i)=>({ID:"S"+i,主体:"甲",属性:"灯阶",值:v,生效起:[ "1-1","2-1","3-1"][i],生效止:["2-1","3-1",null][i]}));
  const clues=[{ID:"F01",埋设:"1-1",状态:"已埋",计划回收章:3,计划推进章:[2]},
    {ID:"F02",埋设:"1-1",埋设原文:"不存在的埋设原句",状态:"已回收",变动历史:[{场景:"3-1",变动:"回收"}]}];
  const data={scenes,facts:[...facts,...steps],times:[],entities:[{名称:"甲",类型:"人物",别名:["青灯"]}],clues,plantBodies:new Map(),orders:{灯阶:["青","赤","黄","黑"]}};
  const hits=programChecks(data),issues=hits.map(r=>r.问题).join(" ");
  for(const term of ["有效区间","灯阶跳级","F01 到期未回收","F01 只埋不推","F02 回收","跨章重复 3 次","白鹭"])assert.ok(issues.includes(term),term);
  assert.equal(hits.filter(r=>r.检查项==="事实冲突").length,1);
  assert.doesNotMatch(issues,/青灯|E01/);
  for(const r of hits){const [c]=citations(r.位置);assert.ok(scenes.find(s=>s.id===c.scene).body.includes(c.quote));}
  assert.ok(!programChecks({...data,plantBodies:new Map([["1-1",clues[1].埋设原文]])}).some(r=>r.问题.includes("F02")));
});
test("故事时间区分倒流、相交、同刻交接、书内简写和回忆",()=>{
  const time=(id,start,end=null,note="")=>({场景:id,开始:start,结束:end,备注:note});
  const entries=[time("1-1","开埠六十七年冬月初九 上午九点","冬月初九 上午十一点"),time("1-2","初八夜",null,"一段回忆"),time("2-1","冬月初九 上午十点三十五"),time("2-2","冬月初九 上午十一点"),time("3-1","冬月初八夜")];
  assert.deepEqual(timeConflicts(entries).map(r=>[r.scene,r.problem]),[["2-1","本场开始与前场时间重叠"],["3-1","故事时间倒流"]]);
  assert.equal(timeConflicts([time("1-1","2026-12-05 13:00","2026-12-05 14:00"),time("2-1","2026-12-05 14:00")]).length,0);
  assert.equal(timeConflicts([time("1-1","2026-12-05 13:00","2026-12-05 12:00")]).length,1);
});
test("按多数写作通道交叉；不可用时回退；双审按容量排序并按引文交叠合并",async t=>{
  mockChannels(t,()=>{throw Error("不应发送");});
  const origins=["Codex 订阅 · gpt","Claude 订阅 · opus","Codex 订阅 · gpt","对话（v1 之前）"];
  const plan=(method,purpose="按章审校")=>reviewPlan(defaults,{},purpose,origins,method);
  assert.equal((await plan("同通道")).models[0].channel,"codex");
  assert.equal((await plan()).models[0].channel,"claude");
  const dual=await plan(undefined,"全局巡检");assert.deepEqual(dual.models.map(m=>[m.channel,m.effort]),[["claude","high"],["codex","high"]]);
  channels.claude.status.mock.mockImplementation(async()=>({label:"未登录",loggedIn:false}));
  for(const method of ["交叉","双审"]){const p=await plan(method,"全局巡检");assert.deepEqual(p.models.map(m=>m.channel),["codex"]);assert.match(p.note,/退回同通道/);assert.ok(p.forceSegments);}
  const a=row("硬规则","2-1「甲乙丙」","R10 未执行"),b=row("硬规则","2-1「丙丁戊」","R10 与设定不符");
  assert.deepEqual(citations("2-1「人称「白塔」。」、3-1「确有此事。」",true),[{scene:"2-1",quote:"人称「白塔」。"},{scene:"3-1",quote:"确有此事。"}]);
  assert.deepEqual(citations("2-1「原句」、3-1（伪引文）",true),[]);
  const out=mergeAudits([{source:"甲审",rows:[a]},{source:"乙审",rows:[b,{...b,问题:"R09 未执行"},{...b,检查项:"信息差"}]}],new Map([["2-1","甲乙丙丁戊。"]]));
  assert.deepEqual(out.map(r=>r.来源),["共识","乙审","乙审"]);
});
test("全量优先，容量不足按卷纲切分，大段再按场切；跨段核对用事实与摘要",async t=>{
  const f=await setup(t);await f.write("大纲/第03卷.md","| 初航 | 3～4 | 出港 |\n| 归港 | 5～6 | 返航 |");
  const m=await patrolMaterials(book,3,6);
  assert.match(payload(m.common).input,new RegExp(secret));assert.ok(m.common.some(b=>b.name==="逐章揭示上限与计划"));
  assert.equal(patrolBatches(m,100000).batches.length,1);
  const sized={...m,scenes:m.scenes.map(s=>({...s,body:"潮".repeat(1100)}))};
  const exact=payload(patrolBatches(sized,100000,true).batches[0].blocks).tokens;
  assert.deepEqual(patrolBatches(sized,exact).batches.map(b=>b.ids),[["3-1","4-1"],["5-1","6-1"]]);
  assert.equal(patrolBatches(sized,exact-100).batches.length,4);
  const ref=block(m.common.length+1,"长设定",[],Array.from({length:120},(_,i)=>"设定第"+i+"行"+"潮".repeat(40)).join("\n"));
  const fragmented=patrolBatches({...m,common:[...m.common,ref]},1700);
  assert.ok(fragmented.batches.every(b=>payload(b.blocks).tokens<=1700));
  assert.ok(fragmented.batches.some(b=>payload(b.blocks).input.includes("设定第119行")));
  const cross=crossSegmentBlocks(m,["有据的分段发现"],100000);
  assert.match(payload(cross).input,/有据的分段发现/);assert.ok(cross.some(b=>b.name==="事实"));assert.ok(cross.some(b=>b.name==="章摘要"));
});
test("全局双审生成可重开的报告，四种处理先对比再原子提交，保留历史和隔离",async t=>{
  await setup(t);
  const r1=row("硬规则","6-1「正文_6-1。」","忘却未交代"),r2=row("信息差","6-1「正文_6-1。」","人物提前得知"),r3=row("设定漂移","5-1「正文_5-1。」","旧设定与新说法"),r4=row("称呼","5-1「正文_5-1。」","漏记别名");
  const calls=mockChannels(t,ch=>raw(ch==="claude"?[r1,r2,r3]:[{...r1,位置:"6-1「正文_6-1」"},r4]));
  const p=await previewPatrol(book,5,6);assert.equal(p.runs.length,2);assert.equal(calls.length,0);
  assert.ok(p.runs.every(r=>r.batches[0].blocks.some(b=>b.name.includes("程序已发现"))));
  const {name}=await runPatrol(book,p.id,"巡检测试");assert.match(name,/^范围_第5至6章/);
  const opened=await loadReport(book,name);assert.equal(opened.问题.find(r=>r.问题===r1.问题).来源,"共识");assert.equal(calls.length,2);
  const registry=base+"记忆/实体.yaml",sceneFile=scenePath("6-1"),body=sceneParts(await readText(sceneFile)).body;
  assert.ok((await ledgerOptions(book,"实体"))[0].fields.别名.includes("阿澄"));
  for(const [r,h] of [[r1,{action:"转为批注"}],[r4,{action:"改台账",table:"实体",row:0,key:"苏澄",field:"别名",value:"阿澄、潮生"}],[r2,{action:"后文解释",note:"在归航时交代消息来源。"}],[r3,{action:"不处理"}]]){
    const i=opened.问题.findIndex(o=>o.问题===r.问题),plan=await reviewHandling(book,name,i,h);
    assert.equal((await loadReport(book,name)).问题[i].处理,"待处理");assert.ok(plan.diffs.length);
    await assert.rejects(commitHandling("other",plan.token),/预览/);await commitHandling(book,plan.token);
    assert.ok((await loadReport(book,name)).问题[i].处理.includes(h.action));
  }
  assert.equal(body,sceneParts(await readText(sceneFile)).body);assert.match(await readText(sceneFile),/全局巡检：忘却未交代/);
  assert.ok(parse(await readText(registry))[0].别名.includes("潮生"));assert.deepEqual(await pendingExplanations(book),["在归航时交代消息来源。"]);
  assert.equal((await listHistory(base+"巡检/"+name)).length,4);assert.deepEqual(await reportNames(book),[name]);
  const bad=await previewPatrol(book,5,6,"同通道");
  channels.claude.call.mock.mockImplementation(async c=>({text:raw([{...r1,位置:"6-1「不存在的原句」"}]),meta:emptyMeta(),usage:usage(c,"")}));
  await assert.rejects(runPatrol(book,bad.id,"引文核对"),/逐字原句/);assert.deepEqual(await reportNames(book),[name]);
});
test("最大通道未登录时完整跑分段和跨段，报告记明回退；中止不生成半份报告",async t=>{
  const f=await setup(t);
  await f.put("_shared/模型设置.yaml",{通道:"Codex 订阅"});
  const calls=mockChannels(t,()=>raw([]));
  channels.claude.status.mock.mockImplementation(async()=>({loggedIn:false,label:"未登录"}));
  const p=await previewPatrol(book,3,4);assert.ok(p.runs[0].segmented);assert.equal(p.runs[0].channel,"codex");
  const {report}=await runPatrol(book,p.id,"分段");assert.match(report.说明,/未登录.*退回/);assert.match(report.通道[0],/跨段/);
  assert.equal(calls.length,p.runs[0].batches.length+1);assert.match(calls.at(-1)[1].input,/跨段核对/);
  const again=await previewPatrol(book,3,4);await assert.rejects(runPatrol(book,again.id,"取消",AbortSignal.abort()),/取消/);assert.equal((await reportNames(book)).length,1);
});
test("卷末提示、卷/部摘要服务端强制确认，跳过决定写入日志和正式摘要；整卷报告解除提示",async t=>{
  await setup(t);
  mockChannels(t,(_,c)=>c.purpose==="卷摘要"?"情节: 出航\n卷末状态: 平静\n埋下和回收的伏笔: 鱼鳞\n揭示进度: L1":raw([]));
  assert.equal(await dueVolumePatrol(book,"1-1"),1);
  for(const kind of ["卷摘要","部快照"]){
    const p=await previewSummary(book,kind,"1");assert.match(p.advisory,/尚无覆盖/);
    await assert.rejects(generateSummary(book,p.id,"前置"),/明确确认/);
    if(kind==="卷摘要"){
      const {draft}=await generateSummary(book,p.id,"坚持生成",undefined,true);const plan=reviewSummary(book,p.id,draft);await commitSummary(book,p.id,plan.token);
      assert.match(await readText(base+"记忆/卷摘要/第01卷.md"),/巡检决定: 作者确认跳过/);
      const [log]=await listLogs(book);assert.match((await readLog(book,log.key)).isolationNotes.join(""),/跳过/);
    }
  }
  const pv=await previewPatrol(book,1,1);const {name}=await runPatrol(book,pv.id,"整卷");
  assert.match(name,/^第01卷_/);assert.equal(await dueVolumePatrol(book,"1-1"),null);
  for(const k of ["卷摘要","部快照"])assert.equal((await previewSummary(book,k,"1")).advisory,"");
});
test("选定候选记录实际型号，按章默认交叉与双审、共识来源和落盘",async t=>{
  await setup(t);
  const chosen=await addDraft(book,"7-3","潮线重合。",{channel:"codex",model:"离线型号"});await chooseDraft(book,"7-3",chosen);
  const sc=await findScene(book,"7-3");assert.equal(sc.doc.get("写作通道"),"Codex 订阅 · 离线型号");
  await approveScene(book,"7-3",[["1","问题","回答","—"]],reviewBase(sc),false);
  assert.equal((await findScene(book,"7-3")).doc.get("写作通道"),"Codex 订阅 · 离线型号");
  const r=row("揭示层级","6-1「正文_6-1。」","核对已揭示内容"),calls=mockChannels(t,()=>raw([r]));
  const ch=await preparePost(book,{purpose:"按章审校",chapter:6});assert.equal(ch.channel,"codex");
  const both=await preparePost(book,{purpose:"按章审校",chapter:6,method:"双审"}),res=await sendPost(book,both.id,both.blocks.map(b=>b.number),"双审");
  assert.equal(res.result.audit.rows[0].来源,"共识");assert.equal(calls.length,2);
  const plan=checkPost(book,both.id,{accepted:[],audit:res.result.audit});await commitPost(book,both.id,plan.token);
  assert.equal((await savedAudit(book,"6-1")).问题[0].来源,"共识");
  channels.codex.status.mock.mockImplementation(async()=>({label:"未登录",loggedIn:false}));
  const fallback=await preparePost(book,{purpose:"按章审校",chapter:6,method:"双审"});
  const only=await sendPost(book,fallback.id,fallback.blocks.map(b=>b.number),"单通道回退");
  assert.match(only.result.audit.summary,/退回同通道/);assert.equal(only.result.audit.rows[0].来源,"Claude 订阅");
});
test("实际雾港副本可从书架识别，三处参数埋雷全部被程序发现，清理不碰原书或同名作品",async t=>{
  const f=await setup(t);
  await cp(new URL("../../studio/books/wugang/",import.meta.url),path.join(f.dir,"studio/books/wugang"),{recursive:true});
  const original=await readText("books/wugang/book.yaml");
  const args=["--id","wugang-test","--fact","2-2","--alias","3-2","--time","4-2"];
  assert.match((await testBook(args)).join("\n"),/2-2 事实冲突/);
  assert.ok((await scanBookshelf(false,false)).some(b=>b.folder==="wugang-test" && b.title.includes("测试副本")));
  const m=await patrolMaterials("wugang-test",1,4);
  for(const [scene,kind,term] of [["2-2","事实冲突","测试异说"],["3-2","称呼","白塔守钟人"],["4-2","故事时间","初七"]])
    assert.ok(m.checks.some(r=>r.检查项===kind && r.位置.startsWith(scene+"「") && (r.问题+r.依据).includes(term)),kind);
  await assert.rejects(testBook(args),/不会覆盖/);await assert.rejects(testBook(["--id","wugang","--clean"]),/原书/);
  await assert.rejects(testBook(["--id",book,"--clean"]));
  await testBook(["--clean"]);assert.ok(!(await scanBookshelf(false,false)).some(b=>b.folder==="wugang-test"));
  assert.equal(await readText("books/wugang/book.yaml"),original);
});
