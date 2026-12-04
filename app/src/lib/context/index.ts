import { readText, listDir } from "../store/index.ts";
import { bookRoot, checkedYaml, visibleName } from "../store/library.ts";
import { partsOf, StoreError } from "../store/paths.mjs";
import { positive, sceneNumber, sceneParts } from "../desk/format.ts";
import { block, type Block, type Purpose } from "./payload.ts";

export interface ContextRequest {
  purpose: Purpose; chapter: number; sceneId?: string; options?: { recent?: number; extra?: string };
}
type Reader = { readText: typeof readText; listDir: typeof listDir };
export function scopedReader(id: string, io: Reader = { readText, listDir }) {
  const root = bookRoot(id);
  function allowed(file: string) {
    const parts = partsOf(file);
    if (parts.join("/") !== file || !(file.startsWith(root + "/") || file.startsWith("_shared/")) ||
        parts.some(p => p === "归档" || p === "构思")) throw new StoreError("只能读取共享资料和当前作品的写作资料。");
    return file;
  }
  return { read: (f: string) => io.readText(allowed(f)), list: (f: string) => io.listDir(allowed(f)) };
}
export function fillTemplate(template: string, meta: Record<string, unknown>) {
  const missing = new Set<string>();
  const text = template.replace(/<!--[\s\S]*?-->/g, "").trim().replace(/\{(书名|硬规则范围|当前揭示层级)\}/g, (all, key) => {
    if (meta[key] == null || String(meta[key]).trim() === "") { missing.add(key); return all; }
    return String(meta[key]);
  });
  return { text, missing: [...missing] };
}
function firstSections(text: string) {
  return [...text.matchAll(/^##[ \t]+([^\n]*)\n([\s\S]*?)(?=^##[ \t]+|(?![\s\S]))/gm)]
    .filter(m => /^(?:[12](?:[.、．\s]|$)|第[一二12]节)/.test(m[1])).map(m => m[0].trimEnd()).join("\n\n");
}
export async function assembleContext(id: string, req: ContextRequest, io?: Reader): Promise<Block[]> {
  const { read, list } = scopedReader(id, io);
  const root = bookRoot(id) + "/";
  const chapter = positive(req.chapter);
  const target = req.sceneId ? sceneNumber(req.sceneId) : null;
  if (target && target[0] !== chapter) throw new StoreError("章号与场景号不一致。");
  const info = root + "book.yaml";
  const meta = checkedYaml(await read(info)).toJS();
  const volume = "第" + String(positive(meta.当前卷 ?? 1)).padStart(2, "0") + "卷";
  const beats = req.purpose === "起草节拍";
  const template = "_shared/提示词模板/" + (beats ? "起草节拍" : "写作助手") + ".md";
  const system = fillTemplate(await read(template), meta);
  const blocks = [block(1, beats ? "起草节拍指令" : "写作助手指令", [template, info], system.text, system.missing)];
  async function files(folder: string, recurse = false): Promise<string[]> {
    const found: string[] = [];
    for (const entry of (await list(folder)).sort((a,b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }))) {
      if (!visibleName(entry.name) || ["归档","构思"].includes(entry.name)) continue;
      const file = folder + "/" + entry.name;
      if (entry.isFile() && /\.md$/i.test(entry.name)) found.push(file);
      if (recurse && entry.isDirectory()) found.push(...await files(file, true));
    }
    return found;
  }
  async function addFiles(name: string, sources: string[], transform = (text: string, _file: string) => text) {
    const texts = await Promise.all(sources.map(async f => transform(await read(f), f)));
    blocks.push(block(blocks.length + 1, name, sources, texts.join("\n\n")));
    return texts;
  }
  await addFiles("通用写作规则", ["_shared/通用写作规则.md"]);
  await addFiles("本书风格画像", [root + "风格/风格画像.md"]);
  await addFiles("本书范文库", [root + "风格/范文库.md"]);
  await addFiles("本书设定稿", await files(root + "设定", true));
  await addFiles("卷大纲", await files(root + "大纲"), (text, file) =>
    file.split("/").at(-1)!.startsWith(volume) ? text : firstSections(text));
  const memory = ["场景摘要","事实","伏笔","信息差"].map(n => root + "记忆/" + n + ".yaml");
  const [summaries] = await addFiles("本书记忆", memory);
  const scenes = [];
  for (const dir of await list(root + "正文")) {
    if (!dir.isDirectory() || !/^第\d+卷$/.test(dir.name)) continue;
    for (const file of await files(root + "正文/" + dir.name)) {
      const match = /\/(\d+)-(\d+)_(.+)\.md$/.exec(file);
      if (match && +match[1] <= chapter) scenes.push({ ch: +match[1], no: +match[2], id: +match[1] + "-" + +match[2], file });
    }
  }
  scenes.sort((a,b) => a.ch - b.ch || a.no - b.no);
  const recent = [...new Set(scenes.filter(s => s.ch < chapter).map(s => s.ch))].slice(req.options?.recent === 2 ? -2 : -3);
  const story: string[] = [], feedback: string[] = [], sources: string[] = [], feedbackFiles: string[] = [];
  const rows = checkedYaml(summaries).toJS();
  if (!Array.isArray(rows)) throw new StoreError("场景摘要应为逐场列出的清单。");
  for (const row of rows) {
    const ch = Number(String(row.场景).split("-")[0]);
    if (ch < chapter && !recent.includes(ch)) story.push(`### 场景 ${row.场景}　${row.标题 ?? ""}（摘要）\n${row.摘要 ?? ""}`);
  }
  if (story.length) sources.push(memory[0]);
  let targetFile = "", beat = "", title = "";
  for (const scene of scenes) {
    if (scene.ch < chapter && !recent.includes(scene.ch)) continue;
    const parsed = sceneParts(await read(scene.file));
    if (scene.id === req.sceneId) {
      targetFile = scene.file;
      title = String(parsed.doc.get("标题") ?? "");
      beat = String(parsed.doc.get("节拍") ?? "");
    }
    if (!parsed.body) continue;
    const heading = `### 场景 ${scene.id}　${parsed.doc.get("标题")}`;
    sources.push(scene.file);
    feedbackFiles.push(scene.file);
    story.push(heading + "\n" + parsed.body);
    feedback.push(heading + "\n" + (parsed.notes["反馈结果"] || "（尚无反馈结果）"));
  }
  blocks.push(block(8, "近期正文与早期摘要", sources, story.join("\n\n")), block(9, "近期反馈结果", feedbackFiles, feedback.join("\n\n")));
  const instruction = beats ? `请为第 ${chapter} 章起草节拍。` :
    `${beat}\n请按以上节拍写场景 ${req.sceneId || chapter + "-1"}${title ? "《" + title + "》" : ""}。`;
  blocks.push(block(10, beats ? "本章起草要求" : "本场景节拍与本次指令", targetFile ? [targetFile] : [],
    instruction + (req.options?.extra ? "\n" + req.options.extra : "")));
  return blocks;
}

