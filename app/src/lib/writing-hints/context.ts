import { fillTemplate, scopedReader } from "../context/index.ts";
import { materialFiles, outlineFiles } from "../context/materials.ts";
import { scopedBlock,inBookContext } from "../context/scope.ts";
import { type Block } from "../context/payload.ts";
import { ledgers } from "../postwrite/formats.ts";
import { writingSummaries } from "../summaries/context.ts";
import { bookRoot, checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { hintPurpose, mysteryPath, type HintProposal } from "./formats.ts";
import { hintLayers } from "./layers.ts";

export const hintContext=inBookContext(async function (book:string,levels:string[],revision?:{previous:HintProposal;opinion:string}) {
  const block=scopedBlock(book);
  const root=bookRoot(book), io=scopedReader(book);
  const file=root+"/"+mysteryPath, bookFile=root+"/book.yaml", template="_shared/提示词模板/"+hintPurpose+".md";
  const [source,bookText,instruction]=await Promise.all([file,bookFile,template].map(io.read));
  const meta=checkedYaml(bookText).toJS(), layers=hintLayers(source,meta.当前揭示层级);
  if (!Array.isArray(levels) || !levels.length || new Set(levels).size!==levels.length || levels.some(l=>!layers.some(r=>r.level===l)))
    throw new StoreError("请勾选要起草的谜团层级，每层只选一次。");
  const system=fillTemplate(instruction,meta);
  const blocks:Block[]=[block(1,"写作暗示起草指令",[template,bookFile],system.text,system.missing)];
  async function append(name:string,files:string[]) {
    const texts=await Promise.all(files.map(async f=>"### "+f.slice(root.length+1)+"\n"+(f===file?source:await io.read(f))));
    blocks.push(block(blocks.length+1,name,files,texts.join("\n\n")));
  }
  const volume="第"+String(meta.当前卷).padStart(2,"0")+"卷";
  const plans=await outlineFiles(io,root+"/大纲",volume);
  if (!plans.upper.length || !plans.volumes.length) throw new StoreError("没有找到全书大纲或卷大纲，请先补齐规划资料。");
  if (plans.upper.length<2) throw new StoreError("全书大纲还没有标明当前卷属于哪一部，暂时无法附上当前部大纲。");
  await append("设定全文（含各层真相）",await materialFiles(io,root+"/设定",true,true));
  await append("全书与当前部大纲",plans.upper);
  await append("卷大纲",plans.volumes);
  if(Number(meta.记忆版本)===3){
    await append("本书记忆台账",ledgers.filter(n=>n!=="场景摘要").map(n=>root+"/记忆/"+n+".yaml"));
    blocks.push((await writingSummaries(book,meta,Number(meta.当前卷),undefined,blocks.length+1)).block);
  }else await append("四张记忆台账",ledgers.map(n=>root+"/记忆/"+n+".yaml"));
  let task="只为以下层级各起草一条写作暗示："+levels.join("、")+"。";
  if (revision) {
    const p=revision.previous;
    task+="\n只重新起草 "+p.level+"，不要修改其他层。\n上一稿：\n"+p.hint+"\n依据："+p.basis+
      (p.suggestion?"\n建议新增设定："+p.suggestion:"")+"\n作者意见：\n"+revision.opinion;
  }
  blocks.push(block(blocks.length+1,"本次起草要求",[],task));
  return {file,source,blocks,meta,layers};
});
