import assert from "node:assert/strict";
import { before,after,test } from "node:test";
import path from "node:path";
import { tmpdir } from "node:os";
import { cp,mkdtemp,mkdir,rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { parse,stringify } from "yaml";
import { createBook } from "../src/lib/store/books.ts";
import { readText,writeText } from "../src/lib/store/index.ts";
import { fileTree } from "../src/lib/store/library.ts";
import { inBookContext,scopedBlock } from "../src/lib/context/scope.ts";
import { truthPolicy } from "../src/lib/context/isolation.ts";
import { assembleContext } from "../src/lib/context/index.ts";
import { checklist,parseChecklist,stepAction,saveCheck,workshopProgress } from "../src/lib/workshop/progress.ts";
import { roomCatalog,assembleRoom } from "../src/lib/ideation/context.ts";
import { decide,openSession,optionalText } from "../src/lib/ideation/sessions.ts";
import { previewRoom,generateRoom,ownDirection,reviewRoom,commitRoom } from "../src/lib/ideation/workflow.ts";
import { channels,loggedCall } from "../src/lib/model/index.ts";
import { emptyMeta,usage } from "../src/lib/model/types.ts";
import { openOutline,previewExpansion,generateExpansion,reviewExpansion,commitExpansion } from "../src/lib/outline/planning.ts";
import { chapterPlan } from "../src/lib/outline/fields.ts";
import { deskIndex,collectExcerpt,getScene } from "../src/lib/desk/index.ts";
import { sceneContent } from "../src/lib/desk/format.ts";
import { resultMarkdown } from "../src/lib/desk/proposals.ts";
import { readLedgers } from "../src/lib/postwrite/library.ts";
import { postContext } from "../src/lib/postwrite/context.ts";
import { hintContext } from "../src/lib/writing-hints/context.ts";
import { impactContext } from "../src/lib/impact/workflow.ts";

const words=["雾港","许砚","陈莺时","异文","勘误","原主","誊本","门被带上","灯焰停住","书蠹","二、入行","墨点","入册"];
const previous=process.env.NOVEL_STUDIO_ROOT;
let root;
before(async()=>{
  root=await mkdtemp(path.join(tmpdir(),"novel-m10-"));
  process.env.NOVEL_STUDIO_ROOT=root;
  await cp(new URL("../../studio/_shared/",import.meta.url),path.join(root,"studio/_shared"),{recursive:true,filter:f=>path.basename(f)!=="模型设置.yaml"});
  await mkdir(path.join(root,"studio/books"),{recursive:true});
});
after(async()=>{
  if(previous===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=previous;
  assert.equal(path.dirname(root),path.resolve(tmpdir()));
  if(process.platform==="win32")execFileSync("powershell.exe",["-NoProfile","-Command","Remove-Item -LiteralPath $env:NOVEL_WORKSHOP_TEST_DIR -Recurse -ErrorAction Stop"],{env:{...process.env,NOVEL_WORKSHOP_TEST_DIR:root},windowsHide:true});
  else await rm(root,{recursive:true});
});
const create=id=>createBook({id,title:"白桦之约",genre:"",premise:""});
const prefix=id=>"books/"+id+"/";
function isolated(book,blocks){
  for(const b of blocks){
    assert.ok(b.sources.every(p=>p.startsWith(prefix(book))||p.startsWith("_shared/")),b.sources.join("、"));
    for(const w of [...words,"books/wugang/","books\\wugang\\"])assert.ok(!b.text.includes(w),b.name+" / "+w);
  }
}
const begin=async(book,n)=>openSession(book,(await stepAction(book,n,"进入")).file);
test("共享模板逐文件检查，不带旧作专名；检查清单逐项有依据标准和可回退步骤",async()=>{
  async function walk(rows){
    for(const r of rows)if(r.children)await walk(r.children);else if(/\.(md|yaml)$/.test(r.file)){
      const text=await readText("_shared/"+r.file);for(const w of words)assert.ok(!text.includes(w),r.file+" / "+w);
    }
  }
  await walk(await fileTree("_shared"));
  const list=await checklist();assert.equal(list.length,10);
  assert.equal(list.find(i=>i.name==="阶梯感").back,3);assert.equal(list.find(i=>i.name==="洋葱式谜团").back,4);
  assert.throws(()=>parseChecklist("|列|\n|---|\n|残缺|"),/清单/);
});
test("隔离不仅检查来源标签，也拦截嵌套存储读取和实际发送",async t=>{
  const b="scope-book";await create(b);
  t.mock.method(channels.claude,"call",()=>assert.fail("不能发送"));
  await assert.rejects(inBookContext(async()=>inBookContext(async()=>readText("books/wugang/book.yaml"))("wugang"))(b),/不能切换/);
  for(const f of ["books/wugang/book.yaml","books/scope-book-old/book.yaml","books/scope-book/../wugang/book.yaml","_shared/../books/wugang/book.yaml"]){
    assert.throws(()=>scopedBlock(b)(1,"指令",[f],"无"),/路径|作品|上下文/);
    await assert.rejects(inBookContext(async()=>readText(f))(b),/路径|作品|上下文/);
    await assert.rejects(loggedCall({book:b,purpose:"方案生成",channel:"claude",blocks:[{sources:[f]}]}),/路径|作品|上下文/);
  }
});
test("新书空骨架、台账、写作台、大纲、文档与会话；进度可恢复、跳过和重做不覆盖资料",async()=>{
  const b="blank-book";await create(b);
  assert.deepEqual((await roomCatalog(b)).people,[]);assert.deepEqual(await deskIndex(b),[]);
  const outline=await openOutline(b);assert.equal(outline.tree.children[0].children[0].key,"卷1");
  assert.ok(Object.values(await readLedgers(b)).every(v=>!v.length));
  assert.ok((await fileTree(prefix(b).slice(0,-1))).some(e=>e.name==="设定"));
  for(const purpose of ["生成正文","起草节拍"])isolated(b,await assembleContext(b,{purpose,chapter:1}));
  assert.ok((await workshopProgress(b)).every(r=>r.状态==="未开始"));
  let v=await begin(b,1);isolated(b,(await assembleRoom(b,v.session,{tool:"方案生成"})).blocks);
  v=await saveCheck(b,v.file,v.session.版本,{item:"题材和读者",done:true});
  assert.equal((await begin(b,1)).session.工坊.拍板["题材和读者"],"已定");
  await stepAction(b,1,"完成");await stepAction(b,3,"跳过");
  assert.deepEqual((await workshopProgress(b)).slice(0,3).map(r=>r.状态),["已完成","未开始","已跳过"]);
  const prior=await readText(prefix(b)+"大纲/全书.md");
  const redo=await stepAction(b,1,"重做");assert.notEqual(redo.file,v.file);
  assert.equal((await openSession(b,v.file)).session.状态,"已结束");assert.equal(await readText(prefix(b)+"大纲/全书.md"),prior);
  assert.equal((await workshopProgress(b))[0].状态,"进行中");
  const a=await begin(b,5),rating={判断:"不达标",依据:"还没有一次具体失去。"};
  await saveCheck(b,a.file,a.session.版本,{item:"代价痛感",rating});
  assert.deepEqual((await begin(b,5)).session.工坊.自评["代价痛感"],rating);
});
const basis={设定依据:"作者的工坊方向",伏笔依据:[],建议新增设定:"无"};
const card={标题:"",走向:"留在当地",好在哪:"可直接试写",代价:"错过邀请",后续影响:"推迟出发",伏笔关系:"无",硬规则:"无",揭示层级:"L1",套路程度:"中",...basis};
const layer={层级:"L2",真相:"规则实际由居民共同约定",读者计划:"第二卷",主角计划:"第二卷",揭示方式:"核对名单",写作暗示:"可以暗示：两人说法不一。不能说：原因。",状态:"未揭示",关联伏笔:[],变动历史:[]};
const beats=["日常反差","不安渐进","抒情收束"].map((标题,i)=>({标题,风格侧重:标题,POV:"小禾",目标:"完成约定",阻碍:"路程变化",转折:"临时折返",情绪曲线:"平静到急切","地点/时间":"镇口",必须包含:[],字数:500+i}));
const outputs=[{类型:"成长",篇幅:"十万字",发表方式:"出版",文风参照:"短句",定位:"一个关于约定的故事"},
  {采用方向:"以交换承诺组织生活"}, {力量体系:"# 能力\n承担责任",硬规则:"# 硬规则\nR01 守约"},
  {核心谜团:layer.真相,揭示层级:[layer]}, {结论:"检查后先补代价。"},
  {人物:[{姓名:"小禾",人物卡:"身份：学徒\n恐惧：失约"},{姓名:"季青",人物卡:"身份：信使"}]},
  {风格画像:"以动作代替解释。"}, {章名:"如约",章末钩子:"谁还没有来",场景:beats}, {结论:"第一部从一次失约写起。"}];
const files=[["book.yaml","大纲/全书.md"],["构思/世界观方向候选.md","设定/世界观.md"],["设定/力量体系.md","设定/硬规则.md"],
  ["设定/谜团揭示.yaml","大纲/全书.md"],[],["设定/人物/小禾.md","设定/人物/季青.md"],["风格/风格画像.md"],
  ["正文/第01卷/_章节.yaml",...beats.map((x,i)=>"正文/第01卷/001-"+(i+1)+"_"+x.标题+".md")],[]];
const fence=data=>"```yaml\n"+stringify(data,{lineWidth:0})+"```";
test("从空模板起步：九步假模型收敛、整批确认、三场试写、已通过选段及所有用途的隔离",async t=>{
  const b="workshop-book",base=prefix(b);await create(b);
  let output;
  t.mock.method(channels.claude,"call",async call=>({text:fence(output),usage:usage(call,fence(output)),meta:emptyMeta()}));
  const covered=new Set();
  function inspect(purpose,blocks){isolated(b,blocks);covered.add(purpose);}
  const sessions=[];
  for(let n=1;n<=9;n++){
    let v=await begin(b,n);const before=await Promise.all(files[n-1].map(f=>optionalText(base+f)));
    const generate=async(tool)=>{
      const p=await previewRoom(b,v.file,v.session.版本,{tool},{channel:"claude"});inspect(tool,p.blocks);
      assert.ok(p.blocks[0].text.includes("## "+n+" "));
      return generateRoom(b,p.id,"假模型");
    };
    output={方案:["A","B","C"].map(k=>({...card,标题:k+" 方向"}))};v=await generate("方案生成");
    v=await decide(b,v.file,v.session.版本,{op:"选择",keys:["1-3"]});
    output={...basis,原文:"",新文:stringify(outputs[n-1])};v=await generate("收敛");
    const round=v.session.轮次.at(-1);assert.ok(round.结果?.替换,round.提示);
    const review=await reviewRoom(b,v.file,v.session.版本,1,round.结果.替换.新文);
    if(files[n-1].length)assert.deepEqual(review.diffs.map(d=>d.file).sort(),files[n-1].map(f=>base+f).sort());
    else assert.equal(review.diffs[0].after,outputs[n-1].结论);
    assert.deepEqual(await Promise.all(files[n-1].map(f=>optionalText(base+f))),before);
    assert.equal((await openSession(b,v.file)).session.轮次[1].目标.已写入,undefined);
    v=await commitRoom(b,review.id);
    assert.ok(v.session.轮次[1].目标.已写入);
    for(const d of review.diffs)if(d.file.startsWith(base))assert.equal(await readText(d.file),d.after);
    sessions.push(v);await stepAction(b,n,"完成");
  }
  const who=sessions[0].session;
  assert.equal(parse(await readText(base+"book.yaml")).篇幅,"十万字");
  assert.deepEqual((await roomCatalog(b)).people.sort(),["季青","小禾"].sort());
  assert.match(await readText(base+files[1][0]),/C 方向/);
  const three=(await deskIndex(b))[0].scenes;assert.deepEqual(three.map(s=>s.id),["1-1","1-2","1-3"]);
  assert.ok(three.every(s=>s.status==="节拍草案"));assert.equal((await getScene(b,"1-1")).body,"");
  await assert.rejects(collectExcerpt(b,"1-1","约好见面","日常"),/已通过/);
  for(const tool of ["反套路检查","人物推演","结构评估"]){
    const s={...who,工坊:undefined,轮次:[],节点:"卷1",类别:tool==="结构评估"?"结构评估":"构思"};
    inspect(tool,(await assembleRoom(b,s,{tool,people:["小禾"]})).blocks);
  }
  const scenePath=base+"正文/第01卷/001-1_日常反差.md",body="这一次，她按约来了。",header={场景:"1-1",标题:"日常反差",节拍:"重视行动"};
  await writeText(scenePath,sceneContent(stringify({...header,状态:"待审"}),body,{反馈问题:"### 第 1 轮意见\n\n- 追加意见：\n  > 减少解释"}));
  for(const purpose of ["生成正文","起草节拍","局部修改","反馈结果"]){
    const blocks=await assembleContext(b,{purpose,chapter:1,sceneId:"1-1"});inspect(purpose,blocks);
    if(["生成正文","局部修改"].includes(purpose))assert.ok(!blocks.some(x=>x.text.includes(layer.真相)));
  }
  for(const row of three){
    await writeText(base+row.file,sceneContent(stringify({...header,场景:row.id,状态:"已通过"}),body,{反馈结果:resultMarkdown([["1","节奏","保留","结尾停在行动上"]])}));
  }
  await collectExcerpt(b,"1-1",body,"日常");assert.match(await readText(base+"风格/范文库.md"),/日常 · 场景 1-1/);
  await assert.rejects(collectExcerpt(b,"1-1","不是正文","日常"),/重新选取/);
  for(const purpose of ["记忆抽取","按章审校","规则回写"])inspect(purpose,(await postContext(b,{purpose,chapter:1,sceneId:"1-1"})).blocks);
  inspect("写作暗示起草",(await hintContext(b,["L2"])).blocks);
  const src=await readText(base+"设定/硬规则.md");inspect("影响分析",(await impactContext(b,{file:"设定/硬规则.md",before:src,after:src+"增加限制"},["守约"])).blocks);
  const scope={start:2,end:2,count:1,confirmed:false};
  for(const key of ["全书0","部1","卷1"]){
    const snapshot=await openOutline(b),p=await previewExpansion(b,snapshot.id,key,scope,"claude",{},undefined,sessions[8].file);
    inspect(key==="卷1"?"展开章纲":"展开部卷",p.blocks);
    assert.ok(p.blocks.some(x=>x.text.includes(outputs[8].结论)));
    output=key==="卷1"?{提案:[{...chapterPlan({章名:"另一约定",梗概:"动身",轻重:"轻"},2),依据:"第一卷大纲"}],整卷检查:"可承接"}:
      {提案:[{编号:1,名称:key==="部1"?"约定":"启程",大纲:"本部或本卷在失约后展开。",包含卷:[1],依据:"已有定位"}]};
    const batch=await generateExpansion(b,p.id,"假展开");assert.equal(batch.warning,"");
    const review=reviewExpansion(b,p.id,batch.proposals,"已确认");await commitExpansion(b,review.token);
  }
  assert.equal((await openOutline(b)).tree.children[0].children[0].state,"已确认");
  assert.equal((await deskIndex(b))[1].title,"另一约定");
  assert.deepEqual([...covered].sort(),Object.keys(truthPolicy).sort());
});
test("作者自拟不需生成；重做看到已写入内容、过期和跨书确认都不会落盘",async()=>{
  const b="own-book";await create(b);
  let v=await begin(b,2);v=await ownDirection(b,v.file,v.session.版本,"雨天交换时间");
  const review=()=>reviewRoom(b,v.file,v.session.版本,0,v.session.轮次[0].结果.替换.新文);
  const first=await review();await assert.rejects(commitRoom("another-book",first.id),/失效/);
  await commitRoom(b,first.id);
  const old=await readText(prefix(b)+"设定/世界观.md");
  await stepAction(b,2,"重做");v=await begin(b,2);
  assert.equal(await readText(prefix(b)+"设定/世界观.md"),old);
  v=await ownDirection(b,v.file,v.session.版本,"改为交换约定");
  const next=await review();assert.ok(next.diffs.some(f=>f.before.includes("雨天交换时间")));
  await writeText(prefix(b)+"设定/世界观.md",old+"作者另有备注");await assert.rejects(commitRoom(b,next.id),/变化/);
  assert.doesNotMatch(await readText(prefix(b)+"构思/世界观方向候选.md"),/改为交换约定/);
});
