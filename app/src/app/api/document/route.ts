import { listHistory, readHistory, readText, restoreHistory } from "../../../lib/store/index";
import { manualSceneEdit } from "../../../lib/desk/review";
import { openDocument, saveDocument } from "../../../lib/store/library";
import { StoreError } from "../../../lib/store/paths.mjs";
import { apiError, inputText, jsonBody, requestedDocument } from "../../../lib/http";

export async function GET(request: Request) {
  try {
    const path = requestedDocument(request);
    const params = new URL(request.url).searchParams;
    const current = await openDocument(path);
    if (params.has("version")) return Response.json({ current, content: await readHistory(path, params.get("version")!) });
    if (params.has("history")) return Response.json({ versions: await listHistory(path) });
    return Response.json(current);
  } catch (error) { return apiError(error); }
}

export async function POST(request: Request) {
  try {
    const path = requestedDocument(request);
    const body = await jsonBody(request);
    if (body.action === "restore") {
      await restoreHistory(path, inputText(body.version), inputText(body.revision));
      return Response.json(await openDocument(path));
    }
    if (body.action !== "save") throw new StoreError("请选择保存或回退。");
    const expected = body.overwrite === true ? undefined : inputText(body.revision);
    if (body.overwrite === true) await openDocument(path);
    const draft=inputText(body.content);
    if (/^books\/[^/]+\/正文\/第\d+卷\/\d+-\d+_[^/]+\.md$/.test(path)) {
      const edit=manualSceneEdit(await readText(path),draft);
      return Response.json({...await saveDocument(path,edit.content,expected),...edit});
    }
    return Response.json(await saveDocument(path, draft, expected));
  } catch (error) { return apiError(error); }
}
