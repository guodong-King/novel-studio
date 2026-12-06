import { checkedYaml } from "../store/library.ts";
import { StoreError } from "../store/paths.mjs";
import { front } from "./tree.ts";

export function guardPlanningDocument(path:string,before:string,after:string){
  if(before===after)return;
  if(/\/大纲\/(?:全书|第\d+(?:部|卷)(?:-[^/]+)?)\.md$/.test(path)){
    if(front(before).meta.状态==="已锁定")throw new StoreError("这份大纲已锁定，请先到大纲页手动解锁。");
  }else if(/\/正文\/第\d+卷\/_章节\.yaml$/.test(path)){
    const prev=checkedYaml(before).toJS()?.章节,next=checkedYaml(after).toJS()?.章节;
    if(!Array.isArray(prev))return;
    if(!Array.isArray(next)){
      if(prev.some(r=>r.状态))throw new StoreError("章节清单不能移除，请在大纲页管理章节。");
      return;
    }
    for(const row of prev.filter(r=>r.状态==="已锁定")){
      if(JSON.stringify(row)!==JSON.stringify(next.find(r=>Number(r.章)===Number(row.章))))
        throw new StoreError("第 "+row.章+" 章已锁定，请先到大纲页手动解锁。");
    }
    if(prev.some(r=>r.状态) && JSON.stringify(prev.map(r=>[r.章,r.场景]))!==JSON.stringify(next.map(r=>[r.章,r.场景])))
      throw new StoreError("请在大纲页增删或移动章、场，以便同步场景文件和伏笔计划。");
  }else if(/\/正文\/第\d+卷\/\d+-\d+_[^/]+\.md$/.test(path)){
    const a=front(before).meta,b=front(after).meta;
    if(a.大纲状态==="已锁定" && ["大纲状态","场景","标题","节拍"].some(k=>a[k]!==b[k]))
      throw new StoreError("本场节拍已锁定，请先到大纲页手动解锁。");
  }
}
