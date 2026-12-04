import { apiError } from "../../../lib/http";
import { bookMetadata, fullText, label } from "../../../lib/manuscript";
import { attachment, downloadName, exportZip } from "../../../lib/store/export";
import { StoreError } from "../../../lib/store/paths.mjs";

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const kind = params.get("kind");
    const book = params.get("book");
    let name: string;
    let data: BodyInit;
    if (kind === "all" && book === null) {
      name = downloadName("全部作品", "zip");
      data = new Uint8Array(await exportZip(null));
    } else if (book !== null && (kind === "text" || kind === "zip")) {
      // 即便作品资料暂时损坏，也能把整个文件夹原样带走。
      const metadata = kind === "zip" ? await bookMetadata(book).catch(() => ({} as Record<string, unknown>)) : await bookMetadata(book);
      const title = label(metadata.书名) || book;
      name = downloadName(title + (kind === "text" ? "-全文" : ""), kind === "text" ? "md" : "zip");
      data = kind === "text" ? await fullText(book, title) : new Uint8Array(await exportZip(book));
    } else throw new StoreError("请选择要导出的作品和格式。");
    return new Response(data, { headers: { "Content-Disposition": attachment(name),
      "Content-Type": kind === "text" ? "text/markdown; charset=utf-8" : "application/zip", "Cache-Control": "no-store" } });
  } catch (error) {
    const failure = apiError(error);
    return new Response((await failure.json()).message, { status: failure.status, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }
}
