import { previewPatrol,runPatrol } from "../../../lib/patrol/workflow";
import { loadReport,reviewHandling,commitHandling,ledgerOptions,type Handling } from "../../../lib/patrol/reports";
import { dueVolumePatrol } from "../../../lib/summaries/workflow";
import type { ReviewMethod } from "../../../lib/model/channel-info";
import { jsonBody, inputText, apiError } from "../../../lib/http";
import { previewMigration,generateMigration,reviewMigration,commitMigration } from "../../../lib/migrate-v3/workflow";
import type { TaskKind } from "../../../lib/migrate-v3/tasks";
import { previewSummary,generateSummary,reviewSummary,commitSummary } from "../../../lib/summaries/workflow";
import type { SummaryKind } from "../../../lib/summaries/catalog";
import { StoreError } from "../../../lib/store/paths.mjs";
import { bookRoot } from "../../../lib/store/library";
import { readSettings, resolveModel, type Settings } from "../../../lib/model/settings";
import { block, connectionBlocks } from "../../../lib/context/payload";
import { cancelJob, exclusive, runJob } from "../../../lib/model";
import { accountAction } from "../../../lib/model/codex-account";
import { randomUUID } from "node:crypto";
import { prepareBlind,generateBlind,submitBlind } from "../../../lib/desk/blind";
import { switchDefault,saveGlobalSettings,type Ballot } from "../../../lib/desk/blind-records";
import { getScene, collectExcerpt, adoptBeats, saveBeat, chooseDraft } from "../../../lib/desk";
import { prepare, sendPreview, applyDecisions } from "../../../lib/desk/preview";
import { positive } from "../../../lib/desk/format";
import { preparePost,sendPost,checkPost,commitPost,previewAnnotation } from "../../../lib/postwrite/workflow";
import { postPurposes,type PostPurpose,type AuditRow } from "../../../lib/postwrite/formats";
import type { Decisions } from "../../../lib/postwrite/plan";
import { writeBatch } from "../../../lib/store";
import { previewHints, generateHints, commitHints } from "../../../lib/writing-hints/workflow";
import type { HintEdit } from "../../../lib/writing-hints/formats";
import { openOutline,snapshotFor,previewExpansion,generateExpansion,reviewExpansion,commitExpansion } from "../../../lib/outline/planning";
import { editNode } from "../../../lib/outline/edit";
import { structure } from "../../../lib/outline/structure";
import type { Scope,Proposal,State } from "../../../lib/outline/fields";
import { impactDefaults,startImpact,previewImpact,generateImpact,commitImpact } from "../../../lib/impact/workflow";
import type { Decision as ImpactDecision } from "../../../lib/impact/types";
import { outstandingReveal,syncRevealed } from "../../../lib/impact/records";
import { saveCheck,stepAction } from "../../../lib/workshop/progress";
import { ownDirection,createRoom,previewRoom,generateRoom,reviewRoom,commitRoom } from "../../../lib/ideation/workflow";
import { decide,openSession,sessionList,type NewSession,type Decision } from "../../../lib/ideation/sessions";
import type { RunInput } from "../../../lib/ideation/context";

function subscriptionChoice(value:unknown) {
  if(value===undefined || value==="") return undefined;
  if(value==="claude" || value==="codex") return value;
  throw new StoreError("请选择有效的订阅通道。");
}

import { saveAnswers, saveAnnotation, approveScene, type ReviewBase } from "../../../lib/desk/review";
import type { AnnotationChange } from "../../../lib/desk/annotations";
import type { ResultRow } from "../../../lib/desk/proposals";

function readBase(input:unknown):ReviewBase {
  if(!input||typeof input!=="object")throw new StoreError("缺少审读时的原稿。");
  const b=input as Record<string,unknown>;
  return {body:inputText(b.body),feedback:inputText(b.feedback),result:inputText(b.result),status:inputText(b.status),
    ...(b.source===undefined?{}:{source:inputText(b.source)})};
}
function annotationInput(input:unknown):AnnotationChange {
  if(!input || typeof input!=="object")throw new StoreError("批注内容不完整。");
  const a=input as Record<string,unknown>;
  if(a.kind==="add" && typeof a.start==="number")return {kind:"add",start:a.start,text:inputText(a.text),opinion:inputText(a.opinion)};
  if(typeof a.id==="number" && Number.isSafeInteger(a.id) && a.id>0){
    if(a.kind==="edit")return {kind:"edit",id:a.id,opinion:inputText(a.opinion)};
    if(a.kind==="delete")return {kind:"delete",id:a.id};
  }
  throw new StoreError("批注操作无效，请重新选择。");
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
    case "saveSettings": await saveGlobalSettings(b.settings as Settings); return {};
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
    case "patrolPreview":return previewPatrol(book,positive(b.first),positive(b.last),b.method as ReviewMethod);
    case "patrolRun":return runPatrol(book,inputText(b.id),jobId(),req.signal);
    case "patrolRead":return loadReport(book,inputText(b.name));
    case "patrolOptions":return ledgerOptions(book,b.table as Parameters<typeof ledgerOptions>[1]);
    case "patrolReview":return reviewHandling(book,inputText(b.name),Number(b.index),b.decision as Handling);
    case "patrolCommit":await commitHandling(book,inputText(b.token));return {};
    case "blindPreview":return prepareBlind(book,inputText(b.sceneId),subscriptionChoice(b.channel),{model:inputText(b.model,""),effort:inputText(b.effort,"")});
    case "blindGenerate":return generateBlind(book,inputText(b.sceneId),b.picks as Parameters<typeof generateBlind>[2],jobId(),req.signal);
    case "blindSubmit":return submitBlind(book,inputText(b.sceneId),inputText(b.id),b.ballot as Ballot);
    case "blindSwitch":await switchDefault(book);return {};
    case "scene": return getScene(book,inputText(b.sceneId));
    case "summaryPreview":return previewSummary(book,inputText(b.kind) as SummaryKind,inputText(b.key));
    case "summaryGenerate":return generateSummary(book,inputText(b.id),jobId(),req.signal,b.skipPatrol===true);
    case "summaryReview":return reviewSummary(book,inputText(b.id),b.fields as Record<string,string>);
    case "summaryCommit":await commitSummary(book,inputText(b.id),inputText(b.token));return {};
    case "migrationPreview":return previewMigration(book,inputText(b.kind) as TaskKind,inputText(b.key));
    case "migrationGenerate":return generateMigration(book,inputText(b.id),jobId(),req.signal);
    case "migrationReview":return reviewMigration(book,inputText(b.id),b.fields as Record<string,string>,b.reject===true);
    case "migrationCommit":await commitMigration(book,inputText(b.id),inputText(b.token));return {};
    case "revealStatus":return {offer:await outstandingReveal(book)};
    case "syncRevealed": await syncRevealed(book,inputText(b.level));return {};
    case "impactStart":case "impactPreview":{
      const input={file:inputText(b.file),before:inputText(b.before),after:inputText(b.after),selection:b.selection===undefined?undefined:inputText(b.selection)};
      return b.action==="impactStart"?{...startImpact(input),...await impactDefaults(book)}:
        previewImpact(book,input,b.terms as string[],subscriptionChoice(b.channel),{model:inputText(b.model,""),effort:inputText(b.effort,"")});
    }
    case "impactSend":return generateImpact(book,inputText(b.id),jobId(),req.signal);
    case "impactCommit":return commitImpact(book,inputText(b.id),inputText(b.reason),b.choices as ImpactDecision[]);
    case "workshopStep":return stepAction(book,positive(b.step),b.op as Parameters<typeof stepAction>[2],inputText(b.file,""),inputText(b.version,""));
    case "workshopCheck":return saveCheck(book,inputText(b.file),inputText(b.version),b.input as Parameters<typeof saveCheck>[3]);
    case "ownDirection":return ownDirection(book,inputText(b.file),inputText(b.version),inputText(b.text));
    case "collectExcerpt":await collectExcerpt(book,inputText(b.sceneId),inputText(b.excerpt),inputText(b.focus,""));return {};
    case "roomList": return sessionList(book);
    case "roomCreate":return createRoom(book,b.input as NewSession);
    case "roomOpen":{const {file,session}=await openSession(book,inputText(b.file));return {file,session};}
    case "roomDecide":return decide(book,inputText(b.file),inputText(b.version),b.decision as Decision);
    case "roomPreview":return previewRoom(book,inputText(b.file),inputText(b.version),b.input as RunInput,
      {channel:subscriptionChoice(b.channel),model:inputText(b.model,""),effort:inputText(b.effort,"")},
      {model:inputText(b.secondModel,""),effort:inputText(b.secondEffort,"")});
    case "roomSend":return generateRoom(book,inputText(b.id),jobId(),req.signal);
    case "roomReview":return reviewRoom(book,inputText(b.file),inputText(b.version),Number(b.index),inputText(b.newText));
    case "roomCommit":return commitRoom(book,inputText(b.id));
    case "outlineLoad":return openOutline(book);
    case "outlineEdit":case "outlineStructure":{
      const s=snapshotFor(book,inputText(b.snapshot)),key=inputText(b.key);
      if(b.action==="outlineEdit")await editNode(s,key,b.command as Parameters<typeof editNode>[2]);
      else await structure(s,key,b.command as Parameters<typeof structure>[2]);
      return openOutline(book);
    }
    case "expandPreview":return previewExpansion(book,inputText(b.snapshot),inputText(b.key),b.scope as Scope,subscriptionChoice(b.channel),
      {model:inputText(b.model,""),effort:inputText(b.effort,"")},b.revise as Parameters<typeof previewExpansion>[6],inputText(b.workshop,""));
    case "expandSend":return generateExpansion(book,inputText(b.id),jobId(),req.signal);
    case "expandReview":return reviewExpansion(book,inputText(b.id),b.rows as Proposal[],b.state as State,b.clues);
    case "expandCommit":await commitExpansion(book,inputText(b.token));return openOutline(book);
    case "hintPreview": {
      if (!Array.isArray(b.levels) || !b.levels.every(l=>typeof l==="string")) throw new StoreError("请选择起草层级。");
      const r=b.revise as Record<string,unknown>|undefined;
      return previewHints(book,b.levels,subscriptionChoice(b.channel),{model:inputText(b.model,""),effort:inputText(b.effort,"")},
        r?{id:inputText(r.id),level:inputText(r.level),opinion:inputText(r.opinion),hint:inputText(r.hint)}:undefined);
    }
    case "hintSend": return generateHints(book,inputText(b.id),jobId(),req.signal);
    case "hintCommit": return commitHints(book,inputText(b.id),b.edits as HintEdit[]);
    case "postPreview":{
      const purpose=inputText(b.purpose) as PostPurpose;
      if(!postPurposes.includes(purpose))throw new StoreError("请选择定稿后的操作。");
      const revise=b.revise as Parameters<typeof preparePost>[4];
      return preparePost(book,{method:b.method as ReviewMethod,mode:inputText(b.mode,"") as import("../../../lib/context/budget").Mode,purpose,chapter:positive(b.chapter),sceneId:b.sceneId?inputText(b.sceneId):undefined},
        subscriptionChoice(b.channel),{model:inputText(b.model,""),effort:inputText(b.effort,"")},revise);
    }
    case "postSend":{
      if(!Array.isArray(b.selected)||!b.selected.every(Number.isInteger))throw new StoreError("请选择发送资料。");
      return sendPost(book,inputText(b.id),b.selected,jobId(),req.signal);
    }
    case "postCheck":return checkPost(book,inputText(b.id),b.decisions as Decisions);
    case "postCommit":return commitPost(book,inputText(b.id),inputText(b.token));
    case "auditAnnotation":{
      const row=b.row as AuditRow;
      if(!row || ![row.位置,row.问题,row.修改方向].every(v=>typeof v==="string"&&v.trim()))throw new StoreError("请核对位置、问题和修改方向。");
      const {file,before,after,...info}=await previewAnnotation(book,positive(b.chapter),row);
      if(b.confirmed===true){
        await writeBatch([{file,before:inputText(b.expected),after}]);return {number:info.number};
      }
      return {...info,expected:before,file};
    }
    case "preview": {
      if (b.purpose !== "生成正文" && b.purpose !== "起草节拍" && b.purpose!=="局部修改" && b.purpose!=="反馈结果") throw new StoreError("请先选择写作任务。");
      return prepare(book,{ mode:inputText(b.mode,"") as import("../../../lib/context/budget").Mode,purpose:b.purpose, chapter:positive(b.chapter), sceneId: b.sceneId ? inputText(b.sceneId) : undefined,
        options: { extra:inputText(b.extra,""), recent:b.recent === 2 ? 2 : 3,reopen:b.reopen===true,restored:Array.isArray(b.restored)?b.restored.filter((l):l is string=>typeof l==="string"):[],whole:b.whole===true } },subscriptionChoice(b.channel),{effort:inputText(b.effort,""),model:inputText(b.model,"")},inputText(b.previousId,""));
    }
    case "send": {
      if (!Array.isArray(b.selected) || !b.selected.every(n => Number.isInteger(n))) throw new StoreError("请选择要发送的资料。");
      return sendPreview(book,inputText(b.id),b.selected,jobId(),req.signal,{skipEmpty:b.skipEmpty===true,allowLeaks:b.allowLeaks===true});
    }
    case "answers": {
      if(!Array.isArray(b.answers)||!b.answers.every(a=>typeof a==="string"))throw new StoreError("回答格式不正确。");
      return saveAnswers(book,inputText(b.sceneId),b.answers,inputText(b.extra,""),readBase(b.base),b.reopen===true);
    }
    case "annotation": return saveAnnotation(book,inputText(b.sceneId),annotationInput(b.change),readBase(b.base),b.reopen===true);
    case "applyChanges": {
      const rework=b.rework??[];
      if(!Array.isArray(b.accepted) || !Array.isArray(rework))throw new StoreError("请逐条核对提案决定。");
      return applyDecisions(book,inputText(b.sceneId),inputText(b.id),{accepted:b.accepted,rework});
    }
    case "approve": {
      if(b.confirmed!==true||!Array.isArray(b.rows))throw new StoreError("请先核对反馈结果并确认通过。");
      await approveScene(book,inputText(b.sceneId),b.rows as ResultRow[],readBase(b.base),b.replace===true);
      return {patrol:await dueVolumePatrol(book,inputText(b.sceneId))};
    }
    case "adopt": {
      if (!Array.isArray(b.beats) || !b.beats.every(t => typeof t === "string")) throw new StoreError("缺少场景节拍。");
      return { ids: await adoptBeats(book,{ chapter:positive(b.chapter),title:inputText(b.title),hook:inputText(b.hook,""),beats:b.beats }) };
    }
    case "beat": await saveBeat(book,inputText(b.sceneId),inputText(b.beat),b.confirm===true,inputText(b.expectedSource),b.reopen===true); return {};
    case "choose": return { warning: await chooseDraft(book,inputText(b.sceneId),inputText(b.name)) };
    default: throw new StoreError("没有这项写作操作。");
  }
}
export async function POST(request: Request) {
  try { return Response.json(await action(request)); } catch (e) { return apiError(e); }
}

