import { cells, table, yamlText } from "../import/markdown.ts";
import { archiveDir, mysteryFile, openingFile, partFile, settingFile, wholeFile, type Clue } from "./planning.ts";

export type Evidence = {file:string; text:string};
export type Route = {line:number; original:string; section:number; evidence:Evidence[]; level?:string};
export type Move = {place:string; original:string; level:string; replacement:string; line:number};
export const guide = (level:string) => "见 谜团揭示.yaml "+level;
const character = (name:string) => "设定/人物/"+name+".md";
const people = ["陈莺时","骆小乙","梁总编","孙小顺","沈知微","先生","其他"];
const personFiles = people.map(character);
const destinations = [settingFile,"设定/世界观.md","设定/力量体系.md","设定/硬规则.md","设定/势力.md",character("许砚")];
export const descriptions:Record<string,string> = {
  [settingFile]:"作品状态、卖点、文件目录、吸引力检查与拍板结果。",
  [destinations[1]]:"时代、城市地图、器物与声音。", [destinations[2]]:"异文、品阶、代价、失控与自保。",
  [destinations[3]]:"审校用的 R01～R11。", [destinations[4]]:"各方势力的身份、立场和关系。",
  [character("许砚")]:"主角方向、人物卡和金手指。",
  ...Object.fromEntries(people.map(n=>[character(n),n==="其他"?"老周和老钱的配角草图。":n+"的身份、欲望与关系。"])),
  [mysteryFile]:"六层谜底、揭示时机、伏笔与已出现的暗示。", "设定/变更记录.md":"记录设定变更的原因和处理结果。",
  [wholeFile]:"全书定位、完整真相和部的划分。", [partFile]:"第一部的目标、结尾与已知卷归属。",
  [openingFile]:"已由卷纲取代的开篇旧构想，不再用于写作。",
  "构思/会话/.gitkeep":"给未来的构思会话留一个空目录。", "构思/方案存档.md":"日后记录否决或暂缓的方案，现在没有条目。",
};
export const restored = [
  {place:"0 卖点 · 主角版一句话",original:"一个报馆校对员发现，自己是这个世界的一个错字。",level:"L4"},
  {place:"9 吸引力检查 · 主角位置 / 依据",original:"错字之身与核心真相直接绑定",level:"L4"},
  {place:"9 吸引力检查 · 原创性 / 依据",original:"品阶加分支的结构是类型通用框架；差异在于文字媒介、记忆代价和错字主角",level:"L4"},
];
const hints = [
  {place:"4 势力 · 惜字会 / 与主角的关系",original:"主角本身就是一个“错字”，迟早会成为他们的目标",level:"L4"},
  {place:"4 势力 · 续书会 / 实际",original:"相信异文是某部“原稿”，要把它抄全",level:"L3"},
  {place:"4 势力 · 续书会 / 实际",original:"迎回“原主”",level:"L5"},
  {place:"5.3 金手指 · 与谜团绑定",original:"他是这个世界多出来的一个字（见第 6 节）。",level:"L4"},
  {place:"7 配角草图 · 先生 / 欲望",original:"迎回原主",level:"L5"},
];
export const borderline = [
  ["2.1、2.4","能力与外来记忆的体验；没有说这些记忆都指向同一座城。2.4 的旧节号仅换成新指引。"],
  ["2.7","“谁在写”是个问题，缺题篇篇名也是推测，没有指认原稿或作者。"],
  ["4、7","“主线反派”“直到知道他是什么”“似乎认识十二年前的许砚”交代立场或留下疑问，不说明真相。"],
  ["5.2、5.3、11","“本不该有”“错字之身”是人物内心或能力名称；“被删去”是极端结局的假设。保留名称、假设和已拍板的代价，不当作身世定论。"],
];
const columns = ["层级","真相","读者知道","主角知道","揭示方式（初案）"];
export const fields = ["层级","真相","读者计划","主角计划","揭示方式"] as const;
export function splitSetting(source:string, clues:Clue[], meta:{类型:string;一句话:string}) {
  const original = source.replaceAll("\r\n","\n");
  const layers = table(original,columns).map(([层级,真相,读者计划,主角计划,揭示方式])=>{
    const links = clues.filter(c=>c.关联谜团===层级);
    const history:{场景:string;说明:string}[] = links.map(c=>({场景:c.埋设,说明:c.ID+"："+c.内容+"（暗示）"}));
    if (层级==="L1") history.push({场景:"4-1",说明:"陈莺时向许砚说明异文和抄书人。"});
    return {层级,真相:真相+(层级==="L∞"?"\n❓ 暂不定":""),读者计划,主角计划,揭示方式,写作暗示:null,
      状态:层级==="L1"?"已揭示":history.length?"已暗示":"未揭示",关联伏笔:links.map(c=>c.ID),
      变动历史:history,真相补充:[] as {原出处:string;原文:string}[]};
  });
  if (layers.map(r=>r.层级).join()!=="L1,L2,L3,L4,L5,L∞") throw Error("6.2 的六层揭示表不完整。");
  const layer = (id:string) => layers.find(r=>r.层级===id)!;
  const notes = new Map<string,string[]>(), routes:Route[]=[], moves:Move[]=[];
  function append(file:string,text:string) {
    if (!notes.has(file)) notes.set(file,[]);
    notes.get(file)!.push(text);
  }
  const archive = archiveDir+"/"+settingFile;
  let section=-1, inTable=false;
  for (const [i,raw] of original.split("\n").entries()) {
    const h = /^## (\d+)\. /.exec(raw);
    if (h) section=Number(h[1]);
    if (/^### 6\.2 /.test(raw)) inTable=true;
    const route:Route = {line:i+1,original:raw,section,evidence:[]};
    if (raw.trim()) routes.push(route);
    if (section===10) {route.evidence.push({file:archive,text:raw}); continue;}
    let targets:string[];
    if (section===6) targets=[inTable?mysteryFile:wholeFile];
    else if (section===7) {
      const name = /^\| \*\*“?([^*”]+)”?\*\*/.exec(raw)?.[1];
      if (name && !people.includes(name) && !["老钱","老周"].includes(name)) throw Error("未分配的人物："+name);
      targets=name?[character(["老钱","老周"].includes(name)?"其他":name)]:personFiles;
    } else if (section===8) targets=[openingFile];
    else if (section<=5 || section===9 || section===11) targets=[destinations[section]??settingFile];
    else throw Error("未分配的小节："+section);
    if (targets[0]===mysteryFile) {
      const row = /^\| (L[1-5∞]) \|/.exec(raw);
      if (row) {route.level=row[1]; route.evidence.push({file:mysteryFile,text:raw}); continue;}
      if (raw.startsWith("**已埋伏笔**")) {
        layer("L4").变动历史.push({场景:"2-1",说明:raw});
        const replacement="已埋伏笔："+guide("L4");
        append(settingFile,replacement+"\n");
        moves.push({line:i+1,place:"6.2 末尾 · 已埋伏笔（T3，即 2-1）",original:raw,level:"L4",replacement});
        route.evidence.push({file:settingFile,text:replacement},{file:mysteryFile,text:raw});
      } else if (raw) {
        append(mysteryFile,"# "+raw);
        route.evidence.push({file:mysteryFile,text:raw});
      }
      continue;
    }
    let edited=raw;
    for (const hint of hints) {
      if (!raw.includes(hint.original)) continue;
      const replacement=guide(hint.level);
      moves.push({...hint,line:i+1,replacement});
      layer(hint.level).真相补充.push({原出处:hint.place+"（原稿第 "+(i+1)+" 行）",原文:hint.original});
      edited=edited.replace(hint.original,replacement);
      route.evidence.push({file:mysteryFile,text:hint.original});
    }
    edited=edited.replace("（真相见第 6 节 L2）","（见 谜团揭示.yaml L2）");
    for (const file of targets) {
      append(file,edited);
      route.evidence.push({file,text:edited});
    }
    if (section===0 && raw==="---") {
      append(settingFile,"\n## 文件目录\n");
      for (const [file,about] of Object.entries(descriptions).filter(([p])=>p.startsWith("设定/") && p!==settingFile)) {
        append(settingFile,"- "+file.slice(3)+"："+about);
      }
      append(settingFile,"\n6.2 谜团揭示表：见 谜团揭示.yaml");
    }
  }
  if (moves.length!==hints.length+1) throw Error("真相段出处与 v0.8 不符，请先核对原文。");
  const out = new Map<string,string>();
  const body = (file:string) => (notes.get(file)??[]).join("\n").replace(/^\n+/,"").trimEnd()+"\n";
  const from = (part:string) => "来源：设定工坊稿 v0.8 "+part+"，v2 迁移拆出";
  for (const [i,file] of destinations.entries()) {
    out.set(file,"> "+from(i===0?"标题及第 0、9、11 节":"第 "+i+" 节")+"\n\n"+body(file));
  }
  for (const file of personFiles) out.set(file,"> "+from("第 7 节")+"\n\n"+body(file));
  out.set(openingFile,"> "+from("第 8 节")+"\n\n"+body(openingFile));
  out.set(mysteryFile,"# "+from("第 6.2 节及各条所注出处")+"\n"+body(mysteryFile)+"\n"+yamlText(layers));

  const divisions = layers.map(r=>"- "+r.层级+"：读者在"+r.读者计划+"，许砚在"+r.主角计划+"。").join("\n");
  const pitch = original.match(/^\*\*一句话\*\*：(.+)$/m)![1];
  const positioning = [meta.类型,meta.一句话,pitch].join("\n\n");
  out.set(wholeFile,"---\n# "+from("第 6.1 节")+"；定位另引 book.yaml 和第 0 节\n状态: 草案\n卷所属部: {1: 1}\n---\n\n# 雾港 · 全书\n\n## 定位\n\n"+positioning+
    "\n\n## 主线终点\n\n待定\n\n"+body(wholeFile)+"\n## 主要人物结局\n\n待定\n\n## 部的划分\n\n第一部包括第 1 卷，结束卷待定。后续各部的卷号待定。\n\n"+divisions+"\n");
  out.set(partFile,"---\n状态: 草案\n---\n\n# 雾港 · 第一部\n\n## 本部主题\n\n待定\n\n## 核心冲突\n\n待定\n\n## 结尾状态\n\n本部末读者和许砚均知道 L2。\n\n## 揭示层级\n\n开头 L1，本部末 L2。\n\n## 包含哪几卷\n\n第 1 卷～待定，M7 定。\n");
  return {out,routes,moves,layers};
}

export type Setting = ReturnType<typeof splitSetting>;

// 结构化行按五个原格分别读取，而不是在任意位置搜几个关键词。
export function hasLayerRow(row:Route, parsed:Record<string,string>[]) {
  const item=parsed.find(r=>r.层级===row.level);
  return !!item && cells(row.original).every((cell,i)=>i===1 && row.level==="L∞" ?
    item.真相.split("\n")[0]===cell : item[fields[i]]===cell);
}
