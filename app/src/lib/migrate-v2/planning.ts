import { checkedYaml } from "../store/library.ts";
import { setField } from "../postwrite/yaml.ts";
import { table } from "../import/markdown.ts";

export const settingFile = "设定/设定工坊稿.md";
export const mysteryFile = "设定/谜团揭示.yaml";
export const wholeFile = "大纲/全书.md";
export const partFile = "大纲/第01部.md";
export const volumeFile = "大纲/第01卷-勘误.md";
export const chapterFile = "正文/第01卷/_章节.yaml";
export const cluesFile = "记忆/伏笔.yaml";
export const openingFile = "构思/第一卷开篇构想.md";
export const archiveDir = "归档/v2迁移前";
export const reportName = "v2结构迁移核对报告.md";

export interface Clue {
  ID: string; 内容: string; 埋设: string; 计划回收: string; 状态: string;
  变动历史: {场景:string; 变动:string}[];
  重要度: string; 关联谜团?: string; 计划推进章?: number[]; 计划回收章?: number;
}

// 回收栏有时把途中调查和最终揭底写在一起。只登记原材料点名的章，
// 不从一个段的起止章反推某个落点，也不用“已经发生”冒充原计划。
const plans: Record<string,{计划回收章?:number;计划推进章?:number[]}> = {
  F07:{计划回收章:3}, F08:{计划推进章:[3]}, F09:{计划回收章:3,计划推进章:[4]},
  F10:{计划回收章:4}, F11:{计划推进章:[3,4]}, F13:{计划回收章:3}, F16:{计划回收章:4},
  F19:{计划推进章:[5,6]}, F22:{计划推进章:[5]},
};
const importance: Record<string,string[]> = {
  高:"F01 F02 F03 F04 F05 F08 F12 F14 F18 F19 F21 F22".split(" "),
  中:"F06 F07 F09 F11 F15 F16 F17 F20".split(" "),
  低:"F10 F13 F23".split(" "),
};

function addFields(source:string, path:(string|number)[], extra:Record<string,unknown>) {
  for (const [key,value] of Object.entries(extra)) source = setField(source,path,key,value);
  return source;
}
export function extendClues(source:string) {
  const rows: Clue[] = checkedYaml(source).toJS();
  for (const [i,row] of rows.entries()) {
    const level = row.计划回收.match(/L(?:[1-5]|∞)/)?.[0];
    const rank = Object.keys(importance).find(k=>importance[k].includes(row.ID));
    if (!rank) throw Error("尚未核对重要度："+row.ID);
    const fields = {重要度:rank,...level && {关联谜团:level},...plans[row.ID]};
    source = addFields(source,[i],fields);
    Object.assign(row,fields);
  }
  return {source, rows};
}

const readings = [
  {
    功能:["铺垫","转折"], 风格侧重:"吐槽日常 → 诡异渐进", 轻重:"中", 出场:["许砚","老周","梁总编","老钱","孙小顺"],
    梗概:"雾夜的报馆里，许砚一边应付醉酒的老周，一边校对明天的版面。梁总编临时送来的补白中，十二年前的讣告写着与他相合的年纪和耳后朱砂痣，姓名里却有一个他不认识的字。他等到凌晨去排字房核对铅字，发现抽屉多出一格，湿墨铅字长出细脚，一路吃空字迹。他一时想不起小顺的姓，最后拿起红笔，圈住了讣告上的那个字。",
  },{
    功能:["转折","情感"], 风格侧重:"抒情收束 → 吐槽日常（轻）→ 诡异渐进", 轻重:"中", 出场:["许砚","老周","阿福","老冯"],
    梗概:"许砚在天台回想落笔的那一刻。书蠹变回了铅坯，他却懂得了那个字，像雾里有人轻轻带上门。天亮后，同他做了五年搭档的老周问他是不是新来的。街口卖报的阿福把他当成生客，老冯也不收他头一碗粥的钱。他翻开自己校过的晨报，旧闻栏还在，讣告上却换成昨夜溺死的沈知微。街头随即传来东码头捞上人的喊声。",
  },{
    功能:["推进","铺垫"], 风格侧重:"吐槽日常 + 悬疑 → 诡异渐进（轻）", 轻重:"中", 出场:["许砚","陈莺时","梁总编","老钱","孙小顺"],
    梗概:"发薪日，校书局的陈莺时来报馆挨个问话。老钱数得出被吃掉的铅字，却认不出许砚，梁总编倒还叫得出他的名字。陈莺时闭眼听许砚念讣告，约他正午到校对室。隔着一盏煤油灯，她点破他拿老周作证的谎话。问到昨夜谁动了笔，灯焰倒向许砚，问到讣告里的人是不是他，灯焰停住。陈莺时翻完册子才睁眼，说她好像不该记得他的声音。",
  },{
    功能:["转折","世界观展开"], 风格侧重:"悬疑 + 吐槽日常（轻）→ 诡异渐进（轻）", 轻重:"中", 出场:["许砚","陈莺时","义庄看守","沈知微（遗体）"],
    梗概:"许砚拿样张和铅坯同陈莺时讲条件，第一次听她说起异文、抄书人的代价和校书局的职责。她以为他也会忘事，他没有纠正。见到书蠹留下的铅坯，她却意外一个新手竟能一笔不断。下午两人去义庄认沈知微。死者的夹袄内衬被人割开，中指墨痕像一道透出的笔画。陈莺时从他手里取出泡烂的自证簿，全簿只剩许砚写过的那个字没有化开。",
  },{
    功能:["推进","世界观展开","情感"], 风格侧重:"悬疑 + 世界观展开 → 吐槽日常（轻）与内省", 轻重:"轻", 出场:["许砚","陈莺时","义庄看守","沈知微（遗体）","校书局书办","葛婶"],
    梗概:"陈莺时收好沈知微的自证簿，带许砚去校书局登记。书办比对簿子和样张，记下同字，却查不出归属哪一篇。许砚亲手在备注栏写下“一笔未断，蠹死成坯”。傍晚葛婶照旧认得他，房租收条上也照旧把砚写成研。他回房照着规矩记下自己是谁、今天干了什么，翻到末页另列忘了和记得他的人，在陈莺时名字后面添了个问号。",
  },{
    功能:["推进","世界观展开"], 风格侧重:"吐槽日常（轻）→ 悬疑 → 诡异渐进", 轻重:"中", 出场:["许砚","老周","纸贩","旧纸行摊主"],
    梗概:"许砚照常上夜班，老周客气地教他报行数，用的却是他当初改过的办法。交版后，他看见纸贩货单上的“蠹样一匣”，帮着给旧报过秤，换来去东码头认摊的机会。在旧纸行，他拿同版船期表逐行对照，发现匣中纸上的字在消失，纸纤维却完好。原想打听死蠹的问话没能出口，摊主已从他过秤的报捆里裁下第二条纸，送进盖缝。",
  },
];

export function extendChapters(source:string, outline:string, clues:Clue[]) {
  const chapters: {章:number;章名:string}[] = checkedYaml(source).toJS().章节;
  if (chapters.map(c=>c.章).join() !== "1,2,3,4,5,6") throw Error("这次迁移只对应第一卷的第 1～6 章。");
  const segments = table(outline,["段","章","内容","风格侧重"]);
  // 前四章旧台账的历史只记了埋设；状态栏及定稿另有实际进展。
  const progress: Record<number,string[]> = {3:["F01","F07","F08","F09"],4:["F09","F11"],5:["F19","F22"],6:["F19"]};
  const recovered: Record<number,string[]> = {3:["F13"],4:["F10","F16"]};
  const rows = chapters.map(({章,章名})=>{
    const segment = segments.find(([,range])=>{
      const [start,end]=range.split("～").map(Number);
      return start<=章 && 章<=end;
    });
    if (!segment) throw Error("卷纲缺少第 "+章+" 章的段名。");
    const hooks = {新埋:clues.filter(c=>c.变动历史.some(h=>h.变动==="埋设" && h.场景.split("、").some(s=>Number(s.split("-")[0])===章))).map(c=>c.ID),
      推进:progress[章]??[], 回收:recovered[章]??[]};
    const fields = {段:segment[0],状态:"已确认",...readings[章-1],伏笔:hooks,揭示:"L1"};
    source = addFields(source,["章节",章-1],fields);
    return {章,章名,...fields};
  });
  return {source,rows};
}
