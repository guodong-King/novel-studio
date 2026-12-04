export const channelNames = { claude:"Claude 订阅", codex:"Codex 订阅", api:"API", gemini:"Gemini 订阅" } as const;
export type ChannelId = keyof typeof channelNames;
export const effortNames = { low:"轻快", medium:"适中", high:"深入", xhigh:"更深入" } as const;
export type Effort = keyof typeof effortNames;
export const codexWritingModel = "gpt-6.2-astra";
export const codexTestModel = "gpt-6-luna";

