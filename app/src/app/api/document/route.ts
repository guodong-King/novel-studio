import { listHistory, readHistory, readText } from "../../../lib/store/index";
import { guardPlanningDocument } from "../../../lib/outline/document-lock";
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
      const restored=await readHistory(path,inputText(body.version));
      const before=await readText(path);
      guardPlanningDocument(path,before,restored);
      const saved=await saveDocument(path,restored,inputText(body.revision),"作者回退历史版本");
      return Response.json({...saved,content:restored});
    }
    if (body.action !== "save") throw new StoreError("请选择保存或回退。");
    const before=await readText(path);
    const expected = body.overwrite === true ? {content:before} : inputText(body.revision);
    const draft=inputText(body.content);
    guardPlanningDocument(path,before,draft);
    if (/^books\/[^/]+\/正文\/第\d+卷\/\d+-\d+_[^/]+\.md$/.test(path)) {
      const edit=manualSceneEdit(before,draft);
      return Response.json({...await saveDocument(path,edit.content,expected),...edit});
    }
    return Response.json(await saveDocument(path, draft, expected,inputText(body.reason,"")));
  } catch (error) { return apiError(error); }
}
