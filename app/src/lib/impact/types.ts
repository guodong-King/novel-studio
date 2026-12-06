export const categories=["正文场景","事实条目","伏笔","硬规则冲突","揭示层级"] as const;
export const treatments=["改正文","改台账","后文解释","不处理"] as const;
export type Treatment=typeof treatments[number];
export type ImpactItem={category:typeof categories[number];ref:string;quote:string;impact:string};
export type Decision={action:Treatment;scene?:string;quote?:string;ledger?:string};
export type LedgerTarget={table:"事实"|"伏笔";ref:string;index:number;label:string};
