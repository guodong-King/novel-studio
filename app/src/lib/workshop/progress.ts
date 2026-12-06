import { stringify } from "yaml";
import { bookRoot, checkedYaml } from "../store/library.ts";
import { readText, writeBatch, type BatchEntry } from "../store/index.ts";
import { StoreError } from "../store/paths.mjs";
import { newSession, openSession, optionalText, persist, renderSession, writable } from "../ideation/sessions.ts";
import { steps, type StepState, type ProgressRow, type ChecklistItem, type Rating, type WorkshopNotes } from "./steps.ts";

export const checkFile="_shared/设定检查清单.md";
export const promptFile="_shared/提示词模板/设定工坊.md";
export function stepInfo(n:number) {
  if(!Number.isInteger(n)||!steps[n-1])throw new StoreError("请选择向导中的一步。");
  return steps[n-1];
}
export function parseChecklist(text:string):ChecklistItem[] {
  const rows=text.split(/\r?\n/).filter(l=>l.trim().startsWith("|")).slice(2);
  const seen=new Set<string>();
  const items=rows.map(line=>{
    const cells=line.trim().slice(1,-1).split("|").map(c=>c.trim());
    const [name,question,pass,miss,step]=cells,back=Number(step);
    if(cells.length!==5||cells.some(c=>!c)||seen.has(name))throw new StoreError("检查清单每项需要不同的名称、检查内容、达标表现、常见不足和返回步骤。");
    stepInfo(back);seen.add(name);return {name,question,pass,miss,back};
  });
  if(!items.length)throw new StoreError("共享设定检查清单里还没有条目。");
  return items;
}
export async function checklist(){return parseChecklist(await readText(checkFile));}
export async function stepPrompt(n:number){
  stepInfo(n);
  const [intro,...sections]=(await readText(promptFile)).split(/^## (?=\d+ )/m);
  const section=sections.find(s=>s.startsWith(n+" "));
  if(!section)throw new StoreError("设定工坊提示词缺少第 "+n+" 步。");
  return intro+"\n## "+section.trim();
}
async function progressFile(book:string){
  const file=bookRoot(book)+"/构思/向导进度.yaml",before=await optionalText(file);
  const rows:ProgressRow[]=before===null?steps.map((s,i)=>({步骤:i+1,名称:s.title,状态:"未开始",会话:null})):checkedYaml(before).toJS()?.步骤;
  if(!Array.isArray(rows)||rows.length!==steps.length||rows.some((r,i)=>r?.步骤!==i+1||!["未开始","进行中","已完成","已跳过"].includes(r.状态)))
    throw new StoreError("向导进度应按顺序列出九步，请检查作品的向导进度文件。");
  return {file,before,rows};
}
export async function workshopProgress(book:string){return (await progressFile(book)).rows;}
export async function stepAction(book:string,n:number,action:"进入"|"跳过"|"完成"|"重做"|"回访",file?:string,version?:string){
  const info=stepInfo(n),p=await progressFile(book),row=p.rows[n-1];
  if(action==="回访")action=row.状态==="已完成"?"重做":"进入";
  const change=(state:StepState,file:string|null):BatchEntry=>{
    Object.assign(row,{状态:state,会话:file});
    return {file:p.file,before:p.before,after:stringify({步骤:p.rows})};
  };
  if(action==="进入" && row.状态==="进行中" && row.会话)return {file:row.会话};
  const prior=row.会话?await openSession(book,row.会话):null;
  if(prior && prior.session.工坊?.步骤!==n)throw new StoreError("这份会话不属于所选步骤。");
  if(file && (prior?.file!==file||prior.session.版本!==version))throw new StoreError("这一步的会话已变化，请回到进度页继续。");
  const close:BatchEntry[]=[];
  if(prior && prior.session.状态!=="已结束"){
    prior.session.状态="已结束";
    close.push({file:prior.path,before:prior.source,after:renderSession(prior.session)});
  }
  if(action==="跳过" || action==="完成"){
    if(action==="完成" && (!prior||row.状态!=="进行中"))throw new StoreError("请先打开这一步。");
    await writeBatch([...close,change(action==="跳过"?"已跳过":"已完成",row.会话)]);
    return {file:row.会话};
  }
  if(action!=="进入" && action!=="重做")throw new StoreError("请选择向导操作。");
  if(action==="进入" && row.状态==="已完成")return {file:row.会话};
  const notes:WorkshopNotes={步骤:n,拍板:Object.fromEntries(info.items.map(k=>[k,"待定"])),自评:{}};
  const v=await newSession(book,{标题:"设定工坊 "+n+" · "+info.title,节点:"全书0",方向:"讨论"+info.title+"："+info.items.join("、")+"。",约束:"",参考存档:false,类别:"构思"},"全书",{notes,extra:file=>[...close,change("进行中",file)]});
  return {file:v.file};
}
export async function saveCheck(book:string,file:string,version:string,input:{item:string;done?:boolean;rating?:Rating}){
  const open=await openSession(book,file);writable(open,version);
  const notes=open.session.工坊;
  if(!notes)throw new StoreError("请打开设定工坊会话。");
  if(typeof input.done==="boolean" && stepInfo(notes.步骤).items.includes(input.item)){
    notes.拍板[input.item]=input.done?"已定":"待定";
  }else if(notes.步骤===5 && input.rating && (await checklist()).some(r=>r.name===input.item)
      && ["待评","达标","不达标"].includes(input.rating.判断) && typeof input.rating.依据==="string"){
    notes.自评[input.item]={判断:input.rating.判断,依据:input.rating.依据.trim()};
  }else throw new StoreError("请核对要保存的拍板或自评项目。");
  return persist(open);
}
