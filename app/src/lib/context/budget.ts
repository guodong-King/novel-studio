import { payload,tokenQuarters, type Block } from "./payload.ts";

export const modes = ["全量","检索","自动"] as const;
export type Mode = typeof modes[number];
export const shares = {人物:15,范文:5,设定节选:15,事实与信息差:10,伏笔:10,前情:30,摘要层:10,近期反馈:5};
export type Group = keyof typeof shares;
export type Policy = {模式:Mode;预算比例:number;份额:typeof shares;召回助手:boolean};
export const defaultPolicy:Policy = {模式:"全量",预算比例:50,份额:shares,召回助手:false};
export type Budget = {mode:Mode;effective:"全量"|"检索";limit:number;fullChars:number;fullTokens:number;shares:typeof shares};
export const overflowMessage = "保留的资料已超出预算。请换用上下文更大的模型，或手动取消部分资料后再发送。";

export function resolveBudget(policy:Policy,window:number,full:ReturnType<typeof payload>,mode:Mode):Budget {
  const limit=Math.floor(window*policy.预算比例/100);
  return {mode,effective:mode==="自动"?(full.tokens<=limit?"全量":"检索"):mode,limit,fullChars:full.chars,fullTokens:full.tokens,shares:policy.份额};
}
// 保留块先计费。份额只分配剩余空间，不能挤掉必须带入的整块资料。
export function allocate(blocks:Block[],budget:Budget,pinned:number[]=[],omitted:number[]=[]){
  const active=blocks.map(b=>({...b,selected:!omitted.includes(b.number),omission:omitted.includes(b.number)?"本次手动取消":undefined as string|undefined}));
  if(budget.effective==="全量")return active;
  const locked=(b:Block)=>b.protected || pinned.includes(b.number);
  const fixed=active.filter(b=>b.selected && !b.group);
  const space=Math.max(0,budget.limit-payload(fixed).tokens);
  const capacity=Object.fromEntries(Object.entries(budget.shares).map(([k,v])=>[k,Math.floor(space*v/100)])) as typeof shares;
  capacity.前情+=space-Object.values(capacity).reduce((sum,n)=>sum+n,0);
  // 人物整卡等强制资料允许超出本组份额。其他普通候选按相关性整条取，不切正文。
  const groups=Object.keys(capacity) as Group[];
  function costs(group:Group){return active.reduce((n,b)=>n+(b.selected && b.group===group?b.tokens:0),0);}
  function allowance(group:Group){
    if(group!=="前情")return capacity[group];
    return capacity.前情+groups.filter(g=>g!=="前情").reduce((n,g)=>n+Math.max(0,capacity[g]-costs(g)),0);
  }
  for(const group of [...groups.filter(g=>g!=="前情"),"前情" as const]){
    const members=active.filter(b=>b.selected&&b.group===group),cap=allowance(group);
    let used=members.filter(locked).reduce((n,b)=>n+b.tokens,0);
    for(const b of members.filter(b=>!locked(b)&&!b.trimRank)){
      if(used+b.tokens>cap){b.selected=false;b.omission=group+"份额不足";}
      else used+=b.tokens;
    }
  }
  // 容量仍然不够时严格按五档处理。同一档先删更远的章；全书梗概和手动加回的不动。
  const removable=active.filter(b=>b.selected&&!locked(b)&&b.trimRank).sort((a,b)=>a.trimRank!-b.trimRank! || (a.age??0)-(b.age??0) || a.number-b.number);
  const input=active.filter(b=>b.selected&&b.number!==1);
  const systemTokens=active.find(b=>b.selected&&b.number===1)?.tokens??0;
  let quarters=input.reduce((n,b)=>n+tokenQuarters(b.text,b.chars),0)+Math.max(0,input.length-1)*2;
  let shortFeedback=false,count=input.length;
  for(const b of removable){
    const over=systemTokens+Math.ceil(quarters/4)>budget.limit;
    if(over || (b.group && costs(b.group)>allowance(b.group)) || (shortFeedback && b.trimRank===5)){
      if(b.trimRank===5)shortFeedback=true;
      b.selected=false;b.omission=over||shortFeedback?"按预算截断顺序第 "+b.trimRank+" 档缩减":b.group+"份额不足";
      quarters-=tokenQuarters(b.text,b.chars)+(count>1?2:0);count--;
    }
  }
  // 伏笔或反馈在较后的档位整条删去，也会腾出整块份额；回填此前仅因前情份额落选的候选。
  for(const b of active.filter(b=>b.group==="前情"&&b.omission==="前情份额不足").sort((a,b)=>(b.age??0)-(a.age??0))){
    const added=tokenQuarters(b.text,b.chars)+(count?2:0);
    if(costs("前情")+b.tokens<=allowance("前情") && systemTokens+Math.ceil((quarters+added)/4)<=budget.limit){
      b.selected=true;b.omission=undefined;quarters+=added;count++;
    }
  }
  return active;
}
export function exclusions(blocks:Block[]){
  return blocks.filter(b=>!b.selected).map(b=>({number:b.number,name:b.name,reason:b.reason??"",omission:b.omission??"本次预览未选",sources:b.sources}));
}
