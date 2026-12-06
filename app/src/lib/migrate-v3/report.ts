import { constantAttributes,migrateFacts } from "./facts.ts";
import type { collectEntities } from "./entities.ts";
import { taskKinds,type MigrationTask } from "./tasks.ts";

export function migrationReport(data:ReturnType<typeof migrateFacts>,entities:ReturnType<typeof collectEntities>,
  origins:{id:string;channel:string;basis:string}[],tasks:MigrationTask[],versions:Map<string,string>){
  const {facts,story,total,moved,chains,conflicts}=data;
  const lines=["# 《雾港》v3 迁移核对报告","","M11 · 迁移时点的清单。原件在 `归档/v3迁移前/`，路径和文件名不变。脚本未调用模型，正文、节拍及审读记录未改。作者后续的决定以作品台账为准。"];
  const heading=(s:string)=>lines.push("","## "+s,"");
  function table(header:string[],rows:unknown[][]){
    const line=(r:unknown[])=>"| "+r.map(v=>String(v??"—").replaceAll("|","\\|").replace(/\r?\n/g,"<br>")).join(" | ")+" |";
    lines.push(line(header),line(header.map(()=>"---")),...rows.map(line));
  }
  heading("一、旧事实逐条对账");
  lines.push("迁移前 "+total+" 条 = 版本化事实 "+facts.length+" 条 + 故事时间来源 "+moved+" 条。未丢失、未拆分。故事时间按场景合并为 "+story.length+" 行，每条原记录保存在「原事实」中。","","生效区间含起点、不含止点；空止点表示尚未结束。多场出处只生成一个事实版本。","");
  const movedIndices=new Set(story.flatMap(t=>t.原事实.map(o=>o.原序)));
  const oldNumbers=Array.from({length:total},(_,i)=>i+1).filter(n=>!movedIndices.has(n));
  table(["旧序","编号","主体","属性","原值","类型","生效起","生效止","取代","出处"],facts.map((r,i)=>
    [oldNumbers[i],r.ID,r.主体,r.属性,r.值,r.类型,r.生效起,r.生效止,r.取代,r.出处.join("、")]));
  lines.push("","类型判断按属性。恒定："+constantAttributes.join("、")+"。关系：对某人的态度、口供、隐瞒及混合身份／关系。其余按可随叙事变化的状态处理（包括已知、行动、外在、年龄／工龄）。逐条结果见上表。");
  heading("二、故事时间的去处");
  table(["旧序","原出处","原属性","完整原值","迁至场景","处理"],story.flatMap(t=>t.原事实.map(o=>[o.原序,o.出处,o.属性,o.值,t.场景,o.属性==="下一场"?"预告，存备注；不当作本场实绩":"开始／结束；未明示结束则留空"])));
  heading("三、取代链和待作者裁决的冲突");
  lines.push(...chains.map(chain=>"- "+chain[0].主体+" · "+chain[0].属性+"："+chain.map(r=>r.ID+"（"+r.生效起+"）").join(" → ")),
    "","**同主体、同属性、有效区间重叠且值不同："+conflicts.length+" 项。**",...(conflicts.length?conflicts.map(s=>"- "+s):["没有检测到此类冲突。相邻场次的值变化不当作矛盾。"]));
  heading("四、实体来源与首次出现");
  lines.push("人物卡按文件名登记，合用人物卡按表格拆人。其余取自事实主体及伏笔、信息差中的名称。首次出现取正文或带出处的事实中最早的场号，不拿节拍、未来计划或设定代替已出场。无凭据留空。","");
  table(["名称","类型","设定文件","首次出现","来源"],entities.rows.map(r=>[r.名称,r.类型,r.设定文件,r.首次出现,[...entities.sources.get(r.名称)!].join("、")]));
  lines.push("","类型为「其他」，留给作者核对："+(entities.rows.filter(r=>r.类型==="其他").map(r=>r.名称).join("、")||"无")+"。");
  heading("五、各人物当前状态（仅按旧事实）");
  lines.push("按未截止的记录整理，不从节拍补全。未列的伤势、失控阶段等字段均为未记载，不等于「无」。第 5 章正文已写完，但旧事实表仅记至 4-2。","");
  for(const r of entities.rows.filter(r=>r.类型==="人物")){
    const active=facts.filter(f=>f.主体===r.名称 && !f.生效止 && f.类型!=="恒定");
    lines.push("- **"+r.名称+"**　"+(active.map(f=>f.属性+"："+f.值+"（"+f.ID+"）").join("；")||"旧台账未记当前状态。"));
  }
  const relations=facts.filter(f=>!f.生效止 && f.属性.includes("对许砚"));
  for(const [label,needle] of [["忘记他的人","已忘记他"],["仍记得他的人","仍记得他"]])
    lines.push("- 许砚／"+label+"："+(relations.filter(f=>f.值.includes(needle)).map(f=>f.主体+"（"+f.ID+"）").join("、")||"无记录")+"。");
  heading("六、写作通道与摘要依据");
  table(["场景","写作通道","依据（日志路径从 data/logs 算起）"],origins.map(o=>[o.id,o.channel,o.basis]));
  lines.push("","场景摘要采用迁移前场景文件最后修改时间（UTC，精确到毫秒）；只改头信息的迁移保留该时间，不把脚本运行时间误作原稿日期。这是现存文件版本的基线，不声称是手工摘要的撰写时间。章摘要确认时分别记录每个来源场景在生成草稿时的文件修改时间。","");
  table(["场景摘要","依据版本"],[...versions]);
  heading("七、迁移待确认任务");
  lines.push("共 "+tasks.length+" 项。入口：作品 → 记忆台账 → 迁移待确认任务。没有定稿正文的场景保留时间任务，待定稿后才能生成；未写完的章不生成章摘要。","");
  for(const kind of taskKinds){
    const ids=tasks.filter(t=>t.类别===kind).map(t=>t.对象);
    lines.push("- "+kind+"（"+ids.length+"）："+(ids.join("、")||"无")+"。");
  }
  lines.push("","所有埋设原文和别名均未自动写入；埋设原文必须逐字出现在实际埋设场景正文。章摘要补情节推进、人物变化、章末钩子。拒绝提案不改目标台账。");
  return lines.join("\n")+"\n";
}
