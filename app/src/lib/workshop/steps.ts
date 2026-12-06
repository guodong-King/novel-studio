export const steps=[
  {title:"定位",items:["题材和读者","预计篇幅","连载或出版","文风参照"],output:"作品资料与全书大纲的定位段"},
  {title:"世界观方向",items:["比较方向","采用或组合的方向"],output:"世界观方向候选与选定的世界观"},
  {title:"力量体系",items:["获得方式","成长阶梯","代价","失控条件","知识风险与硬规则"],output:"力量体系与硬规则草案"},
  {title:"核心谜团",items:["完整真相","读者与主角的揭示顺序","各层写作暗示"],output:"谜团揭示表与全书大纲的核心谜团段"},
  {title:"吸引力检查",items:["逐项自评","不足之处和返工安排"],output:"会话中的自评与返工记录"},
  {title:"主角与主要配角",items:["主角的欲望与恐惧","主要配角与关系","人物声音和弧光"],output:"每人一张人物卡"},
  {title:"风格画像",items:["叙述视角与节奏","风格侧重","本书禁区"],output:"本书风格画像"},
  {title:"试写三场",items:["三种场景侧重","确认三场节拍","写作台审读与范文选段"],output:"第一卷的三份场景节拍及章表"},
  {title:"第一部与第一卷",items:["第一部主题和包含卷","第一卷分段","第一卷章纲"],output:"在大纲树依次确认部、卷、章纲"},
];
export type StepState="未开始"|"进行中"|"已完成"|"已跳过";
export type ProgressRow={步骤:number;名称:string;状态:StepState;会话:string|null};
export type Rating={判断:"待评"|"达标"|"不达标";依据:string};
export type ChecklistItem={name:string;question:string;pass:string;miss:string;back:number};
export type WorkshopNotes={步骤:number;拍板:Record<string,"待定"|"已定">;自评:Record<string,Rating>;试写首场?:string;结论?:string};
