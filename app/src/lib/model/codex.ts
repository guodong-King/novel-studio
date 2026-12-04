import path from "node:path";
import { homedir } from "node:os";
import { existsSync } from "node:fs";
import { stat } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { withModelDirectory } from "../store/managed.ts";
import { connectionBlocks, payload } from "../context/payload.ts";
import { hasCode } from "../store/paths.mjs";
import { streamCli } from "./cli-process.ts";
import { classifyError, emptyMeta, ModelError, usage, type Call, type Channel, type Effort, type Meta } from "./types.ts";

const exec = promisify(execFile);
export const codexWritingModel = "gpt-6.2-astra";
export const codexTestModel = "gpt-6-luna";
export const guidanceNotice = "本机 Codex 会带入全局工作说明（AGENTS.md），无法单独关闭。未发送书稿，请选择 Claude 订阅。";

export function redactCodex(text: string) {
  return text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,"Bearer 〔已隐藏〕")
    .replace(/\bsk-[\w-]{10,}/g,"〔已隐藏〕")
    .replace(/("(?:access_token|refresh_token|id_token|api_key)"\s*:\s*")[^"]+/gi,'$1〔已隐藏〕');
}

export function codexEntry() {
  if (process.platform !== "win32") return "codex";
  const triple = process.arch === "arm64" ? "aarch64-pc-windows-msvc" : "x86_64-pc-windows-msvc";
  const pkg = "node_modules/@openai/codex";
  const vendor = "vendor/" + triple + "/bin/codex.exe";
  for (const dir of (process.env.PATH ?? "").split(path.delimiter).filter(Boolean)) {
    for (const file of ["codex.exe", pkg + "/node_modules/@openai/codex-win32-" + process.arch + "/" + vendor, pkg + "/" + vendor]) {
      const exe = path.join(dir,file);
      if (existsSync(exe)) return exe;
    }
  }
  throw new ModelError("未安装 Codex CLI，未找到可执行程序。");
}
export function codexEnv() {
  const env = {...process.env};
  for (const key of Object.keys(env)) {
    if (/^(CODEX_|OPENAI_|CHATGPT_|CLAUDE|ANTHROPIC|RUST_LOG$|RUST_BACKTRACE$|OTEL_)/i.test(key) && key.toUpperCase() !== "CODEX_HOME") delete env[key];
  }
  return env;
}
export async function hasGlobalGuidance(home = process.env.CODEX_HOME || path.join(homedir(),".codex")) {
  // 只检查两个公开说明文件的元数据，从不打开认证文件或枚举用户目录。
  for (const name of ["AGENTS.override.md","AGENTS.md"]) {
    try { if ((await stat(path.join(home,name))).size > 0) return true; }
    catch (e) { if (!hasCode(e,"ENOENT")) throw new ModelError("无法确认是否有全局工作说明，未发送书稿。"); }
  }
  return false;
}

// 使用 CLI 支持的本次调用专用模型目录。工具能力来自模型目录，并非都有 --disable 开关。
export function writingCatalog(model: string, effort: Effort) {
  return JSON.stringify({models:[{
    slug:model, display_name:model, description:null, priority:1, visibility:"list", supported_in_api:true,
    base_instructions:"仅处理收到的文字。",
    supported_reasoning_levels:[{effort,description:"写作"}], default_reasoning_level:effort,
    shell_type:"disabled", apply_patch_tool_type:null, experimental_supported_tools:[], node_repl_disabled:true,
    support_verbosity:false, truncation_policy:{mode:"tokens",limit:10000}, input_modalities:["text"],
    include_apps_usage_instructions:false, include_plugin_usage_instructions:false, include_skills_usage_instructions:false,
  }]});
}
const off = ["shell_tool","shell_snapshot","apps","plugins","hooks","memories","browser_use","browser_use_external",
  "in_app_browser","computer_use","image_generation","view_image","multi_agent","multi_agent_v2","code_mode",
  "code_mode_host","goals","sleep_tool","tool_suggest","skill_mcp_dependency_install"];
export function codexArgs(cwd: string, prompt: string, model: string, effort: Effort) {
  const tmp = path.dirname(prompt);
  const config = [
    "model_instructions_file=" + JSON.stringify(prompt),
    "model_catalog_json=" + JSON.stringify(path.join(tmp,"models.json")),
    "model_reasoning_effort=" + JSON.stringify(effort),
    'approval_policy="never"', 'web_search="disabled"', "mcp_servers={}", "project_doc_max_bytes=0",
    "skills.bundled.enabled=false", "skills.include_instructions=false", "include_environment_context=false",
    "include_apps_instructions=false", "include_collaboration_mode_instructions=false", "include_permissions_instructions=false",
    "tools.update_plan.enabled=false", "tools.experimental_request_user_input.enabled=false", "suppress_unstable_features_warning=true",
    "sqlite_home=" + JSON.stringify(tmp), "log_dir=" + JSON.stringify(tmp),
    'model_provider="studio"', 'model_providers.studio={name="OpenAI",wire_api="responses",requires_openai_auth=true,request_max_retries=0,stream_max_retries=0}',
  ];
  return ["exec","--strict-config","--ignore-user-config","--ignore-rules","--skip-git-repo-check","--ephemeral","--json",
    "-s","read-only","-C",cwd,"-m",model,...config.flatMap(s=>["-c",s]),
    ...off.flatMap(f=>["--disable",f]),"--enable","skip_host_skill_discovery","-"];
}

export function codexEvents(meta: Meta) {
  let final = "", error = "", tokens: {input_tokens?:number;output_tokens?:number} = {};
  const info = meta.codex!;
  function receive(line:string) {
    let e;
    try { e=JSON.parse(line); } catch { throw new ModelError("Codex 返回了无法识别的事件，已丢弃输出。",meta); }
    if (e.type==="thread.started" || e.type==="turn.started") {
      if (e.type==="thread.started") info.threadId=e.thread_id;
      if (typeof e.model==="string") info.reportedModel=e.model;
      return;
    }
    if (e.type==="turn.completed") {
      info.completed=true;
      tokens=e.usage ?? {};
      info.cachedInputTokens=e.usage?.cached_input_tokens;
      info.reasoningTokens=e.usage?.reasoning_output_tokens;
      return;
    }
    if (e.type==="turn.failed" || e.type==="error") {
      error=classifyError(String(e.error?.message ?? e.message ?? "Codex 未完成调用。"));
      throw new ModelError(error,meta);
    }
    if (["item.started","item.updated","item.completed"].includes(e.type)) {
      if (e.item?.type==="reasoning") return;
      if (e.item?.type==="agent_message") {
        if(e.type==="item.completed" && typeof e.item.text==="string") final=e.item.text;
        return;
      }
      if (e.item?.type==="error") throw new ModelError(classifyError(String(e.item.message)),meta);
    }
    // 白名单之外的项目也不能被当成正文。包括未知新工具及独立的工具事件。
    info.toolEvents++;
    throw new ModelError("Codex 出现了工具或未知操作事件，已停止调用并丢弃输出。",meta);
  }
  function result(code:number|null,call:Call) {
    if (code!==0 || error || !info.threadId || !info.completed || !final || info.toolEvents)
      throw new ModelError(error || classifyError(meta.stderr || "Codex 未返回完整正文。"),meta);
    return {text:final,usage:usage(call,final,tokens.input_tokens,tokens.output_tokens),meta};
  }
  return {receive,result};
}
async function status() {
  let exe:string, version:string;
  const opts={windowsHide:true,timeout:10000,env:codexEnv()};
  try { exe=codexEntry(); version=(await exec(exe,["--version"],opts)).stdout.trim(); }
  catch { return {installed:false,loggedIn:false,label:"未安装或无法启动"}; }
  try {
    const result=await exec(exe,["login","status"],opts);
    const loggedIn=/Logged in using ChatGPT/i.test(result.stdout+"\n"+result.stderr);
    return {installed:true,version,loggedIn,label:loggedIn?"已登录（ChatGPT 订阅）":"未使用 ChatGPT 订阅登录"};
  } catch { return {installed:true,version,loggedIn:false,label:"未登录或无法确认登录状态"}; }
}
export async function runCodex(call:Call,cwd:string,argv:string[],agents:"absent"|"present"|"unknown",exe=codexEntry()) {
  const meta=emptyMeta();
  meta.argv=[exe,...argv];meta.cwd=cwd;
  meta.codex={threadId:null,model:call.model,effort:call.effort ?? "medium",toolEvents:0,agents,completed:false};
  const events=codexEvents(meta);
  try {
    const code=await streamCli(call,meta,codexEnv(),line=>events.receive(redactCodex(line)));
    return events.result(code,call);
  } catch(e) {
    throw new ModelError(redactCodex(e instanceof Error ? e.message : "Codex 调用失败。"),meta);
  } finally {
    meta.raw=redactCodex(meta.raw);
    meta.stderr=redactCodex(meta.stderr);
  }
}
export const codex: Channel = {
  status,
  async call(call) {
    const present=await hasGlobalGuidance();
    if (present) {
      const test = payload(connectionBlocks());
      if (call.purpose!=="测试调用" || call.system!==test.system || call.input!==test.input) throw new ModelError(guidanceNotice);
    }
    const login=await status();
    if (!login.loggedIn) throw new ModelError(login.label+"，请先在 Codex 登录 ChatGPT。");
    const effort=call.effort ?? "medium";
    return withModelDirectory(call.system,(cwd,prompt)=>runCodex(call,cwd,codexArgs(cwd,prompt,call.model,effort),present?"present":"absent"),
      writingCatalog(call.model,effort));
  },
};

