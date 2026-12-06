import { stringify } from "yaml";
import { emptyScene, editSceneFields } from "../desk/format.ts";
import { dataNames } from "../store/managed.ts";
import { checkedYaml } from "../store/library.ts";
import { setField } from "../postwrite/yaml.ts";
import { actions, chapterPlan, flatten, type ChapterPlan, type OutlineNode } from "./fields.ts";
import { arrangeRows, changeFields, Draft, fail, headerField, modifyLedger, same, saveUpper } from "./edit.ts";
import { editable, front, indexFile, lookup, numbered, wholeFile, type Snapshot } from "./tree.ts";

type Cmd={op:"add"|"insert"|"delete"|"up"|"down"|"split"|"merge";name?:string;first?:string;second?:string};
function movable(n:OutlineNode){
  editable(n);
  if(n.started)fail(n.title+" 已有正文，不能删除、移动或改号。");
}
const cleanName=(s?:string)=>{
  if(!s?.trim()||/[\\/:*?"<>|\x00-\x1f]/.test(s))fail("请填写不含特殊符号的名称。");return s.trim();
};
type Destination={volume:number;chapter:number;no:number};
async function relocateScenes(d:Draft,moves:Map<OutlineNode,Destination|null>){
  const writes=new Map<string,string>();
  const freed=new Set([...moves.keys()].map(s=>s.file).filter(Boolean));
  for(const [s,dest] of moves){
    movable(s);
    const oldId=s.sceneId!,newId=dest?dest.chapter+"-"+dest.no:"";
    for(const id of new Set([oldId,newId].filter(Boolean)))if((await dataNames("drafts/"+d.snapshot.book+"/"+id)).length)
      fail("场景 "+id+" 还有写作台候选稿，请先处理候选稿再改号。");
    if(!s.present)continue;
    const source=d.get(s.file)!;
    if(dest){
      const title=s.file.split("/").at(-1)!.replace(/^\d+-\d+/,"");
      const file="正文/"+numbered(dest.volume,"卷")+"/"+String(dest.chapter).padStart(3,"0")+"-"+dest.no+title;
      if(writes.has(file)||(!freed.has(file)&&d.get(file)!==null))fail("新场景文件名已被占用，未改动任何文件。");
      let beat=s.body;
      if(beat.trim() && oldId!==newId){
        const parsed=checkedYaml(beat).toJS();
        if(parsed?.scene!=null && String(parsed.scene)!==oldId)fail("场景 "+oldId+" 的节拍编号不一致，无法安全改名。");
        if(parsed?.scene!=null)beat=setField(beat,[],"scene",newId);
      }
      writes.set(file,editSceneFields(source,{场景:newId,...(beat!==s.body?{节拍:beat}:{})}));
    }
  }
  for(const file of freed)d.set(file,null);
  for(const [file,raw] of writes)d.set(file,raw);
}
function mergePlans(a:ChapterPlan,b:ChapterPlan) {
  const p={...a,梗概:[a.梗概,b.梗概].filter(Boolean).join("\n\n"),章末钩子:b.章末钩子||a.章末钩子,
    出场:[...new Set([...a.出场,...b.出场])],功能:[...new Set([...a.功能,...b.功能])],伏笔:{...a.伏笔}};
  for(const action of actions)p.伏笔[action]=[...new Set([...a.伏笔[action],...b.伏笔[action]])];
  if(typeof a.计划字数==="number"&&typeof b.计划字数==="number")p.计划字数=a.计划字数+b.计划字数;
  return p;
}
type Slot={old?:OutlineNode;plan:ChapterPlan;volume:number;scenes:OutlineNode[]};
async function chapters(d:Draft,target:OutlineNode,cmd:Cmd) {
  const s=d.snapshot,op=cmd.op,vol=lookup(s,"卷"+target.volume);
  editable(vol);
  const slots:Slot[]=s.all.filter(n=>n.kind==="章").sort((a,b)=>a.n-b.n).map(old=>({old,plan:old.plan!,volume:old.volume,scenes:old.children}));
  const i=slots.findIndex(v=>v.old===target);
  const volumesBefore=slots.filter(c=>c.volume<=vol.n);
  const pivot=target.kind==="卷"?(volumesBefore.at(-1)?.plan.章??0)+1:target.n;
  let remap=(n:number):number|null=>n;
  const insert=op==="insert"||op==="split"||op==="add";
  if(insert){
    const at=op==="split"?pivot+1:pivot;
    if(op==="split"){
      movable(target);
      if(!cmd.first?.trim()||!cmd.second?.trim())fail("请分别填写拆分后两章的梗概。");
      slots[i].plan={...slots[i].plan,梗概:cmd.first!};
    }
    const slot={volume:vol.n,plan:chapterPlan({章名:cleanName(cmd.name),梗概:cmd.second??""},at),scenes:[]};
    const pos=slots.findIndex(c=>c.old!.n>=at);
    slots.splice(pos<0?slots.length:pos,0,slot);
    remap=n=>n>=at?n+1:n;
  }else if(op==="delete"||op==="merge"){
    const at=op==="delete"?i:i+1,removed=slots[at];
    if(!removed||removed.volume!==vol.n)fail("本卷没有可以合并的后一章。");
    movable(removed.old!);
    const no=removed.old!.n;
    if(op==="merge"){
      movable(target);
      slots[i].plan=mergePlans(slots[i].plan,removed.plan);
      slots[i].scenes=[...slots[i].scenes,...removed.scenes];
    }
    slots.splice(at,1);
    remap=n=>n===no?(op==="merge"?pivot:null):n>no?n-1:n;
  }else{
    const j=i+(op==="up"?-1:1);
    if(!slots[j]||slots[j].volume!==vol.n)fail("已经位于本卷边界，不能再移动。");
    const other=slots[j].old!.n;
    [slots[i],slots[j]]=[slots[j],slots[i]];
    remap=n=>n===pivot?other:n===other?pivot:n;
  }
  const moves=new Map<OutlineNode,Destination|null>(),retained=new Set<OutlineNode>();
  for(const v of s.all.filter(n=>n.kind==="卷")){
    const inVol=slots.filter(r=>r.volume===v.n),oldRows=v.children;
    const changedOrder=!same(oldRows.map(r=>r.n),inVol.map(r=>r.old?.n??null));
    let src=d.index(v.n);
    if(changedOrder){
      editable(v);
      if(oldRows.some(r=>!r.present))fail("本卷有尚未登记在章表的场景，请先补全对应章纲。");
      src=arrangeRows(src,inVol.map(r=>r.old?.n??{...r.plan,状态:"草案",场景:[],按章审校:null,备注:null}));
    }
    const originalNumbers:number[]=checkedYaml(src).toJS().章节.map((r:ChapterPlan)=>Number(r.章));
    for(const [position,row] of inVol.entries()){
      const old=row.old,num=old?remap(old.n)!:row.plan.章;
      const idx=changedOrder?position:originalNumbers.indexOf(old!.n);
      const fields:Record<string,unknown>={};
      if(old && (old.n!==num || old.plan!==row.plan || row.scenes!==old.children)){
        movable(old);editable(v);
        if(!old.present)fail("有场景未登记到章表，无法安全改号。");
        Object.assign(fields,{...row.plan,章:num});
      }
      let lastNo=0;
      const ids=row.scenes.map(scene=>{
        retained.add(scene);
        const no=scene.chapter===old?.n?scene.n:lastNo+1;
        lastNo=Math.max(lastNo,no);
        if(scene.chapter!==num||scene.n!==no)moves.set(scene,{volume:v.n,chapter:num,no});
        return num+"-"+no;
      });
      if(old && (old.n!==num || row.scenes!==old.children))fields.场景=ids;
      if(Object.keys(fields).length)src=changeFields(src,idx,fields);
    }
    if(src!==d.index(v.n))d.set(indexFile(v.n),src);
  }
  for(const scene of s.all.filter(n=>n.kind==="场"&&!retained.has(n)))moves.set(scene,null);
  await relocateScenes(d,moves);
  modifyLedger(d,r=>{
    const fields:Record<string,unknown>={};
    if(r.计划回收章!=null)fields.计划回收章=remap(r.计划回收章);
    if(r.计划推进章)fields.计划推进章=[...new Set(r.计划推进章.map(remap).filter(n=>n!==null))].sort((a,b)=>a-b);
    return fields;
  });
}
async function sceneAction(d:Draft,n:OutlineNode,cmd:Cmd) {
  const chapter=lookup(d.snapshot,"章"+n.chapter);editable(chapter);
  const list=[...chapter.children];
  if(cmd.op==="add"){
    const no=Math.max(0,...list.map(s=>s.n))+1,id=chapter.n+"-"+no,title=cleanName(cmd.name);
    const beat=stringify({scene:id,标题:title});
    const file="正文/"+numbered(chapter.volume,"卷")+"/"+String(chapter.n).padStart(3,"0")+"-"+no+"_"+title+".md";
    if(d.get(file)!==null)fail("同名场景已存在。");
    d.set(file,emptyScene(beat,chapter.n));
    list.push({...n,sceneId:id});
  }else{
    movable(n);
    const i=list.indexOf(n),j=i+(cmd.op==="up"?-1:1);
    if(cmd.op==="delete"){list.splice(i,1);await relocateScenes(d,new Map([[n,null]]));}
    else{
      if(!list[j])fail("已经位于本章边界。");movable(list[j]);
      const other=list[j];
      await relocateScenes(d,new Map([[n,{volume:n.volume,chapter:n.chapter,no:other.n}],[other,{volume:n.volume,chapter:n.chapter,no:n.n}]]));
      // 编号位置不变，两个位置上的节拍及文件互换。
    }
  }
  const src=d.index(chapter.volume),i=checkedYaml(src).toJS().章节.findIndex((r:{章:number})=>r.章===chapter.n);
  if(i<0)fail("章表没有本章，请先保存章纲。");
  d.set(indexFile(chapter.volume),changeFields(src,i,{场景:list.map(s=>s.sceneId)}));
}
async function upperAction(d:Draft,n:OutlineNode,cmd:Cmd) {
  const s=d.snapshot;
  if(cmd.op==="add"){
    const part=n.kind==="全书",kind=part?"部":"卷",reserved=Object.keys(s.ownership).map(Number);
    const next=part?Math.max(0,...s.all.filter(r=>r.kind==="部").map(r=>r.n))+1:
      reserved.sort((a,b)=>a-b).find(v=>s.ownership[v]===n.n&&!s.all.some(r=>r.kind==="卷"&&r.n===v))??
      Math.max(0,...reserved,...s.all.filter(r=>r.kind==="卷").map(r=>r.n))+1;
    const name=cleanName(cmd.name);
    saveUpper(d,n,{编号:next,名称:name,大纲:"# "+name+"\n",包含卷:[]});return;
  }
  if(n.kind==="全书")fail("全书节点不能删除或调换。");
  const parent=s.all.find(p=>p.children.includes(n))!;editable(parent);
  const mapping={...s.ownership};
  if(cmd.op==="delete"){
    if(n.children.length)fail("请先移走或删除子节点，再删除这个"+n.kind+"。");
    if(n.kind==="部")for(const v of Object.keys(mapping))if(mapping[v]===n.n)delete mapping[v];
    if(n.kind==="卷"){
      delete mapping[n.n];d.set(indexFile(n.n),null);
      d.removeEmptyFolders.push("正文/"+numbered(n.n,"卷"));
    }
    d.set(n.file,null);
  }else{
    const siblings=parent.children.filter(c=>c.kind===n.kind),other=siblings[siblings.indexOf(n)+(cmd.op==="up"?-1:1)];
    if(!other)fail("已经位于边界。");editable(other);
    if(n.kind==="部"){
      d.set(n.file,d.get(other.file));d.set(other.file,s.sources.get(n.file)!);
      for(const v of Object.keys(mapping))mapping[v]=mapping[v]===n.n?other.n:mapping[v]===other.n?n.n:mapping[v];
    }else{
      // 卷号互换也要移动章表和未动笔的场景。若两卷都有章，按新卷序分配原有章号。
      const both=[n,other].sort((a,b)=>a.n-b.n);
      const ordered=[...both[1].children,...both[0].children],numbers=[...ordered].map(c=>c.n).sort((a,b)=>a-b);
      const map=new Map(ordered.map((c,i)=>[c.n,numbers[i]])),moves=new Map<OutlineNode,Destination>();
      const outputs=new Map<string,string>();
      for(const [i,v] of both.entries()){
        for(const c of flatten(v))movable(c);
        const extras=s.directories.get("正文/"+numbered(v.n,"卷"))?.filter(f=>f!=="_章节.yaml"&&!/^\d+-\d+(_[^/]+)?\.md$/i.test(f));
        if(extras?.length)fail("第 "+v.n+" 卷目录另有文件，不能安全换卷："+extras.join("、"));
        const to=both[1-i].n,source=s.sources.get(v.file);
        const file=v.file.replace(/第\d+卷/,numbered(to,"卷"));
        if(source)outputs.set(file,source);
        let idx=setField(d.index(v.n),[],"卷",to);
        const oldNumbers:number[]=checkedYaml(idx).toJS().章节.map((r:ChapterPlan)=>Number(r.章));
        for(const c of v.children){
          const j=oldNumbers.indexOf(c.n);
          if(j<0)fail("本卷有未登记到章表的场景，无法安全移动。");
          const num=map.get(c.n)!;
          idx=changeFields(idx,j,{章:num,场景:c.children.map(sc=>num+"-"+sc.n)});
          for(const sc of c.children)moves.set(sc,{volume:to,chapter:num,no:sc.n});
        }
        outputs.set(indexFile(to),idx);d.set(v.file,null);
      }
      await relocateScenes(d,moves);
      for(const [f,src] of outputs)d.set(f,src);
      modifyLedger(d,r=>({...r.计划推进章 && {计划推进章:r.计划推进章.map(i=>map.get(i)??i).sort((a,b)=>a-b)},
        ...r.计划回收章 && {计划回收章:map.get(r.计划回收章)??r.计划回收章}}));
    }
  }
  if(!same(mapping,s.ownership)){editable(s.tree);d.set(wholeFile,headerField(d.get(wholeFile)??"","卷所属部",mapping));}
}
export async function structure(s:Snapshot,key:string,cmd:Cmd){
  const n=lookup(s,key),d=new Draft(s);editable(n);
  if(!["add","insert","delete","up","down","split","merge"].includes(cmd.op))fail("请选择有效的操作。");
  if(["insert","split","merge"].includes(cmd.op)&&n.kind!=="章")fail("请先选择一章。");
  if((n.kind==="章" && cmd.op==="add")||n.kind==="场"){
    if(n.kind==="场"&&cmd.op==="add")fail("场景没有下一级。");await sceneAction(d,n,cmd);
  }else if(n.kind==="章" || n.kind==="卷" && cmd.op==="add")await chapters(d,n,cmd);
  else await upperAction(d,n,cmd);
  await d.save();
}
