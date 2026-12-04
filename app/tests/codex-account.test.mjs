import assert from "node:assert/strict";
import {test,before,after} from "node:test";
import path from "node:path";
import {tmpdir} from "node:os";
import {mkdir,mkdtemp,writeFile,readdir,rm,lstat,realpath,symlink} from "node:fs/promises";
import {codexEnv, writingAccount, parseLoginStatus, sendBlocker, loginWindowCommand, accountAction} from "../src/lib/model/codex-account.ts";
import {ensureWritingHome,defaultWritingHome,inspectAccountFiles,writingHomePath} from "../src/lib/store/codex-home.ts";
import {withModelDirectory} from "../src/lib/store/managed.ts";
import {readSettings,saveSettings,resolveModel} from "../src/lib/model/settings.ts";
import {runCodex} from "../src/lib/model/codex.ts";
import {loggedCall} from "../src/lib/model/index.ts";
import {readLog} from "../src/lib/model/logs.ts";
import {block} from "../src/lib/context/payload.ts";

let root,project,profile,home;
const beforeEnv = Object.fromEntries(["NOVEL_STUDIO_ROOT","USERPROFILE","CODEX_HOME"].map(k=>[k,process.env[k]]));
before(async()=>{
  root=await mkdtemp(path.join(tmpdir(),"专用登录-"));
  project=path.join(root,"项目");profile=path.join(root,"用户");home=path.join(root,"写作专用");
  await mkdir(project);await mkdir(path.join(profile,".codex"),{recursive:true});
  // 个人目录里确实有说明，但它和登录凭据都不应参与专用账户状态判断。
  await writeFile(path.join(profile,".codex","AGENTS.md"),"个人派工规则");
  process.env.NOVEL_STUDIO_ROOT=project;process.env.USERPROFILE=profile;process.env.CODEX_HOME=path.join(profile,".codex");
});
after(async()=>{
  for(const [k,v] of Object.entries(beforeEnv)){if(v===undefined)delete process.env[k];else process.env[k]=v;}
  await rm(root,{recursive:true});
});
const normalized=p=>realpath(p);
const stub = async (_exe,args) => args.includes("--version")
  ? {code:0,stdout:"codex-cli 0.174.0\n",stderr:""}
  : {code:0,stdout:"",stderr:"Logged in using ChatGPT\n"};
const account=()=>writingAccount(home,stub,()=>"fake-codex");
const call={system:"只核对说明来源。",input:"除这条消息外是否收到工作说明？",purpose:"隔离自检",
  model:"gpt-6-luna",effort:"low",timeoutMs:3000};
test("专用目录默认在用户主目录，可创建空目录，拒绝项目、个人目录及联接回项目的路径",async()=>{
  assert.equal(defaultWritingHome(),path.join(profile,".codex-novel-studio"));
  const created=await ensureWritingHome("%USERPROFILE%/.codex-novel-studio");
  assert.deepEqual(await readdir(created),[]);
  for(const bad of [project,path.join(project,"新文件夹"),path.join(project,"目录","..","仍在项目内")]){
    await assert.rejects(ensureWritingHome(bad),/项目文件夹之外/);
  }
  await assert.rejects(writingHomePath("相对目录"),/绝对路径/);
  await assert.rejects(ensureWritingHome(path.join(profile,".codex","下层")),/个人/);
  const junction=path.join(root,"联接");
  await symlink(project,junction,process.platform==="win32"?"junction":"dir");
  await assert.rejects(ensureWritingHome(path.join(junction,"新目录")),/项目文件夹之外/);
  assert.deepEqual(await readdir(project),[]);
  assert.ok(await ensureWritingHome(project+"-同名开头"));
});
test("读取旧设置有默认目录，非法路径不能保存，手工写入非法设置也不能启动 CLI",async()=>{
  const s=await readSettings();
  await assert.rejects(saveSettings({...s,Codex专用目录:project}),/项目文件夹之外/);
  await saveSettings({...s,Codex专用目录:home});
  assert.equal((await readSettings()).Codex专用目录,await writingHomePath(home));
  const invalid=await writingAccount(project,()=>assert.fail("非法路径不启动 CLI"));
  assert.equal(invalid.validHome,false);assert.match(invalid.notice,/项目文件夹之外/);
  assert.deepEqual(resolveModel(s,"隔离自检",{},"codex"),{channel:"codex",model:"gpt-6-luna",window:272000,timeoutMs:60000,effort:"low"});
});
test("登录状态只返回方式，不返回账号、密钥或原始错误",()=>{
  assert.deepEqual(parseLoginStatus(0,"登录诊断\nLogged in using ChatGPT\r\n"),{loggedIn:true,label:"已登录（ChatGPT 订阅）"});
  assert.deepEqual(parseLoginStatus(1,"Not logged in\n"),{loggedIn:false,label:"未登录"});
  const other=parseLoginStatus(0,"API key configured - SAMPLE_PRIVATE_FRAGMENT");
  assert.equal(other.loggedIn,false);assert.ok(!JSON.stringify(other).includes("SAMPLE_"));
  assert.equal(parseLoginStatus(1,"Error checking login status: private@example.test").label,"无法确认登录状态");
  assert.equal(parseLoginStatus(null,"Logged in using ChatGPT").loggedIn,false);
});
test("不继承个人 CODEX_HOME；版本、状态查询都在专用目录，不误读个人 AGENTS 或探测凭据",async()=>{
  const calls=[];
  const state=await writingAccount(home,async(exe,args,cwd,env)=>{
    calls.push(args);assert.equal(cwd,await normalized(home));assert.equal(env.CODEX_HOME,cwd);
    assert.notEqual(env.CODEX_HOME,process.env.CODEX_HOME);
    return stub(exe,args);
  },()=>"fake-codex");
  assert.ok(state.loggedIn);assert.equal(state.notice,"");assert.equal(calls.length,2);
  assert.deepEqual(calls[1].slice(-2),["login","status"]);
  const reads=[];
  assert.deepEqual(await inspectAccountFiles(state.home,async f=>{
    assert.equal(path.dirname(f),state.home);
    reads.push(path.basename(f));return lstat(f);
  }),[]);
  assert.deepEqual(reads,["AGENTS.override.md","AGENTS.md","config.toml","dispatch.config.toml",".env"]);
  const env=codexEnv(state.home,{Codex_Home:"bad",OPENAI_API_KEY:"unused",PATH:path.join(profile,".codex","bin")});
  assert.equal(env.CODEX_HOME,state.home);assert.equal(env.Codex_Home,undefined);assert.equal(env.OPENAI_API_KEY,undefined);
  assert.ok(!env.PATH.includes(".codex"));
});
test("放行仅取决于专用登录、说明文件缺席以及实际家目录一致；空说明文件也拦截",async()=>{
  const state=await account(),env=codexEnv(state.home);
  assert.equal(sendBlocker(state,env),"");
  assert.match(sendBlocker({...state,loggedIn:false,label:"未登录"},env),/请先点‘登录写作专用 Codex’/);
  assert.match(sendBlocker(state,{...env,CODEX_HOME:process.env.CODEX_HOME}),/不一致/);
  assert.match(sendBlocker({...state,installed:false},env),/未安装/);
  assert.match(sendBlocker({...state,files:null,notice:"无法检查说明文件"},env),/无法检查/);
  for(const n of ["AGENTS.override.md","AGENTS.md"]){
    const f=path.join(state.home,n);await writeFile(f,"");
    assert.match((await account()).notice,new RegExp(n));
    // 刷新页面后才出现的说明文件，启动边界仍会发现。
    await assert.rejects(runCodex(call,root,["不应启动"],state,env,process.execPath),new RegExp(n));
    await rm(f);
  }
  assert.equal(sendBlocker({...state,files:["config.toml","dispatch.config.toml",".env"]},env),"");
});
test("假子进程实际收到专用 CODEX_HOME，隔离探针返回正文及工具事件数并写入日志",async()=>{
  const state=await account(),fixture=path.join(root,"probe.mjs");
  await writeFile(fixture,[
    "let input='';process.stdin.setEncoding('utf8');for await(const chunk of process.stdin)input+=chunk;",
    "if(!input.includes('工作说明'))process.exit(3);",
    "console.log(JSON.stringify({type:'thread.started',thread_id:'样例'}));",
    "console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:process.env.CODEX_HOME}}));",
    "console.log(JSON.stringify({type:'turn.completed',usage:{input_tokens:10,output_tokens:4}}));",
  ].join("\n"));
  const adapter={call:c=>withModelDirectory(c.system,cwd=>runCodex(c,cwd,[fixture],state,codexEnv(state.home),process.execPath))};
  const r=await loggedCall({...call,channel:"codex",book:"_shared",blocks:[block(1,"自检指令",[],call.system),block(10,"自检问题",[],call.input)]},undefined,adapter);
  assert.equal(r.text,state.home);assert.equal(r.toolEvents,0);
  const log=await readLog("_shared",r.key);
  assert.equal(log.purpose,"隔离自检");assert.equal(log.meta.codex.writingHome,state.home);assert.equal(log.meta.codex.agents,"absent");
});
test("登录命令新开可见控制台、中文提示、路径不拼入脚本；目录变更不执行登录或退出",async()=>{
  const state=await account(),fake=path.join(root,"引号'、空格 & 符号.exe");
  const cmd=loginWindowCommand(fake,state.home);
  assert.equal(cmd.options.env.CODEX_HOME,state.home);assert.equal(cmd.options.env.NOVEL_STUDIO_LOGIN_EXE,fake);
  assert.equal(cmd.options.windowsHide,true);assert.match(cmd.args.at(-1),/Start-Process.*-WindowStyle Normal/);
  const encoded=cmd.args.at(-1).match(/'-EncodedCommand','([^']+)'/)[1];
  const script=Buffer.from(encoded,"base64").toString("utf16le");
  assert.match(script,/请在弹出的浏览器中登录 ChatGPT，完成后关闭此窗口/);
  assert.match(script,/& \$env:NOVEL_STUDIO_LOGIN_EXE .*login$/);assert.ok(!script.includes(fake));
  await assert.rejects(accountAction(home,project,"logout"),/目录已变化/);
  await assert.rejects(accountAction(home,project,"login"),/目录已变化/);
});

