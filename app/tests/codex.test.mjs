import assert from "node:assert/strict";
import {test, before, after} from "node:test";
import {mkdir,mkdtemp,readdir,rm,writeFile} from "node:fs/promises";
import path from "node:path";
import {tmpdir} from "node:os";
import {codexArgs, codexEvents, codexTestModel, runCodex, writingCatalog} from "../src/lib/model/codex.ts";
import {codexEnv} from "../src/lib/model/codex-account.ts";
import {inspectAccountFiles, writingHomePath} from "../src/lib/store/codex-home.ts";
import {classifyError, emptyMeta, usage} from "../src/lib/model/types.ts";
import {defaults,resolveModel,readSettings} from "../src/lib/model/settings.ts";
import {withModelDirectory, dataNames} from "../src/lib/store/managed.ts";
import {channels,loggedCall,runJob} from "../src/lib/model/index.ts";
import {readLog,listLogs} from "../src/lib/model/logs.ts";
import {block} from "../src/lib/context/payload.ts";
import {initialStudio} from "./fixtures/initial-studio.mjs";
import {addDraft,getScene,saveBeat,chooseDraft} from "../src/lib/desk/index.ts";
import {readText,writeText} from "../src/lib/store/index.ts";
const prior=process.env.NOVEL_STUDIO_ROOT;
let root;
before(async()=>{
  root=await mkdtemp(path.join(tmpdir(),"订阅样本-"));
  process.env.NOVEL_STUDIO_ROOT=root;
  await initialStudio(root);
});
after(async()=>{
  if(prior===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=prior;
  await rm(root,{recursive:true});
});
const blocks=[block(1,"指令",[],"文本任务"),block(10,"任务",[],"连接测试")];
const job={channel:"codex",model:codexTestModel,effort:"low",purpose:"测试调用",book:"_shared",timeoutMs:3000,blocks};
const call={...job,system:"测试",input:"云𠮷"};
function meta(){
  return {...emptyMeta(),codex:{threadId:null,model:call.model,effort:"low",toolEvents:0,agents:"absent",completed:false}};
}
test("Codex 用只读空目录、分离的指令文件及 stdin，隔离设置并关闭工具来源",async()=>{
 await withModelDirectory(call.system,async(cwd,prompt)=>{
  assert.deepEqual(await readdir(cwd),[]);
  const argv=codexArgs(cwd,prompt,call.model,"low");
  const option=k=>argv[argv.indexOf(k)+1];
  for(const flag of ["--json","--ephemeral","--ignore-user-config","--ignore-rules","--skip-git-repo-check","--strict-config"])assert.ok(argv.includes(flag));
  assert.equal(option("-C"),cwd);assert.equal(option("-s"),"read-only");assert.equal(option("-m"),call.model);
  assert.equal(argv.at(-1),"-");assert.ok(!argv.includes(call.input));assert.ok(!argv.includes("-p"));
  const cfg=argv.filter((_,i)=>argv[i-1]==="-c");
  for(const value of ["model_instructions_file="+JSON.stringify(prompt),"approval_policy=\"never\"","project_doc_max_bytes=0",
    "mcp_servers={}","web_search=\"disabled\"","model_reasoning_effort=\"low\"","skills.include_instructions=false",
    "skills.bundled.enabled=false","tools.update_plan.enabled=false","tools.experimental_request_user_input.enabled=false"])assert.ok(cfg.includes(value),value);
  assert.ok(cfg.some(v=>v.includes("request_max_retries=0,stream_max_retries=0")));
  const disabled=argv.filter((_,i)=>argv[i-1]==="--disable");
  for(const f of ["shell_tool","apps","plugins","hooks","memories","browser_use","computer_use","view_image","image_generation","code_mode","multi_agent","multi_agent_v2"])assert.ok(disabled.includes(f));
  assert.ok(argv.includes("skip_host_skill_discovery"));const model=JSON.parse(writingCatalog(call.model,"low")).models[0];
  assert.equal(model.shell_type,"disabled");assert.equal(model.apply_patch_tool_type,null);assert.deepEqual(model.experimental_supported_tools,[]);
 });
});
test("Codex JSONL 从完成的消息提取最终文本、线程与用量，不把推理当正文",()=>{
 const m=meta(),parser=codexEvents(m);
 for(const e of [{type:"thread.started",thread_id:"thread-1"},{type:"turn.started"},
 {type:"item.completed",item:{type:"agent_message",text:"中间说明"}},{type:"item.completed",item:{type:"reasoning",text:"不显示"}},
 {type:"item.completed",item:{type:"agent_message",text:"云𠮷"}},{type:"turn.completed",usage:{input_tokens:16,output_tokens:5}}])parser.receive(JSON.stringify(e));
 const r=parser.result(0,call);assert.equal(r.text,"云𠮷");assert.equal(r.usage.返回字数,2);assert.equal(r.usage.inputTokens,16);
 assert.equal(r.meta.codex.threadId,"thread-1");assert.equal(r.meta.codex.toolEvents,0);
 assert.throws(()=>codexEvents(meta()).result(0,call),/未返回完整/);
});
test("Codex 工具事件和未知类型全部拒绝，已收到文字也不能成为候选",()=>{
 for(const kind of ["command_execution","file_change","mcp_tool_call","web_search","collab_tool_call","todo_list","future_tool"]){
  const m=meta(),p=codexEvents(m);
  p.receive('{"type":"item.completed","item":{"type":"agent_message","text":"不应采用"}}');
  assert.throws(()=>p.receive(JSON.stringify({type:"item.started",item:{type:kind}})),/丢弃/);
  assert.equal(m.codex.toolEvents,1);assert.throws(()=>p.result(0,call));
 }
 assert.throws(()=>codexEvents(meta()).receive("not json"),/无法识别/);
});
test("订阅限额保留原始重置时间，登录错误、超时和其他错误分别提示",()=>{
 for(const [msg,pattern] of [["You've hit your usage limit. Try again at 8:12 PM",/额度用完.*8:12 PM/],
  ["401 Unauthorized",/未登录/],["Request timed out",/超时/],["Invalid model for this account",/调用失败.*Invalid model/]]){
  assert.match(classifyError(msg),pattern);
  assert.throws(()=>codexEvents(meta()).receive(JSON.stringify({type:"turn.failed",error:{message:msg}})),pattern);
 }
});
test("本次通道优先于作品和全局，不把 Claude 的作品型号交给 Codex",async()=>{
 const s={...defaults,通道:"Codex 订阅",Codex超时秒:135,Codex推理档位:"high"};
 assert.deepEqual(resolveModel(s,"生成正文"),{channel:"codex",model:"gpt-6.2-astra",window:272000,timeoutMs:135000,effort:"high"});
 const book={默认写作模型:"claude",写作型号:"custom-claude"};
 assert.equal(resolveModel(s,"起草节拍",book).model,"custom-claude");
 assert.equal(resolveModel(s,"生成正文",book,"codex").model,s.Codex型号);
 assert.equal(resolveModel(s,"生成正文",{默认写作模型:"codex",写作型号:"custom-gpt"}).model,"custom-gpt");
 assert.equal(resolveModel(s,"生成正文",{默认写作模型:"gemini"}).channel,"gemini");
 assert.equal(resolveModel(s,"测试调用",{},"codex").effort,"low");
 assert.equal(resolveModel(s,"测试调用",{},"codex").model,codexTestModel);
 await writeText("_shared/模型设置.yaml","通道: API\n正文模型: opus\n");
 const old=await readSettings();assert.equal(old.Codex型号,s.Codex型号);assert.equal(resolveModel(old,"生成正文").channel,"api");
});
test("Codex 日志保留结构化诊断但不存凭据，失败没有解析正文",async t=>{
 const secret="sk-synthetic-credential-12345";
 const fixture=path.join(root,"cli.mjs");
 await writeFile(fixture,"console.log(JSON.stringify({type:'thread.started',thread_id:'fixture'}));console.log(JSON.stringify({type:'turn.failed',error:{message:'401 Bearer "+secret+"'}}));");
 const home=await writingHomePath(await mkdtemp(path.join(tmpdir(),"模拟专用家目录-")));
 t.after(()=>rm(home,{recursive:true}));
 const account={home,validHome:true,files:[],installed:true,loggedIn:true,label:"已登录",version:"样例",notice:""};
 const adapter={call:c=>withModelDirectory(c.system,cwd=>runCodex(c,cwd,[fixture],account,codexEnv(home),process.execPath))};
 await assert.rejects(loggedCall(job,undefined,adapter),/未登录/);
 const [r]=await listLogs(job.book);const log=await readLog(job.book,r.key);
 assert.ok(log.meta.raw.includes("thread.started"));assert.equal(log.meta.codex.threadId,"fixture");
 assert.equal(log.meta.codex.toolEvents,0);assert.equal(log.text,"");assert.ok(!JSON.stringify(log).includes(secret));
 assert.deepEqual(log.meta.argv,[process.execPath,fixture]);assert.ok(log.meta.cwd);
 const env=codexEnv(home);assert.equal(env.CODEX_HOME,home);assert.equal(env.OPENAI_API_KEY,undefined);
});
test("Codex 和 Claude 争用同一个锁，忙时不启动第二个通道",async()=>{
 const orig=channels.claude;let release;
 channels.claude={...orig,call:c=>new Promise(resolve=>{release=()=>resolve({text:"好",usage:usage(c,"好"),meta:emptyMeta()});})};
 try{
  const first=runJob({...job,channel:"claude"});
  assert.equal(typeof release,"function");await assert.rejects(runJob(job),/已有一个生成任务/);
  release();await first;
 }finally{channels.claude=orig;}
});
test("旧候选不伪造来源，两通道的候选保留来源，选定后清理对应的附属资料",async()=>{
 const id="4-2",book="wugang";
 const s=await getScene(book,id);
 await assert.rejects(saveBeat(book,id,s.beat,true,s.source),/只读/);
 const file="books/wugang/正文/第01卷/004-2_义庄.md";
 await writeText(file,(await readText(file)).replace("状态: 已通过","状态: 待审"));
 await saveBeat(book,id,s.beat,true,await readText(file));
 const raw="候选正文\n## 自检\n好\n## 与节拍的偏差\n无\n## 反馈问题\n是否通过";
 const old=await addDraft(book,id,raw);
 const one=await addDraft(book,id,raw,{channel:"claude",model:"opus"});
 const two=await addDraft(book,id,raw+"？",{channel:"codex",model:"gpt-6.2-astra"});
 const drafts=(await getScene(book,id)).drafts;
 assert.equal(drafts.find(d=>d.name===old).origin,null);assert.equal(drafts.find(d=>d.name===one).origin.channel,"claude");
 assert.equal(drafts.find(d=>d.name===two).origin.model,"gpt-6.2-astra");
 await chooseDraft(book,id,two);assert.deepEqual(await dataNames("drafts/"+book+"/"+id),[]);
});
test("全局说明检测只针对 AGENTS 文件；有全局说明时不声称已隔离",async()=>{
 const home=path.join(root,"context-home");await mkdir(home);
 assert.deepEqual(await inspectAccountFiles(home),[]);await writeFile(path.join(home,"AGENTS.override.md"),"全局说明");
 assert.deepEqual(await inspectAccountFiles(home),["AGENTS.override.md"]);
});

