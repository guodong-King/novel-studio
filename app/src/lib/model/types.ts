import { StoreError } from "../store/paths.mjs";
import { chars } from "../context/payload.ts";
import type { Effort } from "./channel-info.ts";
export { channelNames, type ChannelId, type Effort } from "./channel-info.ts";
export interface Call {
  system: string; input: string; model: string; purpose: string; timeoutMs: number; signal?: AbortSignal;
  parts?: { number: number; text: string }[];
  effort?: Effort;
}
export interface Meta {
  argv: string[]; cwd: string | null; raw: string; stderr: string;
  codex?: { threadId: string | null; model: string; effort: Effort; toolEvents: number;
    agents: "absent" | "present" | "unknown"; completed: boolean; reportedModel?: string;
    cachedInputTokens?: number; reasoningTokens?: number; writingHome?: string };
  init: { tools: string[]; mcp_servers: unknown[]; model: string; plugins?: unknown[]; skills?: string[]; per_turn_effort_active?:boolean } | null;
}
export const emptyMeta = (): Meta => ({ argv: [], cwd: null, raw: "", stderr: "", init: null });
export function usage(call: Call, text: string, inputTokens?: number, outputTokens?: number) {
  return { 发送字数: chars(call.system) + chars(call.input), 返回字数: chars(text), inputTokens, outputTokens };
}
export interface ModelResult { text: string; usage: ReturnType<typeof usage>; meta: Meta }
export interface Channel {
  status(): Promise<{ installed?: boolean; loggedIn?: boolean; version?: string; label: string }>;
  call(c: Call): Promise<ModelResult>;
}
export class ModelError extends StoreError {
  meta: Meta;
  constructor(message: string, meta = emptyMeta()) { super(message); this.meta = meta; }
}
export function classifyError(original: string) {
  const short = original.trim().slice(0, 800);
  if (/rate.limit|usage.limit|quota|limit.{0,30}(reached|reset)|hit your.*limit|out of (?:extra )?usage|429|额度/i.test(short))
    return "额度用完，请等额度恢复或切换通道。" + short;
  if (/not (?:logged|signed) in|please.*(?:log ?in|\/login|sign in)|authentication|invalid.*(?:key|token)|refresh token.*(?:expired|already been used)|unauthorized|401/i.test(short))
    return "未登录或登录已失效，请检查登录状态。" + short;
  if (/timed? ?out|timeout|超时/i.test(short)) return "调用超时，已停止。" + short;
  return "调用失败。" + (short || "模型没有返回可用的内容。");
}

