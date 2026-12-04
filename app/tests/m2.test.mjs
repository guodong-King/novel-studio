import assert from "node:assert/strict";
import { test, before, after } from "node:test";
import { mkdtemp, cp, readFile, rm, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import { assembleContext, scopedReader, fillTemplate } from "../src/lib/context/index.ts";
import { payload, block } from "../src/lib/context/payload.ts";
import { readText, listDir, writeText, listHistory, readHistory } from "../src/lib/store/index.ts";
import { initializeStore } from "../src/lib/store/snapshots.mjs";
import { createBook } from "../src/lib/store/books.ts";
import { withModelDirectory } from "../src/lib/store/managed.ts";
import { getScene, requireConfirmed, saveBeat, adoptBeats, chooseDraft, addDraft } from "../src/lib/desk/index.ts";
import { parseBeats, splitCandidate } from "../src/lib/desk/format.ts";
import { prepare, sendPreview } from "../src/lib/desk/preview.ts";
import { claudeArgs, runClaude, subscriptionEnv } from "../src/lib/model/claude.ts";
import { classifyError, emptyMeta, usage } from "../src/lib/model/types.ts";
import { exclusive, cancelJob, loggedCall, channels } from "../src/lib/model/index.ts";
import { messagesApi } from "../src/lib/model/api.ts";
import { readLog, listLogs } from "../src/lib/model/logs.ts";
import { readSettings, resolveModel, saveSettings } from "../src/lib/model/settings.ts";
import { storyBody } from "../src/lib/word-count.ts";

const originalRoot=process.env.NOVEL_STUDIO_ROOT;
const req={purpose:"生成正文",chapter:5,sceneId:"5-1"};
const job={book:"test-book",channel:"claude",model:"haiku",purpose:"测试调用",timeoutMs:60000};
const source=new URL("../../studio/",import.meta.url);
const beats=await readFile(new URL("./fixtures/beats.md",import.meta.url),"utf8");
const candidate=await readFile(new URL("./fixtures/candidate.md",import.meta.url),"utf8");
let root;
before(async()=>{
  root=await mkdtemp(path.join(tmpdir(),"写作台样本-"));process.env.NOVEL_STUDIO_ROOT=root;
  await initializeStore();
  for (const dir of ["_shared","books/wugang"]) {
    await cp(path.join(fileURLToPath(source),dir),path.join(root,"studio",dir),{
      recursive:true,filter:f=>path.basename(f)!=="模型设置.yaml",
    });
  }
  await createBook({id:"test-book",title:"晴川",genre:"",premise:""});
});
after(async()=>{
  if(originalRoot===undefined) delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=originalRoot;
  await rm(root,{recursive:true});
});
test("模板删除人看的注释，填入本书变量，缺值留在预览并指出",()=>{
  const p=fillTemplate("<!--注释：{硬规则范围}-->\r\n《{书名}》{当前揭示层级}/{硬规则范围}",{书名:"晴川",当前揭示层级:"L2"});
  assert.equal(p.text,"《晴川》L2/{硬规则范围}");assert.deepEqual(p.missing,["硬规则范围"]);
});
for(const id of ["test-book","wugang"])test("所有文件和目录读取都限定于共享和本书："+id,async()=>{
  const seen=[];
  const io={readText:f=>{seen.push(f);return readText(f);},listDir:f=>{seen.push(f);return listDir(f);}};
  const blocks=await assembleContext(id,req,io);
  assert.ok(seen.length>10);assert.ok(seen.every(p=>p.startsWith("books/"+id+"/")||p.startsWith("_shared/")));
  assert.ok(seen.every(p=>!p.includes("归档")&&!p.includes("构思")));
  assert.throws(()=>scopedReader(id,io).read("books/"+id+"/../wugang/book.yaml"));
  assert.throws(()=>scopedReader(id,io).list("books/"+id+"/归档"));
  if(id==="test-book")assert.doesNotMatch(JSON.stringify(blocks),/雾港|wugang|许砚/);
});
test("雾港 5-1 的十块顺序、前三章全文、早期摘要和逐场反馈",async()=>{
  const b=await assembleContext("wugang",req);
  assert.deepEqual(b.map(v=>v.number),[1,2,3,4,5,6,7,8,9,10]);
  assert.deepEqual(b.map(v=>v.name),["写作助手指令","通用写作规则","本书风格画像","本书范文库","本书设定稿","卷大纲","本书记忆","近期正文与早期摘要","近期反馈结果","本场景节拍与本次指令"]);
  assert.doesNotMatch(b[0].text,/<!--|{书名}/);assert.match(b[0].text,/雾港/);
  assert.deepEqual(b[6].sources.length,4);
  for(const name of (await listDir("books/wugang/正文/第01卷")).filter(e=>e.name.endsWith(".md")).map(e=>e.name)){
    const full=await readText("books/wugang/正文/第01卷/"+name), body=storyBody(full);
    assert.ok(body.length>900);
    if(name.startsWith("001")){assert.ok(!b[7].text.includes(body.slice(0,100)));continue;}
    assert.ok(b[7].text.includes(body));assert.ok(b[8].text.includes(full.split("## 反馈结果").at(-1).trim()));
    assert.ok(b[8].text.includes("### 场景 "+Number(name.slice(0,3))+name.slice(3,5)));
  }
  assert.match(b[7].text,/1-1　补白（摘要）/);assert.doesNotMatch(b[7].text,/## 自检/);
  const short=await assembleContext("wugang",{...req,options:{recent:2}});
  assert.match(short[7].text,/2-2　晨报（摘要）/);assert.ok(short[7].chars<b[7].chars);
});
test("其他卷只取前两节，同章已写场景进入正文，当前场节拍单独发送",async()=>{
  await writeText("books/wugang/大纲/第08卷.md","题头\n## 1. 卷信息\n旧卷信息\n## 2. 卷纲\n旧卷纲\n## 3. 细节\n不应注入\n");
  const b=await assembleContext("wugang",{chapter:4,sceneId:"4-2",purpose:"生成正文"});
  assert.match(b[5].text,/旧卷信息/);assert.match(b[5].text,/旧卷纲/);assert.doesNotMatch(b[5].text,/不应注入/);
  assert.match(b[7].text,/### 场景 4-1/);assert.match(b[9].text,/scene: 4-2/);assert.match(b[9].text,/《义庄》/);
});
test("从冻结的预览确认发送，勾选结果、系统提示与标准输入逐字一致；起草不落书稿",async()=>{
  const preview=await prepare("test-book",{chapter:5,purpose:"起草节拍"});
  await writeText("books/test-book/风格/风格画像.md","预览后才改的资料");
  const selection=preview.blocks.filter(b=>b.number!==4).map(b=>b.number);
  const expected=payload(preview.blocks.map(b=>({...b,selected:selection.includes(b.number)})));
  const previous=channels.claude;
  channels.claude={...previous,call:async c=>{
    assert.equal(c.system,expected.system);assert.equal(c.input,expected.input);assert.equal(c.parts.map(p=>p.text).join(""),expected.input);
    assert.doesNotMatch(c.input,/预览后才改的资料/);
    return {text:beats,usage:usage(c,beats),meta:emptyMeta()};
  }};
  try{
    const r=await sendPreview("test-book",preview.id,selection,"one");
    assert.equal(r.text,beats);assert.equal(r.proposal.beats.length,2);
    const log=await readLog("test-book",r.key);assert.equal(log.system,expected.system);assert.equal(log.input,expected.input);
    assert.equal(log.blocks[3].selected,false);assert.deepEqual((await listDir("books/test-book/正文/第01卷")).map(e=>e.name),["_章节.yaml"]);
  }finally{channels.claude=previous;}
});
test("CLI 参数和空 cwd 不携带正文，UTF-8 系统提示位于目录外，退出后清理",async()=>{
  let dir;
  await withModelDirectory("中文𠮷",async(cwd,prompt)=>{
    dir=cwd; assert.deepEqual(await readdir(cwd),[]);assert.equal(await readFile(prompt,"utf8"),"中文𠮷");
    const args=claudeArgs(prompt,"haiku");
    assert.equal(args[args.indexOf("--tools")+1],"");assert.equal(args[args.indexOf("--system-prompt-file")+1],prompt);
    assert.ok(!args.includes("--bare")&&!args.includes("--mcp-config"));assert.ok(args.includes("--strict-mcp-config")&&args.includes("--safe-mode"));
    assert.ok(!args.join(" ").includes("中文"));assert.equal(subscriptionEnv().CLAUDE_CODE_DISABLE_AUTO_MEMORY,"1");
  });await assert.rejects(readdir(dir),{code:"ENOENT"});
});
test("模型错误按登录、额度含重置时间、超时和原话摘要分类",()=>{
  for(const [err,msg] of [["Not logged in","未登录"],["You've hit your limit · resets 7pm","额度用完"],["request timed out","调用超时"],["broken service","调用失败"]])
    assert.ok(classifyError(err).startsWith(msg));
  assert.match(classifyError("429 resets 7pm"),/7pm/);
});
const fakeCli=fileURLToPath(new URL("./fixtures/model-child.mjs",import.meta.url));
test("真实子进程从 stdin 收到十万字以上的中文；解析启动与结果事件",async()=>{
  const call={system:"指令",input:"雾港𠮷\n".repeat(30000),model:"mock",purpose:"测试调用",timeoutMs:10000};
  const result=await withModelDirectory(call.system,cwd=>runClaude(call,cwd,[fakeCli],process.env,process.execPath));
  assert.equal(result.text,call.input);assert.equal(result.usage.inputTokens,10);assert.deepEqual(result.meta.init.tools,[]);
  assert.ok(result.meta.argv.every(a=>a.length<1000));assert.equal(result.usage.返回字数,120000);
});
test("取消会终止子进程和孙进程，超时也会返回中文原因",async()=>{
  const call={system:"指令",input:"等候",model:"mock",purpose:"测试调用",timeoutMs:10000};
  const mark=path.join(root,"子进程号");
  const c=new AbortController();
  const done=withModelDirectory(call.system,cwd=>runClaude({...call,signal:c.signal},cwd,[fakeCli,"wait",mark],process.env,process.execPath));
  let pid=0;
  for(let i=0;i<100 && !pid;i++){pid=Number(await readFile(mark,"utf8").catch(()=>""));if(!pid)await delay(25);}
  c.abort();await assert.rejects(done,/已取消/);
  assert.ok(pid>0);assert.throws(()=>process.kill(pid,0));
  await assert.rejects(withModelDirectory(call.system,cwd=>runClaude({...call,timeoutMs:100},cwd,[fakeCli,"wait",mark],process.env,process.execPath)),/调用超时/);
});
test("全局任务互斥：不排队，取消后释放",async()=>{
  const first=exclusive("first",s=>new Promise(resolve=>s.addEventListener("abort",resolve)));
  await assert.rejects(exclusive("second",async()=>{}),/已有一个生成任务/);
  cancelJob("first");await first;assert.equal(await exclusive("second",async()=>4),4);
});
test("节拍原样解析，校验章号、带出各场景完整 YAML",()=>{
  const b=parseBeats(beats,5);assert.equal(b.title,"来信");assert.equal(b.hook,"信只有半页。");
  assert.match(b.beats[0],/必须包含: 红色信封/);assert.match(b.beats[1],/scene: 5-2/);
  assert.throws(()=>parseBeats(beats,6));assert.throws(()=>parseBeats("没有代码块",5));
});
test("拆开正文和三个小节；有缺失或顺序错误时完整保留",()=>{
  const p=splitCandidate(candidate);assert.equal(p.body,"她拾起信，掸去封口的灰。");assert.match(p.notes.自检,/第一句/);
  for(const bad of ["只有正文。",candidate.replace("## 自检","## 自查"),candidate.replace("## 反馈问题","## 自检")]){
    const p=splitCandidate(bad);assert.equal(p.body,bad);assert.match(p.warning,/输出格式不完整/);
  }
});
test("采用、编辑确认、候选选择：未选稿和旧正文可从场景历史恢复",async()=>{
  const book="test-book",dir="books/test-book/正文/第01卷/", file=dir+"005-1_拾信.md";
  const draft=parseBeats(beats,5);
  await assert.rejects(adoptBeats(book,draft),/章号应全书连续/);
  await writeText(dir+"_章节.yaml","卷: 1\n章节: [{章: 1}, {章: 2}, {章: 3}, {章: 4}]\n");
  assert.deepEqual(await adoptBeats(book,draft),["5-1","5-2"]);
  const original=await readText(file);
  assert.match(original,/状态: 节拍草案/);assert.match(original,/节拍: \|/);
  await assert.rejects(adoptBeats(book,draft),/已存在/);assert.equal(await readText(file),original);
  await assert.rejects(requireConfirmed(book,"5-1"),/先确认/);
  await saveBeat(book,"5-1",draft.beats[0]+"\n附记: 保留",true);
  await requireConfirmed(book,"5-1");
  const one=await addDraft(book,"5-1",candidate);
  await addDraft(book,"5-1",candidate.replace("封口的灰","信上的雪"));
  assert.equal(await chooseDraft(book,"5-1",one),"");
  const s=await getScene(book,"5-1");assert.equal(s.status,"待审");assert.equal(s.drafts.length,0);assert.match(s.beat,/附记/);
  assert.equal(s.notes.反馈结果,"");assert.equal(s.notes.反馈问题,"是否通过？");
  const history=await Promise.all((await listHistory(file)).map(v=>readHistory(file,v)));
  assert.ok(history.some(t=>t.includes("信上的雪")));assert.ok(history.some(t=>t.includes("状态: 节拍已确认")));
  const incomplete="外面下雪。\n## 自检\n到此为止。";
  const two=await addDraft(book,"5-1",incomplete);
  assert.match(await chooseDraft(book,"5-1",two),/输出格式不完整/);
  assert.equal((await getScene(book,"5-1")).body,incomplete);assert.equal(storyBody(await readText(file)),incomplete);
  assert.ok((await listHistory(dir+"_章节.yaml")).length>0);
});
test("API 只读根目录密钥，缓存第 2～7 块前缀，成功失败日志均不含密钥",async()=>{
  const secret="mock-LOCAL-not-a-real-key", old=process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY="ignore-process-key";
  const blocks=Array.from({length:10},(_,i)=>block(i+1,"资料",[],"样本"+i));
  const wire=payload(blocks);let count=0;
  const api=messagesApi(async(url,opt)=>{
    count++;assert.equal(url,"https://api.anthropic.com/v1/messages");assert.equal(opt.headers["x-api-key"],secret);
    const {system,messages}=JSON.parse(opt.body);assert.equal(system,wire.system);
    const [prefix,tail]=messages[0].content;
    assert.deepEqual(prefix.cache_control,{type:"ephemeral"});assert.equal(tail.cache_control,undefined);
    assert.equal(prefix.text,wire.parts.slice(0,6).map(p=>p.text).join(""));assert.equal(prefix.text+tail.text,wire.input);
    return Response.json({content:[{type:"text",text:"连接正常"}],usage:{input_tokens:24,output_tokens:4}});
  });
  try{
    assert.match((await api.status()).label,/未启用/);
    await writeFile(path.join(root,".env.local"),"ANTHROPIC_API_KEY="+secret);
    const r=await loggedCall({...job,channel:"api",blocks},undefined,api);
    assert.equal(r.usage.outputTokens,4);assert.equal(count,1);
    const log=await readLog(job.book,r.key);
    for(const k of ["time","book","purpose","channel","model","durationMs","blocks","system","input","meta","text","usage","error"])assert.ok(k in log);
    for(const k of ["cwd","argv","init","raw","stderr"])assert.ok(k in log.meta);
    assert.doesNotMatch(JSON.stringify(log),new RegExp(secret));
    const fail=messagesApi(async()=>new Response("key="+secret+"; resets 21:00",{status:429}));
    await assert.rejects(loggedCall({...job,channel:"api",blocks},undefined,fail),/额度用完.*21:00/);
    const recent=(await listLogs(job.book))[0];assert.ok(recent.error);assert.doesNotMatch(JSON.stringify(await readLog(job.book,recent.key)),new RegExp(secret));
    await assert.rejects(readLog("wugang",r.key),/当前作品/);
  }finally{if(old===undefined)delete process.env.ANTHROPIC_API_KEY;else process.env.ANTHROPIC_API_KEY=old;}
});
test("中文设置在首次保存时创建；作品偏好和自定义型号可覆盖",async()=>{
  const s=await readSettings();assert.equal(s.通道,"Claude 订阅");assert.equal(s.生成超时秒,600);
  s.通道="API";s.上下文窗口.custom=32000;await saveSettings(s);
  const choice=resolveModel(await readSettings(),"生成正文",{默认写作模型:"gemini",写作型号:"custom"});
  assert.deepEqual(choice,{channel:"gemini",model:"custom",timeoutMs:600000,window:32000});
  assert.equal(resolveModel(s,"生成正文").channel,"api");
  assert.match(await readText("_shared/模型设置.yaml"),/^#/);
  assert.match((await channels.gemini.status()).label,/未安装/);await assert.rejects(channels.gemini.call({}),/未启用/);
});

