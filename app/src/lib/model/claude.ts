import path from "node:path";
import { existsSync } from "node:fs";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { withModelDirectory } from "../store/managed.ts";
import { classifyError, emptyMeta, ModelError, usage, type Call, type Channel, type Meta } from "./types.ts";

const exec = promisify(execFile);
export function claudeEntry(): string {
  if (process.platform !== "win32") return "claude";
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    for (const relative of ["claude.exe", "node_modules/@anthropic-ai/claude-code/bin/claude.exe"]) {
      const file = path.join(dir, relative);
      if (existsSync(file)) return file;
    }
  }
  throw new ModelError("未安装 Claude Code，找不到可执行程序。");
}
export function claudeArgs(prompt: string, model: string) {
  return ["-p", "--system-prompt-file", prompt, "--tools", "", "--strict-mcp-config", "--safe-mode",
    "--setting-sources", "", "--disable-slash-commands", "--settings", '{"disableAllHooks":true}',
    "--no-session-persistence", "--output-format", "stream-json", "--verbose", "--model", model];
}
export function subscriptionEnv() {
  // 不继承宿主会话、外部供应商、模型重定向和 API 凭据。OAuth 仍由 CLI 自己管理。
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(?:CLAUDE|ANTHROPIC)/i.test(k) && k !== "CLAUDE_CONFIG_DIR") delete env[k];
  return { ...env, CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_CODE_DISABLE_ATTACHMENTS: "1" };
}
function killTree(child: ChildProcess) {
  if (!child.pid) return;
  if (process.platform === "win32") {
    execFile("taskkill.exe", ["/pid", String(child.pid), "/t", "/f"], { windowsHide: true }, err => {
      if (err && child.exitCode === null) child.kill();
    });
  } else {
    try { process.kill(-child.pid, "SIGKILL"); } catch { child.kill("SIGKILL"); }
  }
}

export async function runClaude(call: Call, cwd: string, argv: string[], env: NodeJS.ProcessEnv, exe = claudeEntry()) {
  const meta = emptyMeta();
  meta.cwd = cwd;
  meta.argv = [exe, ...argv];
  const fail = (msg: string) => new ModelError(msg, meta);
  if (call.signal?.aborted) throw fail("调用已取消。");
  const child = spawn(exe, argv, { cwd, env, shell: false, windowsHide: true, detached: process.platform !== "win32", stdio: "pipe" });
  let stopped = "", buffer = "", result: { result?: string; is_error?: boolean; usage?: {input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number} } | null = null;
  function stop(reason: string) { if (!stopped) { stopped = reason; killTree(child); } }
  function event(line: string) {
    let e;
    try { e = JSON.parse(line); } catch { return; }
    if (e.type === "system" && e.subtype === "init") {
      meta.init = { tools: e.tools, mcp_servers: e.mcp_servers, model: e.model, plugins: e.plugins, skills: e.skills };
      if (e.tools?.length !== 0 || e.mcp_servers?.length !== 0 || e.plugins?.some((p: {path:string}) => p.path !== "builtin"))
        stop("工具、用户插件或外部连接未完全关闭，已停止调用。");
    }
    if (e.type === "system" && e.subtype === "api_retry") stop(classifyError(e.error + " " + (e.error_status ?? "") + "；已停止，不会重试。"));
    if (e.type === "result") result = e;
  }
  const timer = setTimeout(() => stop("调用超时，已停止。"), call.timeoutMs);
  const abort = () => stop("调用已取消。");
  call.signal?.addEventListener("abort", abort, { once: true });
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.on("error", err => reject(fail(classifyError(err.message))));
      child.stdout.setEncoding("utf8").on("data", (s: string) => {
        meta.raw += s;
        const lines = (buffer + s).split("\n");
        buffer = lines.pop()!;
        lines.forEach(event);
      });
      child.stderr.setEncoding("utf8").on("data", (s: string) => { meta.stderr += s; });
      child.stdin.on("error", err => { if ((err as NodeJS.ErrnoException).code !== "EPIPE") stop(classifyError(err.message)); });
      child.on("close", resolve);
      child.stdin.end(call.input, "utf8");
    });
    if (buffer) event(buffer);
    if (stopped) throw fail(stopped);
    const last = result as { result?: string; is_error?: boolean; usage?: Record<string,number> } | null;
    if (code !== 0 || !last?.result || last.is_error || !meta.init)
      throw fail(classifyError(last?.result || meta.stderr || meta.raw.slice(-800)));
    const u = last.usage;
    return { text: last.result, meta, usage: usage(call, last.result, u && (u.input_tokens || 0) +
      (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), u?.output_tokens) };
  } finally { clearTimeout(timer); call.signal?.removeEventListener("abort", abort); }
}
export const claude: Channel = {
  async status() {
    const opts = { env: subscriptionEnv(), timeout: 10000, windowsHide: true };
    let version: string, exe: string;
    try { exe = claudeEntry(); version = (await exec(exe, ["--version"], opts)).stdout.trim(); }
    catch { return { installed: false, label: "未安装或无法启动" }; }
    try {
      const auth = JSON.parse((await exec(exe, ["--safe-mode", "--setting-sources", "", "auth", "status"], opts)).stdout);
      const loggedIn = auth.loggedIn === true && ["claude.ai","oauth_token"].includes(auth.authMethod);
      return { installed: true, version, loggedIn, label: loggedIn ? "已登录" + (auth.subscriptionType ? " · " + auth.subscriptionType + " 订阅" : "") : "未登录订阅账号" };
    } catch { return { installed: true, version, loggedIn: false, label: "未登录或无法确认订阅状态" }; }
  },
  call: call => withModelDirectory(call.system, (cwd, prompt) => runClaude(call, cwd, claudeArgs(prompt, call.model), subscriptionEnv())),
};

