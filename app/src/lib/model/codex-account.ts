import path from "node:path";
import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { ensureWritingHome, inspectAccountFiles, instructionNames, type AccountFile } from "../store/codex-home.ts";
import { StoreError } from "../store/paths.mjs";

const exec = promisify(execFile);
// 登录类子命令没有 exec 的 --ignore-user-config；不要向上寻找其他项目的 .codex 配置。
const accountArgs = ["-c","project_root_markers=[]"];
export const loginInvitation = "请先点‘登录写作专用 Codex’。";
const outsidePersonalCodex = (dir: string) => !dir.split(/[\\/]/).some(p => p.toLowerCase() === ".codex");

export function codexEntry() {
  if (process.platform !== "win32") return "codex";
  const triple = process.arch === "arm64" ? "aarch64-pc-windows-msvc" : "x86_64-pc-windows-msvc";
  const pkg = "node_modules/@openai/codex";
  const vendor = "vendor/" + triple + "/bin/codex.exe";
  for (const dir of (process.env.PATH ?? "").split(path.delimiter).filter(d => path.isAbsolute(d) && outsidePersonalCodex(d))) {
    for (const file of ["codex.exe", pkg + "/node_modules/@openai/codex-win32-" + process.arch + "/" + vendor, pkg + "/" + vendor]) {
      const exe = path.join(dir,file);
      if (existsSync(exe)) return exe;
    }
  }
  throw new StoreError("未安装 Codex CLI，未找到可执行程序。");
}

export function codexEnv(home: string, source = process.env): NodeJS.ProcessEnv {
  const env = {...source};
  for (const key of Object.keys(env)) {
    if (/^(CODEX_|OPENAI_|CHATGPT_|CLAUDE|ANTHROPIC|RUST_LOG$|RUST_BACKTRACE$|OTEL_)/i.test(key)) delete env[key];
    if (key.toUpperCase() === "PATH") env[key] = env[key]?.split(path.delimiter).filter(outsidePersonalCodex).join(path.delimiter);
  }
  env.CODEX_HOME = home;
  return env;
}

export interface WritingAccount {
  home: string; validHome: boolean; files: AccountFile[] | null; installed: boolean;
  version: string; loggedIn: boolean; label: string; notice: string;
}
export function parseLoginStatus(code: number | null, output: string) {
  // CLI 正常写到 stderr；API 方式可能带有密钥片段，绝不向页面转发原文。
  if (code === 0 && /^Logged in using ChatGPT\s*$/mi.test(output)) return {loggedIn:true,label:"已登录（ChatGPT 订阅）"};
  if (code === 1 && /^Not logged in\s*$/mi.test(output)) return {loggedIn:false,label:"未登录"};
  if (code === 0 && /API key configured|Logged in using/i.test(output)) return {loggedIn:false,label:"未使用 ChatGPT 订阅登录"};
  return {loggedIn:false,label:"无法确认登录状态"};
}

type Query = (exe: string, argv: string[], home: string, env: NodeJS.ProcessEnv) =>
  Promise<{code:number|null; stdout:string; stderr:string}>;
const query: Query = async (exe,argv,home,env) => {
  try {
    const output = await exec(exe,argv,{env,cwd:home,windowsHide:true,timeout:10000,encoding:"utf8"});
    return {code:0,...output};
  } catch (e) {
    const error = e as {code?:number|string;stdout?:string;stderr?:string};
    return {code:typeof error.code==="number" ? error.code : null,stdout:error.stdout??"",stderr:error.stderr??""};
  }
};

export function sendBlocker(account: WritingAccount, env: NodeJS.ProcessEnv) {
  if (!account.validHome || account.files===null) return account.notice || "无法确认写作专用目录，未发送资料。";
  const problems: string[] = [];
  if (env.CODEX_HOME !== account.home) problems.push("本次运行的家目录与写作专用目录不一致，未发送资料。");
  if (!account.installed) problems.push("Codex CLI 未安装或无法启动。");
  else if (!account.loggedIn) problems.push(account.label+"。"+loginInvitation);
  const rules = instructionNames.filter(n => account.files!.includes(n));
  if (rules.length) problems.push("写作专用目录中存在 "+rules.join("、")+"。请选择不含这些工作说明的专用目录。");
  return problems.join("");
}

export async function writingAccount(setting: string, run = query, entry = codexEntry): Promise<WritingAccount> {
  const account: WritingAccount = {home:setting,validHome:false,files:null,installed:false,version:"",loggedIn:false,label:"未检查",notice:""};
  try {
    account.home = await ensureWritingHome(setting);
    account.validHome = true;
    account.files = await inspectAccountFiles(account.home);
    const env = codexEnv(account.home);
    // 只读查询不需要命令辅助程序。0.174.0 在系统临时目录范围内不生成 arg0 脚本，
    // 因此查询空目录的状态不会往里面遗留 .bat 或锁文件。仅对此短命子进程生效。
    const queryEnv = {...env,TMP:account.home,TEMP:account.home,TMPDIR:account.home};
    const exe = entry();
    const version = await run(exe,["--version"],account.home,queryEnv);
    account.installed = version.code===0;
    account.version = version.stdout.match(/^codex-cli [\w.+-]+$/m)?.[0] ?? "";
    if (account.installed) {
      const auth = await run(exe,[...accountArgs,"login","status"],account.home,queryEnv);
      Object.assign(account,parseLoginStatus(auth.code,auth.stdout+"\n"+auth.stderr));
    }
    account.notice = sendBlocker(account,env);
  } catch (e) {
    account.notice = e instanceof StoreError ? e.message : "无法检查写作专用目录。";
  }
  return account;
}

const consoleMessage = "请在弹出的浏览器中登录 ChatGPT，完成后关闭此窗口";
export function loginWindowCommand(exe: string, home: string) {
  // 命令正文是常量。可执行文件和工作目录经环境传递，不把用户的路径拼入脚本。
  const interactive = "Write-Host '" + consoleMessage + "'; & $env:NOVEL_STUDIO_LOGIN_EXE -c 'project_root_markers=[]' login";
  const encoded = Buffer.from(interactive,"utf16le").toString("base64");
  const launcher = "Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -WindowStyle Normal -WorkingDirectory $env:CODEX_HOME -ArgumentList '-NoLogo','-NoProfile','-NoExit','-EncodedCommand','"+encoded+"' -ErrorAction Stop";
  return {
    exe:path.join(process.env.SystemRoot ?? "C:\\Windows","System32/WindowsPowerShell/v1.0/powershell.exe"),
    args:["-NoLogo","-NoProfile","-NonInteractive","-Command",launcher],
    options:{cwd:home,env:{...codexEnv(home),NOVEL_STUDIO_LOGIN_EXE:exe},windowsHide:true,timeout:10000},
  };
}
export async function accountAction(setting: string, expectedHome: string, action: "login"|"logout") {
  const home = await ensureWritingHome(setting);
  if (home !== expectedHome) throw new StoreError("写作专用目录已变化，请刷新状态后重新操作。");
  await inspectAccountFiles(home);
  const exe = codexEntry();
  if (action==="login") {
    if (process.platform!=="win32") throw new StoreError("登录窗口需要在 Windows 上打开。");
    const cmd = loginWindowCommand(exe,home);
    try { await exec(cmd.exe,cmd.args,cmd.options); }
    catch { throw new StoreError("未能打开写作专用登录窗口。"); }
  } else {
    try { await exec(exe,[...accountArgs,"logout"],{cwd:home,env:codexEnv(home),windowsHide:true,timeout:30000}); }
    catch { throw new StoreError("未能退出写作专用登录，请刷新状态后重试。"); }
  }
}

