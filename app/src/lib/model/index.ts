import { randomUUID } from "node:crypto";
import { claude } from "./claude.ts";
import { codex } from "./codex.ts";
import { messagesApi } from "./api.ts";
import { emptyMeta, ModelError, usage, type Channel, type ChannelId, type Effort } from "./types.ts";
import { StoreError } from "../store/paths.mjs";
import { exclusions,overflowMessage,type Budget } from "../context/budget.ts";
import { payload, type Block } from "../context/payload.ts";
import { contextPath } from "../context/scope.ts";
import { saveLog, type CallLog } from "./logs.ts";
import { effortPurpose, purposeDefaults } from "./channel-info.ts";

export const channels: Record<ChannelId, Channel> = {
  claude, codex, api: messagesApi(), gemini: {
    async status() { return { installed: false, label: "未安装（目前不需要）" }; },
    async call() { throw new ModelError("Gemini 通道未启用，请选择 Claude 订阅通道。"); },
  },
};
const runtime = globalThis as typeof globalThis & { novelJob?: { id: string; controller: AbortController } };
export async function exclusive<T>(id: string, work: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal) {
  if (runtime.novelJob) throw new StoreError("已有一个生成任务在进行，请等它完成");
  const controller = new AbortController();
  runtime.novelJob = { id, controller };
  try { return await work(signal ? AbortSignal.any([controller.signal, signal]) : controller.signal); }
  finally { delete runtime.novelJob; }
}
export function cancelJob(id: string) {
  if (runtime.novelJob?.id === id) runtime.novelJob.controller.abort();
}
interface Job {
  budget?:Budget;sceneId?:string;blindId?:string;withheld?:string;
  book: string; purpose: string; channel: ChannelId; model: string; isolationNotes?:string[]; timeoutMs: number; blocks: Block[]; effort?: Effort;
}
export async function loggedCall(job: Job, signal?: AbortSignal, adapter = channels[job.channel]) {
  for (const b of job.blocks) for (const file of b.sources) contextPath(job.book,file);
  const { system, input, parts,tokens } = payload(job.blocks);
  if(job.budget?.effective==="检索" && tokens>job.budget.limit)throw new StoreError(overflowMessage);
  if (!system || !input) throw new StoreError("请保留系统指令和至少一块发送资料。");
  const { book, purpose, channel, model } = job;
  const effort=job.effort ?? (channel==="claude"||channel==="codex"?purposeDefaults[effortPurpose(purpose)]:undefined);
  const call = { system, input, parts, model, purpose, effort, timeoutMs: job.timeoutMs, signal };
  const start = Date.now();
  const log: CallLog = { time: new Date(start).toISOString(), book, purpose, channel, model, system, input,
    budget:job.budget,excluded:job.budget?exclusions(job.blocks):undefined,sceneId:job.sceneId,blindId:job.blindId,
    isolationNotes:job.isolationNotes?.length?job.isolationNotes:undefined,
    blocks: job.blocks.map(({ text: _text, ...detail }) => detail), meta: emptyMeta(), text: "",
    usage: usage(call, ""), effort, durationMs: 0, error: null };
  try {
    const result = await adapter.call(call);
    Object.assign(log, result);
  } catch (err) {
    // 未过发送前检查，不把没发出去的书稿记为一次订阅调用。
    if (channel==="codex" && err instanceof ModelError && !err.meta.argv.length) throw err;
    if (err instanceof ModelError) log.meta = err.meta;
    log.error = err instanceof StoreError ? err.message : "调用没有完成。" + (err instanceof Error ? err.message : "");
  }
  log.durationMs = Date.now() - start;
  const key = await saveLog(log,log.error?undefined:job.withheld);
  if (log.error) throw new StoreError(log.error + (purpose==="隔离自检" && log.meta.codex ? " 本次工具事件 "+log.meta.codex.toolEvents+" 个。" : ""));
  return { key, text: log.text, usage: log.usage, durationMs: log.durationMs,
    model: log.meta.codex?.reportedModel ?? log.meta.init?.model ?? model, toolEvents:log.meta.codex?.toolEvents };
}
export function runJob(job: Job, signal?: AbortSignal, id: string = randomUUID()) {
  return exclusive(id, s => loggedCall(job, s), signal);
}

