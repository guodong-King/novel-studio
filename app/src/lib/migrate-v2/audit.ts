import { checkedYaml } from "../store/library.ts";
import { assembleContext,assemblePackage } from "../context/index.ts";
import type { Block } from "../context/payload.ts";
import { postContext } from "../postwrite/context.ts";
import { borderline, restored, descriptions, hasLayerRow, type Setting } from "./setting.ts";
import { archiveDir, chapterFile, cluesFile, mysteryFile, openingFile, partFile, settingFile, volumeFile, wholeFile, type Clue, type extendChapters } from "./planning.ts";

const prefix="books/wugang/";
export async function previews() {
  const scene={chapter:4,sceneId:"4-1"};
  const results = new Map<string,Block[]>();
  // M6 的迁移核对比较文件全文，不是可发送的写作预览。先取得实际层级，再显式还原供迁移比对。
  const writer=await assemblePackage("wugang",{...scene,purpose:"生成正文"});
  results.set("生成正文",writer.isolation?await assembleContext("wugang",{...scene,purpose:"生成正文",options:{restored:writer.isolation.hidden,whole:true}}):writer.blocks);
  results.set("起草节拍",await assembleContext("wugang",{...scene,purpose:"起草节拍"}));
  for (const purpose of ["按章审校","记忆抽取","规则回写"] as const) results.set(purpose,(await postContext("wugang",{...scene,purpose})).blocks);
  return results;
}
export function checkCoverage(setting:Setting,files:Map<string,string>) {
  const rows=checkedYaml(files.get(mysteryFile)!).toJS();
  const archiveLines=files.get(archiveDir+"/"+settingFile)!.split(/\r?\n/);
  let placed=0, archived=0;
  const missing:number[]=[];
  for (const r of setting.routes) {
    const found=r.level?hasLayerRow(r,rows):r.evidence.length && r.evidence.every(e=>
      r.section===10 ? archiveLines[r.line-1]===r.original : files.get(e.file)?.includes(e.text));
    if (!found) missing.push(r.line);
    else if (r.section===10) archived++;
    else placed++;
  }
  return {placed,archived,missing};
}
function compare(setting:Setting,files:Map<string,string>,before:Map<string,Block[]> | undefined,after:Map<string,Block[]>) {
  const result=[];
  const settingFiles=[...files.keys()].filter(f=>f.startsWith("设定/"));
  for (const [purpose,newBlocks] of after) {
    const oldBlock=before?.get(purpose)?.find(b=>b.name==="本书设定稿");
    const oldText=oldBlock?.text ?? files.get(archiveDir+"/"+settingFile)!;
    const active=new Set<string>();
    for (const [name,expected] of [["本书设定稿",settingFiles],["全书与部大纲",[wholeFile,partFile]]] as const) {
      const block=newBlocks.find(b=>b.name===name);
      for (const f of expected) {
        if (!block?.sources.includes(prefix+f) || !block.text.includes(files.get(f)!))
          throw Error(purpose+"没有完整附上 "+f);
        active.add(f);
      }
    }
    if (newBlocks.some(b=>b.sources.some(f=>f.includes("/构思/") || f.includes("/归档/")))) throw Error("预览不应读取构思或归档。");
    let prior=0, kept=0, oldIdea=0, oldBeat=0;
    const missing:number[]=[];
    for (const r of setting.routes) {
      if ((before && !oldBlock?.sources.includes(prefix+settingFile)) || !oldText.includes(r.original)) throw Error(purpose+"迁移前缺少原稿第 "+r.line+" 行。");
      prior++;
      if (r.section===8) oldIdea++;
      else if (r.section===10) oldBeat++;
      else if (r.evidence.every(e=>active.has(e.file))) kept++;
      else missing.push(r.line);
    }
    if (missing.length) throw Error(purpose+"漏了原稿行："+missing.join("、"));
    result.push([purpose,prior,kept,oldIdea,oldBeat,missing.length,settingFiles.length+" + "+(active.size-settingFiles.length)]);
  }
  return result;
}
const cell=(value:unknown)=>String(value).replaceAll("|","\\|").replace(/\r?\n/g,"<br>");
function grid(headers:string[],rows:unknown[][]) {
  return [headers,headers.map(()=>"---"),...rows].map(row=>"| "+row.map(cell).join(" | ")+" |").join("\n");
}
export function makeReport(setting:Setting, files:Map<string,string>, templates:string[], beats:{file:string;id:string}[], before:Map<string,Block[]> | undefined,after:Map<string,Block[]>) {
  const counts=checkCoverage(setting,files);
  if (counts.missing.length) throw Error("未找到去处的设定原文行："+counts.missing.join("、"));
  const comparisons=compare(setting,files,before,after);
  const groups:{start:number;end:number;where:string;count:number}[]=[];
  for (const r of setting.routes) {
    const where=[...new Set(r.evidence.map(e=>e.file))].join("、");
    const last=groups.at(-1);
    if (last && last.where===where) {last.end=r.line;last.count++;}
    else groups.push({start:r.line,end:r.line,where,count:1});
  }
  const chapters:ReturnType<typeof extendChapters>["rows"]=checkedYaml(files.get(chapterFile)!).toJS().章节;
  const clues:Clue[]=checkedYaml(files.get(cluesFile)!).toJS();
  const layers:{层级:string;状态:string;关联伏笔:string[];写作暗示:string|null}[]=checkedYaml(files.get(mysteryFile)!).toJS();
  const list=(v:string[])=>v.join("、")||"无";
  const text=[
    "# 《雾港》v2 结构迁移核对报告",
    "2026-12-06 · M6-a。本次只整理现有材料，没有续写、修改正文或调用模型。建议先核对第三节的真相去向，再看第四节的六章归纳和伏笔计划。",
    "## 一、迁移了什么",
    "下表路径从作品目录 studio/books/wugang/ 算起。原件在 "+archiveDir+"/，保留原文件名和目录，改动的共享模板在其中的 _shared/提示词模板/。",
    grid(["文件","现在用来做什么"],Object.entries({...descriptions,[volumeFile]:"文首新标“已确认”，其后保留原卷纲。",[chapterFile]:"六章的章纲，旧字段和值不变。",[cluesFile]:"保留旧台账，补记重要度及有依据的谜团、章号。"})),
    "只调整了以下共享模板中的资料指代："+templates.join("、")+"。其余模板未改。",
    "## 二、设定原稿每行去了哪里",
    "原稿共 "+setting.routes.length+" 个非空行。**已归位 "+counts.placed+" 行，仅存归档 "+counts.archived+" 行，找不到去处 "+counts.missing.length+" 行。** 原行号指归档的设定工坊稿，空行不计，表头、分隔线和代码围栏计入。连续去处相同的行合并列出。表格拆成字段时按原格逐项核对；拆去真相的行同时核对指引和所迁原文。",
    grid(["原稿行号","非空行数","新位置"],groups.map(g=>[g.start===g.end?g.start:g.start+"～"+g.end,g.count,g.where])),
    "第 8 节在 "+openingFile+" 原样保存，不再作写作依据。第 10 节原版排法只存归档，三个节拍的内容逐一与以下场景的“节拍”核对过："+beats.map(b=>b.id+" → "+b.file).join("；")+"。",
    "## 三、真相段迁移清单",
    grid(["原文（逐字）","原位置","现在的位置","原位置替换文字"],setting.moves.map(m=>[m.original,m.place+"，第 "+m.line+" 行",mysteryFile+" / "+m.level+" / "+(m.place.startsWith("6.2")?"变动历史（2-1）":"真相补充"),m.replacement])),
    "续书会“实际”一格分成两层，知道所谓原稿不是知道原主会回来。“与主角的关系”原文只有“主线反派”，没有原主或原稿的说法，保留。6.1 候选表和融合方案整表不拆，另见第五节。",
    grid(["原位置","恢复的原文"],restored.map(r=>[r.place,r.original])),
    "以上三句经作者确认不属泄底，已放回。宣传语和自评说明不作为谜底迁移。",
    "### 作者已确认不迁",
    grid(["原位置","保留理由"],borderline),
    "## 四、由迁移生成，待用户核对",
    "### 章纲补充",
    "段取自卷纲分段表。出场按当场出现的人物填写，不把谈及的人物当作在场。新埋按台账记录，推进和回收合看旧状态、场景摘要、节拍和定稿；未给台账编号的细节不造新号。第 5 章以最终正文为准，不采用旧自检里已被修改的“三问”。第 6 章仅记节拍计划，6-1 已确认，6-2 仍是草案，并没有定稿。章的“已确认”不改变场景状态。",
    ...chapters.map(c=>[
      "#### 第 "+c.章+" 章《"+c.章名+"》 · 由迁移生成，待用户核对",
      c.梗概,
      "段："+c.段+"　｜　状态："+c.状态+"　｜　功能："+list(c.功能)+"　｜　风格："+c.风格侧重+"　｜　轻重："+c.轻重,
      "出场："+list(c.出场)+"。揭示上限："+c.揭示+"。",
      "伏笔新埋："+list(c.伏笔.新埋)+"。推进："+list(c.伏笔.推进)+"。回收："+list(c.伏笔.回收)+"。",
    ].join("\n\n")),
    "### 伏笔重要度与计划（均待确认）",
    "“—”表示没有足够材料，不写入对应字段。第 3 章是 F07、F09 旧账明确写的回收计划，不代表实际已经回收。F08 在第 3 章调查，最终指向 L4；F19 在登记和旧纸行两次推进，不是第 5 章已经回收。F22 在 5-1 的节拍要求拿簿子和样张比对。其余只有卷、段或人物线索的，不折算成具体章号。",
    grid(["编号","内容","重要度","关联谜团","计划回收章","计划推进章","旧账的计划回收（照录）"],clues.map(c=>[c.ID,c.内容,c.重要度,c.关联谜团??"—",c.计划回收章??"—",c.计划推进章?.join("、")??"—",c.计划回收])),
    "### 两份新大纲中不是原文搬运的部分",
    "全书和第一部都标“草案”；卷归属目前只登记第一部的第 1 卷。全书的定位取自 book.yaml 和原卖点，核心谜团照录第 6、6.1 节；主线终点和主要人物结局均记“待定”。以下为新写的部划分和第一部各项，尚不是新的拍板决定。",
    files.get(wholeFile)!.replaceAll("\r\n","\n").split("## 部的划分\n\n")[1].trim(),
    files.get(partFile)!.replaceAll("\r\n","\n").split("# 雾港 · 第一部\n\n")[1].trim().replace(/^## /gm,"**").replace(/^\*\*(.+)$/gm,"**$1**"),
    "### 谜团状态与伏笔对应",
    grid(["层级","状态","关联伏笔","写作暗示"],layers.map(l=>[l.层级,l.状态,list(l.关联伏笔),l.写作暗示?.trim()?"已填":"空（M6-b 再起草）"])),
    "## 五、与需求字面不同的处理，请确认",
    "1. 7.2 把终极候选表也举作迁入谜团表的例子。本次按 3.1 和本次指定去向，将 6.1 的三行候选与优点、风险全部放在 大纲/全书.md 的“核心谜团”。谜团表只承担分层揭示，不重复候选表。\n2. L∞ 的真相原格以“❓ 终局”开头，“暂不定”实际在揭示方式格。原格和揭示方式均逐字保留，另在真相字段单列“❓ 暂不定”，没有替作者选结局。\n3. 第 0 节的主角版卖点按作者决定保留原文。一般的能力名称和表面现象按第三节保留。\n4. 第 8、10 节按本次指定用途退出常驻设定块。第 6 章只整理已有两个节拍，没有替尚未动笔的章展开章纲。没有做写作暗示、真相隔离或大纲树。",
    "## 六、五种上下文预览的前后对照",
    "用同一场景 4-1《收缴》（按章操作用其所在第 4 章），"+(before?"分别在写文件之前和之后生成实际预览":"这次只重算报告，以迁移归档的设定原稿为基准，重新读取五种现行预览")+"，没有发送模型。新预览里分别核对每份设定文件、全书大纲和第一部大纲的全文；不把来源标签或其他位置的偶然命中当作内容已注入。",
    grid(["用途","原设定非空行","可在新块找到的原行¹","第 8 节退出","第 10 节退出","意外遗漏","完整文件（设定 + 上层大纲）"],comparisons),
    "¹ 新块指“本书设定稿”和“全书与部大纲”。表格拆为字段按原格核对，移走的真相按原文和指引两处核对；第 8、10 节不计入保留数。6.1 全表在全书块，6.2 六层真相在设定块，人物子目录也逐文件核对。此表仅核对迁移去向，正文预览在这项只读核对中显式恢复各层；日常正文写作默认隔离。",
  ].join("\n\n")+"\n";
  return {text,counts};
}
