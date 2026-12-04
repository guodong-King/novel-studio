import { execFile, spawn, type ChildProcess } from "node:child_process";
import { classifyError, ModelError, type Call, type Meta } from "./types.ts";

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

// 两个订阅通道共用相同的生命周期。见到禁止的事件立即停进程，但仍等 close 后才释放全局锁。
export async function streamCli(call: Call, meta: Meta, env: NodeJS.ProcessEnv, onLine: (line: string) => void) {
  const fail = (s: string) => new ModelError(s, meta);
  if (call.signal?.aborted) throw fail("调用已取消。");
  const [exe, ...args] = meta.argv;
  const child = spawn(exe, args, { cwd: meta.cwd!, env, shell:false, windowsHide:true, detached:process.platform !== "win32", stdio:"pipe" });
  let stopped = "", pending = "";
  function stop(reason: string) {
    if (stopped) return;
    stopped = reason;
    killTree(child);
  }
  function line(s: string) {
    if (!s.trim() || stopped) return;
    try { onLine(s); } catch (e) { stop(e instanceof Error ? e.message : "模型返回了无法识别的事件。"); }
  }
  const abort = () => stop("调用已取消。");
  const timer = setTimeout(() => stop("调用超时，已停止。"), call.timeoutMs);
  call.signal?.addEventListener("abort", abort, {once:true});
  try {
    const code = await new Promise<number|null>((resolve,reject) => {
      child.once("error", err => reject(fail(classifyError(err.message))));
      child.stdout.setEncoding("utf8").on("data",(chunk:string) => {
        meta.raw += chunk;
        const lines = (pending + chunk).split("\n");
        pending = lines.pop()!;
        lines.forEach(line);
      });
      child.stderr.setEncoding("utf8").on("data",(s:string) => { meta.stderr += s; });
      child.stdin.on("error", e => { if ((e as NodeJS.ErrnoException).code !== "EPIPE") stop(classifyError(e.message)); });
      child.once("close", resolve);
      child.stdin.end(call.input,"utf8");
    });
    line(pending);
    if (stopped) throw fail(stopped);
    return code;
  } finally { clearTimeout(timer); call.signal?.removeEventListener("abort",abort); }
}

