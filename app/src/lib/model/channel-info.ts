export const channelNames = { claude:"Claude 订阅", codex:"Codex 订阅", api:"API", gemini:"Gemini 订阅" } as const;
export type ChannelId = keyof typeof channelNames;
export const reviewMethods = ["同通道","交叉","双审"] as const;
export type ReviewMethod = typeof reviewMethods[number];
export const effortNames = {low:"低（low）",medium:"中（medium）",high:"高（high）",xhigh:"很高（xhigh）",max:"最高（max）",ultra:"超高（ultra）"} as const;
export type Effort = keyof typeof effortNames;
export const codexWritingModel = "gpt-6.2-astra";
export const codexTestModel = "gpt-6-luna";
export const purposeDefaults = {正文:"high",全局巡检:"high",章摘要:"medium",卷摘要:"medium",部快照:"high",全书梗概:"high",节拍:"high",局部修改:"high",反馈结果:"medium",抽取:"medium",规则回写:"medium",按章审校:"high",影响分析:"medium",写作暗示起草:"high",展开章纲:"high",展开部卷:"high",方案生成:"high",人物推演:"high",反套路检查:"high",结构评估:"high",收敛:"high",测试:"low"} as const;
export type EffortSettings = Record<keyof typeof purposeDefaults,Effort>;
export function effortPurpose(purpose:string):keyof EffortSettings {
  if(purpose==="全局巡检"||purpose==="章摘要"||purpose==="卷摘要"||purpose==="部快照"||purpose==="全书梗概")return purpose;
  if(purpose==="场景摘要" || purpose==="召回助手")return "抽取";
  if(purpose==="影响分析" || purpose==="方案生成" || purpose==="人物推演" || purpose==="反套路检查" || purpose==="结构评估" || purpose==="收敛")return purpose;
  if(purpose==="生成正文")return "正文";
  if(purpose==="起草节拍")return "节拍";
  if(purpose==="展开章纲" || purpose==="展开部卷")return purpose;
  if(purpose==="局部修改" || purpose==="反馈结果" || purpose==="规则回写" || purpose==="按章审校" || purpose==="写作暗示起草")return purpose;
  if(purpose==="抽取" || purpose==="记忆抽取" || purpose==="迁移补录")return "抽取";
  return "测试";
}
const common:Effort[]=["low","medium","high","xhigh"];
export function bundledCodexEfforts(model:string):Effort[]|undefined {
  // 0.174.0 的 bundled 模型目录；枚举能解析的值不等同于型号接受的值。
  if(["gpt-6.2-astra","gpt-6.2-sol","gpt-6-astra","gpt-6.1-sol","gpt-6.1-terra","gpt-6-sol",
    "gpt-5.6-sol","gpt-5.6-terra","gpt-daybreak-blue-latest","gpt-daybreak-red-latest"].includes(model))return [...common,"max","ultra"];
  if(["gpt-6-luna","gpt-5.6-luna","codex-auto-review"].includes(model))return [...common,"max"];
  if(model==="gpt-5.5")return common;
}
export function effortOptions(channel:ChannelId,model:string):Effort[] {
  if(channel==="claude")return [...common,"max"];
  if(channel==="codex")return bundledCodexEfforts(model) ?? common;
  return [];
}

