import { stringify } from "yaml";
import { readText, writeText } from "../store/index.ts";
import { checkedYaml } from "../store/library.ts";
import { hasCode, StoreError } from "../store/paths.mjs";
import { channelNames, type ChannelId, type Effort } from "./types.ts";
import { codexTestModel, codexWritingModel } from "./channel-info.ts";
import { defaultWritingHome, writingHomePath } from "../store/codex-home.ts";

export interface Settings {
  通道: typeof channelNames[ChannelId]; 正文模型: string; 节拍模型: string; 抽取模型: string;
  Codex型号: string; Codex推理档位: Effort; Codex超时秒: number; Codex专用目录: string;
  上下文窗口: Record<string, number>; 生成超时秒: number; 测试超时秒: number;
}
export const defaults: Settings = {
  通道: "Claude 订阅", 正文模型: "opus", 节拍模型: "opus", 抽取模型: "sonnet",
  Codex型号: codexWritingModel, Codex推理档位: "medium", Codex超时秒: 600, Codex专用目录: defaultWritingHome(),
  上下文窗口: { opus: 1000000, sonnet: 1000000, haiku: 200000, [codexWritingModel]:272000, [codexTestModel]:272000 }, 生成超时秒: 600, 测试超时秒: 60,
};
const file = "_shared/模型设置.yaml";
function validModel(m: unknown) { return typeof m === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:[\]-]{0,127}$/.test(m); }
export function validateSettings(data: Settings): Settings {
  if (!data || !Object.values(channelNames).includes(data.通道)) throw new StoreError("请重新选择模型通道。");
  if (![data.正文模型, data.节拍模型, data.抽取模型,data.Codex型号].every(validModel)) throw new StoreError("请填写有效的型号名称。");
  if (!["low","medium","high","xhigh"].includes(data.Codex推理档位)) throw new StoreError("请重新选择 Codex 的思考深度。");
  if (![data.生成超时秒,data.测试超时秒,data.Codex超时秒].every(n => Number.isSafeInteger(n) && n > 0 && n <= 86400))
    throw new StoreError("超时请填写 1～86400 之间的整秒数。");
  if (!data.上下文窗口 || typeof data.上下文窗口 !== "object" || Array.isArray(data.上下文窗口) ||
    !Object.entries(data.上下文窗口).every(([k,v]) => validModel(k) && Number.isSafeInteger(v) && v > 0))
    throw new StoreError("每个型号的上下文容量都应为正整数。");
  const { 通道, 正文模型, 节拍模型, 抽取模型, 上下文窗口, 生成超时秒, 测试超时秒, Codex型号, Codex超时秒, Codex推理档位 } = data;
  const directory = data.Codex专用目录 ?? defaultWritingHome();
  if (typeof directory !== "string") throw new StoreError("写作专用目录应为文件夹的完整路径。");
  return { 通道, 正文模型, 节拍模型, 抽取模型, 上下文窗口, 生成超时秒, 测试超时秒, Codex型号, Codex超时秒, Codex推理档位, Codex专用目录:directory };
}
export async function readSettings() {
  let source;
  try { source = await readText(file); }
  catch (err) { if (err instanceof Error && hasCode(err.cause, "ENOENT")) return structuredClone(defaults); throw err; }
  return validateSettings({ ...defaults, ...checkedYaml(source).toJS() });
}
export async function saveSettings(s: Settings) {
  const settings = validateSettings(s);
  settings.Codex专用目录 = await writingHomePath(settings.Codex专用目录);
  return writeText(file, "# 全部作品共用；各书可在 book.yaml 指定默认写作模型和写作型号。\n# 上下文窗口按 token 估算，超时按秒计算。\n" + stringify(settings));
}
export function resolveModel(s: Settings, purpose: string, book: Record<string,unknown> = {}, override?: ChannelId) {
  const preference = book.默认写作模型;
  const global = (Object.keys(channelNames) as ChannelId[]).find(id => channelNames[id] === s.通道) ?? "claude";
  const preferred = preference === "gemini" || preference === "claude" || preference === "codex" ? preference : global;
  const channel = override ?? preferred;
  const test = purpose === "测试调用" || purpose === "隔离自检";
  const bookModel = !test && channel === preferred && book.写作型号;
  const model = bookModel ? String(bookModel) : channel === "codex" ? (test ? codexTestModel : s.Codex型号) :
    test ? "sonnet" : purpose === "起草节拍" ? s.节拍模型 : s.正文模型;
  if (!validModel(model)) throw new StoreError("作品设置中的型号名称不正确。");
  const seconds = test ? s.测试超时秒 : channel === "codex" ? s.Codex超时秒 : s.生成超时秒;
  return { channel, model, window: s.上下文窗口[model] ?? 200000, timeoutMs: 1000 * seconds,
    ...(channel === "codex" ? {effort: test ? "low" as const : s.Codex推理档位} : {}) };
}

