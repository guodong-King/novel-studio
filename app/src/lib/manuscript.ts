import { isMap } from "yaml";
import { listDir, readText } from "./store/index.ts";
import { bookRoot, checkedYaml, visibleName } from "./store/library.ts";
import { StoreError } from "./store/paths.mjs";
import { storyBody, splitFrontMatter, countStoryWords } from "./word-count.ts";

export async function bookMetadata(id: string): Promise<Record<string, unknown>> {
  const doc = checkedYaml(await readText(bookRoot(id) + "/book.yaml"));
  if (!isMap(doc.contents)) throw new StoreError("作品资料的格式有误，请在文档库中修正。");
  return doc.toJS();
}

export function label(value: unknown) {
  return typeof value === "string" || typeof value === "number" ? String(value) : "";
}

export function volumeHeading(number: number, title: string) {
  const digits = "零一二三四五六七八九";
  function numeral(n: number): string {
    if (n < 10) return digits[n];
    for (const [unit, suffix] of [[1000, "千"], [100, "百"], [10, "十"]] as const) {
      if (n < unit) continue;
      const rest = n % unit;
      return (n < 20 && unit === 10 ? "" : digits[Math.floor(n / unit)]) + suffix
        + (rest ? (rest < unit / 10 ? "零" : "") + numeral(rest).replace(/^十/, "一十") : "");
    }
    return "";
  }
  return `第${number < 10000 ? numeral(number) : number}卷` + (title ? "　" + title : "");
}

interface Scene { file: string; number: string; title: string; status: string; words: number; body: string }
interface Chapter { number: number; title: string; scenes: Scene[]; declared?:string[]; reviewed?:boolean }
interface Volume { number:number; heading: string; chapters: Chapter[] }

function checkedMetadata(source: string, file: string) {
  try { return checkedYaml(source).toJS(); }
  catch (error) {
    if (error instanceof StoreError) throw new StoreError(`「${file}」${error.message}`);
    throw error;
  }
}

export async function manuscript(id: string): Promise<Volume[]> {
  const book = bookRoot(id);
  if (!(await listDir(book)).some(e => e.name === "正文" && e.isDirectory())) return [];
  const dirs = (await listDir(book + "/正文")).filter(e => e.isDirectory() && /^第\d+卷$/.test(e.name))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
  const result: Volume[] = [];
  for (const dir of dirs) {
    const folder = "正文/" + dir.name;
    const entries = await listDir(book + "/" + folder);
    const indexFile = folder + "/_章节.yaml";
    const index = entries.some(e => e.name === "_章节.yaml")
      ? checkedMetadata(await readText(book + "/" + indexFile), indexFile) : {};
    const chapters = new Map<number, Chapter>();
    if (index?.章节 != null && !Array.isArray(index.章节)) throw new StoreError("章节目录的格式有误，请检查「" + folder + "/_章节.yaml」。");
    for (const row of index?.章节 ?? []) {
      if (row && Number.isSafeInteger(Number(row.章))) chapters.set(Number(row.章), { number: Number(row.章), title: label(row.章名), scenes: [],
        declared:Array.isArray(row.场景)?row.场景.map(String):[], reviewed:!!row.按章审校 });
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }))) {
      const match = /^(\d+)-(\d+)(?:_(.*))?\.md$/i.exec(entry.name);
      if (!entry.isFile() || !visibleName(entry.name) || !match) continue;
      const file = folder + "/" + entry.name;
      const raw = await readText(book + "/" + file);
      const { header } = splitFrontMatter(raw);
      const meta = header ? checkedMetadata(header.replace(/\n---[ \t]*\r?\n?$/, "\n..."), file) : {};
      const number = Number(match[1]);
      const chapter = chapters.get(number) ?? { number, title: "", scenes: [] };
      chapter.scenes.push({ file, number: label(meta?.场景) || number + "-" + match[2], title: label(meta?.标题) || match[3] || entry.name,
        status: label(meta?.状态), words: countStoryWords(raw), body: storyBody(raw) });
      chapters.set(number, chapter);
    }
    result.push({ number:Number(dir.name.slice(1,-1)),heading: volumeHeading(Number(dir.name.slice(1, -1)), label(index?.卷名)),
      chapters: [...chapters.values()].sort((a, b) => a.number - b.number) });
  }
  return result;
}

export function chapterHeading(ch: Chapter) {
  return `第${ch.number}章` + (ch.title ? "　" + ch.title : "");
}

export async function fullText(id: string, title: string) {
  const blocks = ["# " + title];
  for (const volume of await manuscript(id)) {
    blocks.push("## " + volume.heading);
    for (const chapter of volume.chapters) {
      blocks.push("### " + chapterHeading(chapter));
      if (chapter.scenes.length) blocks.push(chapter.scenes.map(s => s.body).join("\n\n* * *\n\n"));
    }
  }
  return blocks.join("\n\n") + "\n";
}
