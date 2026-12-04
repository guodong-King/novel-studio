import { randomUUID } from "node:crypto";
import { assembleContext, type ContextRequest } from "../context/index.ts";
import { bookMetadata } from "../manuscript.ts";
import { readSettings, resolveModel } from "../model/settings.ts";
import { exclusive, loggedCall } from "../model/index.ts";
import { StoreError } from "../store/paths.mjs";
import { addDraft, requireConfirmed } from "./index.ts";
import { parseBeats } from "./format.ts";
import type { ChannelId } from "../model/types.ts";
import { writingAccount } from "../model/codex-account.ts";

async function snapshot(book: string, req: ContextRequest, override?: ChannelId) {
  const [blocks, settings, meta] = await Promise.all([assembleContext(book,req), readSettings(), bookMetadata(book)]);
  return { book, req, blocks, ...resolveModel(settings, req.purpose, meta, override), homeSetting:settings.Codex专用目录, created: Date.now() };
}
type Snapshot = Awaited<ReturnType<typeof snapshot>>;
const state = globalThis as typeof globalThis & { novelPreviews?: Map<string,Snapshot> };
const previews = state.novelPreviews ??= new Map<string,Snapshot>();
export async function prepare(book: string, req: ContextRequest, override?: ChannelId) {
  const view = await snapshot(book,req,override);
  for (const [id,p] of previews) if (Date.now() - p.created > 3600000) previews.delete(id);
  if (previews.size >= 64) previews.delete(previews.keys().next().value!);
  const id = randomUUID();
  previews.set(id, view);
  const notice = view.channel==="codex" ? (await writingAccount(view.homeSetting)).notice : "";
  return { id, blocks: view.blocks, model: view.model, window: view.window, channel: view.channel, effort:view.effort, notice };
}
export function sendPreview(book: string, id: string, selected: number[], jobId: string, signal?: AbortSignal) {
  return exclusive(jobId, async s => {
    const p = previews.get(id);
    if (!p || p.book !== book || Date.now() - p.created > 3600000) throw new StoreError("预览已过期，请重新预览后发送。");
    const { purpose, chapter, sceneId } = p.req;
    if (p.channel==="codex" && (await readSettings()).Codex专用目录!==p.homeSetting) throw new StoreError("写作专用目录已更改，请重新预览后发送。");
    if (purpose === "生成正文") await requireConfirmed(book, sceneId ?? "");
    const blocks = p.blocks.map(b => ({ ...b, selected: selected.includes(b.number) }));
    const r = await loggedCall({ ...p, purpose, blocks }, s);
    previews.delete(id);
    if (purpose === "生成正文") return { ...r, draft: await addDraft(book,sceneId!,r.text,{channel:p.channel,model:r.model}) };
    try { return { ...r, proposal: parseBeats(r.text, chapter) }; }
    catch (err) { return { ...r, warning: err instanceof StoreError ? err.message : "无法拆分节拍，请查看原文。" }; }
  }, signal);
}

