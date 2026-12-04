import { EditConflict } from "./store/index.ts";
import { StoreError, hasCode } from "./store/paths.mjs";
import { documentPath } from "./store/library.ts";

export function apiError(error: unknown) {
  const missing = error instanceof Error && hasCode(error.cause, "ENOENT");
  const status = error instanceof EditConflict ? 409 : missing ? 404 : error instanceof StoreError ? 400 : 500;
  const message = error instanceof StoreError ? error.message : "操作没有完成，请检查文件是否仍在原处后再试。";
  return Response.json({ message }, { status });
}

export async function jsonBody(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json")
    throw new StoreError("提交方式不正确，请刷新页面后重试。");
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) throw new StoreError("请从本机工作室页面提交。");
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new StoreError("提交的内容不完整。");
  return body;
}

export function requestedDocument(request: Request) {
  const params = new URL(request.url).searchParams;
  const book = params.get("book");
  if ((book === null) !== (params.get("scope") === "shared")) throw new StoreError("请选择一部作品或共享文档库。");
  return documentPath(book, params.get("file") ?? "");
}

export function inputText(value: unknown, fallback?: string) {
  if (value === undefined && fallback !== undefined) return fallback;
  if (typeof value !== "string") throw new StoreError("提交的文字不完整，请重新填写。");
  return value;
}
