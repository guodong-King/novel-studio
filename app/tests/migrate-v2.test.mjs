import assert from "node:assert/strict";
import { test } from "node:test";
import path from "node:path";
import { tmpdir } from "node:os";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { parse } from "yaml";
import { initialStudio } from "./fixtures/initial-studio.mjs";
import { migrateWugang, refreshMigrationReport } from "../src/lib/migrate-v2/index.ts";
import { chapterFile, cluesFile, settingFile, volumeFile, wholeFile, mysteryFile, archiveDir, extendClues } from "../src/lib/migrate-v2/planning.ts";
import { splitSetting } from "../src/lib/migrate-v2/setting.ts";
import { checkCoverage, previews } from "../src/lib/migrate-v2/audit.ts";
import { references } from "../src/lib/migrate-v2/templates.ts";
import { writeText, readText, listHistory } from "../src/lib/store/index.ts";
import { fileTree, documentPath } from "../src/lib/store/library.ts";
import { deskIndex } from "../src/lib/desk/index.ts";
import { postContext } from "../src/lib/postwrite/context.ts";
import { buildPlan } from "../src/lib/postwrite/plan.ts";

test("M6-a 演练：逐行去处、历史、真相、旧字段、五种预览和重复运行",async t=>{
  const root=await mkdtemp(path.join(tmpdir(),"novel-m6-test-"));
  const previous=process.env.NOVEL_STUDIO_ROOT;
  process.env.NOVEL_STUDIO_ROOT=root;
  t.after(async()=>{
    if(previous===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=previous;
    assert.equal(path.dirname(path.resolve(root)),path.resolve(tmpdir()));
    if(process.platform==="win32")execFileSync("powershell.exe",["-NoProfile","-Command","Remove-Item -LiteralPath $env:NOVEL_TEMP_FIXTURE -Recurse -ErrorAction Stop"],{env:{...process.env,NOVEL_TEMP_FIXTURE:root},windowsHide:true});
    else await rm(root,{recursive:true});
  });
  await initialStudio(root);
  await mkdir(path.join(root,"docs"));
  const prefix="books/wugang/";
  const read=f=>readText(prefix+f);
  // 使用固定的首次导入夹具，不依赖真实书稿是否已迁移或以后写到了哪章。
  await writeText(prefix+chapterFile,(await read(chapterFile)).trimEnd()+"\n  - 章: 5\n    章名: 自证\n    备注: ~\n  - 章: 6\n    章名: 旧纸\n    备注: 刻意保留\n");
  for(const [name,pairs] of Object.entries(references))await writeText("_shared/提示词模板/"+name+".md",pairs.map(p=>p[0]).join("\n"));
  const originals=new Map();
  for(const f of [settingFile,volumeFile,chapterFile,cluesFile]) originals.set(f,await read(f));
  const scene=await read("正文/第01卷/004-1_收缴.md");
  const counts=await migrateWugang();
  const old=originals.get(settingFile);
  assert.equal(counts.placed+counts.archived,old.split(/\r?\n/).filter(s=>s.trim()).length);
  assert.deepEqual(counts.missing,[]);
  for(const [file,raw] of originals)assert.equal(await read(archiveDir+"/"+file),raw);
  assert.equal(await read(volumeFile),"---\n状态: 已确认\n---\n"+originals.get(volumeFile));
  assert.equal(await read("正文/第01卷/004-1_收缴.md"),scene);
  const chapters=parse(await read(chapterFile)).章节,clues=parse(await read(cluesFile));
  for(const [rows,next] of [[parse(originals.get(chapterFile)).章节,chapters],[parse(originals.get(cluesFile)),clues]]){
    rows.forEach((old,i)=>assert.deepEqual(Object.fromEntries(Object.keys(old).map(k=>[k,next[i][k]])),old));
  }
  assert.ok(chapters.every(c=>c.状态==="已确认" && c.梗概.length>=100 && c.梗概.length<=200));
  assert.equal(clues.find(c=>c.ID==="F01").计划回收章,undefined);
  assert.deepEqual(clues.find(c=>c.ID==="F19").计划推进章,[5,6]);
  assert.equal(clues.find(c=>c.ID==="F10").计划回收章,4);
  assert.equal(clues.find(c=>c.ID==="F08").关联谜团,"L4");
  const layers=parse(await read(mysteryFile));
  assert.deepEqual(layers.map(l=>l.状态),["已揭示","未揭示","未揭示","已暗示","未揭示","未揭示"]);
  assert.ok(layers.every(l=>l.写作暗示===null));
  assert.match(layers[5].真相,/❓ 暂不定/);
  assert.ok(layers[3].变动历史.some(h=>h.场景==="2-1" && h.说明.includes("轻轻带上了")));
  assert.ok(layers[3].真相补充.some(v=>v.原文.includes("世界多出来的一个字") && v.原出处.includes("5.3")));
  assert.match(await read("设定/势力.md"),/见 谜团揭示.yaml L3，见 谜团揭示.yaml L5/);
  assert.doesNotMatch(await read("设定/人物/许砚.md"),/世界多出来的一个字/);
  const setting=splitSetting(old,extendClues(originals.get(cluesFile)).rows,parse(await read("book.yaml")));
  assert.equal(setting.moves.length,6);
  for(const phrase of ["一个报馆校对员发现，自己是这个世界的一个错字。","错字之身与核心真相直接绑定","差异在于文字媒介、记忆代价和错字主角"]){
    assert.ok((await read(settingFile)).includes(old.split(/\r?\n/).find(line=>line.includes(phrase))));
    assert.ok(!layers[3].真相补充.some(row=>row.原文.includes(phrase)));
  }
  const files=new Map();
  for(const f of [...setting.out.keys(),archiveDir+"/"+settingFile]) files.set(f,await read(f));
  files.set("设定/硬规则.md",files.get("设定/硬规则.md").replace("异文必须","模拟缺行"));
  assert.ok(checkCoverage(setting,files).missing.includes(setting.routes.find(r=>r.original.includes("| R01 |")).line));
  const previousHistory=await listHistory(prefix+chapterFile);
  await assert.rejects(migrateWugang(),/拒绝重复/);
  assert.deepEqual(await listHistory(prefix+chapterFile),previousHistory);
  assert.ok(previousHistory.length);
  await refreshMigrationReport();
  assert.deepEqual(await listHistory(prefix+chapterFile),previousHistory);
  const report=await readFile(path.join(root,"docs/v2结构迁移核对报告.md"),"utf8");
  assert.match(report,/以上三句经作者确认不属泄底，已放回/);
  assert.match(report,/作者已确认不迁/);
  assert.match(report,/找不到去处 0 行/);

  const tree=await fileTree(prefix.slice(0,-1),"设定");
  assert.ok(tree.some(e=>e.file===mysteryFile));
  assert.ok(tree.find(e=>e.name==="人物").children.some(e=>e.name==="许砚.md"));
  assert.equal(documentPath("wugang","设定/人物/许砚.md"),prefix+"设定/人物/许砚.md");
  await deskIndex("wugang");
  await writeText(prefix+"设定/人物/术语.txt","递归的非 Markdown 文件");
  await writeText(prefix+"大纲/第02部.md","不属于第一部的内容");
  const all=await previews();
  assert.equal(all.size,5);
  for(const blocks of all.values()){
    assert.deepEqual(blocks.map(b=>b.number),blocks.map((_,i)=>i+1));
    const materials=blocks.find(b=>b.name==="本书设定稿"),upper=blocks.find(b=>b.name==="全书与部大纲");
    for(const f of ["设定/人物/许砚.md",mysteryFile,"设定/变更记录.md","设定/人物/术语.txt"])assert.ok(materials.text.includes(await read(f)));
    assert.deepEqual(upper.sources,[prefix+wholeFile,prefix+"大纲/第01部.md"]);
    assert.match(upper.text,/融合：错字与漏字/);
    assert.ok(!blocks.some(b=>b.text.includes("不属于第一部的内容")));
  }
  const base=await postContext("wugang",{purpose:"规则回写",chapter:4,sceneId:"4-1"});
  const target="设定/人物/许砚.md";
  const rule={scope:"只限本书",target:"本书设定稿：人物/许砚.md",original:"攒够钱，在南市买一间不漏雨的屋子",revised:"买屋子",reason:"测试",source:"1"};
  const plan=buildPlan(base,"测试",[rule],{accepted:[0]});
  assert.ok(plan.ready);
  assert.ok(plan.files.some(f=>f.file===prefix+target && f.after.includes("买屋子")));
  // 卷有明确归属时切换到指定部，而不是挑排序第一的部文件。
  await writeText(prefix+wholeFile,(await read(wholeFile)).replace("{1: 1}","{1: 2}"));
  const other=await postContext("wugang",{purpose:"规则回写",chapter:4,sceneId:"4-1"});
  assert.deepEqual(other.blocks.find(b=>b.name==="全书与部大纲").sources,[prefix+wholeFile,prefix+"大纲/第02部.md"]);
});
