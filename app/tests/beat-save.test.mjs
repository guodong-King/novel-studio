import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { initialStudio } from "./fixtures/initial-studio.mjs";
import { createBook } from "../src/lib/store/books.ts";
import { EditConflict, listHistory, readHistory, readText, writeText } from "../src/lib/store/index.ts";
import { getScene, saveBeat } from "../src/lib/desk/index.ts";
import { editBeatSource, sceneParts } from "../src/lib/desk/format.ts";
import { saveAnswers } from "../src/lib/desk/review.ts";
import { assembleContext } from "../src/lib/context/index.ts";

const book="beat-book", id="1-1", file="books/beat-book/正文/第01卷/001-1_渡口.md";
const manuscript=["灯刚亮。","","## 自检","","逐项核对。","","## 与节拍的偏差","","无。","",
  "## 反馈问题","","1. 灯色如何？","","### 第 1 轮意见","","- 追加意见：","  > 只改节拍。","","## 反馈结果","","旧结果留存。"];
function raw(status,nl="\r\n"){
  return ["\uFEFF---","# 文件头注释","'标题' : '渡口'  # 原样保留","场景: '1-1'","状态: '"+status+"'   # 状态旁注",
    "节拍: |  # 节拍旁注","  旧的节拍","","# 不属于节拍的注释","资料: {编号: '001', 版本: 0x1a}","...","",...manuscript].join(nl);
}
const prior=process.env.NOVEL_STUDIO_ROOT;
let root;
before(async()=>{
  root=await mkdtemp(path.join(tmpdir(),"保存节拍-"));
  process.env.NOVEL_STUDIO_ROOT=root;
  await initialStudio(root);await createBook({id:book,title:"渡口",genre:"",premise:""});
});
after(async()=>{
  if(prior===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=prior;
  await rm(root,{recursive:true});
});

test("待审时保存与确认都只换节拍，保留文件头格式、正文及全部反馈字节，并有历史",async()=>{
  for(const [confirm,nl] of [[false,"\r\n"],[true,"\n"]]){
    const original=raw("待审",nl);
    await writeText(file,original);
    const s=await getScene(book,id);
    await saveBeat(book,id,"第一拍\n第二拍",confirm,s.source);
    assert.equal(await readText(file),original.replace("  旧的节拍","  第一拍"+nl+"  第二拍"));
    const saved=await getScene(book,id);
    assert.equal(saved.status,"待审");assert.equal(saved.beat,"第一拍\n第二拍\n");
    assert.deepEqual(saved.notes,s.notes);
    assert.equal(await readHistory(file,(await listHistory(file))[0]),original);
  }
});
test("已通过默认拒绝，两种保存请求都须继续修改；解锁后只改节拍，仍为已通过",async()=>{
  const original=raw("已通过");await writeText(file,original);
  const history=await listHistory(file);
  for(const confirm of [true,false])await assert.rejects(saveBeat(book,id,"新节拍",confirm,original),/只读.*继续修改/);
  assert.equal(await readText(file),original);assert.deepEqual(await listHistory(file),history);
  for(const confirm of [false,true]){
    const text=confirm?"再修一次":"新节拍";
    await saveBeat(book,id,text,confirm,(await getScene(book,id)).source,true);
    assert.equal(await readText(file),original.replace("旧的节拍",text));
  }
});
test("节拍阶段仍可保存草案或确认，只有需要转换的状态值随之改变",async()=>{
  for(const from of ["节拍草案","节拍已确认"])for(const confirm of [false,true]){
    const original=raw(from);await writeText(file,original);
    await saveBeat(book,id,"调整节拍",confirm,original);
    const to=confirm?"节拍已确认":"节拍草案";
    assert.equal(await readText(file),original.replace("旧的节拍","调整节拍").replace("状态: '"+from+"'","状态: '"+to+"'"));
  }
});
test("两页基于同一份原稿保存，或仅外部注释有变化，过期保存都不能覆盖",async()=>{
  const original=raw("待审");await writeText(file,original);
  const stale=(await getScene(book,id)).source;
  const external=original.replace("# 文件头注释","# 别处改的注释");await writeText(file,external);
  const history=await listHistory(file);
  await assert.rejects(saveBeat(book,id,"不能写入",true,stale),EditConflict);
  assert.equal(await readText(file),external);assert.deepEqual(await listHistory(file),history);
  const results=await Promise.allSettled(["甲","乙"].map(beat=>saveBeat(book,id,beat,false,external)));
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.ok(results.some(r=>r.status==="rejected" && r.reason instanceof EditConflict));
});
test("同页保存回答后可用新基线保存节拍，局部修改末块读到新节拍与已存意见",async()=>{
  await writeText(file,raw("待审"));
  const s=await getScene(book,id);
  const saved=await saveAnswers(book,id,["灯色要淡"],"保留木船",{
    source:s.source,status:s.status,body:s.body,feedback:s.notes.反馈问题,result:s.notes.反馈结果,
  });
  await saveBeat(book,id,"换为黄昏靠岸",false,saved.source);
  const blocks=await assembleContext(book,{chapter:1,sceneId:id,purpose:"局部修改"});
  assert.match(blocks.at(-1).text,/本场节拍：\n换为黄昏靠岸/);assert.doesNotMatch(blocks.at(-1).text,/旧的节拍/);
  assert.match(blocks.at(-1).text,/灯色要淡/);assert.match(blocks.at(-1).text,/保留木船/);
});
test("单行、空值、缺少节拍和行内映射均可编辑，缩进与注释不破坏新值",()=>{
  for(const header of [
    "  状态: 待审\n  节拍: 旧值    # 原注\n  标题 : '渡口'\n",
    "状态: 待审\n节拍: # 原注\n标题 : '渡口'\n",
    "状态: 待审\n# 原注\n标题 : '渡口'\n",
    "{状态: 待审, 节拍: '旧值', 标题 : '渡口'} # 原注\n",
    "{状态: 待审, 标题 : '渡口'} # 原注\n",
  ]){
    const src="---\n"+header+"---\n原文\n";
    const out=editBeatSource(src,"  开头缩进\n下一行",false,false);
    assert.equal(sceneParts(out).doc.get("节拍"),"  开头缩进\n下一行\n");
    assert.ok(out.includes("标题 : '渡口'"));assert.ok(out.includes("# 原注"));assert.ok(out.endsWith("---\n原文\n"));
  }
});
