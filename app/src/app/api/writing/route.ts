import { jsonBody, inputText, apiError } from "../../../lib/http";
import { StoreError } from "../../../lib/store/paths.mjs";
import { bookRoot } from "../../../lib/store/library";
import { readSettings, saveSettings, resolveModel, type Settings } from "../../../lib/model/settings";
import { block, connectionBlocks } from "../../../lib/context/payload";
import { cancelJob, exclusive, runJob } from "../../../lib/model";
import { accountAction } from "../../../lib/model/codex-account";
import { randomUUID } from "node:crypto";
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
    case "codexLogin":
    case "codexLogout": {
      const action = b.action==="codexLogin" ? "login" : "logout";
      if (action==="logout" && b.confirmed!==true) throw new StoreError("请在页面内确认退出写作专用登录。");
      const settings = await readSettings();
      await exclusive(randomUUID(),()=>accountAction(settings.Codex专用目录,inputText(b.home),action));
      return {};
    }
    case "codexIsolation": {
      const settings = await readSettings();
      return runJob({...resolveModel(settings,"隔离自检",{},"codex"),book:"_shared",purpose:"隔离自检",
        blocks:[block(1,"隔离自检",[],"请如实核对本次收到的文字，不猜测，不调用工具。"),
          block(10,"自检问题",[],"除系统提示和本条消息外，你是否收到任何工作方式说明或项目说明？如有，请逐字引述一句；如无，只回复“未收到”。")]
      },req.signal,jobId());
    }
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

