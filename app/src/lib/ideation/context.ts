import { stringify } from "yaml";
import { scopedReader,fillTemplate } from "../context/index.ts";
import { scopedBlock,inBookContext } from "../context/scope.ts";
import { workshopTarget } from "../workshop/proposals.ts";
import { stepPrompt,checkFile,promptFile } from "../workshop/progress.ts";
import { materialFiles } from "../context/materials.ts";
import { summaryContext } from "../summaries/context.ts";
import { summaryFile } from "../summaries/catalog.ts";
import { checkedYaml } from "../store/library.ts";
import { readText } from "../store/index.ts";
import { hasCode,StoreError } from "../store/paths.mjs";
import { lookup,ledgerFile,planningOutline,type Snapshot } from "../outline/tree.ts";
import { type OutlineNode } from "../outline/fields.ts";
import { archiveFile,optionalText } from "./sessions.ts";
import { cardsOf,tools,type RoomCatalog,type Session,type Target,type Tool,type Proposal } from "./types.ts";
import { scopeVolumes,structureReport,volumeSpan,type Summary } from "./report.ts";
import { targetText } from "./targets.ts";

const yaml=(value:unknown)=>stringify(value,{lineWidth:0});
export type RunInput={tool:Tool;people?:string[];target?:Target;question?:string;about?:string;dual?:boolean};
async function settingFiles(s:Snapshot){
  try{return (await materialFiles(scopedReader(s.book),s.root+"/设定",true,true)).filter(f=>/\.(md|ya?ml)$/i.test(f));}
  catch(e){if(e instanceof Error&&hasCode(e.cause,"ENOENT"))return [];throw e;}
}
function nameOf(file:string){return file.split("/").at(-1)!.replace(/\.md$/i,"");}
function characterFiles(files:string[]){return files.filter(f=>/\/设定\/人物\/[^/]+\.md$/i.test(f));}
// “其他.md”按人物表的行拆卡，选中老周不能把老钱整张卡一起发送。
async function characterCards(files:string[]){
  const groups=await Promise.all(characterFiles(files).map(async file=>{
    const text=await readText(file),name=nameOf(file);
    if(name==="其他"){
      const lines=text.split(/\r?\n/);
      const header=lines.findIndex(l=>/^\s*\|\s*人物\s*\|/.test(l));
      if(header>=0){
        const records=[];
        for(const line of lines.slice(header+2)){
          if(!/^\s*\|/.test(line))break;
          const [,person,role]=line.split("|").map(c=>c.replace(/\*/g,"").trim());
          if(person)records.push({file,name:person,full:[lines[header],lines[header+1],line].join("\n"),summary:person+"："+(role||"身份待补")});
        }
        if(records.length)return records;
      }
    }
    return [{file,name,full:text,summary:identity(file,text)}];
  }));
  return groups.flat();
}
export async function roomCatalog(book:string):Promise<RoomCatalog>{
  const s=await planningOutline(book),files=await settingFiles(s);
  return {nodes:s.all.map(n=>({key:n.key,kind:n.kind,state:n.state,title:n.title,parent:s.all.find(p=>p.children.includes(n))?.key})),
    settings:files.map(f=>f.slice(s.root.length+1)),people:(await characterCards(files)).map(c=>c.name)};
}
function identity(file:string,text:string){
  const name=nameOf(file),explicit=text.match(/^\s*(?:[-*]\s*)?(?:身份|职业)[：:]\s*(.+)$/m)?.[1];
  if(explicit)return name+"："+explicit.trim();
  const rows=text.split(/\r?\n/).filter(l=>/^\s*\|/.test(l)).map(l=>l.split("|").map(c=>c.replace(/\*/g,"").trim()));
  const named=rows.filter(c=>c[1]&&c[2]&&(name==="其他"?!/^(人物|[-: ]+)$/.test(c[1]):c[1].includes(name)));
  if(named.length)return named.map(c=>c[1]+"："+c[2]).join("\n");
  return name+"："+(text.split(/\r?\n/).map(l=>l.trim()).find(l=>l&&!/^[>#|`~-]/.test(l))?.slice(0,90)??"身份待补");
}
function nodeText(n:OutlineNode){return n.title+"\n"+(n.plan?yaml(n.plan):n.body||"暂无内容");}
export const assembleRoom=inBookContext(async function(book:string,sess:Session,input:RunInput,sessionPath?:string){
  const block=scopedBlock(book);
  if(!tools.includes(input.tool))throw new StoreError("请选择构思工具。");
  const {tool}=input,s=await planningOutline(book),node=lookup(s,sess.节点);
  if((sess.类别==="结构评估"&&tool!=="结构评估") || (tool==="结构评估"&&sess.轮次.some(r=>r.工具!=="结构评估")))
    throw new StoreError("结构评估独立成会话，只出报告。请选择新建会话。");
  const template="_shared/提示词模板/"+tool+".md",meta=checkedYaml(await readText(s.root+"/book.yaml")).toJS()??{};
  const workshop=sess.工坊;
  const system=fillTemplate(await readText(template),meta),instructions=workshop?await stepPrompt(workshop.步骤):"";
  const blocks=[block(1,"规划指令 · "+tool,[template,s.root+"/book.yaml",...(workshop?[promptFile]:[])],system.text+(instructions?"\n\n"+instructions:""),system.missing)];
  const add=(name:string,files:string[],text:string)=>blocks.push(block(blocks.length+1,name,files,text));
  const fileBlock=async(name:string,files:string[])=>add(name,files,(await Promise.all(files.map(async f=>"## "+f.slice(s.root.length+1)+"\n"+await readText(f)))).join("\n\n")||"尚无资料。");
  const files=await settingFiles(s),chars=characterFiles(files),cards=cardsOf(sess);
  if(workshop){
    const refs=[s.root+"/book.yaml",s.root+"/大纲/全书.md",s.root+"/构思/世界观方向候选.md",s.root+"/风格/风格画像.md","_shared/通用写作规则.md"];
    if(workshop.步骤===5)refs.push(checkFile);
    const content=await Promise.all(refs.map(f=>optionalText(f)));
    add("本书定位、方向与风格参照",refs,content.map((v,i)=>refs[i]+"\n"+(v??"尚未填写")).join("\n\n"));
    add("这一步的拍板与自评",sessionPath?[sessionPath]:[],yaml(workshop));
  }
  let report="",proposal:Proposal|undefined;
  const instruction="节点："+node.title+"\n方向或情境："+sess.方向+"\n约束："+(sess.约束||"无");
  if(tool==="方案生成"||tool==="反套路检查"){
    await fileBlock("设定全文（含谜团揭示表）",files);
    const relatives:OutlineNode[]=[];
    let parent=s.all.find(p=>p.children.includes(node));
    if(parent)relatives.push(...parent.children.filter(n=>n!==node));
    while(parent){relatives.unshift(parent);const child=parent;parent=s.all.find(p=>p.children.includes(child));}
    add("上级与同级大纲",relatives.filter(n=>n.file).map(n=>s.root+"/"+n.file),relatives.map(nodeText).join("\n\n")||"没有上级或同级。");
    const memory=await materialFiles(scopedReader(book),s.root+"/记忆",true,true);
    if(Number(meta.记忆版本)===3){
      await fileBlock("台账",memory.filter(f=>!summaryFile(f)));
      blocks.push((await summaryContext(s,meta,{part:node.part,planning:true},blocks.length+1)).block);
    }else await fileBlock("台账",memory);
    add("当前节点",node.file?[s.root+"/"+node.file]:[],nodeText(node));
    add("本会话已有轮次与作者决定",sessionPath?[sessionPath]:[],yaml({轮次:sess.轮次.map(r=>({工具:r.工具,通道:r.通道,方向:r.本轮方向,约束:r.本轮约束,追问对象:r.追问对象,追问:r.追问,原文:r.原文})),作者记录:sess.作者记录}));
  }else if(tool==="人物推演"){
    const reveal=files.filter(f=>f===s.root+"/设定/谜团揭示.yaml");
    if(reveal.length)await fileBlock("谜团揭示表全文",reveal);
    const names=input.people??[],characters=await characterCards(files);
    if(!Array.isArray(names)||!names.length||new Set(names).size!==names.length||names.some(n=>!characters.some(c=>c.name===n)))throw new StoreError("请从本书人物卡中勾选参与推演的人物。");
    const chosen=characters.filter(c=>names.includes(c.name)),others=characters.filter(c=>!names.includes(c.name));
    add("所选人物卡全文",[...new Set(chosen.map(c=>c.file))],chosen.map(c=>"## "+c.name+"\n"+c.full).join("\n\n"));
    add("其他人物 · 每人一行",[...new Set(others.map(c=>c.file))],others.map(c=>c.summary).join("\n")||"无");
    const path=s.root+"/记忆/事实.yaml",facts=checkedYaml(await optionalText(path)??"[]").toJS()??[];
    add("与所选人物有关的事实",[path],yaml(facts.filter((r:unknown)=>names.some(n=>yaml(r).includes(n)))));
  }else if(tool==="结构评估"){
    const vols=scopeVolumes(node),spans=vols.map(volumeSpan);
    const summary=s.root+"/记忆/场景摘要.yaml",reveal=s.root+"/设定/谜团揭示.yaml";
    const versioned=Number(meta.记忆版本)===3;
    const summaries:Summary[]=versioned?[]:checkedYaml(await optionalText(summary)??"[]").toJS()??[];
    let local=summaries.filter(r=>spans.some(span=>span&&Number(String(r.场景).split("-")[0])>=span.first&&Number(String(r.场景).split("-")[0])<=span.last));
    const layers=await optionalText(reveal)??"[]",docs=[...new Set([node,...vols])];
    add("评估范围的大纲",docs.map(n=>s.root+"/"+n.file),docs.map(nodeText).join("\n\n"));
    const chapters=vols.flatMap(v=>v.children);
    add("章纲", [...new Set(chapters.map(c=>s.root+"/"+c.file))],yaml(chapters.map(c=>c.plan)));
    if(versioned){
      const selected=await summaryContext(s,meta,{part:node.part,planning:true,volumes:vols.map(v=>v.n)},blocks.length+1);
      blocks.push(selected.block);
      local=selected.sceneIds.map(场景=>({场景}));
    }else add("已写场景摘要（不含正文）",[summary],yaml(local));
    add("伏笔账本",[s.root+"/"+ledgerFile],s.sources.get(ledgerFile)??"[]");add("谜团揭示表全文",[reveal],layers);
    report=structureReport(node,chars.map(nameOf),s.ledger,checkedYaml(layers).toJS()??[],local);
    add("代码计算的结构报告",chapters.flatMap(c=>c.children.filter(n=>n.present).map(n=>s.root+"/"+n.file)),report);
  }else{
    if(!sess.选中.length||(!workshop&&!input.target))throw new StoreError("请先保存选中的方案和组合说明，再选择写入目标。");
    await fileBlock("设定全文（含谜团揭示表）",files);
    if(workshop){
      const target=await workshopTarget(s,sess,files.map(f=>f.slice(s.root.length+1)));
      proposal=target.proposal;
      add("这一步的写入底稿",Object.keys(target.originals).map(p=>s.root+"/"+p),proposal.底稿+"\n只提出本步骤的新决定，不指定文件路径。");
    }else if(input.target){
    const t=await targetText(s,input.target);
    proposal={位置:input.target.位置,字段:input.target.位置.startsWith("章")?input.target.字段:undefined,文件:t.file,底稿:t.base,锁定:t.locked,选案:JSON.stringify([sess.选中,sess.组合说明])};
    add("目标当前全文",[s.root+"/"+t.file],t.base);
    add("本次可替换的文字",[s.root+"/"+t.file],(proposal.字段?"章纲字段："+proposal.字段+"\n":"")+t.editable);
    }
    add("已选方案与组合说明",[],yaml({选中:cards.filter(c=>sess.选中.includes(c.key)).map(c=>({编号:c.key,方案:c.card,本轮说明:c.round.结果?.说明})),组合说明:sess.组合说明||"无"}));
  }
  if(sess.参考存档&&["方案生成","反套路检查","人物推演"].includes(tool)){
    const path=s.root+"/"+archiveFile;
    add("参考存档 · 已否决的方案与理由",[path],await optionalText(path)??"尚无存档");
  }
  add("本次方向和约束",sessionPath?[sessionPath]:[],instruction);
  if(input.question?.trim()){
    const about=input.about??"",match=/^(\d+)(?:-(\d+))?$/.exec(about);
    const round=match&&sess.轮次[Number(match[1])-1];
    if(!round)throw new StoreError("请选择要追问的轮次或方案。");
    const card=match[2]?cards.find(c=>c.key===about):null;
    if(match[2]&&!card)throw new StoreError("这个方案已不存在。");
    add("作者追问",[],"针对 "+about+"\n"+(card?yaml({方案:card.card,本轮说明:round.结果?.说明}):round.原文)+"\n追问："+input.question.trim());
  }
  return {blocks,report,proposal,meta,known:s.ledger.map(c=>c.ID)};
});
