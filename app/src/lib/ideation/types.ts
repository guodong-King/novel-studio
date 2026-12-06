import type { WorkshopNotes } from "../workshop/steps.ts";
export const tools = ["方案生成","人物推演","反套路检查","结构评估","收敛"] as const;
export type Tool = typeof tools[number];
export type Basis = {设定依据:string;伏笔依据:string[];建议新增设定:string};
export type Card = {标题:string;内容:Record<string,string>} & Basis;
export type Weakness = {问题:string;追问:string} & Basis;
export type Replacement = {原文:string;新文:string} & Basis;
export type Output = {方案:Card[];说明:Record<string,string>;薄弱环节?:Weakness[];替换?:Replacement};
export type Target = {位置:string;字段?:string};
export type Proposal = Target & {文件:string;底稿:string;锁定:boolean;选案:string;已写入?:boolean};
export type Round = {
  工具:Tool;通道:string;型号:string;深度?:string;时间:string;原文:string;结果?:Output;提示?:string;
  本轮方向?:string;本轮约束?:string;调用记录?:string;追问?:string;追问对象?:string;人物?:string[];计算报告?:string;目标?:Proposal;
};
export type Session = {
  工坊?:WorkshopNotes;
  标题:string;日期:string;节点:string;节点名称:string;方向:string;约束:string;参考存档:boolean;
  状态:"进行中"|"已结束";类别:"构思"|"结构评估";版本:string;
  轮次:Round[];选中:string[];组合说明:string;否决:string[];作者记录:string[];
};
export type SessionView = {file:string;session:Session};
export type SessionItem = {file:string;标题:string;节点名称:string;状态:Session["状态"];类别:Session["类别"]};
export const chapterFields = ["章名","段","功能","梗概","风格侧重","轻重","出场","伏笔","揭示","章末钩子","计划字数"] as const;
export type ChapterField = typeof chapterFields[number];
export type RoomCatalog = {nodes:{key:string;title:string;kind:string;state:string;parent?:string}[];settings:string[];people:string[]};
export function cardKey(round:number,card:number){return (round+1)+"-"+(card+1);}
export function cardsOf(s:Session){
  return s.轮次.flatMap((r,i)=>(r.结果?.方案??[]).map((card,j)=>({key:cardKey(i,j),card,round:r})));
}
