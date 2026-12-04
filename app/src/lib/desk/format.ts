import { isMap, stringify } from "yaml";
import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { headings, splitFrontMatter } from "../word-count.ts";
import { readSections } from "./sections.ts";
export { splitCandidate } from "./sections.ts";
export function sceneParts(source: string) {
  const { header, rest } = splitFrontMatter(source);
  if (!header) throw new StoreError("场景缺少开头的场景资料。");
  const doc = checkedYaml(header.replace(/^\uFEFF?---[^\n]*\n/, "").replace(/^(?:---|\.\.\.)[ \t]*\r?$(?:\n)?$/m, ""));
  if (!isMap(doc.contents)) throw new StoreError("场景资料的格式不正确。");
  return { doc, rest, ...readSections(rest, true) };
}
export function sceneContent(header: string, body = "", notes: Record<string, string> = {}) {
  return "---\n" + header.trimEnd() + "\n---\n\n" + (body ? body + "\n\n" : "") +
    headings.map(h => "## " + h + (notes[h] ? "\n\n" + notes[h] : "")).join("\n\n") + "\n";
}
export interface BeatDraft { chapter: number; title: string; hook: string; beats: string[] }
export function positive(value: unknown) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new StoreError("请填写大于零的有效编号。");
  return n;
}
export function sceneNumber(id: string) {
  if (typeof id !== "string" || !/^[1-9]\d*-[1-9]\d*$/.test(id)) throw new StoreError("场景号应为“章-场”，例如 5-1。");
  return id.split("-").map(positive);
}
export function beatInfo(raw: string, chapter: number) {
  const fields = checkedYaml(raw).toJS();
  if (!fields || typeof fields.scene !== "string" || sceneNumber(fields.scene)[0] !== chapter)
    throw new StoreError("节拍里的场景号与所选章节不符。");
  if (typeof fields.标题 !== "string" || !fields.标题.trim() || /[\\/<>:"|?*\x00-\x1f]/.test(fields.标题))
    throw new StoreError("请为场景填写不含路径符号的标题。");
  return { id: fields.scene as string, title: fields.标题.trim() as string };
}
export function parseBeats(raw: string, expected: number): BeatDraft {
  const blocks = [...raw.matchAll(/^```ya?ml[ \t]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gim)].map(m => m[1].trimEnd());
  if (blocks.length < 2) throw new StoreError("未找到本章信息和场景节拍，请查看模型原文。");
  const chapter = checkedYaml(blocks[0]).toJS();
  if (Number(chapter?.章) !== expected || typeof chapter.章名 !== "string" || !chapter.章名.trim())
    throw new StoreError("模型返回的章号或章名不正确，请查看原文。");
  const beats = blocks.slice(1);
  beats.forEach(b => beatInfo(b, expected));
  return { chapter: expected, title: chapter.章名, hook: String(chapter.章末钩子 ?? ""), beats };
}
export function emptyScene(raw: string, chapter: number) {
  const info = beatInfo(raw, chapter);
  return sceneContent(stringify({ 场景: info.id, 标题: info.title, 状态: "节拍草案", 节拍: raw.trimEnd() + "\n" }));
}

