import { randomUUID } from "node:crypto";
import { exclusive, loggedCall } from "../model/index.ts";
import { readSettings, resolveModel } from "../model/settings.ts";
import { writingAccount } from "../model/codex-account.ts";
import type { ChannelId } from "../model/types.ts";
import { writeSettingBatch } from "../impact/records.ts";
import { EditConflict, readText } from "../store/index.ts";
import { StoreError } from "../store/paths.mjs";
import { hintContext } from "./context.ts";
import { hintPurpose, parseHints, type HintEdit, type HintProposal } from "./formats.ts";
import { replaceHints } from "./layers.ts";

type Revision = {id:string;level:string;opinion:string;hint:string};
type Session = {book:string;created:number;base:Awaited<ReturnType<typeof hintContext>>;
  levels:string[];model:ReturnType<typeof resolveModel>;home:string;parent?:string;sent?:boolean;proposals?:HintProposal[]};
const state=globalThis as typeof globalThis & {novelHints?:Map<string,Session>};
const sessions=state.novelHints??=new Map<string,Session>();
function session(book:string,id:string) {
  const s=sessions.get(id);
  if (!s || s.book!==book || Date.now()-s.created>3600000) throw new StoreError("这次起草已过期，请重新预览并生成。");
  return s;
}
const conflict=()=>new EditConflict("谜团揭示表已被修改，没有写入。请重新预览并生成提案。");

export async function previewHints(book:string,levels:string[],channel?:ChannelId,choices:{model?:string;effort?:string}={},revise?:Revision) {
  let revision:Parameters<typeof hintContext>[2], parent:Session|undefined;
  if (revise) {
    parent=session(book,revise.id);
    const previous=parent.proposals?.find(p=>p.level===revise.level);
    if (!previous || !revise.opinion?.trim() || typeof revise.hint!=="string") throw new StoreError("请选中已有提案，并填写这一层的修改意见。");
    levels=[previous.level];
    revision={previous:{...previous,hint:revise.hint},opinion:revise.opinion.trim()};
  }
  const [base,settings]=await Promise.all([hintContext(book,levels,revision),readSettings()]);
  if (parent && base.source!==parent.base.source) throw conflict();
  const model=resolveModel(settings,hintPurpose,base.meta,channel,choices);
  const notice=model.channel==="codex"?(await writingAccount(settings.Codex专用目录)).notice:"";
  for (const [id,s] of sessions) if (Date.now()-s.created>3600000) sessions.delete(id);
  if (sessions.size>=64) sessions.delete(sessions.keys().next().value!);
  const id=randomUUID();
  sessions.set(id,{book,created:Date.now(),base,model,levels,home:settings.Codex专用目录,parent:revise?.id});
  return {id,blocks:base.blocks,...model,notice};
}

export function generateHints(book:string,id:string,job:string,signal?:AbortSignal) {
  return exclusive(job,async s=>{
    const draft=session(book,id);
    if (draft.sent) throw new StoreError("这份预览已经发送，请重新预览。");
    if (draft.model.channel==="codex" && draft.home!==(await readSettings()).Codex专用目录)
      throw new StoreError("写作专用目录已更改，请重新预览。");
    if (await readText(draft.base.file)!==draft.base.source) throw conflict();
    draft.sent=true;
    const {text}=await loggedCall({book,purpose:hintPurpose,...draft.model,blocks:draft.base.blocks},s);
    const proposals=parseHints(text,draft.levels).map(p=>({...p,before:draft.base.layers.find(l=>l.level===p.level)!.hint}));
    if (draft.parent) {
      const parent=session(book,draft.parent);
      parent.proposals=parent.proposals!.map(p=>p.level===proposals[0].level?proposals[0]:p);
      sessions.delete(id);
    } else draft.proposals=proposals;
    return {id:draft.parent??id,proposals};
  },signal);
}

export async function commitHints(book:string,id:string,edits:HintEdit[]) {
  const draft=session(book,id);
  if (!Array.isArray(edits) || !edits.length || edits.some(e=>!e || typeof e.hint!=="string" || !draft.proposals?.some(p=>p.level===e.level)) ||
      new Set(edits.map(e=>e.level)).size!==edits.length) throw new StoreError("请逐层接受要写入的提案。");
  const {file,source}=draft.base;
  const next=replaceHints(source,edits);
  try {
    const result=await writeSettingBatch(book,[{file,before:source,after:next}],{reason:"作者确认写作暗示提案："+edits.map(e=>e.level).join("、")});
    sessions.delete(id);return result;
  }catch(e){if(e instanceof StoreError && e.message.includes("文件已变化"))throw conflict();throw e;}
}
