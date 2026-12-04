// 本地假模型，不联网。使用真实管道，覆盖长输入、取消和超时。
import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";

if (process.argv[2] === "wait") {
  const worker = spawn(process.execPath, ["-e", "setTimeout(()=>{},10000)"], { windowsHide:true });
  await writeFile(process.argv[3], String(worker.pid));
  setTimeout(()=>{},10000);
} else {
  process.stdin.setEncoding("utf8");
  let text = "";
  for await (const part of process.stdin) text += part;
  console.log(JSON.stringify({type:"system",subtype:"init",tools:[],mcp_servers:[],model:"本地样例",plugins:[],skills:[]}));
  console.log(JSON.stringify({type:"result",result:text,is_error:false,usage:{input_tokens:10,output_tokens:5}}));
}

