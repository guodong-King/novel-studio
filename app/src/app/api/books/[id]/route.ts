import { setArchived } from "../../../../lib/store/books";
import { StoreError } from "../../../../lib/store/paths.mjs";
import { apiError, jsonBody } from "../../../../lib/http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { archived } = await jsonBody(request);
    if (typeof archived !== "boolean") throw new StoreError("请选择归档或恢复。");
    await setArchived((await params).id, archived);
    return Response.json({ archived });
  } catch (error) { return apiError(error); }
}
