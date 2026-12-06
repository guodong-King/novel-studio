import { volumeRules, type OutlineNode,type LedgerRow } from "../outline/fields.ts";
import { StoreError } from "../store/paths.mjs";

type History={场景?:string;变动?:string;说明?:string};
type Clue=LedgerRow & {变动历史?:History[]};
type Reveal={层级:string;读者计划?:string;主角计划?:string;状态?:string;变动历史?:History[]};
export type Summary={场景:string;标题?:string;摘要?:string};
const weights:Record<string,number>={轻:1,中:2,重:3};
const bars:Record<string,string>={轻:"轻 ▂",中:"中 ▅",重:"重 █"};
const chapter=(scene:unknown)=>Number(String(scene??"").match(/(?:^|[^\d])(\d+)-\d+/)?.[1]??0);
const join=(items:(string|number)[])=>items.join("、")||"无";
export function hasPlan(c:OutlineNode){return !!c.present && !!(c.plan?.梗概 || c.plan?.轻重 || c.plan?.段 || c.plan?.功能.length);}
export function volumeSpan(v:OutlineNode){
  const segments=volumeRules(v.body).segments;
  const nums=[...v.children.map(c=>c.n),...segments.flatMap(s=>[s.first,s.last])];
  return nums.length?{first:Math.min(...nums),last:Math.max(...nums)}:null;
}
function ranges(nums:number[]){
  const out:{first:number;last:number}[]=[];
  for(const n of nums){const prev=out.at(-1);if(prev&&prev.last===n-1)prev.last=n;else out.push({first:n,last:n});}
  return out;
}
function rangeText(s:{first:number;last:number}){return "第 "+s.first+(s.last===s.first?"":"～"+s.last)+" 章";}
function events(c:Clue){
  const result:{n:number;kind:string}[]=[];
  function add(n:number,kind:string){if(n&&kind&&!result.some(e=>e.n===n&&e.kind===kind))result.push({n,kind});}
  function action(text:string){return /^(?:已)?回收/.test(text)?"回收":/^(?:已)?推进/.test(text)?"推进":/^(?:埋设|新埋|已埋)/.test(text)?"新埋":"";}
  if(c.状态!=="计划")add(chapter(c.埋设),"新埋");
  for(const h of c.变动历史??[])add(chapter(h.场景),action(h.变动??""));
  add(chapter(c.状态),action(c.状态??""));
  return result;
}
export function scopeVolumes(node:OutlineNode) {
  if(node.kind==="卷")return [node];
  if(node.kind!=="部")throw new StoreError("结构评估只面向一卷或一部，请重新选择节点。");
  if(!node.children.length)throw new StoreError("这一部还没有归入卷，请先在大纲中安排卷的归属。");
  return node.children.filter(n=>n.kind==="卷");
}
export function scenePov(beat:string){return beat.match(/^\s*(?:[-*]\s*)?(?:\*\*)?(?:POV|视角人物|视角)(?:\*\*)?\s*[:：]\s*(.+)$/im)?.[1].trim().replace(/^["'“]|["'”]$/g,"")??"";}
function streaks(plans:OutlineNode[]){
  return Object.keys(weights).flatMap(w=>ranges(plans.filter(c=>c.plan!.轻重===w).map(c=>c.n)).filter(r=>r.last-r.first>=2).map(r=>rangeText(r)+"连续为"+w));
}
function castLines(chapters:OutlineNode[],people:string[]){
  const plans=chapters.filter(hasPlan);
  return people.filter(name=>name!=="其他").map(name=>{
    const pov=chapters.filter(c=>c.children.some(s=>scenePov(s.body).split(/[、，,／/]/).map(x=>x.trim()).includes(name))).map(c=>c.n);
    const appears=[...new Set([...plans.filter(c=>c.plan!.出场.includes(name)).map(c=>c.n),...pov])].sort((a,b)=>a-b);
    const gaps=ranges(plans.filter(c=>c.plan!.出场.length&&!appears.includes(c.n)).map(c=>c.n)).filter(r=>r.last-r.first>=3);
    return "- "+name+"：出场章 "+join(appears)+"；POV "+pov.length+" 章（"+join(pov)+"）；长期缺席："+join(gaps.map(rangeText))+"。";
  });
}
export function structureReport(node:OutlineNode,people:string[],ledger:Clue[],reveals:Reveal[],summaries:Summary[]){
  const out=["# "+node.title+" · 结构评估","只按现有章纲、节拍、摘要和台账计算。空白不当作零，不据此推断正文。"];
  const volumes=scopeVolumes(node);
  if(volumes.length>1){
    const chapters=volumes.flatMap(v=>v.children).sort((a,b)=>a.n-b.n);
    out.push("## 全部所选卷合计","跨卷按全书章号连续统计，缺章即中断。同轻重连续段："+join(streaks(chapters.filter(hasPlan)))+"。",...castLines(chapters,people));
  }
  for(const v of volumes){
    out.push("## "+v.title);
    const span=volumeSpan(v);
    if(!span){out.push("尚无章纲，也没有可识别的卷段章号范围。");continue;}
    const {first,last}=span,plans=v.children.filter(hasPlan),byNumber=new Map(plans.map(c=>[c.n,c]));
    const numbers=Array.from({length:last-first+1},(_,i)=>first+i);
    const local=summaries.filter(r=>chapter(r.场景)>=first&&chapter(r.场景)<=last);
    const progress=Math.max(0,...local.map(r=>chapter(r.场景)),...v.children.filter(c=>c.children.some(s=>["待审","已通过"].includes(s.sceneStatus??""))).map(c=>c.n));
    out.push("### 节奏与高潮","卷纲和章表所见范围："+rangeText(span)+"。");
    for(const gap of ranges(numbers.filter(n=>!byNumber.has(n))))out.push(gap.last===last?"第 "+gap.first+" 章起无章纲（本卷已知范围到第 "+last+" 章）。":rangeText(gap)+"无章纲。");
    out.push(plans.map(c=>"第 "+c.n+" 章 "+(bars[c.plan!.轻重]??"轻重未填")).join("　")||"暂无节奏数据。");
    out.push("连续三章及以上同轻重："+join(streaks(plans))+"。");
    const segments=volumeRules(v.body).segments;
    out.push("恐惧递进参考：按卷段列章纲轻重均值（轻=1、中=2、重=3）；轻重不等于恐惧，仍须结合情境分析。");
    if(!segments.length)out.push("卷纲未标明可定位的分段，无法核对卷段递进和高潮。");
    let previousMean:number|undefined;
    for(const seg of segments){
      const ps=plans.filter(c=>c.n>=seg.first&&c.n<=seg.last&&weights[c.plan!.轻重]);
      const mean=ps.length?ps.reduce((a,c)=>a+weights[c.plan!.轻重],0)/ps.length:undefined;
      const direction=mean===undefined||previousMean===undefined?"":mean>previousMean?"，较上段上升":mean<previousMean?"，较上段回落":"，与上段持平";
      out.push("- "+seg.name+"（"+rangeText(seg)+"）："+(mean?.toFixed(2)??"暂无数据")+direction+"，已标轻重 "+ps.length+"/"+(seg.last-seg.first+1)+" 章。");
      previousMean=mean;
      const row=v.body.split(/\r?\n/).find(line=>line.split("|")[1]?.trim()===seg.name);
      if(row?.includes("高潮")){
        const notHeavy=ps.filter(c=>c.plan!.轻重!=="重").map(c=>c.n);
        out.push("  - 高潮必须写重。未标重的已知章："+join(notHeavy)+"；待核对（缺章纲或轻重）："+join(numbers.filter(n=>n>=seg.first&&n<=seg.last&&!ps.some(c=>c.n===n)))+"。");
      }
    }
    out.push("### 人物戏份","按独立人物卡统计主要人物，不把“其他”合辑当作一个人。出场取章纲出场名单和节拍视角，视角按章去重。连续至少 4 个有出场记录的章未见该人物，记为长期缺席；缺资料会中断计数。");
    out.push(...castLines(v.children,people));
    const unknownPov=v.children.flatMap(c=>c.children.filter(s=>!scenePov(s.body)).map(s=>s.sceneId??s.title));
    if(unknownPov.length)out.push("节拍未标视角的场景："+join(unknownPov)+"，不计入 POV。");
    out.push("### 伏笔分布","同一章内同一伏笔同一动作只计一次。计划取章纲；实绩取账本埋设、变动历史及状态里注明的场号。","| 章 | 章纲计划（新埋 / 推进 / 回收） | 账本实绩（新埋 / 推进 / 回收） |\n|---|---|---|");
    const clues=ledger.map(c=>({c,ev:events(c)}));
    const actions=["新埋","推进","回收"] as const;
    for(const n of numbers){
      const p=byNumber.get(n)?.plan, counts=actions.map(a=>clues.filter(({ev})=>ev.some(e=>e.n===n&&e.kind===a)).length);
      if(p||counts.some(Boolean))out.push("| "+n+" | "+(p?actions.map(a=>p.伏笔[a].length).join(" / "):"无章纲")+" | "+counts.join(" / ")+" |");
    }
    const due:string[]=[],idle:string[]=[],only:string[]=[];
    for(const {c,ev} of clues){
      const past=ev.filter(e=>e.n<=progress),lastEvent=Math.max(0,...past.map(e=>e.n));
      const closed=past.some(e=>e.kind==="回收")||(!ev.some(e=>e.kind==="回收")&&/^(已回收|已定为规则)/.test(c.状态??""));
      if(closed)continue;
      if(c.计划回收章!=null && c.计划回收章>=first && c.计划回收章<=progress)due.push(c.ID+"（第 "+c.计划回收章+" 章）");
      if(!past.some(e=>e.kind==="新埋"))continue;
      const undatedProgress=/^(?:已)?推进/.test(c.状态??"")&&!chapter(c.状态);
      if(!past.some(e=>e.kind==="推进")&&!undatedProgress)only.push(c.ID);
      if(progress-lastEvent>=5)idle.push(c.ID+"（上次第 "+lastEvent+" 章）");
    }
    out.push("实绩进度取本卷有摘要或待审、已通过场景的最末章："+(progress?"第 "+progress+" 章":"暂无已写记录")+"。只列计划回收章已到且账本未结清的条目。");
    out.push("本卷到期未回收："+join(due)+"。","截至本卷进度，只埋不推："+join(only)+"。","悬置至少 5 章未动："+join(idle)+"。");
  }
  out.push("## 谜团揭示进度","读者与主角分列计划位置。实际为全书揭示表的当前状态，并列出有记录的场号，不把计划当成已揭示。");
  for(const r of reveals)out.push("- "+r.层级+"：读者计划 "+(r.读者计划||"未填")+"；主角计划 "+(r.主角计划||"未填")+"；实际 "+(r.状态||"未填")+"。变动："+join((r.变动历史??[]).map(h=>(h.场景??"未记场号")+" "+(h.说明??h.变动??"")))+"。");
  return out.join("\n\n").replace(/\|\n\n\|/g,"|\n|");
}
