import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { readdir, readFile, stat } from "node:fs/promises";
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { getPaths, hasCode, StoreError } from "../src/lib/store/paths.mjs";
import { backupStudio, initializeStore } from "../src/lib/store/snapshots.mjs";

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const host = "127.0.0.1";
const port = 3210;
const url = "http://localhost:3210";
const probePath = "/api/studio-status";
const appName = "novel-studio";

async function fileInfo(file) {
  try {
    return await stat(file);
  } catch (error) {
    if (hasCode(error, "ENOENT")) return null;
    throw error;
  }
}

async function newerThan(file, time) {
  const info = await fileInfo(file);
  if (!info) return false;
  if (info.mtimeMs > time) return true;
  if (info.isDirectory()) {
    for (const name of await readdir(file)) {
      if (await newerThan(path.join(file, name), time)) return true;
    }
  }
  return false;
}

async function needsBuild() {
  const build = await fileInfo(path.join(appDir, ".next", "BUILD_ID"));
  if (!build || !await fileInfo(path.join(appDir, ".next", "required-server-files.json"))) return true;
  const inputs = /^(src|scripts|public|package(?:-lock)?\.json|tsconfig\.json|next\.config\.\w+|postcss\.config\.\w+|\.env(?:\..+)?)$/;
  for (const name of await readdir(appDir)) {
    if (inputs.test(name) && await newerThan(path.join(appDir, name), build.mtimeMs)) return true;
  }
  return false;
}

function npm(args, failure) {
  const windows = process.platform === "win32";
  return new Promise((resolve, reject) => {
    const child = spawn(windows ? "cmd.exe" : "npm", windows ? ["/d", "/c", "npm", ...args] : args, {
      cwd: appDir, stdio: "ignore", windowsHide: true,
    });
    child.once("error", () => reject(new StoreError(failure)));
    child.once("exit", code => code === 0 ? resolve() : reject(new StoreError(failure)));
  });
}

async function openBrowser() {
  if (process.env.NO_BROWSER === "1") return;
  const [command, ...args] = process.platform === "win32" ? ["cmd.exe", "/d", "/c", "start", "", url]
    : process.platform === "darwin" ? ["open", url] : ["xdg-open", url];
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(command, args, { stdio: "ignore", windowsHide: true });
      child.once("error", reject);
      child.once("exit", code => code === 0 ? resolve() : reject());
    });
  } catch {
    console.log(`未能自动打开浏览器，请在浏览器中输入 ${url}。`);
  }
}

async function getStatus() {
  try {
    const response = await fetch(`http://${host}:${port}${probePath}`, {
      signal: AbortSignal.timeout(2000), redirect: "error",
    });
    const status = await response.json();
    if (status.application === appName && typeof status.ready === "boolean") return status;
  } catch { /* 无响应或不是本程序。 */ }
  return null;
}

async function useRunningStudio() {
  let status = await getStatus();
  if (!status) throw new StoreError("3210 端口已被其他程序使用。请先关闭占用它的程序，再双击启动。");
  if (!status.ready) console.log("另一个窗口正在准备书架，请稍候……");
  while (status && !status.ready) {
    await delay(700);
    status = await getStatus();
  }
  if (!status) throw new StoreError("原来的启动窗口已停止，请查看那个窗口的提示后重试。");
  console.log(`小说工作室已在运行，直接使用原来的书架：${url}。`);
  await openBrowser();
}

async function launch() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 20 || (major === 20 && minor < 9)) {
    throw new StoreError("Node.js 版本太旧，请到 https://nodejs.org 安装长期支持版（LTS）。");
  }
  // 固定传给生产页面的根目录，不依赖打包后的模块位置或双击时的工作目录。
  process.env.NOVEL_STUDIO_ROOT = getPaths().root;
  process.env.NODE_ENV = "production";
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  process.chdir(appDir);
  let handle;
  const server = http.createServer((req, res) => {
    if (req.url === probePath) {
      res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      res.end(JSON.stringify({ application: appName, ready: Boolean(handle) }));
    } else if (handle) {
      handle(req, res);
    } else {
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("正在准备书架，请稍后刷新。");
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, resolve);
    });
  } catch (error) {
    if (!hasCode(error, "EADDRINUSE")) throw new StoreError("无法打开本机书架，请检查网络设置后再试。");
    return useRunningStudio();
  }
  try {
    const manifest = JSON.parse(await readFile(path.join(appDir, "package.json"), "utf8"));
    const resolve = createRequire(import.meta.url).resolve;
    const missing = Object.keys(manifest.dependencies).some(name => {
      try { resolve(name); return false; } catch { return true; }
    });
    if (missing) {
      console.log("正在安装新版本所需的组件，请保持网络连接……");
      // 即使是生产启动，首次构建也需要本地的 TypeScript。
      await npm(["install", "--include=dev", "--no-fund", "--no-audit"], "组件安装失败，请检查网络连接并确认已安装完整版 Node.js，然后重试。");
    }
    if (await needsBuild()) {
      console.log("正在准备程序，第一次或更新后需要一些时间……");
      await npm(["run", "build"], "程序准备失败。请确认项目文件齐全、磁盘空间足够，然后重试。");
    } else {
      console.log("程序已准备好，无需重新构建。");
    }
    console.log("正在整理作品文件夹、备份书稿……");
    try {
      await initializeStore();
      await backupStudio();
    } catch (error) {
      if (error instanceof StoreError) throw error;
      throw new StoreError("未能完成启动备份。请检查作品文件夹能否打开，以及磁盘是否有足够空间。");
    }
    console.log("正在打开书架……");
    const { default: next } = await import("next");
    const app = next({ dev: false, quiet: true, dir: appDir, hostname: host, port, httpServer: server });
    await app.prepare();
    handle = app.getRequestHandler();
    if (!(await getStatus())?.ready) throw new StoreError("书架未能正常打开，请关闭窗口后重试。");
    console.log(`书架已就绪：${url}。关掉这个窗口就会停止程序。`);
    await openBrowser();
  } catch (error) {
    server.close();
    server.closeAllConnections();
    throw error;
  }
}

launch().catch(error => {
  console.error(error instanceof StoreError ? error.message : "启动失败，请确认项目文件齐全、文件夹可读写，然后重试。");
  console.error("按任意键可关闭启动窗口。");
  process.exitCode = 1;
});
