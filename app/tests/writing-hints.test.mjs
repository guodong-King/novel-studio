import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { parse } from "yaml";
import { hintPurpose, mysteryPath, parseHints } from "../src/lib/writing-hints/formats.ts";
import { hintLayers, replaceHints } from "../src/lib/writing-hints/layers.ts";
import { previewHints, generateHints, commitHints } from "../src/lib/writing-hints/workflow.ts";
import { listHistory, readHistory, readText, writeText } from "../src/lib/store/index.ts";
import { channels } from "../src/lib/model/index.ts";
import { listLogs, readLog } from "../src/lib/model/logs.ts";
import { usage, emptyMeta } from "../src/lib/model/types.ts";

const hint="可以暗示：\n- 灯焰停住（F14）。\n不能说：\n- 不解释火焰为何停下。";
const basis="设定/人物/校对员.md 第一节；伏笔 F14";
const raw=(level,text=hint)=>"<<<写作暗示 "+level+"\n"+text+"\n依据："+basis+"\n建议新增设定：另议灯具来历\n>>>";
const source=[
  "# 逐层记录","- 层级: L1","  写作暗示: ~","  状态: 已揭示",
  "- 层级: L4","  写作暗示: ~   # 作者批注","  状态: 已暗示",
  "- 层级: L∞","  写作暗示: |-  # 已有","    旧文字","","  # 后续计划","  状态: 未揭示","",
].join("\r\n");

test("解析每个指定层，分开暗示、依据与建议；残缺、重复、错层给出中文提示",()=>{
  const [p,last]=parseHints(raw("L∞")+"\n\n"+raw("L4").replace("\n建议新增设定：另议灯具来历",""),["L4","L∞"]);
  assert.deepEqual(p,{level:"L4",hint,basis,suggestion:""});
  assert.equal(last.suggestion,"另议灯具来历");
  assert.throws(()=>parseHints(raw("L4").replace("\n>>>",""),["L4"]),/缺少层级或结尾/);
  assert.throws(()=>parseHints(raw("L4","可以暗示：门被带上。"),["L4"]),/不能说/);
  assert.throws(()=>parseHints(raw("L4").replace("依据："+basis,"依据："),["L4"]),/缺少“依据”/);
  assert.throws(()=>parseHints(raw("L4"),["L4","L5"]),/缺少 L5/);
  assert.throws(()=>parseHints(raw("L4")+"\n"+raw("L4"),["L4"]),/重复/);
  assert.throws(()=>parseHints(raw("L∞"),["L4"]),/未被勾选/);
});

test("层级按数值而非字符串排序，L∞ 最高；只默认勾选更高且为空的层",()=>{
  const s=source+"- 层级: L10\n  状态: 未揭示\n  写作暗示: ' '\n";
  const selected=(s,current)=>hintLayers(s,current).filter(l=>l.selected).map(l=>l.level);
  assert.deepEqual(selected(s,"L1"),["L4","L10"]);
  assert.deepEqual(selected(s,"L4"),["L10"]);
  assert.deepEqual(selected(s,"L∞"),[]);
  assert.deepEqual(selected(s.replace("    旧文字",""),"L10"),["L∞"]);
});

test("只改指定值，注释、空行、字段顺序和换行逐字不变，包括重写已有块",()=>{
  const body=hint.split("\n").map(l=>"    "+l).join("\r\n");
  for (const [old,expected] of [
    ["~   # 作者批注","|-   # 作者批注\r\n"+body],
    ["旧文字",body],
  ]) {
    const level=old.startsWith("~")?"L4":"L∞";
    const result=replaceHints(source,[{level,hint}]);
    assert.equal(result,source.replace(old==="旧文字"?"    "+old:old,expected));
    assert.equal(parse(result).find(l=>l.层级===level).写作暗示,hint);
  }
  for(const empty of [""," # 保留注释"," |\n"," >-  # 行末\n    旧\n    文\n"]){
    const s="- 层级: L4\n  写作暗示:"+empty+(empty.endsWith("\n")?"":"\n")+"  状态: 未揭示";
    const out=replaceHints(s,[{level:"L4",hint}]);
    assert.deepEqual(parse(out),[{层级:"L4",写作暗示:hint,状态:"未揭示"}]);
    assert.ok(out.endsWith("  状态: 未揭示"));
    if(empty.includes("#"))assert.ok(out.includes(empty.match(/#[^\n]*/)[0]));
  }
});

test("预览无调用；假模型再改只带指定层和意见；确认前不落盘，按原稿拒绝冲突并留历史",async t=>{
  const root=await mkdtemp(path.join(tmpdir(),"novel-hint-test-"));
  const previous=process.env.NOVEL_STUDIO_ROOT;
  process.env.NOVEL_STUDIO_ROOT=root;
  t.after(async()=>{
    if(previous===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=previous;
    assert.equal(path.dirname(root),path.resolve(tmpdir()));
    if(process.platform==="win32")execFileSync("powershell.exe",["-NoProfile","-Command","Remove-Item -LiteralPath $env:NOVEL_HINT_TEST_DIR -Recurse -ErrorAction Stop"],{env:{...process.env,NOVEL_HINT_TEST_DIR:root},windowsHide:true});
    else await rm(root,{recursive:true});
  });
  const book="hint-test",prefix="books/"+book+"/",file=prefix+mysteryPath;
  const template="_shared/提示词模板/"+hintPurpose+".md";
  await writeText(template,await readFile(new URL("../../studio/"+template,import.meta.url),"utf8"));
  const whole="---\n卷所属部: {1: 2}\n---\n\n全书结局全文";
  const inputs={[mysteryPath]:source,"大纲/全书.md":whole,"大纲/第02部.md":"本部全文","大纲/第01卷.md":"卷纲全文","设定/人物/校对员.md":"所有人物设定"};
  for(const n of ["伏笔","事实","信息差","场景摘要"])inputs["记忆/"+n+".yaml"]=n+"的记录";
  for(const [f,content] of Object.entries({...inputs,"大纲/第01部.md":"不应附带旧部","正文/第01卷/001-1_开篇.md":"不应附带正文",
    "book.yaml":"书名: 测试故事\n当前卷: 1\n当前揭示层级: L1\n默认写作模型: claude\n"}))await writeText(prefix+f,content);
  let output=raw("L4")+"\n"+raw("L∞"),calls=[];
  t.mock.method(channels.claude,"call",async c=>{calls.push(c);return {text:output,usage:usage(c,output),meta:emptyMeta()};});
  const p=await previewHints(book,["L4","L∞"]);
  const sent=p.blocks.map(b=>b.text).join("\n");
  for(const [f,content] of Object.entries(inputs)){
    assert.ok(p.blocks.some(b=>b.sources.includes(prefix+f) && b.text.includes(content)),f);
  }
  assert.doesNotMatch(sent,/不应附带|<!--/);
  assert.equal(p.effort,"high");
  assert.equal(calls.length,0);
  assert.deepEqual(await listLogs(book),[]);
  const result=await generateHints(book,p.id,"模拟起草");
  assert.equal(result.proposals[1].before,"旧文字");
  assert.equal(await readText(file),source);
  const opinion="保留可见的灯焰，不要解释来历。", edited=hint.replace("灯焰停住","门被带上");
  const r=await previewHints(book,[],undefined,{effort:"medium"},{id:p.id,level:"L4",opinion,hint:edited});
  assert.ok(r.blocks.at(-1).text.includes(edited));
  assert.ok(r.blocks.at(-1).text.includes(opinion));
  assert.doesNotMatch(r.blocks.at(-1).text,/L∞/);
  output=raw("L4",edited);
  const revised=await generateHints(book,r.id,"模拟再改");
  assert.equal(revised.id,p.id);
  assert.deepEqual(revised.proposals.map(p=>p.level),["L4"]);
  assert.ok(calls[1].input.includes(opinion));
  const logs=await listLogs(book);
  assert.equal(logs.length,2);
  assert.equal((await readLog(book,logs[0].key)).text,output);
  const authorEdit=edited.replace("门被带上","门轻轻带上");
  await assert.rejects(commitHints(book,p.id,[{level:"L1",hint}]),/请逐层接受/);
  await commitHints(book,p.id,[{level:"L4",hint:authorEdit}]);
  const after=await readText(file);
  assert.equal(after,replaceHints(source,[{level:"L4",hint:authorEdit}]));
  assert.doesNotMatch(after,/依据|另议灯具/);
  assert.equal(await readHistory(file,(await listHistory(file))[0]),source);

  const stale=await previewHints(book,["L4"]);
  await generateHints(book,stale.id,"模拟第二批");
  const external=after+"# 作者在另一处做了改动\n";
  await writeText(file,external);
  await assert.rejects(commitHints(book,stale.id,[{level:"L4",hint}]),/已被修改.*重新预览并生成/);
  assert.equal(await readText(file),external);
});
