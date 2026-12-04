import { stringify } from "yaml";
import { readText, writeText } from "../store/index.ts";
import { checkedYaml } from "../store/library.ts";
import { hasCode, StoreError } from "../store/paths.mjs";
import type { ChannelId } from "./types.ts";

export interface Settings {
  通道: "Claude 订阅" | "API" | "Gemini 订阅"; 正文模型: string; 节拍模型: string; 抽取模型: string;
  上下文窗口: Record<string, number>; 生成超时秒: number; 测试超时秒: number;
}
export const defaults: Settings = {
  通道: "Claude 订阅", 正文模型: "opus", 节拍模型: "opus", 抽取模型: "sonnet",
  上下文窗口: { opus: 1000000, sonnet: 1000000, haiku: 200000 }, 生成超时秒: 600, 测试超时秒: 60,
};
const file = "_shared/模型设置.yaml";
function validModel(m: unknown) { return typeof m === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:[\]-]{0,127}$/.test(m); }
export function validateSettings(data: Settings): Settings {
  if (!data || !["Claude 订阅","API","Gemini 订阅"].includes(data.通道)) throw new StoreError("请重新选择模型通道。");
  if (![data.正文模型, data.节拍模型, data.抽取模型].every(validModel)) throw new StoreError("请填写有效的型号名称。");
  if (![data.生成超时秒,data.测试超时秒].every(n => Number.isSafeInteger(n) && n > 0 && n <= 86400))
    throw new StoreError("超时请填写 1～86400 之间的整秒数。");
  if (!data.上下文窗口 || typeof data.上下文窗口 !== "object" || Array.isArray(data.上下文窗口) ||
    !Object.entries(data.上下文窗口).every(([k,v]) => validModel(k) && Number.isSafeInteger(v) && v > 0))
    throw new StoreError("每个型号的上下文容量都应为正整数。");
  const { 通道, 正文模型, 节拍模型, 抽取模型, 上下文窗口, 生成超时秒, 测试超时秒 } = data;
  return { 通道, 正文模型, 节拍模型, 抽取模型, 上下文窗口, 生成超时秒, 测试超时秒 };
}
export async function readSettings() {
  let source;
  try { source = await readText(file); }
  catch (err) { if (err instanceof Error && hasCode(err.cause, "ENOENT")) return structuredClone(defaults); throw err; }
  return validateSettings({ ...defaults, ...checkedYaml(source).toJS() });
}
export function saveSettings(s: Settings) {
  return writeText(file, "# 全部作品共用；各书可在 book.yaml 指定默认写作模型和写作型号。\n# 上下文窗口按 token 估算，超时按秒计算。\n" + stringify(validateSettings(s)));
}
export function resolveModel(s: Settings, purpose: string, book: Record<string,unknown> = {}) {
  const preference = book.默认写作模型;
  const channel: ChannelId = preference === "gemini" || preference === "claude" ? preference :
    s.通道 === "API" ? "api" : s.通道 === "Gemini 订阅" ? "gemini" : "claude";
  const test = purpose === "测试调用";
  const model = !test && book.写作型号 ? String(book.写作型号) :
    test ? "sonnet" : purpose === "起草节拍" ? s.节拍模型 : s.正文模型;
  if (!validModel(model)) throw new StoreError("作品设置中的型号名称不正确。");
  return { channel, model, window: s.上下文窗口[model] ?? 200000, timeoutMs: 1000 * (test ? s.测试超时秒 : s.生成超时秒) };
}

