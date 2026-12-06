import { dataNames, readData, writeData } from "../store/managed.ts";
import { bookRoot } from "../store/library.ts";
import { getPaths, StoreError } from "../store/paths.mjs";
import type { Budget, exclusions } from "../context/budget.ts";
import type { Block } from "../context/payload.ts";
import type { ChannelId, Effort, Meta, ModelResult } from "./types.ts";

export interface CallLog {
  sceneId?:string; budget?:Budget; excluded?:ReturnType<typeof exclusions>; blindId?:string;
  effort?:Effort; isolationNotes?:string[];
  time: string; book: string; purpose: string; channel: ChannelId; model: string; durationMs: number;
  blocks: Omit<Block,"text">[]; system: string; input: string; meta: Meta; text: string;
  usage: ModelResult["usage"]; error: string | null;
}
export function logScope(book: string) { if (book !== "_shared") bookRoot(book); return book; }
function summary(log: CallLog, key: string) {
  const { time, book, purpose, channel, model, effort, durationMs, usage, error } = log;
  return { key, time, book, purpose, channel, model, effort, durationMs, usage, error,sceneId:log.sceneId,
    examples:log.blocks.filter(b=>b.selected&&b.example).map(b=>b.example!) };
}
export type LogRow = ReturnType<typeof summary>;
const summaries = new Map<string, LogRow>();
export async function saveLog(log: CallLog, withheld?:string) {
  logScope(log.book);
  if (!/^[\p{Script=Han}]+$/u.test(log.purpose)) throw new StoreError("调用用途不正确。");
  const key = log.time.slice(0,7) + "/" + log.time.replaceAll(":","-") + "_" + log.book + "_" + log.purpose + ".json";
  if(withheld){await writeData(withheld,JSON.stringify(log,null,2));return withheld;}
  await writeData("logs/" + key, JSON.stringify(log, null, 2));
  summaries.set(getPaths().data + "/" + key, summary(log, key));
  return key;
}
export async function readLog(book: string, key: string): Promise<CallLog> {
  logScope(book);
  if (!/^\d{4}-\d{2}\/[\dTZ.-]+_(?:[a-z0-9-]+|_shared)_[\p{Script=Han}]+\.json$/u.test(key) ||
    !key.includes("_" + book + "_")) throw new StoreError("请选择当前作品的日志。");
  const log: CallLog = JSON.parse(await readData("logs/" + key));
  if (log.book !== book) throw new StoreError("日志不属于当前作品。");
  return log;
}
export async function listLogs(book?: string) {
  if (book) logScope(book);
  const rows: LogRow[] = [];
  for (const month of (await dataNames("logs")).filter(n => /^\d{4}-\d{2}$/.test(n))) {
    for (const file of await dataNames("logs/" + month)) {
      const match = /^[\dTZ.-]+_([a-z0-9-]+|_shared)_[\p{Script=Han}]+\.json$/u.exec(file);
      if (!match || (book && match[1] !== book)) continue;
      const key = month + "/" + file;
      const cacheKey = getPaths().data + "/" + key;
      let row = summaries.get(cacheKey);
      if (!row) { row = summary(await readLog(match[1], key), key); summaries.set(cacheKey, row); }
      rows.push(row);
    }
  }
  return rows.sort((a,b) => b.time.localeCompare(a.time));
}

