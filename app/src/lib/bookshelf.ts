import { parse } from "yaml";
import { fileModifiedAt, listDir, readText } from "./store/index.ts";
import { hasCode } from "./store/paths.mjs";
import { countStoryWords } from "./word-count.ts";
import { visibleName } from "./store/library.ts";

export interface ShelfBook {
  folder: string;
  title: string;
  premise?: string;
  status?: string;
  words?: number;
  modified?: number;
  notice?: string;
  archived?: boolean;
}

export async function bookStats(book: string) {
  let modified = 0;
  let words = 0;
  async function visit(relative: string) {
    const directory = relative ? `${book}/${relative}` : book;
    for (const entry of await listDir(directory)) {
      if (!visibleName(entry.name)) continue;
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await visit(child);
      if (!entry.isFile()) continue;
      const file = `${book}/${child}`;
      modified = Math.max(modified, await fileModifiedAt(file));
      if (child.startsWith("正文/") && /\.md$/i.test(child)) {
        words += countStoryWords(await readText(file));
      }
    }
  }
  await visit("");
  return { words, modified };
}

async function scanBook(folder: string, includeArchived: boolean, withStats:boolean): Promise<ShelfBook | null> {
  const directory = `books/${folder}`;
  const book: ShelfBook = { folder, title: folder };
  try {
    if (!(await listDir(directory)).some(entry => entry.name === "book.yaml")) return null;
    const source = await readText(`${directory}/book.yaml`);
    let metadata: Record<string, unknown>;
    try {
      metadata = parse(source);
      if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) throw new Error();
    } catch {
      return { ...book, notice: "作品资料的格式有误，暂时无法显示。请检查这部作品的 book.yaml。" };
    }
    if (metadata.已归档 === true) {
      if (!includeArchived) return null;
      book.archived = true;
    }
    const missing: string[] = [];
    function field(key: string) {
      const value = metadata[key];
      if (typeof value === "string" && value.trim()) return value.trim();
      missing.push(key);
    }
    field("id");
    book.title = field("书名") ?? folder;
    book.premise = field("一句话");
    book.status = field("状态");
    if (missing.length) book.notice = `作品资料不完整，请补全：${missing.join("、")}。`;
    return withStats?{ ...book, ...await bookStats(directory) }:book;
  } catch {
    return { ...book, notice: "暂时读不到这部作品的文件，请确认文件可以打开后再刷新书架。" };
  }
}

export async function scanBookshelf(includeArchived = false,withStats=true): Promise<ShelfBook[]> {
  let folders;
  try {
    folders = await listDir("books");
  } catch (error) {
    if (error instanceof Error && hasCode(error.cause, "ENOENT")) return [];
    throw error;
  }
  const books: ShelfBook[] = [];
  for (const folder of folders) {
    if (!folder.isDirectory() || !visibleName(folder.name)) continue;
    const book = await scanBook(folder.name, includeArchived,withStats);
    if (book) books.push(book);
  }
  return books.sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0) || a.folder.localeCompare(b.folder, "zh-CN"));
}
