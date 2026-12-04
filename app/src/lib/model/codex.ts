import { bundledCodexEfforts, effortNames } from "./channel-info.ts";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { withModelDirectory } from "../store/managed.ts";
import { inspectAccountFiles, writingHomePath } from "../store/codex-home.ts";
import { readSettings } from "./settings.ts";
import { codexEntry, codexEnv, sendBlocker, writingAccount, type WritingAccount } from "./codex-account.ts";
import { streamCli } from "./cli-process.ts";
import { classifyError, emptyMeta, ModelError, usage, type Call, type Channel, type Effort, type Meta } from "./types.ts";

export { codexTestModel } from "./channel-info.ts";

export function redactCodex(text: string) {
  return text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,"Bearer 〔已隐藏〕")
    .replace(/\bsk-[\w-]{10,}/g,"〔已隐藏〕")
    .replace(/("(?:access_token|refresh_token|id_token|api_key)"\s*:\s*")[^"]+/gi,'$1〔已隐藏〕');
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
export async function verifiedCodexEfforts(model:string,home:string):Promise<Effort[]> {
  const bundled=bundledCodexEfforts(model);
  if(bundled)return bundled;
  // 自定义型号不凭空声明能力。只查写作专用目录的公开型号清单，不查看登录文件。
  try {
    const catalog=JSON.parse(await readFile(path.join(home,"models_cache.json"),"utf8"));
    const entry=catalog.models.find((m:{slug:string})=>m.slug===model);
    const levels=entry?.supported_reasoning_levels?.map((l:{effort:string})=>l.effort).filter((v:string)=>Object.hasOwn(effortNames,v));
    if(levels?.length)return levels;
  } catch { /* 没有可验证的型号声明，不启动写作调用。 */ }
  throw new ModelError("Codex 型号目录未列出该型号的思考深度，请选择已确认的型号。");
}
export function codexArgs(cwd: string, prompt: string, model: string, effort: Effort, levels=bundledCodexEfforts(model)??[]) {
  if(!levels.includes(effort))throw new ModelError("Codex 型号不支持所选思考深度。");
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
export async function runCodex(call:Call,cwd:string,argv:string[],account:WritingAccount,env=codexEnv(account.home),exe=codexEntry()) {
  // 在真正传入 stdin 前核对实际路径、子进程环境和当下的说明文件。
  try {
    if (await writingHomePath(account.home) !== account.home) throw new Error("写作专用目录的位置已变化，请刷新状态。");
    const files=await inspectAccountFiles(account.home);
    const notice=sendBlocker({...account,files},env);
    if (notice) throw new Error(notice);
  } catch (err) {
    throw new ModelError(err instanceof Error ? err.message : "无法确认写作专用目录，未发送资料。");
  }
  const meta=emptyMeta();
  meta.cwd=cwd;
  meta.codex={threadId:null,model:call.model,effort:call.effort ?? "medium",toolEvents:0,
    agents:"absent",completed:false,writingHome:account.home};
  meta.argv=[exe,...argv];
  const events=codexEvents(meta);
  try {
    const code=await streamCli(call,meta,env,line=>events.receive(redactCodex(line)));
    return events.result(code,call);
  } catch(e) {
    throw new ModelError(redactCodex(e instanceof Error ? e.message : "Codex 调用失败。"),meta);
  } finally {
    meta.raw=redactCodex(meta.raw);
    meta.stderr=redactCodex(meta.stderr);
  }
}
export const codex: Channel = {
  async status() { return writingAccount((await readSettings()).Codex专用目录); },
  async call(call) {
    const account=await writingAccount((await readSettings()).Codex专用目录);
    const env=codexEnv(account.home);
    if (account.notice) throw new ModelError(account.notice);
    const effort=call.effort ?? "medium";
    const levels=await verifiedCodexEfforts(call.model,account.home);
    return withModelDirectory(call.system,(cwd,prompt)=>runCodex(call,cwd,codexArgs(cwd,prompt,call.model,effort,levels),account,env),
      writingCatalog(call.model,effort));
  },
};

