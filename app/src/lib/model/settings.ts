import { stringify } from "yaml";
import { readText, writeText } from "../store/index.ts";
import { checkedYaml } from "../store/library.ts";
import { hasCode, StoreError } from "../store/paths.mjs";
import { channelNames, type ChannelId, type Effort } from "./types.ts";
import { reviewMethods, type ReviewMethod, codexTestModel, codexWritingModel, purposeDefaults, effortPurpose, effortOptions, type EffortSettings } from "./channel-info.ts";
import { defaultWritingHome, writingHomePath } from "../store/codex-home.ts";

import { defaultPolicy, modes, shares, type Policy, type Mode } from "../context/budget.ts";

export function contextMode(settings:Settings,meta:Record<string,unknown>,temporary?:string):Mode{
  const book=(meta.检索设置 as {模式?:string}|undefined)?.模式;
  const mode=temporary || book || settings.检索设置.模式;
  if(!modes.includes(mode as Mode))throw new StoreError("上下文模式请选择全量、检索或自动。");
  return mode as Mode;
}
function validatePolicy(value:Policy){
  if(!value || !modes.includes(value.模式) || typeof value.召回助手!=="boolean" || !Number.isInteger(value.预算比例) || value.预算比例<1 || value.预算比例>100)
    throw new StoreError("请选择上下文模式，预算比例请填写 1～100 的整数。");
  const values=Object.keys(shares).map(k=>value.份额?.[k as keyof typeof shares]);
  if(!values.every(n=>Number.isInteger(n)&&n>=0&&n<=100)||values.reduce((s,n)=>s+n,0)!==100)
    throw new StoreError("各块份额应为非负整百分数，合计必须为 100%。");
  return value;
}
export interface Settings {
  审校方式:Record<"按章审校"|"全局巡检",ReviewMethod>;
  检索设置:Policy;盲评切换日期?:string;
  通道: typeof channelNames[ChannelId]; 正文模型: string; 节拍模型: string; 抽取模型: string; Codex抽取型号:string;
  用途型号:Record<"claude"|"codex",{规则回写:string;按章审校:string}>;
  Codex型号: string; 思考深度:Record<"claude"|"codex",EffortSettings>; Codex超时秒: number; Codex专用目录: string;
  上下文窗口: Record<string, number>; 生成超时秒: number; 测试超时秒: number;
}
export const defaults: Settings = {
  审校方式:{按章审校:"交叉",全局巡检:"双审"},
  检索设置: defaultPolicy,
  通道: "Claude 订阅", 正文模型: "opus", 节拍模型: "opus", 抽取模型: "sonnet", Codex抽取型号:codexTestModel,
  用途型号:{claude:{规则回写:"",按章审校:""},codex:{规则回写:"",按章审校:""}},
  Codex型号: codexWritingModel, 思考深度:{claude:{...purposeDefaults},codex:{...purposeDefaults}}, Codex超时秒: 600, Codex专用目录: defaultWritingHome(),
  上下文窗口: { opus: 1000000, sonnet: 1000000, haiku: 200000, [codexWritingModel]:272000, [codexTestModel]:272000 }, 生成超时秒: 600, 测试超时秒: 60,
};
const file = "_shared/模型设置.yaml";
function validModel(m: unknown) { return typeof m === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_.:[\]-]{0,127}$/.test(m); }
export function validateSettings(data: Settings): Settings {
  if (!data || !Object.values(channelNames).includes(data.通道)) throw new StoreError("请重新选择模型通道。");
  if (![data.正文模型, data.节拍模型, data.抽取模型,data.Codex型号,data.Codex抽取型号].every(validModel)) throw new StoreError("请填写有效的型号名称。");
  const methods={...defaults.审校方式,...data.审校方式};
  if(!Object.values(methods).every(v=>reviewMethods.includes(v)))throw new StoreError("审校方式请选择同通道、交叉或双审。");
  const purposeModels=structuredClone(defaults.用途型号);
  for(const ch of ["claude","codex"] as const)for(const purpose of ["规则回写","按章审校"] as const){
    const value=data.用途型号?.[ch]?.[purpose]??"";
    if(value!==""&&!validModel(value))throw new StoreError("请填写有效的"+purpose+"型号，或留空沿用默认。");
    purposeModels[ch][purpose]=value;
  }
  const depths=Object.fromEntries((["claude","codex"] as const).map(ch=>{
    const levels={...purposeDefaults,...data.思考深度?.[ch]};
    for(const key of Object.keys(purposeDefaults) as (keyof EffortSettings)[]){
      const override=(key==="规则回写"||key==="按章审校")?purposeModels[ch][key]:"";
      const model=override || (ch==="codex"?(key==="测试"?codexTestModel:["抽取","规则回写"].includes(key)?data.Codex抽取型号:data.Codex型号):data.正文模型);
      if(!effortOptions(ch,model).includes(levels[key])) throw new StoreError(channelNames[ch]+"的"+key+"思考深度不受支持。");
    }
    return [ch,levels];
  })) as Settings["思考深度"];
  if (![data.生成超时秒,data.测试超时秒,data.Codex超时秒].every(n => Number.isSafeInteger(n) && n > 0 && n <= 86400))
    throw new StoreError("超时请填写 1～86400 之间的整秒数。");
  if (!data.上下文窗口 || typeof data.上下文窗口 !== "object" || Array.isArray(data.上下文窗口) ||
    !Object.entries(data.上下文窗口).every(([k,v]) => validModel(k) && Number.isSafeInteger(v) && v > 0))
    throw new StoreError("每个型号的上下文容量都应为正整数。");
  const { 通道, 正文模型, 节拍模型, 抽取模型, 上下文窗口, 生成超时秒, 测试超时秒, Codex型号, Codex超时秒 } = data;
  const directory = data.Codex专用目录 ?? defaultWritingHome();
  if (typeof directory !== "string") throw new StoreError("写作专用目录应为文件夹的完整路径。");
  return { 审校方式:methods,...(data.盲评切换日期?{盲评切换日期:data.盲评切换日期}:{}),检索设置:validatePolicy(data.检索设置??defaultPolicy), 通道, 正文模型, 节拍模型, 抽取模型, 上下文窗口, 生成超时秒, 测试超时秒, Codex型号, Codex抽取型号:data.Codex抽取型号, 用途型号:purposeModels, Codex超时秒, 思考深度:depths, Codex专用目录:directory };
}
export async function readSettings() {
  let source;
  try { source = await readText(file); }
  catch (err) { if (err instanceof Error && hasCode(err.cause, "ENOENT")) return structuredClone(defaults); throw err; }
  const saved=checkedYaml(source).toJS()??{};
  const merged={...defaults,...saved};
  if(saved.上下文窗口 && typeof saved.上下文窗口==="object" && !Array.isArray(saved.上下文窗口))merged.上下文窗口={...defaults.上下文窗口,...saved.上下文窗口};
  if(!saved.思考深度 && saved.Codex推理档位){
    merged.思考深度={claude:{...purposeDefaults},codex:Object.fromEntries(Object.keys(purposeDefaults).map(k=>[k,k==="测试"?"low":saved.Codex推理档位]))};
  }
  return validateSettings(merged);
}
export async function saveSettings(s: Settings) {
  const settings = validateSettings(s);
  settings.Codex专用目录 = await writingHomePath(settings.Codex专用目录);
  return writeText(file, "# 全部作品共用；各书可在 book.yaml 指定默认写作模型和写作型号。\n# 上下文窗口按 token 估算，超时按秒计算。\n" + stringify(settings));
}
export function preferredChannel(s:Settings,book:Record<string,unknown>):ChannelId {
  const preference = book.默认写作模型;
  const global = (Object.keys(channelNames) as ChannelId[]).find(id => channelNames[id] === s.通道) ?? "claude";
  return preference === "gemini" || preference === "claude" || preference === "codex" ? preference : global;
}
export function resolveModel(s: Settings, purpose: string, book: Record<string,unknown> = {}, override?: ChannelId, options:{model?:string;effort?:string}={}) {
  const preferred=preferredChannel(s,book);
  const channel = override ?? preferred;
  const test = purpose === "测试调用" || purpose === "隔离自检";
  const extraction=["抽取","规则回写"].includes(effortPurpose(purpose));
  const bookModel = !test && !extraction && channel === preferred && book.写作型号;
  const purposeModel=(purpose==="规则回写"||purpose==="按章审校") && (channel==="claude"||channel==="codex") && s.用途型号[channel][purpose];
  const model = options.model || (bookModel ? String(bookModel) : "") || purposeModel || (channel === "codex" ? (test ? codexTestModel : extraction ? s.Codex抽取型号 : s.Codex型号) :
    test ? "sonnet" : purpose === "起草节拍" ? s.节拍模型 : extraction ? s.抽取模型 : s.正文模型);
  if (!validModel(model)) throw new StoreError("作品设置中的型号名称不正确。");
  const seconds = test ? s.测试超时秒 : channel === "codex" ? s.Codex超时秒 : s.生成超时秒;
  const key=effortPurpose(purpose);
  const allowed=effortOptions(channel,model);
  const effort=options.effort || (!test && book.思考深度) || (channel==="codex"||channel==="claude"?s.思考深度[channel][key]:undefined);
  if((options.effort || allowed.length) && !allowed.includes(effort as Effort))throw new StoreError("此通道或型号不支持所选思考深度，请重新选择。");
  return {channel,model,window:s.上下文窗口[model]??200000,timeoutMs:1000*seconds,...(allowed.length?{effort:effort as Effort}:{})};
}

