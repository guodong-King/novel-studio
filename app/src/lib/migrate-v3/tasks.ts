export const taskKinds=["故事时间","伏笔埋设原文","实体别名","章摘要"] as const;
export type TaskKind=typeof taskKinds[number];
export type MigrationTask={类别:TaskKind;对象:string;状态:"待确认"|"已确认"|"不采纳"};
export const taskFile="记忆/迁移待确认.yaml";
export const targetNames:Record<TaskKind,string>={故事时间:"故事时间",伏笔埋设原文:"伏笔",实体别名:"实体",章摘要:"章摘要"};
