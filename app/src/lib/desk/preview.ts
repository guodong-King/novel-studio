import { randomUUID } from "node:crypto";
import { assemblePackage, type ContextRequest } from "../context/index.ts";
import { authorizeIsolation, type Consent } from "../context/isolation.ts";
import { bookMetadata } from "../manuscript.ts";
import { readSettings, resolveModel } from "../model/settings.ts";
import { exclusive, loggedCall } from "../model/index.ts";
import { readText } from "../store/index.ts";
import { bookRoot } from "../store/library.ts";
import { hasCode,StoreError } from "../store/paths.mjs";
import { addDraft, findScene, requireConfirmed } from "./index.ts";
import { parseBeats } from "./format.ts";
import type { ChannelId } from "../model/types.ts";
import { writingAccount } from "../model/codex-account.ts";

import { parseReplacements, parseResult, locate, type ProposalDecisions, type Replacement } from "./proposals.ts";
import { applyChanges, reviewBase } from "./review.ts";

import { block } from "../context/payload.ts";
import type { RecallInput } from "../context/retrieval.ts";
export type Choices = {model?:string;effort?:string};
type RecallMemo={input:string;items:string[]};
async function snapshot(book: string, req: ContextRequest, override?: ChannelId, choices:Choices={},previous?:RecallMemo) {
  const [settings,meta]=await Promise.all([readSettings(),bookMetadata(book)]);
  const model=resolveModel(settings,req.purpose,meta,override,choices);
  let memo=previous;
  async function recall(input:RecallInput){
    const light=resolveModel(settings,"召回助手",meta,model.channel,["claude","codex"].includes(model.channel)?{effort:"low"}:{});
    const key=JSON.stringify([light.channel,light.model,settings.Codex专用目录,input]);
    if(memo?.input===key)return memo.items;
    const response=await exclusive(randomUUID(),signal=>loggedCall({...light,effort:"low",book,purpose:"召回助手",blocks:[
      block(1,"召回助手指令",[],"只从目录逐字挑选结构化检索还应补充的条目，输出 JSON 字符串数组。不要续写，没有建议返回 []。"),
      block(2,"节拍、实体表与摘要目录",[],JSON.stringify(input))]},signal));
    try{const rows=JSON.parse(response.text.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/g,""));
      if(Array.isArray(rows)&&rows.every(v=>typeof v==="string")){
        memo={input:key,items:rows};return memo.items;
      }
    }catch{/* 给作者可操作的中文错误。 */}
    throw new StoreError("召回助手未返回可识别的清单，请重试或在设置里关闭助手。");
  }
  const assembled=await assemblePackage(book,req,undefined,{settings,window:model.window,recall});
  return { book, req, memo,...assembled, ...model, homeSetting:settings.Codex专用目录, created: Date.now() };
}
type Snapshot = Awaited<ReturnType<typeof snapshot>> & { edits?:Replacement[] };
const state = globalThis as typeof globalThis & { novelPreviews?: Map<string,Snapshot> };
const previews = state.novelPreviews ??= new Map<string,Snapshot>();
export async function prepare(book: string, req: ContextRequest, override?: ChannelId, choices:Choices={},previousId?:string) {
  const prior=previousId?previews.get(previousId):undefined;
  const same=prior && prior.book===book && prior.req.purpose===req.purpose && prior.req.chapter===req.chapter && prior.req.sceneId===req.sceneId && Date.now()-prior.created<3600000;
  const view = await snapshot(book,req,override,choices,same?prior.memo:undefined);
  for (const [id,p] of previews) if (Date.now() - p.created > 3600000) previews.delete(id);
  if (previews.size >= 64) previews.delete(previews.keys().next().value!);
  const id = randomUUID();
  previews.set(id, view);
  const notice = view.channel==="codex" ? (await writingAccount(view.homeSetting)).notice : "";
  return { id, budget:view.budget, isolation:view.isolation, blocks: view.blocks, model: view.model, window: view.window, channel: view.channel, effort:view.effort, notice };
}
export async function checkedPreview(book:string,id:string,selected:number[],consent:Consent={},blind=false){
    const p = previews.get(id);
    if (!p || p.edits || p.book !== book || Date.now() - p.created > 3600000) throw new StoreError("预览已过期，请重新预览后发送。");
    const { purpose, sceneId } = p.req;
    if (p.channel==="codex" && (await readSettings()).Codex专用目录!==p.homeSetting) throw new StoreError("写作专用目录已更改，请重新预览后发送。");
    if(p.truthGuard){
      const file=bookRoot(book)+"/设定/谜团揭示.yaml";
      const table=await readText(file).catch(e=>{if(e instanceof Error && hasCode(e.cause,"ENOENT"))return null;throw e;});
      if((await bookMetadata(book)).当前揭示层级!==p.truthGuard.current || table!==p.truthGuard.table)
        throw new StoreError("谜团表或当前揭示层级已变化，请重新预览后生成。");
    }
    if(purpose==="生成正文"){
      const scene=blind?await findScene(book,sceneId!):await requireConfirmed(book,sceneId??"");
      if(blind && (!["已通过","节拍已确认","待审"].includes(String(scene.doc.get("状态"))) || scene.source!==p.targetSource))throw new StoreError("节拍或定稿已变化，请重新预览对比。");
    }
    if(p.base){
      const now=reviewBase(await findScene(book,sceneId!));
      if(Object.keys(now).some(k=>now[k as keyof typeof now]!==p.base![k as keyof typeof now]))throw new StoreError("审稿内容已变化，请重新预览。");
    }
    const missing=p.blocks.find(b=>b.required && !selected.includes(b.number));
    if(missing)throw new StoreError("必须带上"+missing.name+"，请重新预览。");
    const blocks = p.blocks.map(b => ({ ...b, selected: selected.includes(b.number),omission:selected.includes(b.number)?undefined:b.omission }));
    const isolationNotes=authorizeIsolation(p.isolation,selected,consent);
    return {p,job:{...p,purpose,sceneId,blocks,isolationNotes}};
}
export function sendPreview(book: string, id: string, selected: number[], jobId: string, signal?: AbortSignal, consent:Consent={}) {
  return exclusive(jobId, async s => {
    const {p,job}=await checkedPreview(book,id,selected,consent);
    const {purpose,chapter,sceneId}=p.req;
    const r=await loggedCall(job,s);
    if(purpose==="局部修改" && p.base){
      const parsed=parseReplacements(r.text);
      p.edits=parsed.items;
      return {...r, changeSet:{id,raw:r.text,warning:parsed.warning,untouched:parsed.untouched,
        items:parsed.items.map(item=>({...item,at:locate(p.base!.body,item.original)}))}};
    }
    previews.delete(id);
    if(purpose==="反馈结果")return {...r,report:{raw:r.text,rows:parseResult(r.text),base:p.base}};
    if (purpose === "生成正文") return { ...r, draft: await addDraft(book,sceneId!,r.text,{channel:p.channel,model:r.model,effort:p.effort}) };
    try { return { ...r, proposal: {...parseBeats(r.text, chapter),required:p.required??[]} }; }
    catch (err) { return { ...r, warning: err instanceof StoreError ? err.message : "无法拆分节拍，请查看原文。" }; }
  }, signal);
}
export async function applyDecisions(book:string,sceneId:string,id:string,{accepted,rework}:ProposalDecisions) {
  const p=previews.get(id);
  if(!p?.base || !p.edits || p.book!==book || p.req.sceneId!==sceneId || Date.now()-p.created>3600000)
    throw new StoreError("修改提案已失效，请重新生成。");
  const edits=p.edits;
  if(!rework.every(r=>r && typeof r.opinion==="string"))throw new StoreError("再改意见格式不正确。");
  const indexes=[...accepted,...rework.map(r=>r.index)];
  if(new Set(indexes).size!==indexes.length || !indexes.every(i=>Number.isInteger(i)&&i>=0&&i<edits.length))
    throw new StoreError("每条提案只能选一个决定，请重新核对。");
  const message=await applyChanges(book,sceneId,p.base,accepted.map(i=>edits[i]),{
    reopen:p.req.options?.reopen,
    rework:rework.map(({index,opinion})=>({item:edits[index],opinion})),
  });
  previews.delete(id);
  return {message};
}

