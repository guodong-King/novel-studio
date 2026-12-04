import { jsonBody, inputText, apiError } from "../../../lib/http";
import { StoreError } from "../../../lib/store/paths.mjs";
import { bookRoot } from "../../../lib/store/library";
import { readSettings, saveSettings, resolveModel, type Settings } from "../../../lib/model/settings";
import { connectionBlocks } from "../../../lib/context/payload";
import { cancelJob, runJob } from "../../../lib/model";
import { getScene, adoptBeats, saveBeat, chooseDraft } from "../../../lib/desk";
import { prepare, sendPreview } from "../../../lib/desk/preview";
import { positive } from "../../../lib/desk/format";

function subscriptionChoice(value:unknown) {
  if(value===undefined || value==="") return undefined;
  if(value==="claude" || value==="codex") return value;
  throw new StoreError("请选择有效的订阅通道。");
}

async function action(req: Request) {
  const b = await jsonBody(req);
  const jobId = () => {
    const id = inputText(b.jobId);
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new StoreError("任务编号无效，请重新开始。");
    return id;
  };
  switch (b.action) {
    case "cancel": cancelJob(jobId()); return {};
    case "saveSettings": await saveSettings(b.settings as Settings); return {};
    case "test": {
      const model = resolveModel(await readSettings(),"测试调用",{},subscriptionChoice(b.channel));
      return runJob({ ...model, book: "_shared", purpose: "测试调用",
        blocks: connectionBlocks() },req.signal,jobId());
    }
  }
  const book = inputText(b.book);
  bookRoot(book);
  switch (b.action) {
    case "scene": return getScene(book,inputText(b.sceneId));
    case "preview": {
      if (b.purpose !== "生成正文" && b.purpose !== "起草节拍") throw new StoreError("请先选择写作任务。");
      return prepare(book,{ purpose:b.purpose, chapter:positive(b.chapter), sceneId: b.sceneId ? inputText(b.sceneId) : undefined,
        options: { extra:inputText(b.extra,""), recent:b.recent === 2 ? 2 : 3 } },subscriptionChoice(b.channel));
    }
    case "send": {
      if (!Array.isArray(b.selected) || !b.selected.every(n => Number.isInteger(n))) throw new StoreError("请选择要发送的资料。");
      return sendPreview(book,inputText(b.id),b.selected,jobId(),req.signal);
    }
    case "adopt": {
      if (!Array.isArray(b.beats) || !b.beats.every(t => typeof t === "string")) throw new StoreError("缺少场景节拍。");
      return { ids: await adoptBeats(book,{ chapter:positive(b.chapter),title:inputText(b.title),hook:inputText(b.hook,""),beats:b.beats }) };
    }
    case "beat": await saveBeat(book,inputText(b.sceneId),inputText(b.beat),b.confirm === true); return {};
    case "choose": return { warning: await chooseDraft(book,inputText(b.sceneId),inputText(b.name)) };
    default: throw new StoreError("没有这项写作操作。");
  }
}
export async function POST(request: Request) {
  try { return Response.json(await action(request)); } catch (e) { return apiError(e); }
}

