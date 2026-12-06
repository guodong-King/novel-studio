import path from "node:path";
import { readFile } from "node:fs/promises";
import { parseEnv } from "node:util";
import { getPaths, hasCode } from "../store/paths.mjs";
import { classifyError, emptyMeta, ModelError, usage, type Channel } from "./types.ts";

async function apiKey() {
  try { return parseEnv(await readFile(path.join(getPaths().root, ".env.local"), "utf8")).ANTHROPIC_API_KEY?.trim(); }
  catch (err) { if (hasCode(err, "ENOENT")) return undefined; throw err; }
}
const aliases: Record<string,string> = { opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5", fable: "claude-fable-5-1" };
export function messagesApi(send: typeof fetch = fetch): Channel {
  return {
    async status() { return { label: await apiKey() ? "已检测到密钥" : "未启用（无密钥）" }; },
    async call(call) {
      const key = await apiKey();
      if (!key) throw new ModelError("API 通道未启用，项目根目录没有配置密钥。");
      const meta = emptyMeta();
      const parts = call.parts ?? [{ number: 10, text: call.input }];
      const prefix = parts.filter(p => p.number >= 2 && p.number <= 7).map(p => p.text).join("");
      const rest = parts.filter(p => p.number > 7).map(p => p.text).join("");
      // 单个断点缓存截至第七块的整个稳定前缀，不超过 Messages API 的四断点限制。
      const content = [...(prefix ? [{ type: "text", text: prefix, cache_control: { type: "ephemeral" } }] : []),
        ...(rest ? [{ type: "text", text: rest }] : [])];
      const timeout = AbortSignal.timeout(call.timeoutMs);
      const signal = call.signal ? AbortSignal.any([call.signal, timeout]) : timeout;
      try {
        const response = await send("https://api.anthropic.com/v1/messages", {
          method: "POST", signal, redirect: "error", headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
          body: JSON.stringify({ model: aliases[call.model] ?? call.model, max_tokens: 8192,
            ...(call.purpose==="召回助手"?{output_config:{effort:"low"}}:{}),system: call.system, messages: [{ role: "user", content }] }),
        });
        meta.raw = (await response.text()).replaceAll(key, "〔已隐藏〕");
        if (!response.ok) throw new Error(String(response.status) + " " + meta.raw);
        const data = JSON.parse(meta.raw);
        const text = data.content.filter((c: {type:string}) => c.type === "text").map((c: {text:string}) => c.text).join("");
        if (!text) throw new Error("模型没有返回正文。");
        const u = data.usage;
        return { text, meta, usage: usage(call, text, u && u.input_tokens + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0), u?.output_tokens) };
      } catch (e) {
        throw new ModelError(timeout.aborted ? "调用超时，已停止。" : signal.aborted ? "调用已取消。" :
          classifyError(String(e).replaceAll(key, "〔已隐藏〕")), meta);
      }
    },
  };
}

