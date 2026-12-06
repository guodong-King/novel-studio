import assert from "node:assert/strict";
import path from "node:path";
import { tmpdir } from "node:os";
import { execFileSync } from "node:child_process";
import { mkdir,mkdtemp,writeFile,rm } from "node:fs/promises";
import { stringify } from "yaml";
import { sceneContent } from "../../src/lib/desk/format.ts";

export const book="tide",base="books/tide/",req={chapter:7,sceneId:"7-3",purpose:"生成正文"};
export const secret="逆潮的尽头藏着第三轮月亮";
export const quote="门上有两道鱼鳞。";
export const beat="POV: 阿澄\n出场: [苏澄]\n地点: 沙埠\n风格侧重: 悬疑\n目标: 去沙埠看「验潮签」，只在信里提到小棠。\n必须包含: 回收 F01";
export const meta={书名:"潮线",当前卷:3,当前揭示层级:"L1",硬规则范围:"R01",记忆版本:3,状态字段:{通用:["位置"]},常驻设定:["设定/潮规.md / 付费"]};
export const scenePath=id=>base+"正文/第0"+(Number(id[0])<3?id[0]:3)+"卷/00"+id+"_潮.md";
export async function fixture(){
  const dir=await mkdtemp(path.join(tmpdir(),"novel-m14-")),prior=process.env.NOVEL_STUDIO_ROOT;
  process.env.NOVEL_STUDIO_ROOT=dir;
  const put=async(file,data)=>{
    const target=path.join(dir,"studio",file);await mkdir(path.dirname(target),{recursive:true});await writeFile(target,typeof data==="string"?data:stringify(data));
  };
  const write=(file,data)=>put(base+file,data);
  for(const k of ["写作助手","起草节拍","局部修改","按章审校","展开章纲","方案生成","结构评估"])await put("_shared/提示词模板/"+k+".md","你是《{书名}》的助手。");
  await put("_shared/通用写作规则.md","规则不能缩。");
  await write("book.yaml",meta);
  await write("风格/风格画像.md","潮湿的笔触。");
  await write("风格/范文库.md",["潮声","水色","灯影"].map(n=>"## 悬疑 · "+n+"\n稿例"+n+"。").join("\n\n")+"\n## 抒情\n别的手法。");
  await write("设定/硬规则.md","硬规则必须留。");
  await write("设定/人物/苏澄.md","# 苏澄\n身份：船工\n人物卡整段。");
  await write("设定/人物/林棠.md","# 林棠\n身份：掌柜\n不该传给模型的配角整卡。");
  await write("设定/潮规.md","## 付费\n一枚贝壳。\n### 例外\n不可赊欠。\n## 河道\n阿澄识得此河道。\n## 签条\n验潮签在石阶上。\n## 天井\n翡翠长眠。");
  await write("设定/谜团揭示.yaml",[{层级:"L1",真相:"已揭示的水路"},{层级:"L2",真相:secret,写作暗示:"灯光闪了两次。"}]);
  await write("大纲/全书.md","---\n卷所属部: {1: 1, 2: 2, 3: 2}\n---\n## 核心谜团\n"+secret+"\n## 航程\n向北。");
  for(const p of [1,2])await write("大纲/第0"+p+"部.md","部提要。");
  for(const v of [1,2,3])await write("大纲/第0"+v+"卷.md","## 1. 开篇\n\n出航。");
  await write("记忆/实体.yaml",[{名称:"苏澄",别名:["阿澄"],类型:"人物",设定文件:"设定/人物/苏澄.md"},{名称:"林棠",别名:["小棠"],类型:"人物",设定文件:"设定/人物/林棠.md"},{名称:"港湾",类型:"地点",别名:["沙埠"]}]);
  await write("记忆/事实.yaml",[
    ["旧位置","苏澄","盐田","1-1","7-2"],["上一场位置","苏澄","河堤","7-2","7-3"],["本场以后","苏澄","山谷","7-3",null],["无关人","路人","山野","1-1",null],
  ].map(([ID,主体,值,生效起,生效止])=>({ID,主体,值,类型:"状态",属性:"位置",生效起,生效止})));
  await write("记忆/伏笔.yaml",[{ID:"F01",内容:"贝壳",状态:"已埋",埋设:"1-1",埋设原文:quote,计划回收章:7},
    {ID:"F02",内容:"阿澄的袋子",状态:"已埋"},{ID:"F03",内容:"旧井",状态:"已埋",计划回收章:4},
    {ID:"F04",内容:"海图",状态:"计划",计划埋设章:7},{ID:"F05",内容:"无关的银杏",状态:"已埋"},{ID:"F06",内容:"古碑",状态:"已埋",计划推进章:[7]}]);
  await write("记忆/信息差.yaml",[{信息:"阿澄只知道一半。"},{信息:"路人的秘密。"}]);
  await write("记忆/故事时间.yaml",[]);
  const summaries=[],chapters=[];
  for(const v of [1,2,3]){
    const rows=[];
    for(const ch of v<3?[v]:[3,4,5,6,7]){
      const ids=ch===7?["7-1","7-2","7-3","7-4"]:[ch+"-1"];
      rows.push({章:ch,章名:"潮",出场:["苏澄"],地点:"港湾",风格侧重:"悬疑",揭示:"L1",场景:ids,伏笔:{回收:ch===7?["F01"]:[]}});
      chapters.push({章:ch,情节推进:"前章记号"+ch,人物变化:"守望",章末钩子:"涨潮"});
      for(const id of ids){
        await put(scenePath(id),sceneContent(stringify({场景:id,标题:"潮",状态:id==="7-3"?"节拍已确认":"已通过",节拍:id==="7-3"?beat:"POV: 苏澄"}),id==="7-3"?"":"正文_"+id+(id==="1-1"?quote:"。"),{反馈结果:"反馈_"+id}));
        summaries.push({场景:id,摘要:"场记_"+id+(ch===6?"阿澄。":"风停。")});
      }
    }
    await write("正文/第0"+v+"卷/_章节.yaml",{卷:v,章节:rows});
  }
  await write("记忆/场景摘要.yaml",summaries);await write("记忆/章摘要.yaml",chapters);
  for(const [file,text,through] of [["部快照/第01部.md","早部压缩",0],["卷摘要/第02卷.md","往卷压缩",0],["全书梗概.md","全书压缩",2]]){
    await write("记忆/"+file,"---\n已确认: true\n截至卷: "+through+"\n依据版本: {}\n---\n"+text);
  }
  return {dir,put,write,async close(){
    if(prior===undefined)delete process.env.NOVEL_STUDIO_ROOT;else process.env.NOVEL_STUDIO_ROOT=prior;
    assert.equal(path.dirname(path.resolve(dir)),path.resolve(tmpdir()));
    if(process.platform==="win32")execFileSync("powershell.exe",["-NoProfile","-Command","Remove-Item -LiteralPath $env:NOVEL_M14_TEMP -Recurse -ErrorAction Stop"],{windowsHide:true,env:{...process.env,NOVEL_M14_TEMP:dir}});
    else await rm(dir,{recursive:true});
  }};
}
