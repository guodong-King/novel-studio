import { stringify } from "yaml";
import { checkedYaml, documentPath } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import type { BatchEntry } from "../store/index.ts";
import { front, indexFile, wholeFile, type Snapshot } from "../outline/tree.ts";
import { stageBeats } from "../desk/index.ts";
import { mysteryRows } from "../context/isolation.ts";
import { optionalText } from "../ideation/sessions.ts";
import { cardsOf, type Session, type Proposal } from "../ideation/types.ts";
import { splitFrontMatter } from "../word-count.ts";

const direction="构思/世界观方向候选.md",world="设定/世界观.md",power="设定/力量体系.md",rules="设定/硬规则.md",mystery="设定/谜团揭示.yaml",style="风格/风格画像.md";
const targets:Record<number,string[]>={
  1:["book.yaml",wholeFile],2:[direction,world],3:[power,rules],4:[mystery,wholeFile],5:[],6:[],7:[style],8:[indexFile(1)],9:[]
};
export async function workshopTarget(s:Snapshot,session:Session,settings:string[]){
  const n=session.工坊!.步骤;
  const paths=n===6?settings.filter(p=>/^设定\/人物\/[^/]+\.md$/i.test(p)):targets[n];
  if(!paths)throw new StoreError("这一步没有写入位置。");
  const originals=Object.fromEntries(await Promise.all(paths.map(async p=>[p,await optionalText(documentPath(s.book,p))] as const)));
  const locked=Object.entries(originals).some(([p,v])=>p.endsWith(".md") && n!==6 && front(v??"").meta.状态==="已锁定");
  const label=n===6?"本书人物卡":paths.join("、")||"本步会话结论";
  const proposal:Proposal={位置:"工坊"+n,文件:label,底稿:stringify(originals,{lineWidth:0}),锁定:locked,选案:JSON.stringify([session.选中,session.组合说明])};
  return {proposal,originals};
}
type Row=Record<string,unknown>;
function word(r:Row,key:string){
  if(typeof r?.[key]!=="string" || !r[key].trim())throw new StoreError("提案缺少“"+key+"”，请补写或重新收敛。");
  return r[key].trim();
}
function section(source:string,name:string,body:string){
  const lines=source.split(/(?=^##[ \t]+)/m);
  const at=lines.findIndex(l=>new RegExp("^##[ \\t]+(?:[0-9.、．]+\\s*)?"+name+"(?:[ \\t（(：:]|\\r?\\n|$)").test(l));
  // 字段内的小标题不能结束所属章节，否则写作时可能漏出核心谜团。
  const value="## "+name+"\n\n"+body.replace(/^ {0,3}#{1,2}(?=[ \t])/gm,"###")+"\n\n";
  if(at<0)return source.trimEnd()+"\n\n"+value;
  lines[at]=value;return lines.join("");
}
export async function stageWorkshop(s:Snapshot,session:Session,target:Proposal,newText:string){
  const n=session.工坊!.步骤;
  if(target.位置!=="工坊"+n||target.锁定)throw new StoreError("目标不符或已锁定，请解锁后重新收敛。");
  const original:Record<string,string|null>=checkedYaml(target.底稿).toJS();
  const changes:BatchEntry[]=[];
  const data=checkedYaml(newText).toJS();
  if(!data||Array.isArray(data)||typeof data!=="object")throw new StoreError("提案缺少本步骤的决定，请重新收敛。");
  async function put(path:string,make:(source:string)=>string){
    const file=documentPath(s.book,path),before=await optionalText(file);
    if(before!==(Object.hasOwn(original,path)?original[path]:null))throw new StoreError("目标已变化，请重新收敛。");
    if(path.endsWith(".md")&&front(before??"").meta.状态==="已锁定")throw new StoreError("目标已锁定，请先手动解锁。");
    changes.push({file,before,after:make(before??"")});
  }
  const body=(p:string,value:string)=>put(p,src=>{
    if(/^\s*---[ \t]*\r?\n/.test(value))throw new StoreError("提案只应包含正文，不应改动文件头。");
    return splitFrontMatter(src).header+value.trimEnd()+"\n";
  });
  if(n===1){
    await put("book.yaml",src=>{const doc=checkedYaml(src);for(const key of ["类型","篇幅","发表方式","文风参照"])doc.set(key,word(data,key));return doc.toString();});
    await put(wholeFile,src=>section(src,"定位",word(data,"定位")));
  }else if(n===2){
    const chosen=word(data,"采用方向");
    const candidates=cardsOf(session).map(c=>"- "+c.key+" "+c.card.标题+"："+Object.values(c.card.内容).join("；")).join("\n");
    await put(direction,src=>src.trimEnd()+"\n\n## "+session.日期+" · "+session.标题+"\n\n"+(candidates||"作者自拟方向")+"\n\n采用方向：\n"+chosen+"\n");
    await put(world,src=>section(src,"采用方向",chosen));
  }else if(n===3){
    await body(power,word(data,"力量体系"));await body(rules,word(data,"硬规则"));
  }else if(n===4){
    const rows=data.揭示层级,src=stringify(rows??null,{lineWidth:0});
    if(!mysteryRows(src).length)throw new StoreError("请至少保留一个揭示层级。");
    for(const row of rows){
      for(const key of ["真相","读者计划","主角计划","揭示方式","写作暗示"])word(row,key);
      if(!["未揭示","已暗示","部分揭示","已揭示"].includes(row.状态)||!Array.isArray(row.关联伏笔)||!Array.isArray(row.变动历史))throw new StoreError("请核对各层的状态、关联伏笔与变动历史。");
    }
    await put(mystery,()=>src);await put(wholeFile,src=>section(src,"核心谜团",word(data,"核心谜团")));
  }else if(n===6){
    if(!Array.isArray(data.人物)||!data.人物.length)throw new StoreError("请至少提供一张人物卡。");
    const names=new Set<string>();
    for(const person of data.人物){
      const name=word(person,"姓名");
      if(name.includes("/")||name.includes("\\")||name.startsWith(".")||names.has(name.toLowerCase()))throw new StoreError("人物姓名不能重复或包含路径符号。");
      names.add(name.toLowerCase());
      await body("设定/人物/"+name+".md",word(person,"人物卡"));
    }
  }else if(n===7){
    await body(style,word(data,"风格画像"));
  }else if(n===8){
    if(!Array.isArray(data.场景)||data.场景.length!==3)throw new StoreError("试写需要恰好三场节拍。");
    const ch=s.all.find(c=>c.kind==="章"&&c.n===1);
    if(ch && (ch.volume!==1||ch.state==="已锁定"))throw new StoreError("第一章不在第一卷或已经锁定，不能追加试写。");
    const start=Math.max(0,...(ch?.children??[]).map(c=>c.n))+1;
    const beats=data.场景.map((r:Row,i:number)=>{
      for(const k of ["标题","风格侧重","目标","阻碍","转折"])word(r,k);
      return stringify({...r,scene:"1-"+(start+i)},{lineWidth:0});
    });
    const previous=checkedYaml(original[indexFile(1)]??"").toJS()?.章节?.find((r:Row)=>r.章===1);
    const staged=await stageBeats(s.book,{chapter:1,title:previous?.章名||word(data,"章名"),hook:previous?String(previous.章末钩子??""):word(data,"章末钩子"),beats},1);
    if(staged.changes.at(-1)?.before!==original[indexFile(1)])throw new StoreError("章表已变化，请重新收敛。");
    changes.push(...staged.changes);session.工坊!.试写首场=staged.ids[0];
  }else if(n===5||n===9){
    session.工坊!.结论=word(data,"结论");
  }else throw new StoreError("没有这个工坊步骤。");
  return changes;
}
