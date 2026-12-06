import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { readFile,unlink } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { stringify } from "yaml";
import { fixture,book,base,meta,beat,req,secret,quote,scenePath } from "./fixtures/m14-studio.mjs";
import { assemblePackage } from "../src/lib/context/index.ts";
import { block,payload } from "../src/lib/context/payload.ts";
import { allocate,defaultPolicy,resolveBudget,exclusions } from "../src/lib/context/budget.ts";
import { prepare,sendPreview } from "../src/lib/desk/preview.ts";
import { defaults,validateSettings } from "../src/lib/model/settings.ts";
import { channels,loggedCall } from "../src/lib/model/index.ts";
import { listLogs,readLog } from "../src/lib/model/logs.ts";
import { usage,emptyMeta } from "../src/lib/model/types.ts";
import { blindOrder,prepareBlind,generateBlind,submitBlind,pendingBlind } from "../src/lib/desk/blind.ts";
import { blindRecords,progress,switchDefault,blindProgress } from "../src/lib/desk/blind-records.ts";
import { saveAnswers,reviewBase } from "../src/lib/desk/review.ts";
import { getScene } from "../src/lib/desk/index.ts";
import { readText,listHistory } from "../src/lib/store/index.ts";
import { sceneContent,sceneParts } from "../src/lib/desk/format.ts";
import { preparePost } from "../src/lib/postwrite/workflow.ts";
import { openOutline,previewExpansion } from "../src/lib/outline/planning.ts";
import { assembleRoom } from "../src/lib/ideation/context.ts";

const selected=p=>p.blocks.filter(b=>b.selected).map(b=>b.number);
const sent=p=>payload(p.blocks).input;
const retrieve=options=>assemblePackage(book,{...req,mode:"检索",...options});
async function setup(t){const f=await fixture();t.after(()=>f.close());return f;}
const stub=(t,fn)=>t.mock.method(channels.claude,"call",async call=>{
  const text=await fn(call);return {text,usage:usage(call,text),meta:emptyMeta()};
});
const four=(n=4)=>({风格:n,连贯:n,设定准确:n,人物声音:n});

test("全量系统指令与输入逐字等于 M13 固定样本，自动按真实序列化用量切换；本次高于本书高于全局",async t=>{
  const f=await setup(t),p=await assemblePackage(book,req),wire=payload(p.blocks);
  const golden=await readFile(new URL("./fixtures/m13-full-context.txt",import.meta.url),"utf8");
  assert.equal(wire.system+"\n\n"+wire.input,golden.replaceAll("\r\n","\n"));
  assert.equal(wire.chars,3401);assert.equal(p.budget.mode,"全量");assert.ok(p.blocks.every(b=>b.reason));
  const auto=window=>assemblePackage(book,{...req,mode:"自动"},undefined,{settings:defaults,window});
  assert.equal((await auto(wire.tokens*2)).budget.effective,"全量");assert.equal((await auto(wire.tokens*2-2)).budget.effective,"检索");
  await f.put("_shared/模型设置.yaml",{检索设置:{...defaultPolicy,模式:"自动"}});
  assert.equal((await assemblePackage(book,req)).budget.mode,"自动");
  await f.write("book.yaml",{...meta,检索设置:{模式:"检索"}});
  assert.equal((await assemblePackage(book,req)).budget.mode,"检索");
  assert.equal((await assemblePackage(book,{...req,mode:"全量"})).budget.effective,"全量");
  assert.throws(()=>validateSettings({...defaults,检索设置:{...defaultPolicy,份额:{...defaultPolicy.份额,人物:10}}}),/合计/);
});

test("份额约束、闲余归前情；五档截断同档先远后近，永不自动删，手动加回或取消后重算",()=>{
  const mk=(n,k,opts={})=>({...block(n,"条目"+n,[],"字".repeat(20)),group:k,...opts});
  const group="前情";
  const rows=[mk(1,undefined,{protected:true}),mk(2,"范文"),mk(3,"范文"),mk(4,group,{trimRank:3}),mk(5,group,{trimRank:3}),mk(6,group,{trimRank:3})];
  const budget={...resolveBudget(defaultPolicy,400,payload(rows),"检索"),shares:{...defaultPolicy.份额,范文:25,前情:10,人物:0,设定节选:30}};
  const first=allocate(rows,budget);
  assert.equal(first.filter(b=>b.selected&&b.group==="范文").length,1);
  assert.equal(first.filter(b=>b.selected&&b.group===group).length,3);
  const protect=mk(1,undefined,{protected:true});
  const ranked=[1,2,3,4,5].map((rank,i)=>mk(i+2,undefined,{trimRank:rank}));
  const all=[protect,...ranked];
  for(let cut=1;cut<=5;cut++){
    const remain=[protect,...ranked.slice(cut)],cap={...budget,limit:payload(remain).tokens};
    assert.deepEqual(allocate(all,cap).filter(b=>b.selected).map(b=>b.number),remain.map(b=>b.number));
  }
  const old=mk(2,group,{trimRank:3,age:1}),newer=mk(3,group,{trimRank:3,age:2});
  const cap={...budget,limit:payload([protect,newer]).tokens};
  const cut=allocate([protect,newer,old],cap);assert.deepEqual(exclusions(cut).map(b=>b.number),[2]);
  assert.deepEqual(exclusions(allocate(cut,cap,[2])).map(b=>b.number),[3]);
  assert.equal(allocate([protect],{...cap,limit:1})[0].selected,true);
  assert.equal(allocate([protect],cap,[],[1])[0].selected,false);
});

test("节拍别名、设定节和术语、常驻父子节、整卡/一行、上一场有效事实与信息差、三类计划和超期伏笔",async t=>{
  const f=await setup(t),p=await retrieve(),text=sent(p);
  assert.ok(p.blocks.every(b=>b.reason));assert.equal(p.budget.fullChars,3401);
  for(const required of ["人物卡整段","林棠：掌柜","河堤","阿澄只知道一半","一枚贝壳","不可赊欠","阿澄识得此河道","验潮签在石阶上",quote,"F02 · 阿澄的袋子","F03","F04","F06","本章章纲","灯光闪了两次"])
    assert.ok(text.includes(required),required);
  for(const absent of ["配角整卡","旧位置","本场以后","无关人","路人的秘密","无关的银杏","翡翠长眠",secret])assert.ok(!text.includes(absent),absent);
  assert.ok(p.blocks.find(b=>b.name==="签条").reason.includes("验潮签"));
  assert.ok(p.blocks.find(b=>b.name==="伏笔 F03").reason.includes("已过"));
  assert.ok(p.blocks.find(b=>b.name==="伏笔 F01").protected);
  const db=new DatabaseSync(path.join(f.dir,"data/index.db"));
  try{const r=db.prepare("SELECT entities FROM setting_sections WHERE book=? AND title=?").get(book,"河道");assert.deepEqual(JSON.parse(r.entities),["苏澄"]);}finally{db.close();}
  const cache=path.resolve(f.dir,"data/index.db");assert.equal(path.dirname(cache),path.join(f.dir,"data"));
  if(process.platform==="win32")execFileSync("powershell.exe",["-NoProfile","-Command","Remove-Item -LiteralPath $env:NOVEL_M14_INDEX -ErrorAction Stop"],{windowsHide:true,env:{...process.env,NOVEL_M14_INDEX:cache}});
  else await unlink(cache);
  assert.equal(sent(await retrieve()),text);
  await f.write("设定/潮规.md","## 河道\n小棠筑桥。");
  assert.match(sent(await retrieve()),/小棠筑桥/);
});

test("压缩边界只读前部快照、往卷摘要、本卷章摘要；前一场及同章前场保全，不读未来；最近三章反馈与范文轮换",async t=>{
  await setup(t);
  const p=await retrieve(),text=sent(p);
  for(const keep of ["早部压缩","往卷压缩","全书压缩","前章记号3","前章记号6","场记_6-1","正文_7-1","正文_7-2","反馈_5-1","反馈_6-1","反馈_7-2"])assert.ok(text.includes(keep),keep);
  for(const omit of ["前章记号1","前章记号2","场记_1-1","场记_5-1","正文_6-1","正文_7-4","反馈_7-4","反馈_4-1"])assert.ok(!text.includes(omit),omit);
  assert.ok(p.blocks.find(b=>b.name==="场景 7-2 全文").protected);
  const samples=p.blocks.filter(b=>b.example);assert.equal(samples.length,2);assert.ok(samples.every(b=>b.example.includes("悬疑")));
  stub(t,()=> "已写");await loggedCall({book,sceneId:"7-2",purpose:"生成正文",model:"opus",channel:"claude",timeoutMs:9999,blocks:[p.blocks[0],samples[0]]});
  assert.ok(!(await retrieve()).blocks.some(b=>b.example===samples[0].example));
});

test("召回默认不调用，开启后抽取型号低深度仅调用一次，只接受目录项；局改与节拍、真相例外在最终资料上核对",async t=>{
  const f=await setup(t),calls=[];
  stub(t,call=>{calls.push(call);return call.purpose==="召回助手"?JSON.stringify(["设定/潮规.md # 天井","其他书/禁读","F05"]):"审稿";});
  const before=await prepare(book,{...req,mode:"检索"});assert.equal(calls.length,0);assert.doesNotMatch(sent(before),/翡翠长眠/);
  await f.put("_shared/模型设置.yaml",{抽取模型:"swift",检索设置:{...defaultPolicy,召回助手:true}});
  const after=await prepare(book,{...req,mode:"检索"});assert.equal(calls.length,1);assert.equal(calls[0].model,"swift");assert.equal(calls[0].effort,"low");
  await prepare(book,{...req,mode:"检索",options:{restored:["L2"]}},undefined,{},after.id);
  assert.equal(calls.length,1,"调整真相例外复用同一份助手建议");
  assert.match(calls[0].input,/阿澄/);assert.doesNotMatch(calls[0].input,new RegExp(secret));
  assert.match(sent(after),/翡翠长眠/);assert.ok(after.blocks.find(b=>b.name==="天井").reason.includes("召回助手建议"));assert.doesNotMatch(sent(after),/禁读/);
  assert.match(sent(await retrieve({purpose:"起草节拍",sceneId:undefined})),new RegExp(secret));
  await f.write("设定/硬规则.md",secret);
  const leaking=await prepare(book,{...req,mode:"检索"});
  assert.ok(leaking.isolation.hits.some(h=>h.source.endsWith("硬规则.md")));
  await assert.rejects(sendPreview(book,leaking.id,selected(leaking),randomUUID()),/泄底|未揭示/);
  const row=sceneParts(await readText(scenePath("7-3")));
  row.doc.set("状态","待审");
  await f.put(scenePath("7-3"),sceneContent(row.doc.toString(),"潮涨了。",{反馈问题:"1. 涨潮声够清楚吗？"}));
  await saveAnswers(book,"7-3",["改短这句。"],"",reviewBase(sceneParts(await readText(scenePath("7-3")))));
  const edit=await retrieve({purpose:"局部修改"});assert.match(sent(edit),/潮涨了/);assert.ok(edit.isolation.hits.length);
});

test("窄窗口超预算不调用；手动取消和加回后的实际资料、入选理由及落选清单进入同一份日志",async t=>{
  const f=await setup(t);let calls=0;stub(t,()=>{calls++;return "候选稿。";});
  await f.put("_shared/模型设置.yaml",{上下文窗口:{opus:400}});
  const p=await prepare(book,{...req,mode:"检索"});
  await assert.rejects(sendPreview(book,p.id,selected(p),randomUUID()),/换用上下文更大的模型/);assert.equal(calls,0);
  const add=p.blocks.find(b=>!b.selected),selection=[1,add.number];
  const result=await sendPreview(book,p.id,selection,randomUUID());
  const log=await readLog(book,result.key);assert.equal(calls,1);assert.equal(log.budget.effective,"检索");
  assert.equal(log.input,payload(p.blocks.map(b=>({...b,selected:selection.includes(b.number)}))).input);
  assert.ok(log.blocks.every(b=>b.reason));assert.deepEqual(log.excluded.map(b=>b.number),p.blocks.filter(b=>!selection.includes(b.number)).map(b=>b.number));
});

test("盲评只给甲乙正文，随机两种顺序，刷新不揭晓；提交后日志、四项分、落选和版本历史可读",async t=>{
  const f=await setup(t);let calls=0;
  assert.deepEqual(blindOrder(()=>0),["全量","检索"]);assert.deepEqual(blindOrder(()=>1),["检索","全量"]);
  stub(t,c=>{assert.equal(c.model,"opus");return ["河面一平。","水声渐静。"][calls++];});
  const pair=(await prepareBlind(book,"7-3")).pair;
  const picks=pair.map(p=>({id:p.id,selected:selected(p).filter(n=>p.budget.mode==="全量"||n!==p.blocks.find(b=>b.name==="签条").number)}));
  const active=await generateBlind(book,"7-3",picks,randomUUID());
  assert.deepEqual(Object.keys(active).sort(),["id","乙","甲"].sort());assert.equal(calls,2);
  assert.deepEqual(await pendingBlind(book,"7-3"),active);assert.equal((await listLogs(book)).length,0);assert.equal((await getScene(book,"7-3")).drafts.length,0);
  const full=active.甲==="河面一平。"?"甲":"乙",ballot={甲:four(),乙:four(),总体:full+"更好",采用:full};
  await assert.rejects(submitBlind(book,"7-3",active.id,{...ballot,甲:four(7)}),/1～5/);
  const result=await submitBlind(book,"7-3",active.id,ballot);assert.notEqual(result.retrieved,full);
  const record=(await blindRecords())[0],source=await readFile(path.join(f.dir,"docs/盲评记录.md"),"utf8");
  assert.ok(record.落选清单.some(s=>s.includes("签条")));assert.ok(record.上下文字数.全量>0 && record.上下文字数.检索>0);assert.equal(record.场景,"7-3");assert.match(source,/设定准确: 4/);
  assert.equal((await listLogs(book)).length,2);assert.equal(await pendingBlind(book,"7-3"),null);
  const scene=await getScene(book,"7-3");assert.equal(scene.status,"待审");assert.equal(scene.body,"河面一平。");assert.ok((await listHistory(scenePath("7-3"))).length>=2);
  await assert.rejects(submitBlind(book,"7-3",active.id,ballot));assert.equal((await blindRecords()).length,1);
});

test("对比的两版都通过真相与预算核对才启动；已通过场景复测记录结果，不覆盖定稿",async t=>{
  const f=await setup(t),scene="7-2",before=await readText(scenePath(scene));let calls=0;
  stub(t,()=>{calls++;return "复测候选。";});
  await f.write("设定/硬规则.md",secret);
  const {pair}=await prepareBlind(book,scene);
  const picks=pair.map(p=>({id:p.id,selected:selected(p),consent:{allowLeaks:true}}));
  const denied=picks.map((p,i)=>i?{...p,consent:{}}:p);
  await assert.rejects(generateBlind(book,scene,denied,randomUUID()),/未揭示|泄底/);assert.equal(calls,0);
  const active=await generateBlind(book,scene,picks,randomUUID());
  const result=await submitBlind(book,scene,active.id,{甲:four(),乙:four(),采用:"乙",总体:"差不多"});
  assert.equal(result.retest,true);assert.equal(await readText(scenePath(scene)),before);assert.equal((await getScene(book,scene)).drafts.length,0);
  assert.equal((await blindRecords()).length,1);
});

test("回收原句待补时跨部取埋设原场全文，找不到依据不冒充原句",async t=>{
  const f=await setup(t);
  await f.write("记忆/伏笔.yaml",[{ID:"F01",状态:"已埋",埋设:"1-1（门前）",埋设原文:"",内容:"贝壳"}]);
  const b=(await retrieve()).blocks.find(b=>b.name==="F01 埋设原场全文");
  assert.ok(b.protected);assert.match(b.text,/正文_1-1门上有两道鱼鳞/);
  await f.write("记忆/伏笔.yaml",[]);
  await assert.rejects(retrieve(),/缺少这条记录/);
});

test("切换按最近五个不同场景，同场复评不凑数；四场不差且没有低两分，仅作者确认才切换，并提示每卷两场复测",async t=>{
  const f=await setup(t);
  const records=Array.from({length:5},(_,i)=>({作品:book,场景:(i+1)+"-1",检索版:"乙",甲:four(),乙:four(),总体:i===0?"甲更好":"差不多",采用:"甲",日期:"2026-01-01",编号:String(i)}));
  assert.equal(progress(records,book).ready,true);
  assert.equal(progress([...records.slice(0,4),records[0]],book).ready,false);
  assert.equal(progress([...records,{...records[1],乙:four(2)}],book).ready,false);
  assert.equal(progress([...records,{...records[2],总体:"甲更好"}],book).ready,false);
  await assert.rejects(switchDefault(book),/尚未达标/);
  const {appendRecord}=await import("../src/lib/desk/blind-records.ts");
  for(const r of records)await appendRecord(r);
  assert.equal((await blindProgress(book)).mode,"全量");
  await switchDefault(book);assert.equal((await blindProgress(book)).retests.length,0);
  const scene=sceneParts(await readText(scenePath("7-3")));scene.doc.set("状态","已通过");
  await f.put(scenePath("7-3"),sceneContent(scene.doc.toString(),"本卷落幕。"));
  const status=await blindProgress(book);assert.equal(status.mode,"检索");assert.ok(status.retests.some(r=>r.volume===3&&r.remaining===2));
});

test("审校保留相邻两章全文，事实与设定按本章取；不同模型的摘要份额实际驱动规划、构思与结构评估",async t=>{
  const f=await setup(t);
  const audit=await preparePost(book,{purpose:"按章审校",method:"同通道",chapter:6,mode:"检索"});
  assert.match(sent(audit),/正文_5-1/);assert.match(sent(audit),/正文_6-1/);assert.doesNotMatch(sent(audit),/山谷|翡翠长眠|山野/);
  await f.put("_shared/模型设置.yaml",{上下文窗口:{wide:100000,narrow:100}});
  const {id}=await openOutline(book),scope={start:8,end:8,count:1,confirmed:false};
  const wide=await previewExpansion(book,id,"卷3",scope,"claude",{model:"wide"});
  const narrow=await previewExpansion(book,id,"卷3",scope,"claude",{model:"narrow"});
  assert.doesNotMatch(sent(wide),/前章记号6/);assert.match(sent(wide),/场记_6-1/);
  // 加上可核对的依据版本后才允许上层替换，不凭份额直接丢场景。
  await f.write("记忆/章摘要.yaml",[{章:6,情节推进:"窄窗章摘",依据版本:{"6-1":"旧版本"}}]);
  const p=await previewExpansion(book,id,"卷3",scope,"claude",{model:"narrow"});
  assert.match(sent(p),/窄窗章摘/);assert.ok(narrow.blocks.some(b=>b.summaryNotes?.some(n=>n.includes("份额"))));
  const sess={节点:"卷3",方向:"潮",轮次:[],选中:[],作者记录:[]};
  for(const tool of ["方案生成","结构评估"]){
    const room=await assembleRoom(book,sess,{tool},undefined,1);assert.match(sent(room),/窄窗章摘/);
  }
});
