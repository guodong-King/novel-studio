import { lstat } from "node:fs/promises";
import { readText, writeText, writeBatch, listDir, type FileChange } from "../store/index.ts";
import { archiveMigrationInputs } from "../store/migration-archive.ts";
import { hasCode, studioPath } from "../store/paths.mjs";
import { checkedYaml } from "../store/library.ts";
import { writeImportDoc } from "../import/write-doc.ts";
import { section, beatBlocks } from "../import/markdown.ts";
import { sceneParts } from "../desk/format.ts";
import { archiveDir, chapterFile, cluesFile, mysteryFile, reportName, settingFile, volumeFile, extendClues, extendChapters } from "./planning.ts";
import { splitSetting } from "./setting.ts";
import { checkCoverage, makeReport, previews } from "./audit.ts";
import { references, updateTemplate } from "./templates.ts";

const root="books/wugang/";
const read=(file:string)=>readText(root+file);
async function exists(file:string) {
  try { await lstat(await studioPath(root+file)); return true; }
  catch (e) { if (hasCode(e,"ENOENT")) return false; throw e; }
}
async function originalBeats(original:string) {
  const beats=[];
  const folder="正文/第01卷/", entries=await listDir(root+folder);
  const oldBeats=beatBlocks(section(original.replaceAll("\r\n","\n"),10));
  for (const [old,id] of [["T1","1-1"],["T2","1-2"],["T3","2-1"]]) {
    const name=entries.find(e=>e.name.startsWith("00"+id+"_"))?.name;
    if (!name) throw Error("缺少对应的原场景："+id);
    const file=folder+name;
    const beat=String(sceneParts(await read(file)).doc.get("节拍")).trimEnd();
    if (beat!==oldBeats.get(old)?.trimEnd()) throw Error("原场景的节拍与第 10 节不同："+id);
    beats.push({id:old,file});
  }
  return beats;
}

export async function migrateWugang() {
  if (await exists(mysteryFile) || await exists(archiveDir)) throw Error("《雾港》已经迁移或已留存迁移原件，拒绝重复运行，未覆盖任何文件。");
  const [original,volume,chapters,clues,book]=await Promise.all([settingFile,volumeFile,chapterFile,cluesFile,"book.yaml"].map(read));
  const ledger=extendClues(clues);
  const setting=splitSetting(original,ledger.rows,checkedYaml(book).toJS());
  const out=setting.out;
  out.set(volumeFile,"---\n状态: 已确认\n---\n"+volume);
  out.set(chapterFile,extendChapters(chapters,volume,ledger.rows).source);
  out.set(cluesFile,ledger.source);
  out.set("设定/变更记录.md","# 设定变更记录\n\n记录日期、改动原因、受影响的文件以及处理结果。\n\n## 2026-12-06 · v2 结构迁移\n\n为便于分别查阅人物、规则和谜团，将工坊稿拆为索引及专题文件。完整真相候选表进全书大纲，分层揭示和直接点破谜底的原句进谜团表。原稿已归档，正文未改。\n\n逐行去向与待核对事项见 [v2结构迁移核对报告](../../../../docs/v2结构迁移核对报告.md)。\n\n<!-- 下一条：日期 / 原因 / 改动与影响 / 处理结果 -->\n");
  out.set("构思/会话/.gitkeep","");
  out.set("构思/方案存档.md","# 方案存档\n\n记录构思会话中被否决或暂缓的方案，供日后回顾。\n\n| 日期 | 来源会话 | 方案 | 否决或暂缓 | 理由 |\n|---|---|---|---|---|\n");
  const originals=new Map([[settingFile,original],[volumeFile,volume],[chapterFile,chapters],[cluesFile,clues]]);
  const changes:FileChange[]=[...originals].map(([file,before])=>({file:root+file,before,after:out.get(file)!}));
  for (const name of Object.keys(references)) {
    const file="_shared/提示词模板/"+name+".md",before=await readText(file);
    changes.push({file,before,after:updateTemplate(name,before)});
  }

  // 在覆盖前先核对路由、被归档的三个节拍及所有新文件名。
  const archive=archiveDir+"/"+settingFile;
  const planned=checkCoverage(setting,new Map([...out,[archive,original]]));
  if (planned.missing.length) throw Error("尚未找到去处的原稿行："+planned.missing.join("、"));
  const beats=await originalBeats(original);
  const creates=[...out].filter(([file])=>!originals.has(file));
  for (const [file] of creates) if (await exists(file)) throw Error("新文件已存在，未覆盖："+file);
  const before=await previews();

  // 归档目录的独占创建也拦住同时启动的第二个迁移。旧书稿与共享模板走同一批历史保存。
  await archiveMigrationInputs("wugang","v2迁移前",changes.map(c=>c.file));
  for (const [file,content] of creates) await writeText(root+file,content);
  await writeBatch(changes);

  const actual=new Map<string,string>();
  for (const file of [...out.keys(),archive]) actual.set(file,await read(file));
  const report=makeReport(setting,actual,Object.keys(references),beats,before,await previews());
  await writeImportDoc(reportName,report.text);
  return report.counts;
}

// 只读归档和现行作品。唯一的写入是带历史版本的核对报告。
export async function refreshMigrationReport() {
  const archive=archiveDir+"/"+settingFile;
  const [original,clues,book]=await Promise.all([archive,cluesFile,"book.yaml"].map(read));
  const setting=splitSetting(original,checkedYaml(clues).toJS(),checkedYaml(book).toJS());
  const files=new Map<string,string>();
  for (const file of [...setting.out.keys(),"设定/变更记录.md",volumeFile,chapterFile,cluesFile,archive]) files.set(file,await read(file));
  const report=makeReport(setting,files,Object.keys(references),await originalBeats(original),undefined,await previews());
  await writeImportDoc(reportName,report.text);
  return report.counts;
}
