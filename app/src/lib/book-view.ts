import { cache } from "react";
import { notFound } from "next/navigation";
import { bookMetadata, label } from "./manuscript";
import { bookRoot } from "./store/library";
import { hasCode, StoreError } from "./store/paths.mjs";

export const bookView = cache(async (id: string) => {
  try { bookRoot(id); } catch { notFound(); }
  try {
    const meta = await bookMetadata(id);
    return { meta, title: label(meta.书名) || id, notice: "" };
  } catch (error) {
    if (error instanceof Error && hasCode(error.cause, "ENOENT")) notFound();
    return { meta: {} as Record<string, unknown>, title: id, notice: error instanceof StoreError ? error.message : "暂时读不到作品资料。" };
  }
});
